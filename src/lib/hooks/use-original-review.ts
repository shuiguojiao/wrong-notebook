"use client";

import { useEffect, useState } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSubmitUndo } from '@/lib/hooks/use-submit-undo';
import { useReviewTimer } from '@/lib/hooks/use-review-timer';
import { useHandwrittenAnswer } from '@/lib/hooks/use-handwritten-answer';
import { canAutoCoach } from '@/lib/chinese-coach';
import { matchAnswer } from '@/lib/answer-match';
import { apiClient } from '@/lib/api-client';
import { toast } from '@/lib/feedback';
import { readReviewDraft } from '@/lib/review-draft-store';
import type { ReviewAnswerDraft } from '@/lib/review-draft-store';
import { useReviewAnswerDraft } from '@/lib/hooks/use-review-answer-draft';
import { getApiErrorMessage } from '@/lib/error-message';
import { readAnswerMode } from '@/lib/review-answer-mode';
import type { GeneratedReviewVariant } from '@/lib/hooks/use-review-variants';
import type { AppConfig, ErrorItem, PracticeGradeResponse } from '@/types/api';

/**
 * 只加载当前错题；有变式时用本次生成的题面与答案。
 * 提交后立即进入对照界面，AI 判题在后台进行，结果返回后再更新建议，学生无需等待。
 * 除自动点评的语文原题外，纯文字作答且本地能确定与标准答案一致时直接判对，不调用 AI、不消耗配额。
 */
export function useOriginalReview(id: string, active = true, variant?: GeneratedReviewVariant, isRetry = false, draftKey?: string) {
    const { t, language } = useLanguage();
    const handwriting = useHandwrittenAnswer({ mode: 'handwriting' });
    const undo = useSubmitUndo();
    const [originalItem, setItem] = useState<ErrorItem | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [modeRemembered, setModeRemembered] = useState(false);
    const [retry, setRetry] = useState(0);
    const [typedAnswer, setUserAnswer] = useState('');
    const [choiceAnswer, setChoiceAnswer] = useState('');
    const userAnswer = [choiceAnswer, typedAnswer].filter(Boolean).join('\n');
    const [notes, setNotes] = useState('');
    const [grading, setGrading] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const [graded, setGraded] = useState<PracticeGradeResponse | null>(null);
    const [gradeFailed, setGradeFailed] = useState(false);
    const [localMatched, setLocalMatched] = useState(false);
    const [gaveUp, setGaveUp] = useState(false);
    const [durationSec, setDurationSec] = useState(0);
    const item = originalItem && variant ? {
        ...originalItem, questionText: variant.questionText, questionType: null, ocrText: '', answerText: variant.answerText, analysis: variant.analysis,
        figureSvg: variant.figureSvg, figurePreviewUrl: null, figureScale: 100, figureAlign: 'center',
        originalImageUrl: '', needsCheck: false, svgAnimation: null, svgAnimationEn: null,
    } : originalItem;
    const timer = useReviewTimer(active && !!item && !submitted);
    // 草稿保留到结果保存为止；提交后没确认就刷新，仍能回到提交前的作答。
    const { markStored } = useReviewAnswerDraft(draftKey, active && !!item, {
        question: item?.questionText || item?.ocrText || '', typedAnswer, choiceAnswer, notes,
        ink: handwriting.ink, photos: handwriting.photos, mode: handwriting.answerMode,
    }, timer.elapsed);
    const [timeout, setGradeTimeout] = useState(180000);

    useEffect(() => {
        let cancelled = false;
        apiClient.get<ErrorItem>(`/api/error-items/${encodeURIComponent(id)}`)
            .then(async value => {
                const draft = draftKey ? await readReviewDraft<ReviewAnswerDraft>(draftKey) : undefined;
                if (cancelled) return;
                setItem(value); setError(null);
                // 默认手写；学生在这门课上手动改成打字后，下次进来先打字。
                const remembered = readAnswerMode(value.subjectId);
                if (remembered) { handwriting.setAnswerMode(remembered); setModeRemembered(remembered === 'keyboard'); }
                if (!draft || draft.question !== (variant?.questionText || value.questionText || value.ocrText || '')) return;
                setUserAnswer(draft.typedAnswer); setChoiceAnswer(draft.choiceAnswer); setNotes(draft.notes);
                handwriting.setInk(draft.ink); handwriting.setPhotos(draft.photos); handwriting.setAnswerMode(draft.mode);
                setModeRemembered(false);
                timer.restore(draft.elapsedSec);
                markStored();
                toast.info(t.review.draftRestored);
            })
            .catch(err => { if (!cancelled) setError(getApiErrorMessage(err) || t.review.loadFailed); });
        return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在换题或重试加载时恢复草稿与默认作答方式，不随作答方式变化重新请求。
    }, [id, retry, t.review.loadFailed]);

    useEffect(() => {
        let cancelled = false;
        apiClient.get<AppConfig>('/api/settings')
            .then(config => { if (!cancelled) setGradeTimeout(config.timeouts?.analyze || 180000); })
            .catch(() => { /* 设置读取失败时沿用默认超时，不阻塞原题复习。 */ });
        return () => { cancelled = true; };
    }, []);

    async function submit() {
        if ((!userAnswer.trim() && !handwriting.ink.strokes.length && !handwriting.photos.length) || grading || handwriting.exporting || handwriting.photoBusy || submitted || !item) return;
        const duration = timer.pause();
        const exported = await handwriting.prepareImage();
        if (!exported) { timer.resume(); return; }
        setDurationSec(duration);
        const controller = undo.begin();
        setSubmitted(true);
        const autoCoach = !variant && !isRetry && canAutoCoach(item, item.questionText || item.ocrText || '');
        if (!autoCoach && !exported.images.length && matchAnswer(userAnswer, item.answerText ?? '', item.questionText || item.ocrText || '')) {
            setLocalMatched(true);
            setGraded({ correct: true, reason: variant ? t.review.variantAnswerMatched : '' });
            return;
        }
        setGrading(true);
        try {
            const result = await apiClient.post<PracticeGradeResponse>('/api/practice/grade', {
                ...(variant ? { mode: 'variant_review', variantToken: variant.variantToken } : { mode: 'original', ...(isRetry ? { retry: true } : {}) }),
                errorItemId: id, userAnswer, notes, language, ...(exported.images.length ? { answerImages: exported.images } : {}),
            }, { recoverable: true, timeout, signal: controller.signal });
            if (controller.signal.aborted) return;
            setGraded(result);
            handwriting.setRecognizedAnswer(result.recognizedAnswer);
        } catch {
            if (!controller.signal.aborted) setGradeFailed(true);
        } finally {
            if (!controller.signal.aborted) setGrading(false);
        }
    }

    /** 不会做：不要求作答，也不调用 AI，直接看答案和解析，按没掌握确认；已写的内容照常保留。 */
    async function giveUp() {
        if (grading || handwriting.exporting || handwriting.photoBusy || submitted || !item) return;
        const duration = timer.pause();
        if (!await handwriting.prepareImage()) { timer.resume(); return; }
        setDurationSec(duration);
        undo.begin();
        setGaveUp(true);
        setGraded({ correct: false, reason: '' });
        setSubmitted(true);
    }

    function restoreAnswer(retake: boolean) {
        if (!undo.cancel(retake && !!graded?.unreadable)) return;
        setSubmitted(false); setGrading(false); setGraded(null);
        setGradeFailed(false); setLocalMatched(false); setGaveUp(false);
        handwriting.setRecognizedAnswer(undefined);
        if (retake) handwriting.setAnswerMode('photo');
        timer.resume();
    }

    return { retakePhoto: () => restoreAnswer(true), canUndoSubmit: undo.canUndo, undoSubmit: () => restoreAnswer(false), dismissSubmitUndo: undo.dismiss, item, originalItem, variant, error, retry: () => setRetry(value => value + 1), modeRemembered, userAnswer, typedAnswer, setUserAnswer, choiceAnswer, setChoiceAnswer, notes, setNotes,
        ...handwriting, durationSec, grading, submitted, graded, localMatched, gradeFailed, gaveUp, submit, giveUp };
}
