"use client";

import { useState } from 'react';
import { CoachStudy } from '@/components/review/coach-study';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { CircleHelp, Loader2 } from 'lucide-react';
import { ChineseCoach } from '@/components/review/chinese-coach';
import { canAutoCoach, coachLevel } from '@/lib/chinese-coach';
import type { CoachLog } from '@/lib/chinese-coach';
import { Button } from '@/components/ui/button';
import { MarkdownRenderer } from '@/components/markdown-renderer';
import { PracticeResultCard } from '@/components/practice-result-card';
import { AnswerCompare } from '@/components/question/answer-compare';
import type { AnswerCompareRow } from '@/components/question/answer-compare';
import { Highlighter } from '@/components/student/highlighter';
import { PaperCard } from '@/components/student/paper-card';
import { useLanguage } from '@/contexts/LanguageContext';
import type { useOriginalReview } from '@/lib/hooks/use-original-review';
import type { PracticeRecordResponse } from '@/types/api';

const SvgAnimationPlayer = dynamic(() => import('@/components/svg-animation-player').then(module => module.SvgAnimationPlayer));

interface ReviewGradedProps {
    id: string;
    retry?: boolean;
    session: ReturnType<typeof useOriginalReview>;
    revision: number;
    disabled: boolean;
    active: boolean;
    onSaved: (record: PracticeRecordResponse) => void;
    onBusyChange: (busy: boolean) => void;
}

/** 用户仍可在后台判题完成前自行对照并确认结果。 */
export function ReviewGraded({ id, retry = false, session, revision, disabled, active, onSaved, onBusyChange }: ReviewGradedProps) {
    const { t, language } = useLanguage();
    const [selfAssessedWrong, setSelfAssessedWrong] = useState(false);
    const [showAnimation, setShowAnimation] = useState(false);
    const [revealed, setRevealed] = useState(false);
    const [coachLog, setCoachLog] = useState<CoachLog>();
    const { item, variant, graded, grading, gaveUp } = session;
    if (!item) return null;
    const result = graded?.correct == null ? null : graded.correct ? 'correct' : 'wrong';
    const text = item.questionText || item.ocrText || '';
    const first = [session.userAnswer, session.recognizedAnswer].filter(Boolean).join('\n');
    const eligible = !retry && !variant && canAutoCoach(item, text) && text.trim() && item.answerText?.trim();
    const initial = eligible ? graded?.coach : undefined;
    const log = coachLog ?? (initial ? { start: initial, firstCorrect: graded?.correct ?? null, hinted: false } : undefined);
    const canRevise = initial?.status === 'revise' || (!initial && !gaveUp && result === 'wrong');
    if (!revealed && eligible && (grading || (canRevise && !graded?.unreadable
        && (!session.answerImage || session.recognizedAnswer?.trim()) && first.trim()))) {
        return <ChineseCoach initial={initial} correct={graded?.correct ?? null} onStart={session.dismissSubmitUndo} id={id} first={first} question={text} grading={grading} disabled={disabled || !active}
            onReveal={log => { setCoachLog(log); setRevealed(true); }} />;
    }
    const wrong = result === 'wrong' || selfAssessedWrong;
    const emphasizeExplanation = !retry && wrong && (item.mistakeCause === 'concept' || item.mistakeCause === 'method');
    const animation = language === 'en' ? item.svgAnimationEn : item.svgAnimation;
    const answerRows: AnswerCompareRow[] = [{ kind: 'mine', content: session.userAnswer || (gaveUp && !session.answerImage ? t.review.dontKnow : ''), image: session.answerImage }];
    if (!variant) answerRows.push({ kind: 'previous', content: item.wrongAnswerText || t.review.noPreviousAnswer });
    answerRows.push({ kind: 'standard', content: item.answerText || t.review.noAnswer });
    const explanation = <details open={wrong && (!retry || gaveUp)} className={emphasizeExplanation ? "mb-3 rounded-lg bg-primary/10 px-4" : "review-disclosure"}>
        <summary className={emphasizeExplanation ? "min-h-11 cursor-pointer py-3 font-semibold text-primary" : undefined}>
            {emphasizeExplanation ? t.mistakeCause.showAnalysis : t.practice.detailedAnalysis}
        </summary>
        <MarkdownRenderer content={item.analysis || t.review.noAnalysis} className="pb-4" />
    </details>;
    return <div className="review-response min-w-0">
        <div className="review-feedback-body">
            <section role="status" aria-busy={grading} className={`border-b pb-4 ${result ? result === 'correct'
                ? 'text-green-700 dark:text-green-300' : 'text-orange-700 dark:text-orange-300' : 'text-muted-foreground'}`}>
                <h2 className="flex items-center gap-2 text-lg font-medium">
                    {grading && <Loader2 className="size-4 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                    {!grading && !result && <CircleHelp className="size-4 shrink-0" aria-hidden="true" />}
                    {result ? result === 'correct' ? t.review.correct : gaveUp ? t.review.gaveUpTitle : t.student.closeTry : grading ? t.student.gradeChecking : t.student.gradeUnknown}
                </h2>
                {grading && <p className="mt-2 text-sm">{t.student.checkWhileWaiting}</p>}
                {result === 'wrong' && graded?.firstMistake?.trim() && <PaperCard variant="note" className="mt-3 border-yellow-300 bg-yellow-100 text-yellow-950 dark:border-yellow-700 dark:bg-yellow-950 dark:text-yellow-100">
                    <h3 className="mb-2 text-base font-semibold"><Highlighter>{t.review.firstMistake}</Highlighter></h3>
                    <p className="whitespace-pre-wrap break-words text-base leading-relaxed">{graded.firstMistake.trim()}</p>
                </PaperCard>}
            </section>
            {graded?.unreadable && <Button type="button" variant="outline" className="my-3 min-h-11" disabled={disabled || !active} onClick={session.retakePhoto}>{t.review.retakePhoto}</Button>}
            {log && <section className="space-y-1 border-b py-3">
                <h3 className="font-semibold">{t.coach[coachLevel(log.start, log.firstCorrect)]}</h3>
                <p className="break-words">{log.start.observation}</p>
            </section>}
            {coachLog?.comparison && <section className="space-y-2 border-b py-3">
                <h3 className="font-semibold">{t.coach.revised}</h3>
                <p className="whitespace-pre-wrap break-words">{coachLog.revision}</p>
                <p>{coachLog.comparison.observation}</p>
                <strong>{t.coach.confirm}</strong>
            </section>}
            <AnswerCompare variant="plain" result={gaveUp ? null : result} gradeReason={graded?.reason} rows={answerRows} />
            {eligible && item.wrongAnswerText?.trim() && <CoachStudy key={item.id} id={item.id} />}
            {session.recognizedAnswer && <details className="review-disclosure">
                <summary>{t.handwriting.recognizedAnswer}</summary><MarkdownRenderer content={session.recognizedAnswer} />
            </details>}
            {/* 先对照答案再看解析：做错时展开的解析放在对照行之后，避免长解析把参考答案挤出首屏。 */}
            {!retry && wrong && <div className="border-t pt-3">
                {explanation}
                {animation && <Button variant="outline" className="mb-3 min-h-11" onClick={() => setShowAnimation(value => !value)}
                    aria-expanded={showAnimation}>{t.mistakeCause.watchAnimation}</Button>}
                {animation && showAnimation && <SvgAnimationPlayer svg={animation} errorItemId={id} />}
            </div>}
            <div className="divide-y border-t">
                {(retry || !wrong) && explanation}
                <details className="review-disclosure">
                    <summary>{t.student.trySimilar}</summary>
                    <Link target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-sm text-primary hover:underline"
                        href={`/practice?id=${encodeURIComponent(id)}`}>{t.student.trySimilar}</Link>
                </details>
            </div>
        </div>
        <PracticeResultCard key={revision} errorItemId={id} source={retry ? "review_retry" : variant ? "variant_review" : "review"} variantToken={variant?.variantToken} difficulty="" disabled={disabled || !active}
            suggested={result} mistakeCause={item.mistakeCause} mistakeLesson={item.mistakeLesson} onWrongChange={setSelfAssessedWrong}
            question={{ questionText: '', answerText: '', analysis: '' }} userAnswer={session.userAnswer}
            answerImage={session.answerImage} recognizedAnswer={session.recognizedAnswer}
            coachLog={log ? JSON.stringify(log) : undefined}
            durationSec={session.durationSec} notes={session.notes} gradeReason={gaveUp ? t.review.dontKnow : graded?.reason || null} canDispute={!gaveUp} onSaved={onSaved} onBusyChange={onBusyChange} />
    </div>;
}
