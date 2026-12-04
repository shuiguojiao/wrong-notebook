import type { CompletionImage } from "./base-provider";

export interface QuestionStemInput {
    image: CompletionImage;
    regions?: Array<{ x: number; y: number; width: number; height: number }>;
    questionText: string;
    subject?: string | null;
    language: "zh" | "en";
}

export interface QuestionStemResult {
    questionText: string;
    changed: boolean;
    needsFigure: boolean;
    note: string;
}

/** 只在浏览器本次会话缓存，不写入题目。 */
export interface QuestionStemSuggestion extends QuestionStemResult {
    currentText: string;
    expectedUpdatedAt: string;
}
