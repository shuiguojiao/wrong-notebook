import type { AnswerInputMode } from '@/components/handwriting/answer-input';

/** 今日复习按学科记住学生手动选的作答方式：只记手写和打字，拍照视当时条件而定，不作为默认。 */
export type RememberedAnswerMode = Extract<AnswerInputMode, 'handwriting' | 'keyboard'>;

const PREFIX = 'review-answer-mode:';

export function readAnswerMode(subjectId?: string | null): RememberedAnswerMode | null {
    if (!subjectId) return null;
    try {
        const value = window.localStorage.getItem(PREFIX + subjectId);
        return value === 'handwriting' || value === 'keyboard' ? value : null;
    } catch {
        return null;
    }
}

export function rememberAnswerMode(subjectId: string | null | undefined, mode: AnswerInputMode) {
    if (!subjectId || (mode !== 'handwriting' && mode !== 'keyboard')) return;
    try {
        window.localStorage.setItem(PREFIX + subjectId, mode);
    } catch {
        // 隐私模式等无法写入时只影响下次默认值，不影响本次作答。
    }
}
