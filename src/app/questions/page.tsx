"use client";

import { useState } from "react";
import { ErrorListContent } from "@/components/error-list/error-list-content";
import { NotebookSelector } from "@/components/notebook-selector";
import { PageHeader } from "@/components/ui/page-header";
import { useLanguage } from "@/contexts/LanguageContext";
import { usePageTitle } from "@/lib/page-title";

/** 共用错题列表与详情，按录入日期汇总所有错题本。 */
export default function QuestionsPage() {
    const { t } = useLanguage();
    const [subjectId, setSubjectId] = useState("");
    usePageTitle(t.questionList.title);

    return <main className="mx-auto max-w-4xl space-y-4 px-4 py-6 md:px-6">
        <PageHeader backHref="/me" title={t.questionList.title} description={t.questionList.description} />
        <NotebookSelector value={subjectId} onChange={setSubjectId} allowAll className="h-11 w-full sm:w-72" />
        <ErrorListContent subjectId={subjectId || undefined} timeline />
    </main>;
}
