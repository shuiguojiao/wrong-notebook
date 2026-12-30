import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CompanionClass } from '@/components/companion/lesson';
import { LanguageProvider, loadEnTranslations } from '@/contexts/LanguageContext';
import { getCompanionTemplate } from '@/lib/companion/catalog';

let root: Root;
let container: HTMLDivElement;
const complete = vi.fn<(choice: number) => Promise<void>>();
const exit = vi.fn();
const journal = vi.fn();

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    complete.mockReset().mockResolvedValue(undefined);
    exit.mockClear();
    journal.mockClear();
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    localStorage.removeItem('app-language');
    vi.unstubAllGlobals();
});

async function show(key = 'flags', language: 'zh' | 'en' = 'zh') {
    localStorage.setItem('app-language', language);
    if (language === 'en') await loadEnTranslations();
    const lesson = getCompanionTemplate(key, language)!;
    await act(async () => {
        root.render(<LanguageProvider><CompanionClass lesson={lesson} onComplete={complete} onJournal={journal} onExit={exit} /></LanguageProvider>);
    });
    return lesson;
}

function findButton(text: string) {
    const button = [...container.querySelectorAll('button')].find(node =>
        node.textContent?.includes(text) || node.getAttribute('aria-label') === text);
    if (!button) throw new Error('找不到按钮 ' + text);
    return button;
}

async function choose(text: string) {
    await act(async () => findButton(text).click());
}

describe('橘子的小老师课堂', () => {
    it('插旗和提示不计完成，重选并成功保存后才展示订正和手账入口', async () => {
        const lesson = await show();
        expect(findButton('讲给橘子听').disabled).toBe(true);
        await choose('在 0 米处插旗');
        expect(findButton('拔掉 0 米处的旗').getAttribute('aria-pressed')).toBe('true');
        await choose(lesson.options[1]);
        await choose('讲给橘子听');
        expect(container.textContent).toContain(lesson.hint);
        expect(findButton('讲给橘子听').disabled).toBe(true);
        expect(complete).not.toHaveBeenCalled();
        expect(findButton('拔掉 0 米处的旗').getAttribute('aria-pressed')).toBe('true');
        await choose(lesson.options[0]);
        const send = findButton('讲给橘子听');
        await act(async () => { send.click(); send.click(); });
        expect(complete).toHaveBeenCalledExactlyOnceWith(0);
        expect(container.textContent).toContain(lesson.correction[1]);
        expect(container.textContent).not.toContain(lesson.draft[0]);
        await choose('贴进伙伴手账');
        expect(journal).toHaveBeenCalledTimes(1);
        await choose('下课，回今天');
        expect(exit).toHaveBeenCalledTimes(1);
    });

    it('在英文题目上正确答案也可以是第二项，保存失败允许重试', async () => {
        const lesson = await show('distance', 'en');
        complete.mockRejectedValueOnce(new TypeError('offline'));
        await choose(lesson.options[1]);
        await choose('Tell Orange');
        expect(container.querySelector('[role="alert"]')).not.toBeNull();
        expect(container.textContent).not.toContain(lesson.reaction);
        await choose('Try again');
        expect(complete).toHaveBeenCalledTimes(2);
        expect(complete).toHaveBeenLastCalledWith(1);
        expect(container.textContent).toContain(lesson.reaction);
    });

    it('跨天或其他设备已完成时，引导返回今天，不显示虚假的成功', async () => {
        const lesson = await show();
        complete.mockRejectedValueOnce({ status: 409 });
        await choose(lesson.options[0]);
        await choose('讲给橘子听');
        expect(container.textContent).toContain('今天的任务已更新');
        expect(container.textContent).not.toContain(lesson.reaction);
        await choose('回今天');
        expect(exit).toHaveBeenCalledTimes(1);
    });

    it('草稿画笔覆盖路标并支持撤销，换课重置交互', async () => {
        const lesson = await show();
        await choose('画笔');
        expect(findButton('在 0 米处插旗').disabled).toBe(true);
        const layer = container.querySelector<SVGSVGElement>('svg[data-drawing="true"]')!;
        Object.defineProperty(layer, 'setPointerCapture', { value: vi.fn() });
        vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 300));
        await act(async () => {
            for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
                const event = new Event(type, { bubbles: true });
                Object.assign(event, { pointerId: 17, isPrimary: true, pointerType: 'pen', button: 0, clientX: 25, clientY: 60 });
                layer.dispatchEvent(event);
            }
        });
        expect(layer.querySelectorAll('path[d]')).toHaveLength(1);
        await choose('撤销笔迹');
        expect(layer.querySelectorAll('path[d]')).toHaveLength(0);
        await choose(lesson.options[1]);
        await show('distance');
        expect(findButton('讲给橘子听').disabled).toBe(true);
        expect(container.querySelector('svg[data-drawing="true"]')).toBeNull();
        expect(complete).not.toHaveBeenCalled();
    });
});
