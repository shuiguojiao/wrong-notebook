import { expect, it } from 'vitest';
import { parseStudy, studyRequest } from '@/lib/ai/prompts/coach-study';
import { isRetestDue, reflectionDraft, RETEST_DELAY_MS, storedStudies, studyRows } from '@/lib/coach-study';

const input = { language: 'zh' as const, question: '原来的一段材料与问题，限定选两人并陈述理由。', original: '甲', reference: '甲乙', reflection: '看漏了', past: [] };
const report = { verdict: 'partial', evidence: '选甲', gap: '人数', action: '圈数', task: '甲乙丙三位学生中，两位参加比赛，请选出两人并说明理由。', rubric: ['选满两人', '各有理由'] };
it('只预填反思，不带入教师附注', () => {
    expect(reflectionDraft('来源。学生反思：漏答\n老师版附注：参考')).toBe('漏答');
    expect(reflectionDraft(null)).toBe('');
});
it('拒绝重复题、泄题、畸形历史', () => {
    expect(parseStudy(JSON.stringify(report), input)).toEqual(report);
    for (const task of [input.question, report.task + '参考答案：甲', '']) {
        expect(() => parseStudy(JSON.stringify({ ...report, task }), input)).toThrow();
    }
    expect(() => parseStudy(JSON.stringify(report), { ...input, past: [report.task] })).toThrow();
    expect(() => parseStudy(JSON.stringify({ ...report, rubric: ['从甲乙丙三位学生中选出两人并说明理由'], task: `${report.task}从甲乙丙三位学生中选出两人并说明理由` }), input)).toThrow();
    expect(() => parseStudy(JSON.stringify({ ...report, rubric: undefined }), input)).toThrow();
    expect(storedStudies.safeParse('[{}]').success).toBe(false);
});
const attempt = { language: 'zh' as const, task: report.task, answer: '乙', gap: report.gap, rubric: report.rubric };
const graded = { transcription: '', result: 'partial', evidence: '只选一人', next: '圈出人数' };
const assessment = { result: 'partial', evidence: '只选一人', next: '圈出人数' };
it('批改带上缺口与评分要点，不带原题、参考和反思', () => {
    expect(JSON.parse(studyRequest(attempt).user)).toEqual(attempt);
    // 图片走多图通道，不混进文本提示。
    expect(studyRequest({ ...attempt, images: ['data:image/png;base64,AAAA'] }).user).not.toContain('base64');
    expect(() => parseStudy(JSON.stringify(report), attempt)).toThrow();
    expect(parseStudy(JSON.stringify({ ...graded, transcription: '模型编造的转写' }), attempt)).toEqual({ transcription: '', assessment });
});
it('手写必须有转写，难辨时不给结果', () => {
    const photo = { ...attempt, answer: '', images: ['图'] };
    expect(parseStudy(JSON.stringify({ ...graded, transcription: '选乙' }), photo)).toEqual({ transcription: '选乙', assessment });
    expect(() => parseStudy(JSON.stringify(graded), photo)).toThrow();
    expect(parseStudy(JSON.stringify({ result: 'unreadable', transcription: '' }), photo)).toEqual({ transcription: '', assessment: null });
    expect(() => parseStudy(JSON.stringify({ result: 'unreadable', transcription: '' }), attempt)).toThrow();
});
it('未满 48 小时不下发题面，评分要点和图片引用始终不下发', () => {
    const date = new Date('2026-12-20T00:00:00Z').toISOString();
    const row = { ...report, verdict: 'partial' as const, key: crypto.randomUUID(), date, reflection: '看漏了' };
    const open = Date.parse(date) + RETEST_DELAY_MS;
    expect(isRetestDue([row], open - 1)).toBe(false);
    expect(isRetestDue([row], open)).toBe(true);
    expect(studyRows([row], open - 1)[0]).toMatchObject({ task: null, opensAt: new Date(open).toISOString() });
    expect(studyRows([row], open)[0].task).toBe(report.task);
    const saved = { ...row, attempt: { answer: '', date, images: [{ image: `local-image:${'a'.repeat(64)}.png` }] } };
    expect(storedStudies.safeParse(JSON.stringify([saved])).success).toBe(true);
    expect(isRetestDue([saved], open)).toBe(true);
    const view = studyRows([saved], open);
    expect(view[0].attempt).toEqual({ answer: '', date, hasImages: true });
    expect(JSON.stringify(view)).not.toMatch(/local-image|选满两人/);
    expect(isRetestDue([{ ...row, attempt: { answer: '乙', date, result: 'met', evidence: '是', next: '继续' } }], open)).toBe(false);
});
