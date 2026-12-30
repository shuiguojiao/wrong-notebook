import { chineseLessons } from './chinese-lessons';
import { englishLessons } from './english-lessons';
import { mathLessons } from './math-lessons';
import type { CompanionSubject, CompanionTemplate } from './types';
import type { MistakeCause } from '@/lib/question/mistake-cause';

type Constants = Pick<CompanionTemplate, 'key' | 'subject' | 'souvenir' | 'correct' | 'flags'>;
type LessonContent = Omit<CompanionTemplate, keyof Constants>;

/** 编号、选项次序和纪念品随手账长期保存，切换语言不应改变它们。 */
export interface LessonDefinition extends Constants {
    zh: LessonContent;
    en: LessonContent;
    match: RegExp;
    strategies?: MistakeCause[];
}

interface CompanionSource {
    subject: CompanionSubject;
    tags: string[];
    question: string;
    cause: string | null;
    lesson: string | null;
}

const catalog = new Map([...mathLessons, ...chineseLessons, ...englishLessons].map(item => [item.key, item]));

export function isCompanionKey(key: string): boolean {
    return catalog.has(key);
}

export function getCompanionTemplate(key: string, language: 'zh' | 'en'): CompanionTemplate | undefined {
    const item = catalog.get(key);
    if (!item) return undefined;
    return { key, subject: item.subject, souvenir: item.souvenir, correct: item.correct, flags: item.flags, ...item[language] };
}

/** 优先匹配知识点和“下次注意”。没有对应课例时才按错因练同科的通用方法。 */
export function matchCompanionKeys(source: CompanionSource): string[] {
    const hits: { key: string; score: number }[] = [];
    const strategies: string[] = [];
    for (const { key, subject, match, strategies: causes } of catalog.values()) {
        if (subject !== source.subject) continue;
        const relevant = causes?.some(cause => cause === source.cause);
        const score = (source.tags.some(tag => match.test(tag)) ? 8 : 0)
            + (source.lesson && match.test(source.lesson) ? 4 : 0)
            + (match.test(source.question) ? 2 : 0);
        if (score) hits.push({ key, score: score + (relevant ? 1 : 0) });
        else if (relevant) strategies.push(key);
    }
    return hits.length ? hits.sort((a, b) => b.score - a.score).map(hit => hit.key) : strategies;
}
