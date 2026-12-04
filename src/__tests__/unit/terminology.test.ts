import { describe, expect, it } from 'vitest';
import { en } from '@/lib/i18n/en';
import { zh } from '@/lib/i18n/zh';

/** 递归检查每个字符串，同时保留路径以便定位回归。 */
function stringEntries(value: unknown, path = ''): [string, string][] {
    if (typeof value === 'string') return [[path, value]];
    if (typeof value !== 'object' || value === null) return [];
    return Object.entries(value).flatMap(([key, child]) =>
        stringEntries(child, path ? `${path}.${key}` : key));
}

describe('界面术语', () => {
    it('中文文案不再混用旧名称', () => {
        const oldTerms = /举一反三|再来一道类似的|加练|导入中心|上传记录|识别任务|变式复习|核对卡片|待核对/;
        expect(stringEntries(zh).filter(([, text]) => oldTerms.test(text))).toEqual([]);
    });

    it('英文文案不再混用检索到的旧名称', () => {
        const oldTerms = /practice similar|similar[- ]questions?|similar[- ]practice|smart practice|generate practice question|variant review|variant question|needs a quick look|recognition tasks?|import center|upload history|^uploads$/i;
        expect(stringEntries(en).filter(([, text]) => oldTerms.test(text))).toEqual([]);
    });

    it.each([
        { language: 'zh', t: zh, practice: '再练一道', variant: '变式题', checks: '需要看一眼', open: '去看看', imports: '导入记录', tasks: '后台任务', answer: '核对答案' },
        { language: 'en', t: en, practice: 'One more like this', variant: 'Variant', checks: 'Needs a look', open: 'Review', imports: 'Imports', tasks: 'Background tasks', answer: 'Check answer' },
    ])('$language 的入口、标题和记录标签使用统一术语', ({ t, practice, variant, checks, open, imports, tasks, answer }) => {
        expect(t.student.trySimilar).toBe(practice);
        expect(t.practice.title).toBe(practice);
        expect(t.practice.generate).toBe(practice);
        expect(t.mastery.sources.practice).toBe(practice);
        expect(t.history.variantReview).toBe(variant);
        expect(t.review.variantBadge).toBe(variant);
        expect(t.mastery.sources.variant_review).toBe(variant);
        expect(t.backgroundTasks.kinds.variant_review).toBe(variant);
        expect(t.checks.title).toBe(checks);
        expect(t.review.needsAttention).toContain(checks);
        expect(t.review.sourceNeedsCheck).toContain(checks);
        expect(t.checks.importSummary).toContain(checks);
        expect(t.checks.open).toBe(open);
        expect(t.student.takeALook).toBe(open);
        expect(t.review.needsAttention).toContain(open);
        expect(t.importTasks.entry).toBe(imports);
        expect(t.importTasks.title).toBe(imports);
        expect(t.backgroundTasks.title).toBe(tasks);
        expect(t.review.checkResponse).toBe(answer);
    });
});
