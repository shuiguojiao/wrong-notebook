import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SubmitPanel } from '@/components/exam-attempt/submit-panel';
import { LanguageProvider } from '@/contexts/LanguageContext';

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

it.each([[false, '再检查一下'], [true, '交卷']])('最后一题已答为 %s 时，主按钮是%s', async (answered, primary) => {
    const items = [{ id: 'a', number: 1, answered: true, flagged: false }, { id: 'b', number: 2, answered, flagged: false }];
    await act(async () => root.render(<LanguageProvider><SubmitPanel open busy={false} items={items} onOpenChange={vi.fn()} onSelect={vi.fn()} onSubmit={vi.fn()} /></LanguageProvider>));
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].filter(button => ['再检查一下', '交卷'].includes(button.textContent ?? ''));
    expect(buttons.filter(button => button.className.includes('bg-primary')).map(button => button.textContent)).toEqual([primary]);
});
