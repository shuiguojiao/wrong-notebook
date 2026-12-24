// @vitest-environment node
import { mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PrismaClient } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { $executeRawUnsafe: mocks.execute } }));

import { localImagePath, storeImage } from "@/lib/image-storage";
import { inspectDatabase } from "@/lib/server-backup/database";
import * as backupFiles from "@/lib/server-backup/files";
import { atomicJson, mirrorPath, readManifest, readStatus } from "@/lib/server-backup/files";
import { backupOverview, triggerBackup, waitForBackup } from "@/lib/server-backup/service";
import { verifyBackup } from "@/lib/server-backup/verify";
import { listSnapshots } from "@/lib/server-backup/snapshots";

let directory: string;
let client: PrismaClient;
let live: DatabaseSync;
let backups: string;

beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), "server-backup-'"));
    backups = path.join(directory, "backups");
    vi.stubEnv("DATABASE_URL", `file:${path.join(directory, "live.db")}`);
    vi.stubEnv("BACKUP_DIR", backups);
    vi.stubEnv("BACKUP_KEEP", "2");
    vi.stubEnv("BACKUP_ENABLED", "true");
    live = new DatabaseSync(path.join(directory, "live.db"));
    live.exec('PRAGMA journal_mode=WAL; CREATE TABLE User (id TEXT); CREATE TABLE ErrorItem (id TEXT, image TEXT); CREATE TABLE ImportBatch (draft TEXT); INSERT INTO User VALUES (\'u1\');');
    client = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
    mocks.execute.mockImplementation((sql: string) => client.$executeRawUnsafe(sql));
});
afterEach(async () => {
    await waitForBackup();
    await client.$disconnect();
    live.close();
    await rm(directory, { recursive: true, force: true });
    vi.unstubAllEnvs();
});

async function run(expected = "success") {
    expect(triggerBackup()).toBe(true);
    const result = await waitForBackup();
    expect(result?.result).toBe(expected);
    const snapshots = await listSnapshots(backups);
    return path.join(backups, snapshots[0].name);
}

 describe("服务端快照备份", () => {
    it("VACUUM 快照包含 WAL 数据且完整性检查通过；状态原子持久化", async () => {
        live.exec("INSERT INTO ErrorItem VALUES ('e1', '')");
        const snapshot = await run();
        expect(mocks.execute).toHaveBeenCalledWith(expect.stringContaining("VACUUM INTO"));
        expect(await inspectDatabase(path.join(snapshot, "database.sqlite"))).toMatchObject({ integrity: "ok", users: 1, errorItems: 1 });
        const status = await readStatus(backups);
        expect(status).toMatchObject({ result: "success", errorCode: null, lastSuccessAt: expect.any(String), manifest: { referencedImages: 0 } });
        expect((await readManifest(snapshot)).database.size).toBe((await stat(path.join(snapshot, "database.sqlite"))).size);
        expect((await backupOverview()).stale).toBe(false);
    });

    it("快照自动覆盖出处页、区域、检查字段及整页图片", async () => {
        const reference = await storeImage("data:image/png;base64,c291cmNlLXNuYXBzaG90");
        live.exec('CREATE TABLE SourcePage (id TEXT, imageUrl TEXT); CREATE TABLE QuestionRegion (id TEXT, errorItemId TEXT, pageId TEXT); ALTER TABLE ErrorItem ADD COLUMN checkStatus TEXT;');
        live.prepare('INSERT INTO SourcePage VALUES (?, ?)').run('p1', reference);
        live.exec("INSERT INTO ErrorItem VALUES ('e1', '', 'pass'); INSERT INTO QuestionRegion VALUES ('r1', 'e1', 'p1');");
        const snapshot = await run();
        expect((await readManifest(snapshot)).images).toContain(reference);
        expect(await readFile(mirrorPath(backups, reference), "utf8")).toBe("source-snapshot");
        const restored = new DatabaseSync(path.join(snapshot, "database.sqlite"), { readOnly: true });
        try {
            expect(restored.prepare('SELECT * FROM QuestionRegion').get()).toMatchObject({ id: 'r1', errorItemId: 'e1', pageId: 'p1' });
            expect(restored.prepare('SELECT checkStatus FROM ErrorItem').get()).toMatchObject({ checkStatus: 'pass' });
        } finally { restored.close(); }
    });

    it("作答图片和整页照片进入快照，引用淘汰后可回收镜像", async () => {
        const answer = await storeImage("data:image/png;base64,YXR0ZW1wdC1hbnN3ZXI=");
        const page = await storeImage("data:image/png;base64,YXR0ZW1wdC1wYWdl");
        live.exec('CREATE TABLE ExamAttempt (pageImages TEXT); CREATE TABLE ExamAttemptAnswer (answerImageUrl TEXT);');
        live.prepare('INSERT INTO ExamAttempt VALUES (?)').run(JSON.stringify([page]));
        live.prepare('INSERT INTO ExamAttemptAnswer VALUES (?)').run(answer);
        const snapshot = await run();
        expect((await readManifest(snapshot)).images).toEqual([answer, page].sort());
        expect(await readFile(mirrorPath(backups, answer), "utf8")).toBe("attempt-answer");
        expect(await verifyBackup(snapshot)).toMatchObject({ ok: true, imagesComplete: true });
        live.exec('DELETE FROM ExamAttempt; DELETE FROM ExamAttemptAnswer;');
        await run();
        await run();
        await expect(stat(mirrorPath(backups, answer))).rejects.toMatchObject({ code: "ENOENT" });
        await expect(stat(mirrorPath(backups, page))).rejects.toMatchObject({ code: "ENOENT" });
    });

    it("增量复制并从草稿收集引用；第二次不重复复制", async () => {
        const reference = await storeImage("data:image/png;base64,YmFja3VwLWltYWdl");
        live.prepare("INSERT INTO ImportBatch VALUES (?)").run(JSON.stringify({ items: [{ image: reference }] }));
        const first = await run();
        expect((await readManifest(first)).copiedImages).toBe(1);
        expect(await readFile(mirrorPath(backups, reference), "utf8")).toBe("backup-image");
        const second = await run();
        expect((await readManifest(second)).copiedImages).toBe(0);
    });

    it("损坏和缺失图片发布 partial 快照，数据库仍可验证", async () => {
        await run();
        const previous = await readStatus(backups);
        const reference = await storeImage("data:image/png;base64,YmFkLWltYWdl");
        await writeFile(localImagePath(reference), "damaged");
        live.prepare("INSERT INTO ErrorItem VALUES (?, ?)").run("bad", reference);
        live.prepare("INSERT INTO ErrorItem VALUES (?, ?)").run("missing", `local-image:${"0".repeat(64)}.png`);
        expect(triggerBackup()).toBe(true);
        expect(await waitForBackup()).toMatchObject({ result: "partial", errorCode: null, lastSuccessAt: expect.any(String), lastCompleteAt: previous.lastCompleteAt, manifest: { complete: false, corruptImages: 1, missingImages: 1, corruptImageReferences: [reference], missingImageReferences: [`local-image:${"0".repeat(64)}.png`] } });
        await expect(stat(mirrorPath(backups, reference))).rejects.toMatchObject({ code: "ENOENT" });
        const snapshots = await listSnapshots(backups);
        expect(snapshots).toHaveLength(2);
        expect(await verifyBackup(path.join(backups, snapshots[0].name))).toMatchObject({ ok: false, databaseValid: true, imagesComplete: false, integrity: "ok" });
        const current = await readStatus(backups);
        expect(current.lastSuccessAt).toBe(current.finishedAt);
    });

    it("连续 partial 时额外保留最新完整快照及其图片，恢复完整后正常回收", async () => {
        const reference = await storeImage("data:image/png;base64,b2xkLWltYWdl");
        live.prepare("INSERT INTO ErrorItem VALUES (?, ?)").run("e1", reference);
        const complete = await run();
        live.exec("DELETE FROM ErrorItem");
        live.prepare("INSERT INTO ErrorItem VALUES (?, ?)").run("missing", `local-image:${"0".repeat(64)}.png`);
        for (let i = 0; i < 3; i++) await run("partial");
        expect(await listSnapshots(backups)).toHaveLength(3);
        expect(await verifyBackup(complete)).toMatchObject({ ok: true });
        expect((await stat(mirrorPath(backups, reference))).isFile()).toBe(true);
        live.exec("DELETE FROM ErrorItem");
        await run();
        expect(await listSnapshots(backups)).toHaveLength(2);
        await expect(stat(complete)).rejects.toMatchObject({ code: "ENOENT" });
        await expect(stat(mirrorPath(backups, reference))).rejects.toMatchObject({ code: "ENOENT" });
    });

    it("保留最近两份，最后引用被淘汰后才回收镜像", async () => {
        const reference = await storeImage("data:image/png;base64,b2xkLWltYWdl");
        live.prepare("INSERT INTO ErrorItem VALUES (?, ?)").run("e1", reference);
        await run();
        live.exec("DELETE FROM ErrorItem");
        await run();
        expect((await stat(mirrorPath(backups, reference))).isFile()).toBe(true);
        await run();
        expect(await listSnapshots(backups)).toHaveLength(2);
        await expect(stat(mirrorPath(backups, reference))).rejects.toMatchObject({ code: "ENOENT" });
    });

    it("附加文件与目录随每份快照保存当时的内容，同名不覆盖，链接复制实际内容", async () => {
        const config = path.join(directory, "config");
        await mkdir(path.join(config, "nested"), { recursive: true });
        await writeFile(path.join(config, "app.json"), "v1");
        await writeFile(path.join(config, "nested", "a.txt"), "a");
        await writeFile(path.join(directory, ".env"), "KEY=1", { mode: 0o600 });
        await mkdir(path.join(directory, "other"));
        await writeFile(path.join(directory, "other", ".env"), "KEY=2");
        await symlink(path.join(directory, ".env"), path.join(directory, "linked.env"));
        vi.stubEnv("BACKUP_EXTRA_PATHS", [config, path.join(directory, ".env"), path.join(directory, "other", ".env"), path.join(directory, "linked.env"), config].join(path.delimiter));
        const first = await run();
        await writeFile(path.join(config, "app.json"), "v2");
        const second = await run();
        const read = (snapshot: string, ...file: string[]) => readFile(path.join(snapshot, "extras", ...file), "utf8");
        expect((await readManifest(first)).extras).toEqual(["config", ".env", ".env-2", "linked.env"]);
        expect(await read(first, "config", "app.json")).toBe("v1");
        expect(await read(second, "config", "app.json")).toBe("v2");
        expect(await read(first, "config", "nested", "a.txt")).toBe("a");
        expect(await read(first, ".env")).toBe("KEY=1");
        expect(await read(first, ".env-2")).toBe("KEY=2");
        await rm(path.join(directory, ".env"));
        expect(await read(first, "linked.env")).toBe("KEY=1");
        expect(await verifyBackup(first)).toMatchObject({ ok: true, extras: 4, missingExtras: 0 });
        await rm(path.join(first, "extras", ".env"));
        expect(await verifyBackup(first)).toMatchObject({ ok: false, databaseValid: true, missingExtras: 1, errors: ["BACKUP_EXTRAS_MISSING"] });
    });

    it("附加路径缺失、为相对路径或包含备份目录时记为 partial，数据库照常备份且清单不含绝对路径", async () => {
        vi.stubEnv("BACKUP_EXTRA_PATHS", [path.join(directory, "gone.json"), "relative.env", directory].join(path.delimiter));
        const snapshot = await run("partial");
        const manifest = await readManifest(snapshot);
        expect(manifest).toMatchObject({ complete: true, extras: [], missingExtras: ["gone.json", "relative.env", path.basename(directory)] });
        expect(await readFile(path.join(snapshot, "manifest.json"), "utf8")).not.toContain(directory);
        expect(await verifyBackup(snapshot)).toMatchObject({ ok: false, databaseValid: true, imagesComplete: true, errors: ["MANIFEST_EXTRAS_INCOMPLETE"] });
        expect((await readStatus(backups)).lastSuccessAt).toEqual(expect.any(String));
    });

    it("未设置附加路径时不生成 extras 目录", async () => {
        expect((await readdir(await run())).sort()).toEqual(["database.sqlite", "manifest.json"]);
    });

    it("并发手动及定时触发只执行一次", async () => {
        expect(triggerBackup()).toBe(true);
        expect(triggerBackup()).toBe(false);
        expect(triggerBackup()).toBe(false);
        await waitForBackup();
        expect(mocks.execute).toHaveBeenCalledTimes(1);
        expect(await listSnapshots(backups)).toHaveLength(1);
    });

    it("目录不可写时失败留在内存，正常状态查询可显示错误", async () => {
        await writeFile(backups, "不是目录");
        expect(triggerBackup()).toBe(true);
        expect(await waitForBackup()).toMatchObject({ result: "failed", errorCode: "ENOTDIR" });
        expect((await backupOverview()).status.result).toBe("failed");
    });

    it("新失败不能持久化时，管理状态仍覆盖磁盘上的旧成功记录", async () => {
        await run();
        const previous = await readStatus(backups);
        const error = Object.assign(new Error("禁止写入"), { code: "EACCES" });
        vi.spyOn(backupFiles, "atomicJson").mockRejectedValueOnce(error).mockRejectedValueOnce(error);
        expect(triggerBackup()).toBe(true);
        expect(await waitForBackup()).toMatchObject({ result: "failed", errorCode: "EACCES" });
        expect((await readStatus(backups)).result).toBe("success");
        expect((await backupOverview()).status).toMatchObject({ result: "failed", errorCode: "EACCES", lastSuccessAt: previous.lastSuccessAt });
    });

    it("状态可读写；超过48小时警告；重启遗留 running 标记为中断", async () => {
        const old = new Date(Date.now() - 49 * 60 * 60 * 1000).toISOString();
        await atomicJson(path.join(backups, "status.json"), { startedAt: old, finishedAt: null, lastSuccessAt: old, result: "running", errorCode: null, manifest: null });
        expect((await readStatus(backups)).lastCompleteAt).toBeNull();
        expect(await backupOverview()).toMatchObject({ stale: true, status: { result: "failed", errorCode: "BACKUP_INTERRUPTED" } });
    });
});
