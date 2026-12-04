import { describe, expect, it } from 'vitest';
import { needsSourceContext } from '@/lib/question/needs-source-context';

const table = '| 项目 | 数值 |\n|---|---|\n| A | 10 |';

describe('缺少图表上下文', () => {
    it.each(['表中数据', '表内数据', '下表', '上表', '表格', '统计表', '表 1', '见表', '如表所示', '图表数据', '如图', '图中', '统计图', '图示', '参见附图', '图（二）', '右图',
        'Use the TABLE below', 'As shown in Figure 1', 'Read the chart', 'See the diagram', 'Compare these tables', 'Use the graph below'])('识别图表引用：%s', questionText => {
        expect(needsSourceContext({ questionText })).toBe(true);
    });
    it.each([table, '项目 | 数值\n:--- | ---:\nA | 10', '> | 项目 | 数值 |\n> |---|---|\n> | A | 10 |'])('已有可渲染 Markdown 表格时不补原图：%s', content => {
        expect(needsSourceContext({ questionText: `请结合表中数据\n\n${content}` })).toBe(false);
    });
    it.each([{ figureSvg: '<svg />' }, { figurePreviewUrl: '/figure.png' }])('已有可显示配图时不补原图：%j', figure => {
        expect(needsSourceContext({ questionText: '如图', ...figure })).toBe(false);
    });
    it('空配图、识别标记和原图不能代替独立图表', () => {
        const item = { questionText: '表中数据', figureSvg: '  ', figurePreviewUrl: '', hasFigure: true, originalImageUrl: '/source.png' };
        expect(needsSourceContext(item)).toBe(true);
    });
    it('代码块里的表格、缺分隔行的竖线文字与禁止显示的 Markdown 图片不算图表', () => {
        for (const content of [`\`\`\`markdown\n${table}\n\`\`\``, '| A | B |\n| 1 | 2 |', '![图](/image.png)']) {
            expect(needsSourceContext({ questionText: `如图\n\n${content}` })).toBe(true);
        }
    });
    it('沿用复习题干的 OCR 回退优先级', () => {
        expect(needsSourceContext({ ocrText: 'See the figure' })).toBe(true);
        expect(needsSourceContext({ questionText: '计算 1+1', ocrText: '下表' })).toBe(false);
    });
    it.each(['计算面积', 'Find a stable value', 'Configure the variable', '', null, undefined])('普通题干不补原图：%s', questionText => {
        expect(needsSourceContext({ questionText })).toBe(false);
    });
});
