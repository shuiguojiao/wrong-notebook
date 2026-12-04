import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
    user: { findUnique: vi.fn() }, subject: { findFirst: vi.fn() },
    errorItem: { findMany: vi.fn(), updateMany: vi.fn() },
    classify: vi.fn(), quota: vi.fn(), rejection: vi.fn(),
    session: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { user: mocks.user, subject: mocks.subject, errorItem: mocks.errorItem } }));
vi.mock("next-auth", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/ai", () => ({ getAIService: () => ({ classifyMistakeCauses: mocks.classify }) }));
vi.mock("@/lib/ai-quota", () => ({ consumeAiQuota: mocks.quota, quotaRejectionCode: mocks.rejection }));

import { GET, POST } from "@/app/api/notebooks/[id]/backfill-causes/route";
import { getCauseBackfillJob } from "@/lib/question/backfill-mistake-causes";
import { listBackgroundTasks, resetBackgroundTasksForTest } from "@/lib/background-tasks";

let sequence = 0;
let book: string;
const ctx = () => ({ params: Promise.resolve({ id: book }) });
const request = () => new Request("http://localhost", { method: "POST" });
const item = (id: string) => ({ id, questionText: "1+1", wrongAnswerText: "3", answerText: "2", mistakeAnalysis: "符号抄错", mistakeStatus: "wrong_attempt" });
const finished = () => vi.waitFor(() => expect(getCauseBackfillJob("u", book)?.running).toBe(false));

beforeEach(() => {
    vi.resetAllMocks();
    resetBackgroundTasksForTest();
    book = `book-${++sequence}`;
    mocks.session.mockResolvedValue({ user: { email: "u@example.com" } });
    mocks.user.findUnique.mockResolvedValue({ id: "u" });
    mocks.subject.findFirst.mockResolvedValue({ id: book, userId: "u", name: "数学", stage: "junior", subjectKey: "math" });
    mocks.errorItem.findMany.mockResolvedValue([item("a"), item("b")]);
    mocks.errorItem.updateMany.mockResolvedValue({ count: 1 });
    mocks.quota.mockResolvedValue(null);
    mocks.classify.mockResolvedValue([{ id: "b", mistakeCause: null }, { id: "a", mistakeCause: "calculation" }]);
});

describe("旧错题批量补错因接口", () => {
    it("仅选本人的空错因；只写分类并清空 reviewSyncedAt，不改错因分析", async () => {
        expect((await POST(request(), ctx())).status).toBe(202);
        await finished();
        expect(mocks.errorItem.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: "u", subjectId: book, OR: [{ mistakeCause: null }, { mistakeCause: "" }] } }));
        expect(mocks.errorItem.findMany).toHaveBeenCalledWith(expect.objectContaining({ select: expect.objectContaining({ answerText: true }) }));
        expect(mocks.classify).toHaveBeenCalledWith([expect.objectContaining({ ...item("a"), subject: "数学" }), expect.objectContaining(item("b"))]);
        expect(mocks.errorItem.updateMany).toHaveBeenCalledExactlyOnceWith({
            where: { id: "a", userId: "u", subjectId: book, OR: [{ mistakeCause: null }, { mistakeCause: "" }] },
            data: { mistakeCause: "calculation", reviewSyncedAt: null },
        });
        expect(await (await GET(new Request("http://localhost"), ctx())).json()).toMatchObject({ updated: 1, unresolved: 1, done: 2, running: false });
    });
    it("写入时再次限制空值，运行中手工分类不被覆盖", async () => {
        mocks.errorItem.updateMany.mockResolvedValue({ count: 0 });
        await POST(request(), ctx());
        await finished();
        expect(getCauseBackfillJob("u", book)?.updated).toBe(0);
        expect(mocks.errorItem.updateMany.mock.calls[0][0].where.OR).toEqual([{ mistakeCause: null }, { mistakeCause: "" }]);
    });
    it("非法值与缺项留空，不写入，按 id 忽略多余结果", async () => {
        mocks.classify.mockResolvedValue([{ id: "a", mistakeCause: "unknown" }, { id: "other", mistakeCause: "method" }]);
        await POST(request(), ctx());
        await finished();
        expect(mocks.errorItem.updateMany).not.toHaveBeenCalled();
        expect(getCauseBackfillJob("u", book)).toMatchObject({ updated: 0, unresolved: 2 });
    });
    it("查询和发起均校验归属，跨用户返回 404 且不扣额度", async () => {
        mocks.subject.findFirst.mockResolvedValue(null);
        expect((await POST(request(), ctx())).status).toBe(404);
        expect((await GET(new Request("http://localhost"), ctx())).status).toBe(404);
        expect(mocks.subject.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: book, userId: "u" } }));
        expect(mocks.quota).not.toHaveBeenCalled();
        expect(mocks.classify).not.toHaveBeenCalled();
    });
    it("未登录返回 401", async () => {
        mocks.session.mockResolvedValue(null);
        expect((await POST(request(), ctx())).status).toBe(401);
    });
    it.each([[429, "AI_DAILY_LIMIT_EXCEEDED"], [429, "AI_MONTHLY_TOKEN_LIMIT_EXCEEDED"], [403, "AI_CONSENT_REQUIRED"]])("额度或授权不足时原样返回 %s %s 并取消预占", async (status, code) => {
        mocks.quota.mockResolvedValue(NextResponse.json({ code }, { status }));
        const response = await POST(request(), ctx());
        expect(response.status).toBe(status);
        expect(await response.json()).toEqual({ code });
        expect(mocks.classify).not.toHaveBeenCalled();
        expect(listBackgroundTasks("u")).toEqual([]);
    });
    it("每批最多 20 题，每批单独检查额度，后批额度不足保留前批结果", async () => {
        mocks.errorItem.findMany.mockResolvedValue(Array.from({ length: 21 }, (_, i) => item(String(i))));
        mocks.classify.mockImplementation(async rows => rows.map((row: { id: string }) => ({ id: row.id, mistakeCause: "reading" })));
        mocks.quota.mockResolvedValueOnce(null).mockResolvedValueOnce(NextResponse.json({ code: "AI_DAILY_LIMIT_EXCEEDED" }, { status: 429 }));
        mocks.rejection.mockResolvedValue("AI_DAILY_LIMIT_EXCEEDED");
        await POST(request(), ctx());
        await finished();
        expect(mocks.classify.mock.calls[0][0]).toHaveLength(20);
        expect(mocks.classify).toHaveBeenCalledOnce();
        expect(mocks.quota).toHaveBeenCalledTimes(2);
        expect(getCauseBackfillJob("u", book)).toMatchObject({ updated: 20, unresolved: 1, error: "AI_DAILY_LIMIT_EXCEEDED" });
        expect(listBackgroundTasks("u")[0]).toMatchObject({ kind: "mistake_cause", status: "failed", error: "AI_DAILY_LIMIT_EXCEEDED" });
    });
    it("21 题分两批串行执行，全部结果按 id 写回", async () => {
        mocks.errorItem.findMany.mockResolvedValue(Array.from({ length: 21 }, (_, i) => item(String(i))));
        mocks.classify.mockImplementation(async rows => rows.map((row: { id: string }) => ({ id: row.id, mistakeCause: "concept" })));
        await POST(request(), ctx());
        await finished();
        expect(mocks.classify.mock.calls.map(call => call[0].length)).toEqual([20, 1]);
        expect(mocks.quota).toHaveBeenCalledTimes(2);
        expect(mocks.quota).toHaveBeenNthCalledWith(2, { id: "u", role: undefined }, "mistake_cause");
        expect(getCauseBackfillJob("u", book)).toMatchObject({ updated: 21, unresolved: 0, done: 21 });
    });
    it("AI 运行中重复请求返回 409，不重复扣额度", async () => {
        let resolve!: (value: { id: string; mistakeCause: string }[]) => void;
        mocks.classify.mockImplementation(() => new Promise(done => { resolve = done; }));
        await POST(request(), ctx());
        expect((await POST(request(), ctx())).status).toBe(409);
        expect(mocks.quota).toHaveBeenCalledOnce();
        resolve([]);
        await finished();
    });
    it("AI 抛错记录标准错误码并结束任务", async () => {
        mocks.classify.mockRejectedValue(new Error("AI_TIMEOUT_ERROR"));
        await POST(request(), ctx());
        await finished();
        expect(getCauseBackfillJob("u", book)).toMatchObject({ error: "AI_TIMEOUT_ERROR", unresolved: 2 });
    });
    it("无空错因时立即结束，不消耗额度", async () => {
        mocks.errorItem.findMany.mockResolvedValue([]);
        expect((await POST(request(), ctx())).status).toBe(202);
        await finished();
        expect(mocks.quota).not.toHaveBeenCalled();
        expect(mocks.classify).not.toHaveBeenCalled();
    });
});
