"use client";

import { useState } from "react";
import Link from "next/link";
import { signOut, useSession } from "next-auth/react";
import { BarChart3, FileText, History, List, ListTodo, LogOut, ScanText, Settings, Shield } from "lucide-react";
import { SettingsDialog } from "@/components/settings-dialog";
import { MeRewards } from "@/components/student/me-rewards";
import { TaskPanel } from "@/components/tasks/task-panel";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { useTheme } from "@/contexts/ThemeContext";
import { useUiStyle } from "@/contexts/UiStyleContext";
import { clearEntryDrafts } from "@/lib/import/entry-draft-store";
import { clearReviewDrafts } from "@/lib/review-draft-store";
import { useRewards } from "@/lib/hooks/use-rewards";
import { useUploadQueue } from "@/lib/hooks/use-upload-queue";
import { usePageTitle } from "@/lib/page-title";

export default function MePage() {
    const { t } = useLanguage();
    const { preference: theme } = useTheme();
    const { preference: uiStyle } = useUiStyle();
    usePageTitle(t.nav.me);
    const { data: session } = useSession();
    const rewards = useRewards();
    const { queue } = useUploadQueue();
    const [tasksOpen, setTasksOpen] = useState(false);
    const [loggingOut, setLoggingOut] = useState(false);
    const rowClass = "min-h-12 w-full justify-start gap-3 rounded-none";
    const learningLinks = [
        { href: "/history", label: t.history.title, icon: History },
        { href: "/stats", label: t.student.learningStats, icon: BarChart3 },
        { href: "/questions", label: t.questionList.title, icon: List },
        { href: "/exams", label: t.nav.exams, icon: FileText },
        { href: "/import-tasks", label: t.importTasks.title, icon: ScanText },
    ];
    return <main className="mx-auto max-w-3xl space-y-6 px-4 py-6 md:px-8 md:py-8">
        <h1 className="font-title text-3xl">{t.nav.me}</h1>
        <p className="break-words text-muted-foreground">{session?.user?.name || session?.user?.email}</p>
        <section aria-labelledby="me-learning" className="overflow-hidden rounded-lg border bg-card">
            <h2 id="me-learning" className="border-b px-4 py-3 font-semibold">{t.student.learningRecords}</h2>
            <div className="divide-y">
                <MeRewards rewards={rewards} />
                {learningLinks.map(({ href, label, icon: Icon }) => <Button key={href} asChild variant="ghost" className={rowClass}><Link href={href}><Icon className="size-5" aria-hidden="true" />{label}</Link></Button>)}
                <Button variant="ghost" className={rowClass} onClick={() => setTasksOpen(true)}><ListTodo className="size-5" aria-hidden="true" />{t.backgroundTasks.title}</Button>
            </div>
        </section>
        <section aria-label={t.settings.title} className="overflow-hidden rounded-lg border bg-card">
            <div className="divide-y">
                <SettingsDialog trigger={<Button variant="ghost" className={rowClass} aria-label={t.settings.title}><Settings className="size-5" aria-hidden="true" />{t.settings.title}<span className="ml-auto min-w-0 truncate text-xs text-muted-foreground" data-testid="settings-summary">{t.settings.uiStyle[uiStyle]} · {t.theme[theme]}</span></Button>} />
            </div>
        </section>
        {session?.user?.role === "admin" && <section aria-label={t.nav.admin} className="rounded-lg border bg-card">
            <Button asChild variant="ghost" className={rowClass}><Link href="/admin"><Shield className="size-5" aria-hidden="true" />{t.nav.admin}</Link></Button>
        </section>}
        <Button variant="outline" className="min-h-12 w-full justify-start gap-3 text-destructive" disabled={loggingOut} onClick={async () => {
            setLoggingOut(true);
            try { await queue.setUser(null); clearEntryDrafts(); await clearReviewDrafts(); await signOut({ callbackUrl: "/login" }); }
            finally { setLoggingOut(false); }
        }}><LogOut className="size-5" aria-hidden="true" />{t.app.logout}</Button>
        {tasksOpen && <TaskPanel open={tasksOpen} onOpenChange={setTasksOpen} />}
    </main>;
}
