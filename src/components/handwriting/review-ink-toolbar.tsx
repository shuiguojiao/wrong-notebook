"use client";

import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Eraser, Maximize2, Pencil, SlidersHorizontal, Undo2 } from 'lucide-react';
import { InkPaperSettings } from '@/components/handwriting/ink-toolbar';
import type { InkToolbarProps } from '@/components/handwriting/ink-toolbar';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';

export function ReviewInkToolbar({ heading, ...tools }: InkToolbarProps & { heading: ReactNode }) {
    const { t } = useLanguage();
    const h = t.handwriting;
    const [settingsOpen, setSettingsOpen] = useState(false);
    const panelId = useId();
    return <>
        <div className="review-ink-strip">
            {!tools.expanded && heading}
            <div role="group" aria-label={h.tools} className="review-ink-buttons">
                <Button type="button" variant="ghost" size="icon" aria-label={h.pen} title={h.pen}
                    aria-pressed={!tools.eraser} disabled={tools.readOnly} onClick={() => tools.setEraser(false)}>
                    <Pencil /><span aria-hidden="true" className="review-ink-swatch" style={{ backgroundColor: tools.color }} />
                </Button>
                <Button type="button" variant="ghost" size="icon" aria-label={h.eraser} title={h.eraser}
                    aria-pressed={tools.eraser} disabled={tools.readOnly} onClick={() => tools.setEraser(true)}><Eraser /></Button>
                <Button type="button" variant="ghost" size="icon" aria-label={h.undo} title={h.undo}
                    disabled={tools.readOnly || !tools.canUndo} onClick={tools.undo}><Undo2 /></Button>
                <span className="mx-1 h-4 border-l" aria-hidden="true" />
                <Button type="button" variant="ghost" size="icon" aria-label={h.tools} title={h.tools}
                    aria-expanded={settingsOpen} aria-controls={panelId} onClick={() => setSettingsOpen(open => !open)}><SlidersHorizontal /></Button>
                {!tools.expanded && tools.onExpand && <Button type="button" variant="ghost" size="icon" aria-label={h.expand} title={h.expand}
                    onClick={tools.onExpand}><Maximize2 /></Button>}
            </div>
        </div>
        <fieldset id={panelId} hidden={!settingsOpen} disabled={tools.readOnly} className="review-ink-settings">
            <legend className="sr-only">{h.tools}</legend>
            <div className="grid grid-cols-3 gap-2"><InkPaperSettings {...tools} labelled /></div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <label className="mr-auto flex min-h-11 items-center gap-2">
                    <input type="checkbox" checked={tools.pencilOnly} onChange={event => tools.setPencilOnly(event.target.checked)} />{h.pencilOnly}
                </label>
                <Button type="button" variant="ghost" className="min-h-11" disabled={!tools.canRedo} onClick={tools.redo}>{h.redo}</Button>
                <Button type="button" variant="ghost" className="min-h-11" disabled={!tools.hasInk} onClick={tools.clear}>{h.clear}</Button>
            </div>
        </fieldset>
    </>;
}
