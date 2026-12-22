"use client";

import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { MarkdownRenderer } from '@/components/markdown-renderer';
import { QuestionFigure } from '@/components/question-figure';
import { QuestionMeta } from '@/components/question/question-meta';
import { SourceThumb } from '@/components/question/source-thumb';
import { ReviewSourcePeek } from '@/components/review/review-source-peek';
import { PaperCard } from '@/components/student/paper-card';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';
import type { ErrorItem } from '@/types/api';

interface ReviewPromptProps { retry?: boolean; mistakeLesson?: string | null; questionTools?: ReactNode; stem?: string; item: ErrorItem; submitted: boolean; original?: ErrorItem | null }
interface ReviewSourceProps { src: string; errorItemId?: string; needsCheck?: boolean }

export function ReviewSource({ src, errorItemId, needsCheck = false }: ReviewSourceProps) {
    const { t } = useLanguage();
    if (!src && !needsCheck) return null;
    return <PaperCard tape>
        <h2 className="mb-3 font-semibold">{t.student.paperOriginal}</h2>
        {src && <SourceThumb errorItemId={errorItemId} src={src} alt={t.detail.originalProblem} previewPage />}
        {needsCheck && <details className="review-disclosure">
            <summary>
                <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-yellow-500 dark:bg-yellow-400" />
                {t.review.sourceNeedsCheck}
            </summary>
            {errorItemId && <Link className="inline-flex min-h-11 items-center pb-4 text-sm text-primary hover:underline"
                href={`/checks?id=${encodeURIComponent(errorItemId)}`}>{t.student.takeALook}</Link>}
        </details>}
    </PaperCard>;
}

/** 作答时为缺少图表上下文的原题展开题图，对照时沿用原图卡。 */
export function ReviewPrompt({ item, submitted, original, stem, questionTools, retry = false, mistakeLesson }: ReviewPromptProps) {
    const { t } = useLanguage();
    const [hintCollapsed, setHintCollapsed] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const [fullQuestion, setFullQuestion] = useState(false);
    const [longQuestion, setLongQuestion] = useState(false);
    const content = useRef<HTMLDivElement>(null);
    const text = stem ?? (item.questionText || item.ocrText || '');
    useLayoutEffect(() => {
        const element = content.current;
        if (!element || submitted) return;
        const measure = () => {
            const line = Number.parseFloat(getComputedStyle(element).lineHeight) || 28;
            setLongQuestion(element.scrollHeight > line * 6 + 1);
        };
        measure();
        const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
        observer?.observe(element);
        window.addEventListener('resize', measure);
        return () => { observer?.disconnect(); window.removeEventListener('resize', measure); };
    }, [text, submitted]);
    const cause = item.mistakeCause;
    const hint = cause === "reading" || cause === "calculation" || cause === "concept" ? t.mistakeCause.hints[cause] : null;
    const reminder = (mistakeLesson ?? item.mistakeLesson)?.trim();
    const hintText = original && !submitted && original.subject?.subjectKey === "chinese" ? null : reminder ? t.mistakeCause.lessonReminder.replace("{lesson}", () => reminder) : hint;
    const retryReminder = retry && reminder ? t.review.retryReminder.replace('{lesson}', () => reminder) : null;
    const body = <>
        {retry && <div className="mb-3 space-y-2">
            <span className="inline-block rounded-sm bg-secondary px-3 py-1 text-sm font-medium text-secondary-foreground">{t.review.retryBadge}</span>
            {retryReminder && <p className="break-words text-sm text-muted-foreground">{retryReminder}</p>}
        </div>}
        {questionTools}
        <QuestionMeta questionType={item.questionType ? t.questionType.names[item.questionType] || item.questionType : null}
            difficulty={item.difficultyStars} />
        {submitted ? <>
            <div id={`review-material-${item.id}`} className={expanded ? undefined : 'line-clamp-3'}>
                <MarkdownRenderer content={text} />
            </div>
            <Button variant="ghost" className="min-h-11 gap-2 px-0" aria-controls={`review-material-${item.id}`}
                aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
                {expanded ? t.student.collapseQuestion : t.student.expandQuestion}
                <ChevronDown aria-hidden="true" className={`size-4 shrink-0 ${expanded ? 'rotate-180' : ''}`} />
            </Button>
            {expanded && <QuestionFigure svg={item.figureSvg} scale={item.figureScale} align={item.figureAlign} />}
        </> : <>
            {!retry && hintText && <button type="button" aria-label={t.mistakeCause.prompt} aria-expanded={!hintCollapsed}
                aria-controls={`review-hint-${item.id}`} aria-describedby={hintCollapsed ? undefined : `review-hint-${item.id}`}
                onClick={() => setHintCollapsed(value => !value)}
                className="mb-3 flex min-h-11 w-full items-center justify-between gap-2 rounded-lg bg-muted/70 px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {hintCollapsed && <span>{t.mistakeCause.prompt}</span>}
                <span id={`review-hint-${item.id}`} className="min-w-0 break-words" hidden={hintCollapsed}>{hintText}</span>
                <ChevronDown aria-hidden="true" className={`size-4 shrink-0 ${hintCollapsed ? '' : 'rotate-180'}`} />
            </button>}
            <div id={`review-question-${item.id}`} ref={content} className="review-question-text" data-collapsed={longQuestion && !fullQuestion}>
                <MarkdownRenderer content={text} />
            </div>
            {longQuestion && <Button variant="outline" className="review-question-toggle min-h-11" aria-controls={`review-question-${item.id}`}
                aria-expanded={fullQuestion} onClick={() => setFullQuestion(value => !value)}>
                {fullQuestion ? t.student.collapseQuestion : t.student.expandQuestion}
            </Button>}
            <QuestionFigure svg={item.figureSvg} scale={item.figureScale} align={item.figureAlign} />
            {!item.figureSvg && item.figurePreviewUrl && <img src={item.figurePreviewUrl} alt={t.figure.alt}
                className="my-3 max-h-90 max-w-full rounded border bg-white p-2" />}
            {!original && <ReviewSourcePeek key={item.id} item={item} contextOnly={retry} />}
        </>}
        {original && <details className="review-disclosure mt-3 border-t">
            <summary>{t.review.originalQuestion}</summary>
            <MarkdownRenderer content={original.questionText || original.ocrText || ''} />
            <QuestionFigure svg={original.figureSvg} scale={original.figureScale} align={original.figureAlign} />
            {!original.figureSvg && original.figurePreviewUrl && <img src={original.figurePreviewUrl} alt={t.figure.alt}
                className="my-3 max-h-90 max-w-full rounded border bg-white p-2" />}
        </details>}
    </>;
    return submitted ? <div className="review-prompt min-w-0 space-y-4">
        <PaperCard tape>{body}</PaperCard>
        {!retry && !original && <ReviewSource errorItemId={item.id} src={item.originalImageUrl} needsCheck={item.needsCheck} />}
    </div>
        : <PaperCard tape className="review-prompt review-question-paper">{body}</PaperCard>;
}
