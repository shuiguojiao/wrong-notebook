"use client";

import { MarkdownRenderer } from "@/components/markdown-renderer";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import type { StemState } from "@/lib/hooks/use-stem-suggestions";
import type { QuestionStemSuggestion } from "@/lib/ai/question-stem";

interface StemComparisonProps { state: StemState; onRetry: () => void }

export function StemComparison({ state, onRetry }: StemComparisonProps) {
    const { t } = useLanguage();
    const suggestion = state.suggestion;
    return <div className="min-w-0 space-y-4" aria-live="polite" aria-busy={!!state.loading}>
        {state.loading && <p role="status">{t.checks.stemGenerating}</p>}
        {state.error && <p role="alert" className="text-destructive">{state.error}<Button className="min-h-12" variant="link" onClick={onRetry}>{t.review.retry}</Button></p>}
        {suggestion && <>
            {!suggestion.changed && <p role="status">{t.checks.stemUnchanged}</p>}
            <section className="min-w-0 space-y-2" aria-label={t.checks.stemCurrent}>
                <h3 className="text-sm text-muted-foreground">{t.checks.stemCurrent}</h3>
                <MarkdownRenderer content={suggestion.currentText} className="[overflow-wrap:anywhere]" />
            </section>
            {suggestion.changed && <section className="min-w-0 space-y-2 border-l-4 border-amber-400 bg-amber-50/60 p-3 dark:bg-amber-950/30" aria-label={t.checks.stemCompleted}>
                <h3 className="text-sm font-medium">{t.checks.stemCompleted}</h3>
                <MarkdownRenderer content={suggestion.questionText} className="[overflow-wrap:anywhere] [&_table]:table-fixed [&_th]:px-2 [&_td]:px-2" />
            </section>}
            <p className="text-sm text-muted-foreground">{suggestion.note}</p>
            {suggestion.needsFigure && <p className="text-sm">{t.checks.stemNeedsFigure}</p>}
        </>}
    </div>;
}

interface StemActionsProps {
    state: StemState;
    busy: boolean;
    onGenerate: () => void;
    onAccept: (suggestion: QuestionStemSuggestion) => void;
    onDismiss: () => void;
}

export function StemActions({ state, busy, onGenerate, onAccept, onDismiss }: StemActionsProps) {
    const { t } = useLanguage();
    const suggestion = state.suggestion;
    return <div className="space-y-2">
        <Button className="min-h-12 w-full" disabled={busy || state.loading} onClick={() => suggestion ? suggestion.changed ? onAccept(suggestion) : onDismiss() : onGenerate()}>
            {state.loading ? t.checks.stemGenerating : suggestion ? suggestion.changed ? t.checks.stemAccept : t.checks.stemDismiss : t.checks.completeStem}
        </Button>
        {suggestion && <Button className="min-h-12 w-full" variant="outline" disabled={busy || state.loading} onClick={onGenerate}>{t.checks.stemRegenerate}</Button>}
    </div>;
}
