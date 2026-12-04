import type { MistakeCause } from "./mistake-cause";

export const MISTAKE_CAUSE_BATCH_SIZE = 20;

export interface MistakeCauseInput {
    id: string;
    questionText: string | null;
    wrongAnswerText: string | null;
    mistakeAnalysis: string | null;
    mistakeStatus: string | null;
    subject: string;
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
