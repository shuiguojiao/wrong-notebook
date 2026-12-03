/**
 * 打印排版：把题干末尾逐行排列的选择题选项拆出来，按选项长度排成 4 列、2 列或 1 列，
 * 避免短选项每个独占一行浪费纸张。前后端共用，不要引入服务端模块。
 */
import { extractMathSegments, restoreMathSegments, separateChoiceOptions } from '@/lib/markdown-math';

export interface ChoiceOption {
    /** 原样保留的选项标记，如 "A."、"B．"、"（C）" */
    label: string;
    content: string;
}

export type ChoiceColumns = 1 | 2 | 4;

export interface ChoiceOptionsLayout {
    /** 选项之前的题干 */
    stem: string;
    options: ChoiceOption[];
    /** 选项之后的其余内容（如「图示：」段落） */
    after: string;
    columns: ChoiceColumns;
}

const PRINT_LETTERS = 'ABCD';
const ANSWER_LETTERS = 'ABCDEFGH';

/** 4 列、2 列排版允许的最长选项宽度（中文、全角字符按 2 计，其余按 1 计） */
const FOUR_COLUMN_MAX_WIDTH = 14;
const TWO_COLUMN_MAX_WIDTH = 34;

/** 行首的某个选项标记：A. / A．/ A: / A：/ A、/ (A) / （A） */
function leadingMarker(letter: string): RegExp {
    return new RegExp(`^(?:${letter}\\s*[.．:：、]|[(（]${letter}[)）])`);
}

/** 行内空白之后的某个选项标记，用于拆分同一行里的多个选项 */
function innerMarker(letter: string): RegExp {
    return new RegExp(`\\s(?:${letter}\\s*[.．:：、]|[(（]${letter}[)）])`);
}

/** 把一行（已确认以 letters[from] 开头）拆成若干选项，返回选项和下一个待匹配的字母序号 */
function splitOptionLine(line: string, from: number, letters: string): { options: ChoiceOption[]; next: number } {
    const options: ChoiceOption[] = [];
    let rest = line;
    let index = from;
    while (index < letters.length) {
        const label = rest.match(leadingMarker(letters[index]))![0];
        rest = rest.slice(label.length);
        const nextMatch = index + 1 < letters.length ? rest.match(innerMarker(letters[index + 1])) : null;
        const end = nextMatch?.index ?? rest.length;
        options.push({ label: label.trim(), content: rest.slice(0, end).trim() });
        index += 1;
        if (!nextMatch) break;
        rest = rest.slice(end).trimStart();
    }
    return { options, next: index };
}

/** 估算选项显示宽度：公式按去掉命令和括号后的字符计，中文、全角字符按 2 计 */
function displayWidth(text: string): number {
    const plain = text.replace(/\$+/g, '').replace(/\\[a-zA-Z]+/g, '').replace(/[{}^_\\]/g, '');
    let width = 0;
    for (const char of plain) width += char.codePointAt(0)! >= 0x2e80 ? 2 : 1;
    return width;
}

function chooseColumns(options: ChoiceOption[]): ChoiceColumns {
    // 图片、表格等块级内容只能整行显示
    if (options.some(({ content }) => /!\[|\|/.test(content))) return 1;
    const widest = Math.max(...options.map(({ label, content }) => displayWidth(label) + 1 + displayWidth(content)));
    if (widest <= FOUR_COLUMN_MAX_WIDTH) return 4;
    if (widest <= TWO_COLUMN_MAX_WIDTH) return 2;
    return 1;
}

/**
 * 拆出连续排列的选项；打印只需重排多行选项，复习也支持同行选项。无法可靠拆分时保留原文。
 */
export function splitChoiceOptions(content: string | null | undefined, usage: 'print' | 'review' = 'print'): ChoiceOptionsLayout | null {
    const letters = usage === 'print' ? PRINT_LETTERS : ANSWER_LETTERS;
    if (!content) return null;
    const { masked, segments } = extractMathSegments(content);
    // 题干与 A 选项在同一行时先拆开
    const lines = separateChoiceOptions(masked.replace(/\\n/g, '\n'), '\n').split('\n');

    const start = lines.findIndex((line) => leadingMarker('A').test(line.trim()));
    if (start < 0) return null;

    const options: ChoiceOption[] = [];
    let next = 0;
    let end = start;
    for (let i = start; i < lines.length && next < letters.length; i += 1) {
        const line = lines[i].trim();
        if (!line) continue;
        if (!leadingMarker(letters[next]).test(line)) break;
        const result = splitOptionLine(line, next, letters);
        options.push(...result.options);
        next = result.next;
        end = i + 1;
    }

    // 至少 A、B、C 三项，且全部选项原本就分在多行才需要重排
    if (usage === 'print' && (options.length < 3 || end - start < 2)) return null;
    if (usage === 'review' && (options.length < 2 || options.some(option => !option.content))) return null;
    const after = lines.slice(end).join('\n').trim();
    // 未到 D 就中断时，后面的文字可能是多行选项的续行，无法可靠拆分
    if (usage === 'print' && next < letters.length && after) return null;
    if (usage === 'review') {
        // 遇到第二组选项、漏标或选项续行，保留原题，让学生自由作答。
        const anotherMarker = /(?:^|\s)(?:[A-Z]\s*[.．、:：]|[(（][A-Z][)）])/m;
        if (options.some(option => anotherMarker.test(option.content)) || anotherMarker.test(after)) return null;
        if (after && !/^(?:图示|附图|配图)[：:]/.test(after)) return null;
    }

    const restore = (text: string) => restoreMathSegments(text, segments);
    const restored = options.map((option) => ({ label: option.label, content: restore(option.content) }));
    return {
        stem: restore(lines.slice(0, start).join('\n').trim()),
        options: restored,
        after: restore(after),
        columns: chooseColumns(restored),
    };
}
