// @vitest-environment node
import type { PrismaClient, User } from "@prisma/client";
import { PNG } from "pngjs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgentTestDatabase } from "@/__tests__/helpers/agent-database";

const state = vi.hoisted(() => ({ client: undefined as unknown as PrismaClient, email: "", limit: 0, consent: true, ai: vi.fn(), figure: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: new Proxy({}, { get(_target, key) {
    const value = Reflect.get(state.client, key);
    return typeof value === "function" ? value.bind(state.client) : value;
} }) }));
vi.mock("next-auth", () => ({ getServerSession: async () => state.email ? { user: { email: state.email } } : null }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/config", () => ({ getAppTimeZone: () => "Asia/Shanghai", getAppConfig: () => ({ aiDailyLimit: state.limit }) }));
vi.mock("@/lib/ai-consent-store", () => ({ hasAiDataConsent: async () => state.consent }));
vi.mock("@/lib/ai", () => ({ getAIService: () => ({ completeQuestionStem: state.ai, generateFigureSvg: state.figure }) }));
import { POST as generate } from "@/app/api/checks/[errorItemId]/complete-stem/route";
import { POST as redraw } from "@/app/api/error-items/[id]/figure/route";
import { POST as resolve } from "@/app/api/checks/[errorItemId]/resolve/route";
import { GET as pending } from "@/app/api/checks/pending/route";
import { checkSavedQuestion, parseCheckIssues } from "@/lib/question/check-store";
import { saveSourcePage } from "@/lib/source-page";
import { visibleCheckIssues } from "@/lib/question/pending-checks";
import { checkLegacyQuestion } from "@/lib/question/legacy-check";
import { checkContext, withCheckContext } from "@/lib/question/check-metadata";
import { CHECK_VERSION } from "@/lib/question/check-rules";
import { scheduleIntegrityCheck } from "@/lib/question/integrity-queue";

let database: ReturnType<typeof createAgentTestDatabase>;
let user: User;
const table = "共有数据如下：\n\n| 项目 | 数值 |\n| --- | --- |\n| A | 2 |\n\n（2）请结合表中数据求解。";
const suggestion = { questionText: table, changed: true, needsFigure: false, note: "补充共用数据表" };
const image = `data:image/png;base64,${PNG.sync.write(new PNG({ width: 10, height: 10 })).toString("base64")}`;
beforeAll(() => { database = createAgentTestDatabase(); state.client = database.client; });
afterAll(async () => database.dispose());
beforeEach(async () => {
    await state.client.user.deleteMany();
    user = await state.client.user.create({ data: { email: "stem@example.test", password: "test" } });
    state.email = user.email; state.limit = 0; state.consent = true; state.ai.mockResolvedValue(suggestion);
});
async function item(extra: Record<string, unknown> = {}) {
    const row = await state.client.errorItem.create({ data: { userId: user.id, originalImageUrl: image, questionText: "（2）请结合表中数据求解。", answerText: "答案不变", analysis: "解析不变", ...extra } });
    await checkSavedQuestion(row.id);
    return state.client.errorItem.findUniqueOrThrow({ where: { id: row.id } });
}
async function generateFor(row: { id: string; updatedAt: Date }, body: Record<string, unknown> = {}) {
    return generate(new Request("http://localhost/complete-stem", { method: "POST", body: JSON.stringify({ language: "zh", expectedUpdatedAt: row.updatedAt.toISOString(), ...body }) }), { params: Promise.resolve({ errorItemId: row.id }) });
}
async function accept(row: { id: string; updatedAt: Date }, extra: Record<string, unknown> = {}) {
    return resolve(new Request("http://localhost/resolve", { method: "POST", body: JSON.stringify({ action: "accept-stem", expectedUpdatedAt: row.updatedAt.toISOString(), issueIndex: 0, questionText: table, needsFigure: false, ...extra }) }), { params: Promise.resolve({ errorItemId: row.id }) });
}
async function stored(id: string) { return state.client.errorItem.findUniqueOrThrow({ where: { id } }); }

describe("补全题干建议与确认（隔离 SQLite）", () => {
    it("生成不落库，优先发送出处整页与区域坐标，按界面语言生成", async () => {
        const row = await item();
        const bytes = PNG.sync.write(new PNG({ width: 30, height: 40 }));
        const page = (await saveSourcePage(user.id, bytes, "image/png")).page;
        const region = { x: 0.1, y: 0.5, width: 0.8, height: 0.2 };
        await state.client.questionRegion.create({ data: { pageId: page.id, errorItemId: row.id, order: 0, ...region } });
        const response = await generateFor(row, { language: "en" });
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ ...suggestion, currentText: row.questionText, expectedUpdatedAt: row.updatedAt.toISOString() });
        expect(state.ai).toHaveBeenCalledWith(expect.objectContaining({ image: { base64: bytes.toString("base64"), mimeType: "image/png" }, regions: [region], questionText: row.questionText, language: "en" }));
        expect(await stored(row.id)).toEqual(row);
    });
    it("无出处回退原图，失败不写题，返回归类的 AI 错误", async () => {
        const row = await item(); state.ai.mockRejectedValueOnce(new Error("AI_TIMEOUT_ERROR"));
        const response = await generateFor(row);
        expect(response.status).toBe(500); expect(await response.json()).toMatchObject({ message: "AI_TIMEOUT_ERROR" });
        expect(state.ai).toHaveBeenCalledWith(expect.objectContaining({ image: { base64: image.split(",")[1], mimeType: "image/png" }, regions: undefined }));
        expect(await stored(row.id)).toEqual(row);
    });
    it("采用写入题干、重跑规则并移出队列，答案解析与复习计划不变", async () => {
        const row = await item();
        const schedule = await state.client.reviewSchedule.create({ data: { errorItemId: row.id, scheduledFor: new Date("2026-12-10") } });
        expect((await accept(row)).status).toBe(200);
        const saved = await stored(row.id);
        expect(saved).toMatchObject({ questionText: table, answerText: row.answerText, analysis: row.analysis, nextReviewAt: row.nextReviewAt, reviewSyncedAt: row.reviewSyncedAt });
        expect(saved.updatedAt.getTime()).toBeGreaterThan(row.updatedAt.getTime());
        expect(visibleCheckIssues(parseCheckIssues(saved.checkIssues))).toEqual([]);
        expect(await (await pending(new Request("http://localhost/pending"))).json()).toMatchObject({ total: 0 });
        expect(await state.client.reviewSchedule.findUnique({ where: { id: schedule.id } })).toEqual(schedule);
    });
    it("needsFigure 保留缺图问题，重检后仍在，配图补好才消失", async () => {
        const row = await item();
        expect((await accept(row, { questionText: "共用图如图所示。\n\n（2）求面积。", needsFigure: true })).status).toBe(200);
        await checkSavedQuestion(row.id);
        expect(visibleCheckIssues(parseCheckIssues((await stored(row.id)).checkIssues))).toEqual([expect.objectContaining({ code: "missing_figure", evidence: "stem_needs_figure" })]);
        await state.client.errorItem.update({ where: { id: row.id }, data: { figureSvg: '<svg xmlns="http://www.w3.org/2000/svg"/>' } });
        await checkSavedQuestion(row.id);
        expect(visibleCheckIssues(parseCheckIssues((await stored(row.id)).checkIssues))).toEqual([]);
    });
    it("存量题采用后仍缺图时继续展示，不重新申请展示额度", async () => {
        const row = await item();
        const at = new Date().toISOString();
        await state.client.errorItem.update({ where: { id: row.id }, data: { updatedAt: row.updatedAt,
            checkIssues: JSON.stringify(withCheckContext(parseCheckIssues(row.checkIssues), { origin: "legacy", observedAt: at, surfacedAt: at })),
        } });
        expect((await accept(row, { questionText: "如图所示。\n\n（2）求面积", needsFigure: true })).status).toBe(200);
        const saved = await stored(row.id);
        expect(checkContext(parseCheckIssues(saved.checkIssues))).toMatchObject({ origin: "legacy", surfacedAt: at });
        expect(visibleCheckIssues(parseCheckIssues(saved.checkIssues))).toEqual([expect.objectContaining({ code: "missing_figure" })]);
        expect(await (await pending(new Request("http://localhost/pending"))).json()).toMatchObject({ total: 1 });
    });
    it("采用后保留新导入题曾发现的缺图类型", async () => {
        const row = await item();
        expect((await accept(row, { questionText: "如图所示。\n\n（2）求面积", needsFigure: true })).status).toBe(200);
        expect(checkContext(parseCheckIssues((await stored(row.id)).checkIssues))?.importIssueCodes).toEqual(expect.arrayContaining(["missing_source_context", "missing_figure"]));
    });
    it("重绘共用图使用整页，图补好后移除缺图提示", async () => {
        const row = await item();
        const bytes = PNG.sync.write(new PNG({ width: 60, height: 80 }));
        const page = (await saveSourcePage(user.id, bytes, "image/png")).page;
        await state.client.questionRegion.create({ data: { pageId: page.id, errorItemId: row.id, order: 0, x: 0, y: 0.5, width: 1, height: 0.2 } });
        expect((await accept(row, { questionText: "如图，共用条件。\n\n（2）求面积。", needsFigure: true })).status).toBe(200);
        state.figure.mockResolvedValue({ hasFigure: true, figureSvg: '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0L1 1"/></svg>' });
        const response = await redraw(new Request("http://localhost/figure", { method: "POST" }), { params: Promise.resolve({ id: row.id }) });
        expect(response.status).toBe(200);
        expect(state.figure).toHaveBeenCalledWith(bytes.toString("base64"), "image/png", "如图，共用条件。\n\n（2）求面积。");
        expect(visibleCheckIssues(parseCheckIssues((await stored(row.id)).checkIssues))).toEqual([]);
    });
    it("生成、采用都拒绝他人题目和过期版本", async () => {
        const other = await state.client.user.create({ data: { email: "other-stem@example.test", password: "test" } });
        const row = await item({ userId: other.id });
        expect((await generateFor(row)).status).toBe(404); expect((await accept(row)).status).toBe(404);
        await state.client.errorItem.update({ where: { id: row.id }, data: { userId: user.id, updatedAt: new Date(row.updatedAt.getTime() + 1000) } });
        expect((await generateFor(row)).status).toBe(409); expect((await accept(row)).status).toBe(409);
        expect(state.ai).not.toHaveBeenCalled();
    });
    it("生成期间有修改，旧建议不能覆盖新题干", async () => {
        const row = await item(); await generateFor(row);
        await state.client.errorItem.update({ where: { id: row.id }, data: { questionText: "人工修改", updatedAt: new Date(row.updatedAt.getTime() + 1) } });
        expect((await accept(row)).status).toBe(409); expect((await stored(row.id)).questionText).toBe("人工修改");
    });
    it("额度不足或未授权不调用 AI，采用不扣 AI 额度", async () => {
        const row = await item(); state.limit = 1;
        await state.client.aiUsage.create({ data: { userId: user.id, kind: "reanswer" } });
        expect((await generateFor(row)).status).toBe(429);
        state.consent = false; expect((await generateFor(row)).status).toBe(403);
        expect(state.ai).not.toHaveBeenCalled();
        expect((await accept(row)).status).toBe(200);
        expect(await state.client.aiUsage.count()).toBe(1);
    });
    it("非法请求、无原图与未登录被拒绝", async () => {
        const row = await item({ originalImageUrl: "" });
        expect((await generateFor(row, { language: "invalid" })).status).toBe(400);
        expect((await generateFor(row)).status).toBe(400);
        expect((await accept(row, { questionText: " " })).status).toBe(400);
        state.email = ""; expect((await generateFor(row)).status).toBe(401);
        expect(state.ai).not.toHaveBeenCalled();
    });
    it("存量第二版题本地重检进入队列，保留修订和忽略记忆，不调用 AI", async () => {
        const row = await item();
        await state.client.errorItem.update({ where: { id: row.id }, data: { checkVersion: 2, checkIssues: "[]", checkStatus: "pass" } });
        const before = await stored(row.id);
        expect(await checkLegacyQuestion(row.id, user.id, true)).toBe(true);
        const saved = await stored(row.id);
        expect(saved.checkVersion).toBe(CHECK_VERSION); expect(saved.updatedAt).toEqual(before.updatedAt);
        expect(visibleCheckIssues(parseCheckIssues(saved.checkIssues))).toContainEqual(expect.objectContaining({ code: "missing_source_context" }));
        expect(await checkLegacyQuestion(row.id, user.id, true)).toBe(false);
        expect(state.ai).not.toHaveBeenCalled(); expect(scheduleIntegrityCheck).not.toHaveBeenCalled();
    });
});
