import type { MistakeCause } from "./mistake-cause";

export const MISTAKE_CAUSE_BATCH_SIZE = 20;
export const MISTAKE_CAUSE_TEXT_LIMIT = 1500;

export interface MistakeCauseInput {
    id: string;
    questionText: string | null;
    wrongAnswerText: string | null;
    answerText: string | null;
    mistakeAnalysis: string | null;
    mistakeStatus: string | null;
    subject: string;
}

export function toMistakeCauseInput(item: Omit<MistakeCauseInput, "subject">, subject: string): MistakeCauseInput {
    return {
        id: item.id,
        questionText: item.questionText?.slice(0, MISTAKE_CAUSE_TEXT_LIMIT) ?? null,
        wrongAnswerText: item.wrongAnswerText?.slice(0, MISTAKE_CAUSE_TEXT_LIMIT) ?? null,
        answerText: item.answerText?.slice(0, MISTAKE_CAUSE_TEXT_LIMIT) ?? null,
        mistakeAnalysis: item.mistakeAnalysis?.slice(0, MISTAKE_CAUSE_TEXT_LIMIT) ?? null,
        mistakeStatus: item.mistakeStatus,
        subject,
    };
}

export interface MistakeCauseResult {
    id: string;
    mistakeCause: MistakeCause | null;
}

export interface CauseBackfillStatus {
    total: number;
    done: number;
    updated: number;
    unresolved: number;
    running: boolean;
    finishedAt: string | null;
    error?: string;
}
