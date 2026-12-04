"use client";

import { useEffect, useState } from "react";

type SettingsTab = "general" | "account";
const TARGETS = {
    "#agent-settings": { tab: "account", id: "agent-title" },
    "#reminders": { tab: "general", id: "reminder-heading" },
    "#rewards": { tab: "general", id: "rewards" },
} as const;
type SettingsTarget = typeof TARGETS[keyof typeof TARGETS];

/** 单一设置入口兼容外部深链，同页改变锚点时也能定位。 */
export function useSettingsNavigation(initialTab: SettingsTab, loading: boolean) {
    const [open, setOpen] = useState(false);
    const [tab, setTab] = useState<string>(initialTab);
    const [target, setTarget] = useState<SettingsTarget | null>(null);

    useEffect(() => {
        const show = (next: SettingsTarget) => {
            setTarget(next);
            setTab(next.tab);
            setOpen(true);
        };
        const showHash = () => {
            const hash = window.location.hash;
            if (Object.hasOwn(TARGETS, hash)) show(TARGETS[hash as keyof typeof TARGETS]);
        };
        const showAgent = () => show(TARGETS["#agent-settings"]);
        window.addEventListener("open-agent-settings", showAgent);
        window.addEventListener("hashchange", showHash);
        const timer = window.setTimeout(showHash, 0);
        return () => {
            window.clearTimeout(timer);
            window.removeEventListener("open-agent-settings", showAgent);
            window.removeEventListener("hashchange", showHash);
        };
    }, []);

    useEffect(() => {
        if (!open || loading || !target || tab !== target.tab) return;
        const timer = window.setTimeout(() => document.getElementById(target.id)?.scrollIntoView({ block: "start" }), 200);
        return () => window.clearTimeout(timer);
    }, [open, loading, tab, target]);

    const onOpenChange = (next: boolean) => {
        if (next) {
            setTab(initialTab);
            setTarget(null);
        }
        setOpen(next);
    };
    return { open, setOpen, tab, setTab, onOpenChange };
}
