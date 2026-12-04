"use client";

import { useState } from "react";
import { FixLatexButton } from "@/components/fix-latex-button";
import { RegenerateAnswerButton } from "@/components/regenerate-answer-button";
import { RegenerateFigureButton } from "@/components/regenerate-figure-button";
import { ReplaceQuestionImageButton } from "@/components/replace-question-image-button";
import { RetagItemButton } from "@/components/retag-item-button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { MoreMenu } from "@/components/ui/more-menu";
import { useLanguage } from "@/contexts/LanguageContext";
import { confirmDialog, toast } from "@/lib/feedback";
import { apiClient } from "@/lib/api-client";
import { frontendLogger } from "@/lib/frontend-logger";
import { countLatexIssues, findLatexIssuesByField } from "@/lib/latex-check";
import { ProblemReportDialog } from "./problem-report-dialog";
import type { MoreMenuItem } from "@/components/ui/more-menu";
import type { ErrorItemDetail, UpdateErrorItem } from "./types";

interface DetailMenuProps {
    item: ErrorItemDetail;
    onEdit: () => void;
    onUpdate: UpdateErrorItem;
    reload: () => Promise<void>;
    onDeleted: () => void;
}
type Tool = "image" | "figure" | "answer" | "latex" | "tags";

/** 菜单打开已有工具面板，保留确认、任务恢复与错误提示。 */
export function DetailMenu({ item, onEdit, onUpdate, reload, onDeleted }: DetailMenuProps) {
    const { t } = useLanguage();
    const [tool, setTool] = useState<Tool | null>(null);
    const [reportOpen, setReportOpen] = useState(false);
    const labels: Record<Tool, string> = {
        image: t.replaceImage.replace,
        figure: t.detail.redoFigure,
        answer: t.detail.redoAnswer,
        latex: t.fixLatex.button,
        tags: t.detail.redoTags,
    };
    const openTool = (key: Tool): MoreMenuItem => ({ label: labels[key], onClick: () => setTool(key) });
    const copyId = async () => {
        const value = item.shortId || item.id;
        try { await navigator.clipboard.writeText(value); toast.success(t.shortId.copied); }
        catch { window.prompt(t.detail.copyQuestionId, value); }
    };
    const remove = async () => {
        if (!await confirmDialog(t.common.messages.confirmDelete, { destructive: true })) return;
        try {
            await apiClient.delete(`/api/error-items/${item.id}/delete`);
            toast.success(t.common.messages.deleteSuccess);
            onDeleted();
        } catch (error) {
            frontendLogger.error('[ErrorDetail]', '删除错题失败', { error });
            toast.error(t.common.messages.deleteFailed);
        }
    };
    const items: MoreMenuItem[] = [
        { label: t.detail.editQuestion, onClick: onEdit },
        openTool("image"),
        { ...openTool("answer"), separatorBefore: true, groupLabel: t.detail.aiRedo },
        openTool("tags"), openTool("figure"),
        ...(countLatexIssues(findLatexIssuesByField(item)) > 0 ? [openTool("latex")] : []),
        { label: t.detail.copyQuestionId, separatorBefore: true, onClick: () => void copyId() },
        { label: t.problemReports.title, onClick: () => setReportOpen(true) },
        { label: t.detail.delete, destructive: true, onClick: () => void remove() },
    ];
    return <>
        <MoreMenu items={items} variant="student" />
        <ProblemReportDialog errorItemId={item.id} open={reportOpen} onOpenChange={setReportOpen} />
        <Dialog open={tool !== null} onOpenChange={open => { if (!open) setTool(null); }}>
            <DialogContent aria-describedby={undefined} className="max-h-[85dvh] overflow-y-auto">
                <DialogTitle>{tool ? labels[tool] : t.common.more}</DialogTitle>
                {tool === "image" && <ReplaceQuestionImageButton
                    errorItemId={item.id} hasImage={!!item.originalImageUrl}
                    onDone={originalImageUrl => { onUpdate({ originalImageUrl }); setTool(null); }}
                />}
                {tool === "figure" && <RegenerateFigureButton errorItemId={item.id} onDone={onUpdate} />}
                {tool === "answer" && <RegenerateAnswerButton errorItemId={item.id} onReload={reload}
                    onDone={updated => onUpdate({ answerText: updated.answerText ?? "", analysis: updated.analysis ?? "" })}
                />}
                {tool === "latex" && <>
                    <FixLatexButton errorItemId={item.id} fields={item} onDone={onUpdate} onReload={reload} />
                    {countLatexIssues(findLatexIssuesByField(item)) === 0 && <p className="text-sm text-muted-foreground">{t.fixLatex.noIssues}</p>}
                </>}
                {tool === "tags" && <RetagItemButton errorItemId={item.id} onDone={() => void reload()} onReload={() => void reload()} />}
            </DialogContent>
        </Dialog>
    </>;
}
