import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnalysisTabs } from '@/components/error-detail/analysis-tabs';
import { ExplainDialog } from '@/components/error-detail/explain-dialog';
import { LanguageProvider, loadEnTranslations } from '@/contexts/LanguageContext';
import type { ErrorItemDetail } from '@/components/error-detail/types';

const mocks = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn(), refresh: vi.fn(), running: new Set<string>() }));
vi.mock('@/lib/api-client', async importOriginal => ({
    ...await importOriginal<typeof import('@/lib/api-client')>(),
    apiClient: { post: mocks.post, get: mocks.get },
}));
vi.mock('@/lib/hooks/use-running-task', () => ({ useRunningTask: (target: string) => ({ running: mocks.running.has(target) ? { id: target } : null, refresh: mocks.refresh }) }));
vi.mock('@/lib/cloud-speech', () => ({ getSpeechMode: () => Promise.resolve('browser'), regenerateSpeech: vi.fn() }));
vi.mock('@/components/markdown-renderer', () => ({ MarkdownRenderer: ({ content }: { content: string }) => <p>{content}</p> }));
vi.mock('@/components/svg-animation-player', () => ({ SvgAnimationPlayer: ({ svg }: { svg: string }) => <div data-testid="animation-player">{svg}</div> }));
vi.mock('@/components/geogebra-demo', () => ({ GeogebraDemo: ({ commands }: { commands: string }) => <div data-testid="interactive-demo">{commands}</div> }));

const item: ErrorItemDetail = { id: 'e1', questionText: '题目', answerText: '答案', analysis: '详细解析', knowledgePoints: '[]', tags: [], masteryLevel: 0, originalImageUrl: '', userNotes: null };
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
    vi.clearAllMocks();
    mocks.running.clear();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});
afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
});

async function render(svgEnabled = true, geogebraEnabled = true, detail = item, onUpdate = vi.fn()) {
    await act(async () => {
        await loadEnTranslations();
        root.render(<LanguageProvider><AnalysisTabs item={detail} explainAction={
            <ExplainDialog item={detail} svgEnabled={svgEnabled} geogebraEnabled={geogebraEnabled} onUpdate={onUpdate} />
        } /></LanguageProvider>);
    });
}
function dialog() { return document.querySelector<HTMLElement>('[role="dialog"]')!; }
async function open() { await act(async () => container.querySelector<HTMLButtonElement>('[data-testid="explain-button"]')!.click()); }
async function click(text: string) {
    const button = [...dialog().querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === text);
    expect(button).toBeDefined();
    await act(async () => button!.click());
}
function selectedTab() { return dialog().querySelector('[role="tab"][aria-selected="true"]'); }

describe('解析区看讲解', () => {
    it.each([[true, true], [true, false], [false, true], [false, false]])('动画 %s、动态演示 %s 时按能力显示触控入口', async (svgEnabled, geogebraEnabled) => {
        await render(svgEnabled, geogebraEnabled);
        const button = container.querySelector<HTMLButtonElement>('[data-testid="explain-button"]');
        expect(!!button).toBe(svgEnabled || geogebraEnabled);
        if (button) {
            expect(button.textContent).toBe('看讲解');
            expect(button.className).toContain('min-h-11');
            expect(button.className).toContain('min-w-11');
            expect(button.parentElement?.querySelector('[role="tablist"]')).not.toBeNull();
            await open();
            expect(dialog()).not.toBeNull();
            expect(dialog().querySelectorAll('[role="tab"]')).toHaveLength(svgEnabled && geogebraEnabled ? 2 : 0);
            if (!svgEnabled || !geogebraEnabled) expect(dialog().textContent).toContain(svgEnabled ? '生成动画讲解' : '生成演示');
        }
        expect(mocks.post).not.toHaveBeenCalled();
    });

    it.each([undefined, '<svg><metadata id="narration">[{"begin":0,"text":"讲解"}]</metadata></svg>'])('对话框隐藏重复动画标题，保留工具栏操作：%s', async svgAnimation => {
        await render(true, true, { ...item, svgAnimation });
        await open();
        expect([...dialog().querySelectorAll('span')].some(node => node.textContent === 'SVG 动画讲解')).toBe(false);
        expect(selectedTab()?.textContent).toBe('动画讲解');
        const buttons = [...dialog().querySelectorAll('button')].map(button => button.textContent);
        expect(buttons).toEqual(expect.arrayContaining(svgAnimation ? ['重写讲解稿', '重新生成', '删除'] : ['生成动画讲解']));
    });

    it.each([
        [{}, '动画讲解'],
        [{ geogebraCommands: '["A=(0,0)"]' }, '动态演示'],
        [{ svgAnimation: '<svg/>', geogebraCommands: '["A=(0,0)"]' }, '动画讲解'],
        [{ svgAnimationEn: '<svg/>', geogebraCommands: '["A=(0,0)"]' }, '动画讲解'],
    ] as const)('按已有讲解选择默认标签 %j', async (content, label) => {
        await render(true, true, { ...item, ...content });
        await open();
        expect(selectedTab()?.textContent).toBe(label);
        const tab = selectedTab()!;
        const panel = document.getElementById(tab.getAttribute('aria-controls')!);
        expect(panel?.hidden).toBe(false);
        expect(panel?.getAttribute('aria-labelledby')).toBe(tab.id);
        expect(mocks.post).not.toHaveBeenCalled();
    });

    it('单开时直接展示启用工具，即使另一种工具已有内容', async () => {
        await render(true, false, { ...item, geogebraCommands: '["A=(0,0)"]' });
        await open();
        expect(dialog().textContent).toContain('生成动画讲解');
        expect(dialog().querySelector('[data-testid="interactive-demo"]')).toBeNull();
        expect(dialog().querySelector('[role="tablist"]')).toBeNull();
    });

    it('切换保留错误提示，重新打开时重新选择默认标签，焦点回到入口', async () => {
        mocks.post.mockRejectedValue(new Error('生成失败'));
        await render();
        await open();
        await click('生成动画讲解');
        expect(dialog().textContent).toContain('生成动画讲解失败');
        await click('动态演示');
        expect(selectedTab()?.textContent).toBe('动态演示');
        await click('动画讲解');
        expect(dialog().querySelector('[role="tabpanel"]:not([hidden])')?.textContent).toContain('生成动画讲解失败');
        await click('动态演示');
        await click('Close');
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
        expect(document.activeElement).toBe(container.querySelector('[data-testid="explain-button"]'));
        await open();
        expect(selectedTab()?.textContent).toBe('动画讲解');
        expect(dialog().textContent).not.toContain('生成动画讲解失败');
    });

    it.each(['zh', 'en'])('%s 界面沿用动画生成面板并更新对应语言字段', async language => {
        localStorage.setItem('app-language', language);
        const onUpdate = vi.fn();
        mocks.post.mockResolvedValue({ svgAnimation: '<svg>新动画</svg>' });
        await render(true, false, item, onUpdate);
        expect(container.querySelector('[data-testid="explain-button"]')?.textContent).toBe(language === 'en' ? 'Explain' : '看讲解');
        await open();
        await click(language === 'en' ? 'Generate animation' : '生成动画讲解');
        expect(mocks.post).toHaveBeenCalledWith('/api/error-items/e1/svg-animation', { language }, expect.objectContaining({ recoverable: true }));
        expect(onUpdate).toHaveBeenCalledWith({ [language === 'en' ? 'svgAnimationEn' : 'svgAnimation']: '<svg>新动画</svg>' });
    });

    it('英文动态演示标签使用统一名称', async () => {
        localStorage.setItem('app-language', 'en');
        await render(true, true, { ...item, geogebraCommands: '["A=(0,0)"]' });
        await open();
        expect(selectedTab()?.textContent).toBe('Interactive demo');
    });

    it('切到动态演示时卸载动画播放器，避免隐藏后继续播放或朗读', async () => {
        await render(true, true, { ...item, svgAnimation: '<svg/>' });
        await open();
        expect(dialog().querySelector('[data-testid="animation-player"]')).not.toBeNull();
        await click('动态演示');
        expect(dialog().querySelector('[data-testid="animation-player"]')).toBeNull();
        await click('动画讲解');
        expect(dialog().querySelector('[data-testid="animation-player"]')).not.toBeNull();
    });

    it('动态演示生成失败保留错误提示，再次生成写回命令', async () => {
        const onUpdate = vi.fn();
        mocks.post.mockRejectedValueOnce(new Error('生成失败')).mockResolvedValueOnce({ suitable: true, commands: ['A=(0,0)'] });
        await render(false, true, item, onUpdate);
        await open();
        await click('生成演示');
        expect(dialog().textContent).toContain('分析失败，请稍后重试');
        await click('生成演示');
        expect(mocks.post).toHaveBeenLastCalledWith('/api/error-items/e1/geogebra', {}, { recoverable: true });
        expect(onUpdate).toHaveBeenCalledWith({ geogebraCommands: '["A=(0,0)"]' });
    });

    it.each(['svg-animation:zh', 'geogebra'])('打开时恢复 %s 任务，结束后读取生成结果', async target => {
        const onUpdate = vi.fn();
        const svg = target.startsWith('svg');
        const update = svg ? { svgAnimation: '<svg/>' } : { geogebraCommands: '["A=(0,0)"]' };
        mocks.running.add(`error-item:e1:${target}`);
        mocks.get.mockResolvedValue(update);
        await render(svg, !svg, item, onUpdate);
        await open();
        expect([...dialog().querySelectorAll('button')].find(button => button.textContent === (svg ? '生成动画中，约需几分钟…' : 'AI 分析中...'))?.disabled).toBe(true);
        mocks.running.clear();
        await render(svg, !svg, item, onUpdate);
        expect(mocks.get).toHaveBeenCalledWith('/api/error-items/e1');
        expect(onUpdate).toHaveBeenCalledWith(update);
    });
});
