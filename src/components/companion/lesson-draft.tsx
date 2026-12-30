"use client";

import { useRef, useState } from "react";
import type { PointerEvent } from "react";
import { Hand, PenLine, Undo2 } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import type { CompanionTemplate } from "@/lib/companion/types";
import styles from "./lesson.module.css";

interface FlagRoadProps {
    done: boolean;
    drawing: boolean;
}

function FlagRoad({ done, drawing }: FlagRoadProps) {
    const { t: { companionLesson: t } } = useLanguage();
    const [flags, setFlags] = useState([false, true, true, true, true]);
    return (
        <div className={styles.road}>
            {flags.map((placed, i) => {
                const m = String(i * 3);
                const spot = <>
                    {(placed || done) && <svg className={styles.flag} aria-hidden="true" viewBox="0 0 54 80" preserveAspectRatio="xMidYMax meet">
                        <path d="M5 78V7" stroke="currentColor" strokeWidth="3.6" strokeLinecap="round" />
                        <path d="M6 9Q14 4 25 10L49 20Q28 22 7 34Z" fill="#ffc947" stroke="#493927" strokeLinejoin="round" strokeWidth="2.6" />
                        <path d="M10 13V26" stroke="#fff9dc" strokeWidth="2" strokeDasharray="3 3" />
                        <circle cx="5" cy="6" r="3.8" fill="#ff905c" stroke="#33334a" strokeWidth="2" />
                    </svg>}
                    <span className={styles.pin} />
                    <span className={styles.meters}>{t.distance.replace("{m}", m)}</span>
                </>;
                return done
                    ? <span key={m} className={styles.spot}>{spot}</span>
                    : <button key={m} type="button" disabled={drawing} className={styles.spot}
                        aria-label={(placed ? t.removeFlag : t.addFlag).replace("{m}", m)} aria-pressed={placed}
                        onClick={() => setFlags(old => old.map((set, index) => index === i ? !set : set))}>
                        {spot}
                    </button>;
            })}
        </div>
    );
}

interface InkLayerProps {
    drawing: boolean;
    strokes: string[];
    onStroke: (path: string) => void;
}

/** 透明圈画层使用纸面相对坐标，旋转 iPad 后仍覆盖原草稿，笔迹不进入作答或上传。 */
function InkLayer({ drawing, strokes, onStroke }: InkLayerProps) {
    const livePath = useRef<SVGPathElement>(null);
    const active = useRef<{ id: number; path: string } | null>(null);

    function point(e: PointerEvent<SVGSVGElement>) {
        const { left, top, width, height } = e.currentTarget.getBoundingClientRect();
        return [Math.round(1000 * (e.clientX - left) / width), Math.round(1000 * (e.clientY - top) / height)].join(" ");
    }

    function start(e: PointerEvent<SVGSVGElement>) {
        if (!drawing || e.button !== 0 || !e.isPrimary || (active.current && e.pointerType !== "pen")) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const path = "M" + point(e) + "l.1 0";
        active.current = { id: e.pointerId, path };
        livePath.current?.setAttribute("d", path);
    }

    function move(e: PointerEvent<SVGSVGElement>) {
        const stroke = active.current;
        if (!stroke || stroke.id !== e.pointerId) return;
        stroke.path += "L" + point(e);
        livePath.current?.setAttribute("d", stroke.path);
    }

    function end(e: PointerEvent<SVGSVGElement>) {
        const stroke = active.current;
        if (!stroke || stroke.id !== e.pointerId) return;
        active.current = null;
        livePath.current?.removeAttribute("d");
        if (e.type !== "pointercancel" || e.pointerType === "pen") onStroke(stroke.path);
    }

    return <svg className={styles.ink} data-drawing={drawing} aria-hidden="true" viewBox="0 0 1000 1000"
        preserveAspectRatio="none" onPointerDown={start} onPointerMove={move} onPointerUp={end}
        onPointerCancel={end} onLostPointerCapture={end}>
        {strokes.map((path, i) => <path key={i} d={path} />)}
        <path ref={livePath} />
    </svg>;
}

interface LessonDraftProps {
    lesson: CompanionTemplate;
    done: boolean;
}

export function LessonDraft({ lesson, done }: LessonDraftProps) {
    const { t: { companionLesson: t } } = useLanguage();
    const [drawing, setDrawing] = useState(false);
    const [strokes, setStrokes] = useState<string[]>([]);
    const lines = done ? lesson.correction : lesson.draft;
    return <>
        <div className={styles.note}>
            {lesson.flags && <FlagRoad done={done} drawing={drawing} />}
            <div className={styles.hand} data-math={lesson.subject === "math"}>
                {lines.map((line, i) => <p key={i}>
                    <span className={done && i === lines.length - 1 ? styles.underline : undefined}>{line}</span>
                </p>)}
            </div>
            {!done && <InkLayer drawing={drawing} strokes={strokes}
                onStroke={path => setStrokes(old => [...old.slice(-99), path])} />}
        </div>
        {!done && <div className={styles.tools}>
            {lesson.flags && <button type="button" aria-pressed={!drawing} onClick={() => setDrawing(false)}>
                <Hand aria-hidden="true" />{t.flag}
            </button>}
            <button type="button" aria-pressed={drawing} onClick={() => setDrawing(active => !active)}>
                <PenLine aria-hidden="true" />{t.pen}
            </button>
            <button type="button" disabled={!strokes.length} aria-label={t.undo} onClick={() => setStrokes(old => old.slice(0, -1))}>
                <Undo2 aria-hidden="true" />
            </button>
            <span>{lesson.flags && !drawing ? t.flagsHelp : t.ink}</span>
        </div>}
    </>;
}
