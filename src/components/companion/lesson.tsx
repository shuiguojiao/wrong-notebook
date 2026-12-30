"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ChevronLeft, CircleCheck, Lightbulb, NotebookPen, PawPrint } from "lucide-react";
import { LessonDraft } from "@/components/companion/lesson-draft";
import { Keepsake, Orange } from "@/components/companion/orange";
import { useLanguage } from "@/contexts/LanguageContext";
import type { CompanionTemplate } from "@/lib/companion/types";
import styles from "./lesson.module.css";

interface CompanionClassProps {
    lesson: CompanionTemplate;
    onExit: () => void;
    onJournal: () => void;
    onComplete: (choice: number) => Promise<void>;
}

function Worksheet({ lesson, done }: { lesson: CompanionTemplate; done: boolean }) {
    const { t: { companionLesson: t } } = useLanguage();
    return <section className={styles.sheet}>
        <div className={styles.meta}>
            <span className={styles.dot} data-subject={lesson.subject} />
            <span>{t.subjects[lesson.subject]} · {lesson.topic}</span>
            {done && <span className={styles.stamp}>{t.corrected}</span>}
        </div>
        <h2>{lesson.title}</h2>
        <p className={styles.problem}>{lesson.question}</p>
        {lesson.prompt && <p className={styles.prompt}>{lesson.prompt}</p>}
        <h3 className={styles.caption}><NotebookPen aria-hidden="true" />{done ? t.correction : t.draft}</h3>
        <LessonDraft lesson={lesson} done={done} />
        {done && <p className={styles.takeaway}><Lightbulb aria-hidden="true" />{lesson.tip}</p>}
    </section>;
}

function Thanks({ lesson, onJournal, onExit }: Omit<CompanionClassProps, "onComplete">) {
    const { t: { companionLesson: t } } = useLanguage();
    return <section className={styles.reward}>
        <Orange className={styles.happy} pose={lesson.flags ? "yay" : "journal"} />
        <h2>{lesson.reaction}</h2>
        <p>{t.thanks}</p>
        <button type="button" className={styles.primary} onClick={onJournal}>
            {t.journal}<Keepsake kind={lesson.souvenir} className={styles.gift} />
        </button>
        <button type="button" className={styles.leave} onClick={onExit}>{t.leave}</button>
    </section>;
}

export function CompanionClass(props: CompanionClassProps) {
    return <LessonSession key={props.lesson.key} {...props} />;
}

function LessonSession({ lesson, onExit, onJournal, onComplete }: CompanionClassProps) {
    const { t: { companionLesson: t } } = useLanguage();
    const [choice, setChoice] = useState<number | null>(null);
    const [hint, setHint] = useState<"off" | "clue" | "retry">("off");
    const [status, setStatus] = useState<"ready" | "saving" | "done" | "failed" | "changed">("ready");
    const saving = status === "saving";
    const done = status === "done";
    const lock = useRef(false);
    const title = useRef<HTMLHeadingElement>(null);
    const hintBox = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (done) {
            title.current?.focus({ preventScroll: true });
            title.current?.scrollIntoView?.({ block: "start" });
        } else if (hint !== "off") {
            hintBox.current?.scrollIntoView?.({ block: "nearest" });
        }
    }, [done, hint]);

    async function teach() {
        if (lock.current || choice === null || status === "changed") return;
        if (choice !== lesson.correct) {
            setHint(hint === "off" ? "clue" : "retry");
            setChoice(null);
            return;
        }
        lock.current = true;
        setStatus("saving");
        try {
            await onComplete(choice);
            setStatus("done");
        } catch (error) {
            lock.current = false;
            const changed = error && typeof error === "object" && "status" in error && error.status === 409;
            setStatus(changed ? "changed" : "failed");
        }
    }

    return <main className={styles.scene}>
        <header className={styles.bar}>
            <button type="button" onClick={onExit} disabled={saving}><ChevronLeft aria-hidden="true" />{t.home}</button>
            <h1 ref={title} tabIndex={-1}>
                {done ? <CircleCheck aria-hidden="true" /> : <PawPrint aria-hidden="true" className={styles.paw} />}
                {done ? t.finished : t.classTitle}
            </h1>
            {!done && <button type="button" aria-expanded={hint !== "off"} aria-controls="companion-clue"
                onClick={() => setHint(hint === "off" ? "clue" : "off")}>
                <Lightbulb aria-hidden="true" />{t.hint}
            </button>}
        </header>
        <div className={styles.columns}>
            <Worksheet lesson={lesson} done={done} />
            {done ? <Thanks lesson={lesson} onJournal={onJournal} onExit={onExit} />
                : <section className={styles.lesson} aria-busy={saving}>
                    <div className={styles.speak}>
                        <Orange pose="think" className={styles.think} />
                        <h2>{lesson.ask}</h2>
                    </div>
                    <div id="companion-clue" ref={hintBox} role="status" className={styles.clue}>
                        {hint !== "off" && (hint === "clue" ? lesson.hint : <>{t.rethink} {lesson.tip}</>)}
                    </div>
                    <h3 className={styles.instruction}>{t.instruction}</h3>
                    <div className={styles.choices}>
                        {lesson.options.map((text, i) => <button key={i} type="button" className={styles.option}
                            aria-pressed={choice === i} disabled={saving || status === "changed"}
                            onClick={() => { setChoice(i); setStatus("ready"); }}>
                            <span className={styles.letter}>{String.fromCharCode(65 + i)}</span>
                            <span>{text}</span>
                            {choice === i && <Check aria-hidden="true" />}
                        </button>)}
                    </div>
                    {(status === "failed" || status === "changed") &&
                        <p className={styles.error} role="alert">{status === "changed" ? t.changed : t.saveFailed}</p>}
                    {status === "changed" ? <button type="button" className={styles.primary} onClick={onExit}>{t.home}</button>
                        : <button type="button" className={styles.primary} disabled={choice === null || saving} onClick={teach}>
                            {saving ? t.saving : status === "failed" ? t.retry : t.explain}<ArrowRight aria-hidden="true" />
                        </button>}
                </section>}
        </div>
    </main>;
}
