"use client";

import { useId, useState } from "react";
import { Play } from "lucide-react";
import { SvgAnimationExplainer } from "@/components/svg-animation-explainer";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useLanguage } from "@/contexts/LanguageContext";
import { GeogebraSection } from "./geogebra-section";
import type { ErrorItemDetail, UpdateErrorItem } from "./types";

interface ExplainDialogProps {
    item: ErrorItemDetail;
    svgEnabled: boolean;
    geogebraEnabled: boolean;
    onUpdate: UpdateErrorItem;
}
type Explanation = "svg" | "geogebra";

/** 共用原有讲解工具，切换时保留已打开面板的任务状态与错误提示。 */
export function ExplainDialog({ item, svgEnabled, geogebraEnabled, onUpdate }: ExplainDialogProps) {
    const { t, language } = useLanguage();
    const id = useId();
    const [selected, setSelected] = useState<Explanation>("svg");
    const [visited, setVisited] = useState<Explanation[]>([]);
    if (!svgEnabled && !geogebraEnabled) return null;

    const both = svgEnabled && geogebraEnabled;
    const active = both ? selected : svgEnabled ? "svg" : "geogebra";
    const options = [
        { value: "svg" as const, label: t.detail.animation },
        { value: "geogebra" as const, label: t.detail.geogebra },
    ].map(option => ({ ...option, id: `${id}-${option.value}`, panelId: `${id}-${option.value}-panel` }));
    const select = (value: Explanation) => {
        setSelected(value);
        setVisited(previous => previous.includes(value) ? previous : [...previous, value]);
    };

    return <Dialog onOpenChange={open => {
        if (!open) return;
        const initial = geogebraEnabled && (!svgEnabled || (!!item.geogebraCommands && !item.svgAnimation && !item.svgAnimationEn)) ? "geogebra" : "svg";
        setSelected(initial);
        setVisited([initial]);
    }}>
        <DialogTrigger asChild>
            <Button className="min-h-11 min-w-11 shrink-0" data-testid="explain-button">
                <Play className="size-4" aria-hidden="true" />{t.detail.explain}
            </Button>
        </DialogTrigger>
        <DialogContent aria-describedby={undefined} className="max-h-[85dvh] max-w-4xl overflow-y-auto p-4 sm:p-6">
            <DialogTitle className="pr-8">{t.detail.explain}</DialogTitle>
            {both && <SegmentedControl variant="student" options={options} value={active} onChange={select} aria-label={t.detail.explainGroup} />}
            {options.map(option => {
                if (!(option.value === "svg" ? svgEnabled : geogebraEnabled) || !visited.includes(option.value)) return null;
                return <div key={option.value} id={option.panelId} role={both ? "tabpanel" : undefined}
                    aria-labelledby={both ? option.id : undefined} tabIndex={both ? 0 : undefined} hidden={active !== option.value} className="min-w-0">
                    {option.value === "svg" ? <SvgAnimationExplainer key={language} errorItemId={item.id} active={active === "svg"} hideTitle
                        svgAnimation={language === "en" ? item.svgAnimationEn : item.svgAnimation}
                        hasOtherLanguage={!!(language === "en" ? item.svgAnimation : item.svgAnimationEn)}
                        onChange={(lang, value) => onUpdate({ [lang === "en" ? "svgAnimationEn" : "svgAnimation"]: value })}
                    /> : <GeogebraSection errorItemId={item.id} commands={item.geogebraCommands} onUpdate={onUpdate} />}
                </div>;
            })}
        </DialogContent>
    </Dialog>;
}
