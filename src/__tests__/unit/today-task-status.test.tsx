import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TodayTaskStatus } from '@/components/student/today-task-status';
import { LanguageProvider, loadEnTranslations } from '@/contexts/LanguageContext';
import type { PendingExam } from '@/lib/hooks/use-pending-exams';
import type { BackgroundTask } from '@/lib/background-tasks';
import type { ImportTaskListResponse, ImportTaskSummary } from '@/lib/import/import-task-types';

const mocks = vi.hoisted(() => ({ data: null as ImportTaskListResponse | null, tasks: [] as BackgroundTask[], error: false, toast: vi.fn(), subscribe: vi.fn(), checks: 0, exams: [] as PendingExam[], examError: false, push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('@/lib/hooks/use-pending-exams', () => ({ usePendingExams: () => ({ attempts: mocks.exams, error: mocks.examError }) }));
vi.mock('@/lib/hooks/use-pending-checks', () => ({ usePendingChecks: () => ({ total: mocks.checks }) }));
vi.mock('@/lib/hooks/use-import-tasks', () => ({ useImportTaskList: () => ({ data: mocks.data, error: mocks.error }) }));
vi.mock('@/lib/background-task-store', () => ({ backgroundTaskStore: { getSnapshot: () => mocks.tasks, subscribe: mocks.subscribe } }));
vi.mock('@/lib/feedback', () => ({ toast: { info: mocks.toast } }));
vi.mock('@/components/tasks/task-panel', () => ({ TaskPanel: ({ open }: { open: boolean }) => open ? <div role="dialog">任务面板</div> : null }));
const task = (id: string, status: ImportTaskSummary['status'], unread = false): ImportTaskSummary => ({
    id, status, unread, mode: 'review', subjectId: null, targetSubjectId: null, excerpt: null, batchId: null, batchItemKey: null,
    error: null, errorItemId: null, errorItemShortId: null, notebookName: null, duplicate: false, hasResult: false,
    attempts: 1, timings: {}, createdAt: '2026-11-10T00:00:00Z', finishedAt: null,
});
let root: Root;
let container: HTMLDivElement;
async function render() { await act(async () => root.render(<LanguageProvider><TodayTaskStatus /></LanguageProvider>)); }
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); localStorage.setItem('app-language', 'zh');
    mocks.exams = []; mocks.examError = false;
    mocks.checks = 0; mocks.data = null; mocks.tasks = []; mocks.error = false; vi.clearAllMocks(); mocks.subscribe.mockReturnValue(() => undefined);
    container = document.createElement('div'); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); vi.unstubAllGlobals(); });
describe('今天任务状态卡', () => {
    it('在线作答显示批改中和待确认，链接到对应作答', async () => {
        mocks.exams = [{ id: 'a', paperId: 'p', status: 'grading', paper: { title: '周末小测' } }];
        await render();
        expect(container.textContent).toContain('《周末小测》正在批改');
        expect(container.querySelector('a')?.getAttribute('href')).toBe('/exams/p/attempts/a');
        mocks.exams[0].status = 'reviewing'; await render();
        expect(container.textContent).toContain('《周末小测》批改好了，去看看');
        mocks.exams = []; mocks.examError = true; await render();
        expect(container.textContent).toContain('试卷状态没加载出来');
    });
    it('无任务隐藏，有错误仍可前往识别任务', async () => {
        await render(); expect(container.textContent).toBe('');
        mocks.error = true; await render();
        expect(container.querySelector('a')?.getAttribute('href')).toBe('/import-tasks');
        expect(container.textContent).toContain('任务状态加载失败');
        expect(container.querySelector('[role="status"] .text-muted-foreground')?.textContent).toContain('任务状态加载失败');
    });
    it('识别优先显示单行进度，任务完成只提示一次且不修改未读', async () => {
        mocks.data = { tasks: [task('a', 'analyzing'), task('b', 'failed'), task('c', 'review', true)], activeCount: 1, unreadCount: 1 };
        await render();
        expect(container.textContent).toContain('识别中 1 道');
        expect(container.textContent).not.toContain('有题导入失败');
        expect(container.textContent).not.toContain('刚导入的题有结果了');
        expect(container.textContent).not.toContain('去看看');
        const entry = container.querySelector('[data-testid="import-tasks-entry"]')!;
        expect(entry.className).toContain('min-h-11');
        expect(entry.className).toContain('items-center');
        expect(entry.className).not.toContain('flex-col');
        expect(entry.querySelector('svg.animate-spin[aria-hidden="true"]')).not.toBeNull();
        expect(entry.querySelector('[role="status"]')?.className).toContain('truncate');
        expect(container.querySelector('a')?.getAttribute('href')).toBe('/import-tasks');
        mocks.data = { ...mocks.data, tasks: [task('a', 'saved', true)], activeCount: 0, unreadCount: 1 };
        await render(); await render();
        expect(mocks.toast).toHaveBeenCalledTimes(1); expect(mocks.data.unreadCount).toBe(1);
        expect(container.querySelector('[data-testid="import-tasks-unread"]')?.textContent).toBe(' · 1 个新结果');
        expect(entry.querySelector('svg.lucide-circle-check')).not.toBeNull();
        expect(entry.textContent).toContain('刚导入的题有结果了 · 1 个新结果');
        expect(entry.textContent).toContain('去看看');
    });
    it.each(['zh', 'en'])('%s 失败与结果合在单行，失败图标优先且未读数保留', async language => {
        localStorage.setItem('app-language', language);
        await loadEnTranslations();
        mocks.data = { tasks: [task('failed', 'failed'), task('ready', 'review', true)], activeCount: 0, unreadCount: 2 };
        await render();
        const entry = container.querySelector('[data-testid="import-tasks-entry"]')!;
        expect(entry.querySelector('[role="status"]')?.textContent).toBe(language === 'zh'
            ? '刚导入的题有结果了 · 2 个新结果 · 有题导入失败'
            : 'New imports are ready · 2 new · Some imports failed');
        expect(entry.querySelector('svg.lucide-circle-alert')).not.toBeNull();
        expect(entry.querySelector('[data-testid="import-tasks-unread"]')).not.toBeNull();
        expect(entry.textContent).toContain(language === 'zh' ? '去看看' : 'Review');
        mocks.data = { tasks: [task('failed', 'failed')], activeCount: 0, unreadCount: 0 };
        await render();
        expect(entry.querySelector('[role="status"]')?.textContent).toBe(language === 'zh' ? '有题导入失败' : 'Some imports failed');
        expect(entry.querySelector('[data-testid="import-tasks-unread"]')).toBeNull();
    });
    it('识别与核对共用紧凑状态区，只有核对也显示', async () => {
        mocks.checks = 2;
        await render();
        expect(container.querySelectorAll('[data-testid="today-task-status"]')).toHaveLength(1);
        expect(container.querySelector('[data-paper]')).toBeNull();
        expect(container.textContent).toContain('2 道题需要看一眼 · 去看看');
        await act(async () => container.querySelector('button')!.click());
        expect(mocks.push).toHaveBeenCalledWith('/checks');
        mocks.data = { tasks: [task('a', 'analyzing')], activeCount: 1, unreadCount: 0 };
        await render();
        expect(container.querySelectorAll('[data-testid="today-task-status"]')).toHaveLength(1);
        expect(container.querySelector('[data-paper]')).toBeNull();
        expect(container.textContent).toContain('识别中 1 道');
    });
    it('批次按题数汇总，分题中不伪造题数', async () => {
        mocks.data = { tasks: [], activeCount: 1, unreadCount: 0, batches: [{ id: 'batch', phase: 'processing', status: 'started', source: 'image', splitter: 'ai', mode: 'review', itemCount: 6, selectedCount: 6,
            counts: { total: 6, active: 4, review: 1, saved: 0, failed: 1, duplicate: 0 }, excerpt: null, error: null, unread: false, attempts: 1, createdAt: '', startedAt: null }] };
        await render(); expect(container.textContent).toContain('识别中 4 道');
        mocks.data = { ...mocks.data, tasks: [task('failed', 'failed'), task('ready', 'review', true)], batches: [{ ...mocks.data.batches![0], phase: 'splitting', counts: { total: 0, active: 0, review: 0, saved: 0, failed: 0, duplicate: 0 } }] };
        await render(); expect(container.textContent).toContain('正在分题'); expect(container.textContent).not.toContain('识别中 1 道');
        expect(container.textContent).not.toContain('有题导入失败');
        expect(container.textContent).not.toContain('刚导入的题有结果了');
        expect(container.querySelector('svg.animate-spin')).not.toBeNull();
    });
    it('复用共享 store，非识别任务结果可打开面板', async () => {
        mocks.tasks = [{ id: 'background', status: 'succeeded' } as BackgroundTask];
        await render();
        expect(mocks.subscribe).toHaveBeenCalledTimes(1);
        await act(async () => container.querySelector('button')!.click());
        expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    });
});
