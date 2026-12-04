"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { confirmDialog } from "@/lib/feedback";
import { useCauseBackfill } from "@/lib/hooks/use-cause-backfill";

interface CauseBackfillButtonProps {
    notebookId?: string;
    onFinished?: () => void;
    showAction?: boolean;
    renderAction?: (action: { start: () => void; disabled: boolean; message: string | null }) => ReactNode;
}

export function CauseBackfillButton({ notebookId, onFinished, showAction = true, renderAction }: CauseBackfillButtonProps) {
    const { t } = useLanguage();
    const { running, progress, error, start } = useCauseBackfill(notebookId, onFinished);
    const [confirming, setConfirming] = useState(false);
    const disabled = running || confirming;
    const requestStart = async () => {
        if (disabled) return;
        setConfirming(true);
        try { if (await confirmDialog(t.mistakeCause.backfillConfirm)) start(); }
        finally { setConfirming(false); }
    };
    const summary = progress ? t.mistakeCause.backfillFinished.replace("{updated}", String(progress.updated)).replace("{unresolved}", String(progress.unresolved)) : null;
    const errorText = error ? (t.errors[error as keyof typeof t.errors] || t.mistakeCause.backfillFailed) : null;
    const message = running && progress
        ? t.mistakeCause.backfillProgress.replace("{index}", String(progress.notebook)).replace("{count}", String(progress.notebooks)).replace("{done}", String(progress.done)).replace("{total}", String(progress.total))
        : [summary, errorText].filter(Boolean).join(" · ") || null;

    if (renderAction) return renderAction({ start: () => { void requestStart(); }, disabled, message });
    return <div className="space-y-2">
        {(showAction || running) && <Button variant="outline" className="min-h-11 whitespace-normal text-left" onClick={requestStart} disabled={disabled}>
            {disabled ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" /> : <Sparkles className="size-4 shrink-0" aria-hidden="true" />}
            {t.mistakeCause.backfillButton}
        </Button>}
        {message && <p role="status" aria-live="polite" className="text-sm text-muted-foreground">{message}</p>}
    </div>;
}
