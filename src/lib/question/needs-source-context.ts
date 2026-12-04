import { remark } from 'remark';
import remarkGfm from 'remark-gfm';

interface SourceContextItem {
    questionText?: string | null;
    ocrText?: string | null;
    figureSvg?: string | null;
    figurePreviewUrl?: string | null;
}

/** 显式图表引用；英文使用词边界，避免把 stable 等普通单词当作 table。 */
export const SOURCE_CONTEXT_PATTERNS: readonly RegExp[] = [
    /表中|表内|[上下]表|如表|见表|表格|统计表|图表|表\s*[（(]?\s*[一二三四五六七八九十\d]+/,
    /如图|[上下左右]图|图中|图示|见图|附图|图所示|统计图|图\s*[（(]?\s*[一二三四五六七八九十\d]+/,
    /\b(?:tables?|figures?|charts?|diagrams?|graphs?)\b/i,
];

const markdown = remark().use(remarkGfm);
interface MarkdownNode { type: string; children?: MarkdownNode[] }
const containsTable = (node: MarkdownNode): boolean => node.type === 'table' || !!node.children?.some(containsTable);

/** 原图与出处区域不是独立配图；只有实际可显示的配图或 Markdown 表格才能补齐图表上下文。 */
export function needsSourceContext(item: SourceContextItem): boolean {
    const text = item.questionText || item.ocrText || '';
    if (!SOURCE_CONTEXT_PATTERNS.some(pattern => pattern.test(text))) return false;
    if (item.figureSvg?.trim() || item.figurePreviewUrl?.trim()) return false;
    return !containsTable(markdown.parse(text));
}
