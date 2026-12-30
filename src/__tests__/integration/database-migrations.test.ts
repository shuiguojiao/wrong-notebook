// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const source = resolve('prisma');
const groupMigration = '20261031195209_add_paper_group';
const scaleMigration = '20261031204515_add_question_figure_scale';
const relationMigration = '20261101000000_add_paper_group_relation';
const sourceMigration = '20261109135723_question_source';
const minutesMigration = '20261108132441_review_minutes';
const migrations = readdirSync(join(source, 'migrations'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
const relatedTables = ['User', 'Subject', 'KnowledgeTag', '_ErrorItemToKnowledgeTag', 'ReviewSchedule', 'PracticeRecord', 'ExamPaper', 'ExamQuestion'];

let directory: string;
let databasePath: string;
let schemaPath: string;
let database: DatabaseSync | undefined;

function deploy(names = migrations) {
    for (const name of names) {
        cpSync(join(source, 'migrations', name), join(directory, 'migrations', name), { recursive: true });
    }
    return execFileSync(process.execPath, [resolve('node_modules/prisma/build/index.js'), 'migrate', 'deploy', '--schema', schemaPath], {
        env: { ...process.env, DATABASE_URL: 'file:' + databasePath },
        encoding: 'utf8', stdio: 'pipe', timeout: 120000,
    });
}

function openDatabase() {
    database = new DatabaseSync(databasePath);
    database.exec('PRAGMA foreign_keys=ON');
    return database;
}

function closeDatabase() {
    database?.close();
    database = undefined;
}

function rows(table: string) {
    return database!.prepare('SELECT * FROM "' + table + '" ORDER BY rowid').all();
}

function seedLegacyData() {
    database!.exec(`
        INSERT INTO "User" (id, email, password, updatedAt) VALUES
            ('user-1', 'migration-one@example.com', 'test-only', '2026-10-01'),
            ('user-2', 'migration-two@example.com', 'test-only', '2026-10-02');
        INSERT INTO "Subject" (id, name, userId, updatedAt) VALUES ('math', '数学', 'user-1', '2026-10-01');
        INSERT INTO "KnowledgeTag" (id, name, subject, userId, updatedAt) VALUES ('tag', '方程', 'math', 'user-1', '2026-10-01');
        INSERT INTO "ErrorItem" (id, shortId, userId, subjectId, originalImageUrl, questionText, paperLevel, updatedAt) VALUES
            ('item-a', 'ShortA', 'user-1', 'math', 'image-a', '题目 A', 'a', '2026-10-01'),
            ('item-b', 'ShortB', 'user-1', 'math', 'image-b', '题目 B', 'b', '2026-10-02'),
            ('item-other', NULL, 'user-1', 'math', 'image-other', '其他题目', 'other', '2026-10-03'),
            ('item-invalid', NULL, 'user-1', 'math', 'image-invalid', '未知卷别', 'unknown', '2026-10-04'),
            ('item-null', NULL, 'user-1', 'math', 'image-null', '未分类', NULL, '2026-10-05'),
            ('item-user-2', NULL, 'user-2', NULL, 'image-two', '另一用户的题目', 'a', '2026-10-06');
        UPDATE "ErrorItem" SET answerText='答案', analysis='解析', wrongAnswerText='错误答案', mistakeAnalysis='错因',
            userNotes='保留笔记', difficultyStars=4, hasFigure=true, figureSvg='<svg/>', svgAnimation='<svg>动画</svg>',
            svgAnimationEn='<svg>animation</svg>', lastPractice='{"questionText":"变式题"}', masteryProbability=0.65,
            masteryReason='复习记录', masterySource='ai', masteryEvaluatedAt='2026-10-20';
        INSERT INTO "_ErrorItemToKnowledgeTag" (A, B) VALUES ('item-a', 'tag');
        INSERT INTO "ReviewSchedule" (id, errorItemId, scheduledFor) VALUES ('review', 'item-a', '2026-11-01');
        INSERT INTO "ExamPaper" (id, userId, title, scope, difficulty, requestedCount, subjectIds, updatedAt)
            VALUES ('exam', 'user-1', '迁移前的试卷', 'all', 'medium', 1, '["math"]', '2026-10-01');
        INSERT INTO "ExamQuestion" (id, paperId, "order", errorItemId, sourceShortId)
            VALUES ('exam-question', 'exam', 0, 'item-a', 'ShortA');
        INSERT INTO "PracticeRecord" (id, userId, errorItemId, examQuestionId, result, source, wrongAnswerText)
            VALUES ('practice', 'user-1', 'item-a', 'exam-question', 'wrong', 'duplicate_import', '原始作答');
    `);
}

function expectConstraints() {
    expect(database!.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(database!.prepare('PRAGMA foreign_key_list("ErrorItem")').all())
        .toContainEqual(expect.objectContaining({ table: 'PaperGroup', from: 'paperLevel', on_delete: 'SET NULL' }));
    expect(database!.prepare('PRAGMA index_list("ErrorItem")').all().map((index) => index.name))
        .toEqual(expect.arrayContaining(['ErrorItem_shortId_key', 'ErrorItem_userId_createdAt_idx', 'ErrorItem_subjectId_idx', 'ErrorItem_userId_nextReviewAt_idx']));
    expect(database!.prepare('PRAGMA index_list("PaperGroup")').all().map((index) => index.name))
        .toEqual(expect.arrayContaining(['PaperGroup_userId_key_key', 'PaperGroup_userId_name_key', 'PaperGroup_userId_order_idx']));
}

beforeEach(() => {
    // 迁移文件、Prisma 迁移记录和数据都写入系统临时目录。
    directory = mkdtempSync(join(tmpdir(), 'wrong-notebook-migrations-'));
    databasePath = join(directory, 'test.db');
    schemaPath = join(directory, 'schema.prisma');
    mkdirSync(join(directory, 'migrations'));
    cpSync(join(source, 'schema.prisma'), schemaPath);
    cpSync(join(source, 'migrations/migration_lock.toml'), join(directory, 'migrations/migration_lock.toml'));
});

afterEach(() => {
    closeDatabase();
    rmSync(directory, { recursive: true, force: true });
});

const activityDefaults = { weeklyGoalDays: 4, rewardsEnabled: 1, companionEnabled: 0 };
const variantDefaults = { reviewVariantsEnabled: 1 };
const mistakeCauseDefaults = { coachStudy: null, mistakeCause: null, mistakeLesson: null };
const checkDefaults = { checkStatus: null, checkIssues: null, checkedAt: null, checkVersion: null };
const reviewDefaults = { reviewStage: 0, reviewWrongStreak: 0, nextReviewAt: null, reviewCompletedAt: null, reviewSyncedAt: null, reviewOverride: null, reviewOverrideAt: null };

describe('真实 Prisma 数据库迁移', () => {
    it('出处迁移只增加表和可空列，保留已有数据、索引与级联关系', () => {
        deploy(migrations.filter(name => name < sourceMigration));
        openDatabase();
        database!.exec(`
            INSERT INTO "User" (id, email, password, updatedAt) VALUES ('source-user', 'source@example.com', 'test-only', '2026-11-08');
            INSERT INTO "Subject" (id, name, userId, updatedAt) VALUES ('source-math', '数学', 'source-user', '2026-11-08');
            INSERT INTO "ErrorItem" (id, userId, subjectId, originalImageUrl, questionText, updatedAt)
                VALUES ('source-item', 'source-user', 'source-math', 'legacy-image', '迁移前的题目', '2026-11-08');
            INSERT INTO "PracticeRecord" (id, userId, errorItemId, result, source, wrongAnswerText)
                VALUES ('source-record', 'source-user', 'source-item', 'wrong', 'review', '迁移前作答');
        `);
        const beforeItems = rows('ErrorItem');
        const beforeRelated = relatedTables.map(table => rows(table).map(row => table === 'User' ? { ...row, ...activityDefaults, ...variantDefaults, integritySurfaceLedger: null } : table === 'PracticeRecord' ? { ...row, coachLog: null, examAttemptId: null } : row));
        closeDatabase();
        expect(deploy()).toContain(sourceMigration);
        openDatabase();
        expect(rows('ErrorItem')).toEqual(beforeItems.map(row => ({ ...row, ...checkDefaults, ...mistakeCauseDefaults })));
        expect(relatedTables.map(rows)).toEqual(beforeRelated);
        expectConstraints();
        expect(rows('SourcePage')).toEqual([]);
        expect(rows('QuestionRegion')).toEqual([]);
        expect(database!.prepare('PRAGMA index_list("SourcePage")').all().map(row => row.name)).toContain('SourcePage_userId_sha256_key');
        expect(database!.prepare('PRAGMA index_list("QuestionRegion")').all().map(row => row.name)).toEqual(expect.arrayContaining(['QuestionRegion_errorItemId_idx', 'QuestionRegion_pageId_idx']));
        expect(database!.prepare('PRAGMA foreign_key_list("QuestionRegion")').all()).toEqual(expect.arrayContaining([
            expect.objectContaining({ table: 'ErrorItem', on_delete: 'CASCADE' }),
            expect.objectContaining({ table: 'SourcePage', on_delete: 'NO ACTION' }),
        ]));
        closeDatabase();
        expect(deploy()).toContain('No pending migrations');
    }, 120000);

    it('作答迁移仅追加表和列，保留旧记录，级联与 SetNull 生效', () => {
        const migration = '20261110134034_exam_attempt';
        deploy(migrations.filter(name => name < migration));
        openDatabase();
        database!.exec(`
            INSERT INTO "User" (id, email, password, updatedAt) VALUES ('user-1', 'attempt-migration@example.com', 'test-only', '2026-11-10');
            INSERT INTO "ErrorItem" (id, userId, originalImageUrl, updatedAt) VALUES ('item-a', 'user-1', '', '2026-11-10');
            INSERT INTO "ExamPaper" (id, userId, title, scope, difficulty, requestedCount, subjectIds, updatedAt) VALUES ('exam', 'user-1', '迁移前试卷', 'all', 'medium', 1, '[]', '2026-11-10');
            INSERT INTO "ExamQuestion" (id, paperId, "order", errorItemId, sourceShortId) VALUES ('exam-question', 'exam', 0, 'item-a', 'ShortA');
            INSERT INTO "PracticeRecord" (id, userId, errorItemId, examQuestionId, result, source, wrongAnswerText) VALUES ('practice', 'user-1', 'item-a', 'exam-question', 'wrong', 'exam', '迁移前作答');
        `);
        const previous = rows('PracticeRecord');
        closeDatabase();
        deploy();
        openDatabase();
        expect(rows('PracticeRecord')).toEqual(previous.map(row => ({ ...row, coachLog: null, examAttemptId: null })));
        database!.exec(`
            INSERT INTO "ExamAttempt" (id, userId, paperId, kind, updatedAt) VALUES ('attempt', 'user-1', 'exam', 'online', '2026-11-10');
            INSERT INTO "ExamAttemptAnswer" (id, attemptId, examQuestionId, updatedAt) VALUES ('answer', 'attempt', 'exam-question', '2026-11-10');
            UPDATE "PracticeRecord" SET examAttemptId='attempt' WHERE id='practice';
        `);
        expect(rows('ExamAttempt')[0]).toMatchObject({ status: 'answering' });
        expect(rows('ExamAttemptAnswer')[0]).toMatchObject({ flagged: 0, gradingImages: null, gradingRetries: 0 });
        expect(() => database!.exec(`INSERT INTO "ExamAttemptAnswer" (id, attemptId, examQuestionId, updatedAt) VALUES ('duplicate', 'attempt', 'exam-question', '2026-11-10')`)).toThrow(/UNIQUE/);
        expectConstraints();
        database!.exec(`DELETE FROM "ExamPaper" WHERE id='exam'`);
        expect(rows('ExamAttempt')).toEqual([]);
        expect(rows('ExamAttemptAnswer')).toEqual([]);
        expect(rows('PracticeRecord')).toEqual(previous.map(row => ({ ...row, examQuestionId: null, coachLog: null, examAttemptId: null })));
        expect(database!.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    }, 120000);

    it('全新数据库完整迁移后与 Prisma 模型一致，重复部署不再修改数据库', () => {
        deploy();
        openDatabase();
        expectConstraints();
        expect(database!.prepare('PRAGMA table_info("ErrorItem")').all())
            .toEqual(expect.arrayContaining([
                expect.objectContaining({ name: 'figureScale', dflt_value: '100' }),
                expect.objectContaining({ name: 'figureAlign', dflt_value: "'center'" }),
                expect.objectContaining({ name: 'answerSpacePx', notnull: 0, dflt_value: null }),
                expect.objectContaining({ name: 'questionType', notnull: 0, dflt_value: null }),
            ]));
        expect(database!.prepare('PRAGMA table_info("ExamQuestion")').all())
            .toEqual(expect.arrayContaining([
                expect.objectContaining({ name: 'figureScale', dflt_value: '100' }),
                expect.objectContaining({ name: 'figureAlign', dflt_value: "'center'" }),
                expect.objectContaining({ name: 'answerSpacePx', notnull: 0, dflt_value: null }),
            ]));
        expect(database!.prepare('PRAGMA table_info("PracticeRecord")').all())
            .toEqual(expect.arrayContaining([
                expect.objectContaining({ name: 'answerImageUrl', type: 'TEXT', notnull: 0, dflt_value: null }),
                expect.objectContaining({ name: 'recognizedAnswer', type: 'TEXT', notnull: 0, dflt_value: null }),
                expect.objectContaining({ name: 'coachLog', type: 'TEXT', notnull: 0, dflt_value: null }),
                expect.objectContaining({ name: 'durationSec', type: 'INTEGER', notnull: 0, dflt_value: null }),
            ]));
        expect(database!.prepare('PRAGMA table_info("User")').all())
            .toEqual(expect.arrayContaining([
                expect.objectContaining({ name: 'reviewDailyMinutes', type: 'INTEGER', notnull: 1, dflt_value: '30' }),
                expect.objectContaining({ name: 'reviewVariantsEnabled', type: 'BOOLEAN', notnull: 1, dflt_value: 'true' }),
                expect.objectContaining({ name: 'companionEnabled', type: 'BOOLEAN', notnull: 1, dflt_value: 'false' }),
                expect.objectContaining({ name: 'integritySurfaceLedger', type: 'TEXT', notnull: 0, dflt_value: null }),
            ]));
        database!.exec(`
            INSERT INTO "User" (id, email, password, updatedAt) VALUES
                ('u1', 'first@example.com', 'test-only', '2025-01-01'), ('u2', 'second@example.com', 'test-only', '2025-01-01');
            INSERT INTO "CompanionLesson" (id, userId, dayKey, templateKey) VALUES
                ('a', 'u1', '2025-03-01', 'flags'), ('b', 'u2', '2025-03-01', 'flags');
        `);
        expect(() => database!.exec(`INSERT INTO "CompanionLesson" (id, userId, dayKey, templateKey)
            VALUES ('c', 'u1', '2025-03-01', 'distance')`)).toThrow(/UNIQUE/);
        database!.exec(`DELETE FROM "User" WHERE id='u1'`);
        expect(rows('CompanionLesson')).toEqual([expect.objectContaining({ id: 'b', userId: 'u2', readAt: null })]);
        closeDatabase();

        expect(() => execFileSync(process.execPath, [resolve('node_modules/prisma/build/index.js'), 'migrate', 'diff',
            '--from-url', 'file:' + databasePath, '--to-schema-datamodel', schemaPath, '--exit-code'], { stdio: 'pipe' })).not.toThrow();
        expect(deploy()).toContain('No pending migrations');
    }, 120000);

    it('分钟迁移仅追加列，上一版本的用户、错题、作答及外键行为保持完整', () => {
        deploy(migrations.filter(name => name < minutesMigration));
        openDatabase();
        database!.exec(`
            INSERT INTO "User" (id, email, password, name, updatedAt, reminderEnabled, reminderCredential)
                VALUES ('minutes-user', 'minutes@example.com', 'test-only', '迁移用户', '2026-11-08', true, 'test-only-credential');
            INSERT INTO "ErrorItem" (id, userId, originalImageUrl, questionText, updatedAt, reviewStage, nextReviewAt, reviewSyncedAt)
                VALUES ('minutes-item', 'minutes-user', 'original', '迁移前题目', '2026-11-08', 2, '2026-11-20', '2026-11-08');
            INSERT INTO "PracticeRecord" (id, userId, errorItemId, source, result, confidence, wrongAnswerText)
                VALUES ('minutes-record', 'minutes-user', 'minutes-item', 'review', 'correct', 'sure', '迁移前作答');
        `);
        const beforeUsers = rows('User');
        const beforeItems = rows('ErrorItem');
        const beforeRecords = rows('PracticeRecord');
        const foreignKeys = ['ErrorItem', 'PracticeRecord'].map(table => database!.prepare(`PRAGMA foreign_key_list("${table}")`).all());
        closeDatabase();

        expect(deploy()).toContain(minutesMigration);
        openDatabase();
        expect(rows('User')).toEqual(beforeUsers.map(row => ({ ...row, ...activityDefaults, ...variantDefaults, reviewDailyMinutes: 30, integritySurfaceLedger: null })));
        expect(rows('ErrorItem')).toEqual(beforeItems.map(row => ({ ...row, ...checkDefaults, ...mistakeCauseDefaults })));
        expect(rows('PracticeRecord')).toEqual(beforeRecords.map(row => ({ ...row, durationSec: null, coachLog: null, examAttemptId: null })));
        expect(['ErrorItem', 'PracticeRecord'].map(table => database!.prepare(`PRAGMA foreign_key_list("${table}")`).all().filter(key => key.from !== 'examAttemptId').map(({ id: _id, ...key }) => key))).toEqual(foreignKeys.map(keys => keys.map(({ id: _id, ...key }) => key)));
        expect(database!.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
        expect(() => database!.exec('UPDATE "PracticeRecord" SET userId=\'missing-user\' WHERE id=\'minutes-record\''))
            .toThrow(/FOREIGN KEY/);
        expect(() => database!.exec('UPDATE "ErrorItem" SET userId=\'missing-user\' WHERE id=\'minutes-item\''))
            .toThrow(/FOREIGN KEY/);
        database!.exec('DELETE FROM "User" WHERE id=\'minutes-user\'');
        expect(rows('ErrorItem')).toEqual([]);
        expect(rows('PracticeRecord')).toEqual([]);
        expect(database!.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
        closeDatabase();
        expect(deploy()).toContain('No pending migrations');
    }, 120000);

    it.each([false, true])('旧库升级保留全部数据与关联（已应用配图比例迁移：%s）', (hasScale) => {
        // 模拟卷别分支合入前，主线已先发布时间戳更晚的配图比例迁移。
        deploy(migrations.filter((name) => name < groupMigration || (hasScale && name <= scaleMigration && name !== groupMigration)));
        openDatabase();
        seedLegacyData();
        if (hasScale) database!.exec('UPDATE "ErrorItem" SET figureScale=65');
        interface LegacyRow { [key: string]: unknown; userId?: string; paperLevel?: string; id?: string; }
        const beforeItems = rows('ErrorItem').map((row) => ({ ...(row as LegacyRow), questionType: (row as LegacyRow).questionType ?? null }));
        const beforeRelated = relatedTables.map((table) => rows(table).map((row) => {
            // 新增的 AI 数据授权列：旧用户升级后为空，需重新授权
            if (table === 'PracticeRecord') return { ...row, coachLog: null, examAttemptId: null, notes: null, gradeReason: null, answerImageUrl: null, recognizedAnswer: null, confidence: null, durationSec: null };
            if (table === 'User') return { ...activityDefaults, ...variantDefaults, reviewDailyMinutes: 30, integritySurfaceLedger: null, ...row, aiDataConsentAt: row.aiDataConsentAt ?? null,
                reminderEnabled: row.reminderEnabled ?? 0, reminderChannel: row.reminderChannel ?? null,
                reminderCredential: row.reminderCredential ?? null, reminderTime: row.reminderTime ?? '09:00',
                reminderLastSentAt: row.reminderLastSentAt ?? null, reminderLastResult: row.reminderLastResult ?? null,
                reminderDay: row.reminderDay ?? null, reminderAttempts: row.reminderAttempts ?? 0,
                reminderCompletedDay: row.reminderCompletedDay ?? null, reminderLeaseUntil: row.reminderLeaseUntil ?? null };
            if (table === 'Subject' || table === 'KnowledgeTag') return { ...row, tagSet: row.tagSet ?? 'default' };
            if (table === 'ExamQuestion') return { ...row, figureScale: row.figureScale ?? 100, figureAlign: row.figureAlign ?? 'center', answerSpacePx: null, score: null, questionType: null };
            if (table === 'ExamPaper') return { ...row, mode: row.mode ?? 'generate', groupByType: row.groupByType ?? 0 };
            return row;
        }));
        closeDatabase();

        deploy();
        openDatabase();
        expectConstraints();
        const groups = rows('PaperGroup');
        expect(groups).toHaveLength(4);
        for (const item of beforeItems) {
            const group = groups.find((entry) => entry.userId === item.userId && entry.key === item.paperLevel);
            expect(rows('ErrorItem').find((entry) => entry.id === item.id)).toEqual({
                ...item, ...reviewDefaults, ...checkDefaults, ...mistakeCauseDefaults, paperLevel: group?.id ?? null, figureScale: hasScale ? 65 : 100, figureAlign: 'center', answerSpacePx: null,
            });
        }
        expect(relatedTables.map(rows)).toEqual(beforeRelated);
        expect(() => database!.exec('UPDATE "ErrorItem" SET paperLevel=\'missing-group\' WHERE id=\'item-a\''))
            .toThrow(/FOREIGN KEY/);
        expect(() => database!.exec('UPDATE "ErrorItem" SET shortId=\'ShortA\' WHERE id=\'item-b\''))
            .toThrow(/UNIQUE/);
        const group = groups.find((entry) => entry.userId === 'user-1' && entry.key === 'a')!;
        database!.prepare('DELETE FROM "PaperGroup" WHERE id=?').run(group.id);
        expect(database!.prepare('SELECT paperLevel FROM "ErrorItem" WHERE id=\'item-a\'').get()).toEqual({ paperLevel: null });
        expect(relatedTables.map(rows)).toEqual(beforeRelated);
    }, 120000);

    it('补齐外键时保留已有的自定义分组、停用状态和配图比例', () => {
        deploy(migrations.filter((name) => name < relationMigration));
        openDatabase();
        database!.exec(`
            INSERT INTO "User" (id, email, password, updatedAt) VALUES ('existing-user', 'existing@example.com', 'test-only', '2026-10-01');
            INSERT INTO "PaperGroup" (id, userId, key, name, "order", isActive, updatedAt) VALUES
                ('custom-group', 'existing-user', NULL, '期中考试', 5, false, '2026-10-01');
            INSERT INTO "ErrorItem" (id, userId, originalImageUrl, paperLevel, figureScale, updatedAt)
                VALUES ('existing-item', 'existing-user', 'original', 'custom-group', 175, '2026-10-01');
        `);
        interface LegacyRow { [key: string]: unknown; questionType?: unknown; }
        const beforeItems = rows('ErrorItem').map((item) => ({ ...(item as LegacyRow), ...reviewDefaults, figureAlign: 'center', answerSpacePx: null, questionType: (item as LegacyRow).questionType ?? null }));
        const beforeGroups = rows('PaperGroup');
        closeDatabase();

        deploy();
        openDatabase();
        expectConstraints();
        expect(rows('ErrorItem')).toEqual(beforeItems.map(row => ({ ...row, ...checkDefaults, ...mistakeCauseDefaults })));
        expect(rows('PaperGroup')).toEqual(beforeGroups);
    }, 120000);
});
