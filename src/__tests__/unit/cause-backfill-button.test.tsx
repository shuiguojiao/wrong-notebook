import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CauseBackfillButton } from "@/components/cause-backfill-button";
import { MistakeCauseDistribution } from "@/components/stats/mistake-cause-distribution";
import { NotebookListHeader } from "@/components/error-list/notebook-list-header";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { confirmDialog } from "@/lib/feedback";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api-client", () => ({ ApiError: class extends Error {}, apiClient: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/feedback", () => ({ confirmDialog: vi.fn(), toast: { info: vi.fn() } }));
vi.mock("@/lib/hooks/use-running-task", () => ({ useRunningTask: () => ({ running: null, refresh: vi.fn() }) }));

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const job = (running: boolean, updated = 0, unresolved = 0) => ({ total: 4, done: running ? 1 : 4, updated, unresolved, running, finishedAt: running ? null : "2026-12-04" });
const button = () => [...container.querySelectorAll("button")].find(element => element.textContent?.includes("让 AI 补全错因"))!;
beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
    vi.mocked(confirmDialog).mockResolvedValue(true);
    vi.mocked(apiClient.get).mockResolvedValue(null);
});
afterEach(async () => {
    await act(async () => root.unmount());
    container.remove(); vi.useRealTimers(); vi.unstubAllGlobals();
});

describe("批量补错因入口", () => {
    it("统计卡仅在有未分类题时展示入口，保留原筛选链接", async () => {
        await act(async () => root.render(<LanguageProvider><MistakeCauseDistribution stats={[{ cause: "unclassified", count: 2 }]} subjectId="b" range="30d" /></LanguageProvider>));
        expect(button()).toBeDefined();
        expect(container.querySelector("a")?.getAttribute("href")).toContain("cause=unclassified&mastery=unmastered&timeRange=30d");
        await act(async () => root.render(<LanguageProvider><MistakeCauseDistribution stats={[{ cause: "concept", count: 2 }]} subjectId="b" range="30d" /></LanguageProvider>));
        expect(button()).toBeUndefined();
    });
    it("取消确认不调用；确认后按错题本依次执行、轮询、汇总并刷新", async () => {
        const onFinished = vi.fn();
        const calls: string[] = [];
        vi.mocked(apiClient.get).mockImplementation(async url => url === "/api/notebooks" ? [{ id: "a" }, { id: "b" }] : job(false, 3, 1));
        vi.mocked(apiClient.post).mockImplementation(async url => { calls.push(url); return job(url.includes("/a/"), url.includes("/a/") ? 0 : 2, url.includes("/a/") ? 0 : 2); });
        await act(async () => root.render(<LanguageProvider><CauseBackfillButton onFinished={onFinished} /></LanguageProvider>));
        vi.mocked(confirmDialog).mockResolvedValueOnce(false);
        await act(async () => button().click());
        expect(apiClient.post).not.toHaveBeenCalled();
        await act(async () => button().click());
        expect(confirmDialog).toHaveBeenLastCalledWith(expect.stringContaining("消耗 AI 额度"));
        expect(button().disabled).toBe(true);
        expect(calls).toEqual(["/api/notebooks/a/backfill-causes"]);
        expect(container.textContent).toContain("错题本 1/2：已处理 1/4 题");
        await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
        expect(calls).toEqual(["/api/notebooks/a/backfill-causes", "/api/notebooks/b/backfill-causes"]);
        expect(container.textContent).toContain("补上 5 题，3 题仍无法判断");
        expect(onFinished).toHaveBeenCalledOnce();
        expect(button().disabled).toBe(false);
    });
    it("后台额度用完后保留已完成数，停止后续错题本并刷新分布", async () => {
        const onFinished = vi.fn();
        vi.mocked(apiClient.get).mockResolvedValue([{ id: "a" }, { id: "b" }]);
        vi.mocked(apiClient.post).mockResolvedValue({ ...job(false, 2, 2), error: "AI_DAILY_LIMIT_EXCEEDED" });
        await act(async () => root.render(<LanguageProvider><CauseBackfillButton onFinished={onFinished} /></LanguageProvider>));
        await act(async () => button().click());
        expect(apiClient.post).toHaveBeenCalledOnce();
        expect(container.textContent).toContain("补上 2 题，2 题仍无法判断");
        expect(onFinished).toHaveBeenCalledOnce();
    });
    it("错题本菜单中可启动同一功能，关闭菜单后继续展示结果", async () => {
        vi.mocked(apiClient.post).mockResolvedValue(job(false, 3, 1));
        const onFinished = vi.fn();
        await act(async () => root.render(<LanguageProvider><NotebookListHeader
            notebook={{ id: "book", name: "数学", userId: "u", createdAt: "", updatedAt: "" }}
            controls={{ exportPrint: vi.fn(), toggleSelect: vi.fn(), selecting: false, total: 4, pending: 4, dueToday: null }}
            onRename={vi.fn()} onDelete={vi.fn()} onRetagFinished={onFinished}
        /></LanguageProvider>));
        await act(async () => container.querySelector('[aria-label="更多"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
        const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(element => element.textContent?.includes("让 AI 补全错因"))!;
        await act(async () => item.click());
        expect(apiClient.post).toHaveBeenCalledWith("/api/notebooks/book/backfill-causes", {}, expect.objectContaining({ signal: expect.any(AbortSignal) }));
        expect(container.textContent).toContain("补上 3 题，1 题仍无法判断");
        expect(onFinished).toHaveBeenCalledOnce();
    });
    it("切换错题本筛选时清除旧进度，新的入口仍可用", async () => {
        vi.mocked(apiClient.post).mockResolvedValue(job(true));
        await act(async () => root.render(<LanguageProvider><CauseBackfillButton notebookId="a" /></LanguageProvider>));
        await act(async () => button().click());
        expect(button().disabled).toBe(true);
        await act(async () => root.render(<LanguageProvider><CauseBackfillButton notebookId="b" /></LanguageProvider>));
        expect(button().disabled).toBe(false);
        expect(container.querySelector('[role="status"]')).toBeNull();
    });
    it("离开页面停止排队，当前后台错题本继续运行", async () => {
        vi.mocked(apiClient.get).mockResolvedValue([{ id: "a" }, { id: "b" }]);
        vi.mocked(apiClient.post).mockResolvedValue(job(true));
        await act(async () => root.render(<LanguageProvider><CauseBackfillButton /></LanguageProvider>));
        await act(async () => button().click());
        await act(async () => root.render(null));
        await act(async () => { await vi.advanceTimersByTimeAsync(4000); });
        expect(apiClient.post).toHaveBeenCalledOnce();
    });
});
