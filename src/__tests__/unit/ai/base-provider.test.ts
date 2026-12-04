/**
 * BaseAIProvider 单元测试
 *
 * 用最小测试子类验证：14 个业务方法调用 complete 时传入的 task/system/user/image 正确；
 * 空响应抛错；异常经 handleError 后抛出。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/logger', () => ({
    createLogger: vi.fn(() => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), box: vi.fn(), divider: vi.fn() })),
}));

vi.mock('@/lib/config', () => ({
    getAppConfig: vi.fn(() => ({ aiProvider: 'test', prompts: {} })),
}));

vi.mock('@/lib/ai/tag-service', () => ({
    getMathTagsFromDB: vi.fn(() => Promise.resolve([])),
    getTagsFromDB: vi.fn(() => Promise.resolve([])),
    prefetchSubjectTags: vi.fn(() => Promise.resolve({})),
}));

import { ANSWER_IMAGE } from '../../fixtures/handwriting';
import { parseAnswerImage } from '@/lib/handwriting/image';
import { BaseAIProvider } from '@/lib/ai/base-provider';
import type { CompletionRequest } from '@/lib/ai/base-provider';

class TestProvider extends BaseAIProvider {
    protected readonly providerName = 'Test';
    complete = vi.fn<(request: CompletionRequest) => Promise<string>>();

    constructor() {
        super();
        this.complete.mockImplementation((request) => Promise.resolve(defaultResponseFor(request.task)));
    }
}

function defaultResponseFor(task: CompletionRequest['task']): string {
    switch (task) {
        case 'analyze':
            return '<question_text>题目</question_text><answer_text>答案</answer_text><analysis>解析</analysis><subject>数学</subject><knowledge_points>加法</knowledge_points><requires_image>false</requires_image>';
        case 'similar':
            return '<question_text>新题</question_text><answer_text>答案</answer_text><analysis>解析</analysis><subject>数学</subject><knowledge_points>加法</knowledge_points><requires_image>false</requires_image>';
        case 'reanswer':
            return '<answer_text>5</answer_text><analysis>相加</analysis><knowledge_points>加法</knowledge_points>';
        case 'geogebra':
            return '{"suitable":true,"commands":["a=1"],"description":"描述"}';
        case 'mastery':
            return '{"probability":80,"reason":"近期表现"}';
        case 'recognize-grade':
            return '{"gradeSemester":"四年级上"}';
        case 'grading':
            return '{"correct":true,"reason":"数值相等"}';
        case 'mistake-cause':
            return '{"items":[]}';
        case 'tag-suggest':
            return '{"tags":["加法"],"difficultyStars":2}';
        case 'figure':
            return '<has_figure>true</has_figure><figure_svg><svg xmlns="http://www.w3.org/2000/svg"/></figure_svg>';
        case 'latex-fix':
            return '<answer_text>$x$</answer_text>';
        case 'svg-animation':
            return '<svg_animation><svg xmlns="http://www.w3.org/2000/svg"/></svg_animation>';
        case 'svg-narration':
            return '<narration>[{"begin":0,"text":"第一步"}]</narration>';
        case 'question-split':
            return '{"questions":[]}';
        case 'integrity-check':
            return JSON.stringify({ image_text: '题目', same_question: 'yes', crop: 'complete', text_diffs: [], student_answer: 'not_given', student_answer_diff: '', confidence: 0.9, summary: '一致' });
        case 'text-fix':
            return '{"questions":[{"id":"q1","text":"修正后","uncertain":[]}]}';
    }
}

describe('BaseAIProvider', () => {
    let provider: TestProvider;

    beforeEach(() => {
        provider = new TestProvider();
    });

    it('核对附上题图与出处页，解析错误沿用可重试响应码', async () => {
        const image = { base64: 'QUJD', mimeType: 'image/png' };
        expect(await provider.checkQuestionIntegrity({ image, questionText: '题目', sourcePages: [{ image, regions: [{ x: 0, y: 0, width: 1, height: 1 }] }] })).toMatchObject({ sameQuestion: 'yes' });
        expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({ task: 'integrity-check', image, additionalImages: [image] }));
        provider.complete.mockResolvedValue('{}');
        await expect(provider.checkQuestionIntegrity({ image, questionText: '题目' })).rejects.toThrow('AI_RESPONSE_ERROR');
    });

    describe('analyzeImage', () => {
        it('task 为 analyze，传入 system/user/image', async () => {
            await provider.analyzeImage('QUJD', 'image/png');
            expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({
                task: 'analyze',
                system: expect.any(String),
                user: expect.any(String),
                image: { base64: 'QUJD', mimeType: 'image/png' },
            }));
        });

        it('带参考文字（题库文件文字层）时，参考文字只进入用户数据消息', async () => {
            await provider.analyzeImage('QUJD', 'image/png', 'zh', null, null, null, undefined, 'PDF 文字层，可能乱码');
            const request = provider.complete.mock.calls[0][0];
            expect(request.task).toBe('analyze');
            expect(JSON.parse(request.user).data.referenceText).toBe('PDF 文字层，可能乱码');
            expect(request.system).toContain('【参考文字');
            // 参考文字不作为系统指令注入
            expect(request.system).not.toContain('PDF 文字层，可能乱码');
        });

        it('不传参考文字时用户数据不含 referenceText 字段', async () => {
            await provider.analyzeImage('QUJD', 'image/png');
            expect(JSON.parse(provider.complete.mock.calls[0][0].user).data.referenceText).toBeUndefined();
        });

        it('空响应时抛错', async () => {
            provider.complete.mockResolvedValue('');
            await expect(provider.analyzeImage('QUJD')).rejects.toThrow();
        });

        it('异常经 handleError 后抛出', async () => {
            const err = new Error('network unreachable');
            provider.complete.mockRejectedValue(err);
            await expect(provider.analyzeImage('QUJD')).rejects.toThrow('AI_CONNECTION_FAILED');
        });
    });

    describe('generateSimilarQuestion', () => {
        it('task 为 similar，不附带图片', async () => {
            await provider.generateSimilarQuestion('原题', ['加法']);
            expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({
                task: 'similar',
                system: expect.any(String),
                user: expect.any(String),
            }));
            expect(provider.complete.mock.calls[0][0].image).toBeUndefined();
        });
    });

    describe('reanswerQuestion', () => {
        it('有图片时附带 image，无图片时不附带', async () => {
            await provider.reanswerQuestion('题目', 'zh', '数学', 'QUJD');
            expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({
                task: 'reanswer',
                image: { base64: 'QUJD' },
            }));
            provider.complete.mockClear();
            await provider.reanswerQuestion('题目');
            expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({
                task: 'reanswer',
                image: undefined,
            }));
        });
    });

    describe('analyzeForGeogebra', () => {
        it('task 为 geogebra', async () => {
            await provider.analyzeForGeogebra('题目', '答案', '解析');
            expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({ task: 'geogebra' }));
        });
    });

    describe('evaluateMastery', () => {
        it('task 为 mastery', async () => {
            await provider.evaluateMastery({ questionText: 'q', knowledgePoints: [], history: [], ruleProbability: 0.5 });
            expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({ task: 'mastery' }));
        });
    });

    describe('recognizeGrade', () => {
        it('task 为 recognize-grade', async () => {
            await provider.recognizeGrade('题目');
            expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({ task: 'recognize-grade' }));
        });
    });

    describe('gradeAnswer', () => {
        it('旧图在前合并去重，第一张为 image，其余依次进入 additionalImages', async () => {
            const second = `data:image/jpeg;base64,${btoa('\xff\xd8\xff2')}`;
            const third = `data:image/jpeg;base64,${btoa('\xff\xd8\xff3')}`;
            await provider.gradeAnswer({ questionText: 'q', answerText: 'a', userAnswer: '', answerImage: ANSWER_IMAGE, answerImages: [second, ANSWER_IMAGE, third] });
            expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({
                image: parseAnswerImage(ANSWER_IMAGE), additionalImages: [parseAnswerImage(second), parseAnswerImage(third)],
            }));
        });
        it.each([0, 1])('第 %s 张图片无效时拒绝整次请求', async index => {
            const images = [ANSWER_IMAGE, ANSWER_IMAGE]; images[index] = 'invalid';
            await expect(provider.gradeAnswer({ questionText: 'q', answerText: 'a', userAnswer: '', answerImages: images })).rejects.toThrow('Invalid answer image');
            expect(provider.complete).not.toHaveBeenCalled();
        });

        it('task 为 grading', async () => {
            await provider.gradeAnswer({ questionText: 'q', answerText: 'a', userAnswer: 'b' });
            expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({ task: 'grading' }));
        });
    });

    describe('suggestKnowledgeTags', () => {
        it('task 为 tag-suggest', async () => {
            await provider.suggestKnowledgeTags({ questionText: 'q', subject: '数学', allowedTags: [] });
            expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({ task: 'tag-suggest' }));
        });

        it('响应包含 questionType 时解析题型', async () => {
            provider.complete.mockResolvedValue('{"tags":["加法"],"difficultyStars":2,"questionType":"calculation"}');
            const result = await provider.suggestKnowledgeTags({ questionText: 'q', subject: '数学', allowedTags: ['加法'] });
            expect(result.questionType).toBe('calculation');
        });

        it('响应缺少 questionType 时返回 null', async () => {
            provider.complete.mockResolvedValue('{"tags":["加法"],"difficultyStars":2}');
            const result = await provider.suggestKnowledgeTags({ questionText: 'q', subject: '数学', allowedTags: ['加法'] });
            expect(result.questionType).toBeNull();
        });
    });

    describe('generateFigureSvg', () => {
        it('task 为 figure，附带图片和额外文字', async () => {
            await provider.generateFigureSvg('QUJD', 'image/jpeg');
            expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({
                task: 'figure',
                image: { base64: 'QUJD', mimeType: 'image/jpeg' },
                extraUserText: '请重新绘制图中题目的配图。',
            }));
        });
    });

    describe('fixLatex', () => {
        it('task 为 latex-fix', async () => {
            await provider.fixLatex({ answerText: { text: '$x$', issues: [] } });
            expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({ task: 'latex-fix' }));
        });
    });

    describe('generateSvgAnimation', () => {
        it('task 为 svg-animation', async () => {
            await provider.generateSvgAnimation('题目', '答案', '解析');
            expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({ task: 'svg-animation' }));
        });
    });

    describe('generateSvgNarration', () => {
        it('task 为 svg-narration', async () => {
            await provider.generateSvgNarration('题目', '答案', '解析', '<svg/>');
            expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({ task: 'svg-narration' }));
        });
    });

    describe('splitQuestions', () => {
        it('图片分题时附带 image', async () => {
            await provider.splitQuestions({ kind: 'image', imageBase64: 'QUJD', mimeType: 'image/png', language: 'zh' });
            expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({
                task: 'question-split',
                image: { base64: 'QUJD', mimeType: 'image/png' },
            }));
        });

        it('文字分题时不附带 image', async () => {
            await provider.splitQuestions({ kind: 'text', lines: ['第一行'], language: 'zh' });
            expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({
                task: 'question-split',
                image: undefined,
            }));
        });
    });

    describe('fixQuestionText', () => {
        it('task 为 text-fix', async () => {
            await provider.fixQuestionText([{ id: 'q1', text: '原文' }]);
            expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({ task: 'text-fix' }));
        });
    });
});


describe('批量补错因', () => {
    const item = { id: 'q1', questionText: '1+1', wrongAnswerText: '3', answerText: '2', mistakeAnalysis: '计算出错', mistakeStatus: 'wrong_attempt', subject: '数学' };
    it('统一经基类请求和按 id 解析，携带参考答案等资料与作答状态', async () => {
        const provider = new TestProvider();
        provider.complete.mockResolvedValue('{"items":[{"id":"q1","mistakeCause":"calculation"}]}');
        expect(await provider.classifyMistakeCauses([item])).toEqual([{ id: 'q1', mistakeCause: 'calculation' }]);
        expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({ task: 'mistake-cause', user: JSON.stringify([item]) }));
        expect(provider.complete.mock.calls[0][0].system).toContain('not_attempted');
    });
    it('空输入不调用，超过 20 题拒绝调用', async () => {
        const provider = new TestProvider();
        expect(await provider.classifyMistakeCauses([])).toEqual([]);
        await expect(provider.classifyMistakeCauses(Array.from({ length: 21 }, () => item))).rejects.toThrow('20');
        expect(provider.complete).not.toHaveBeenCalled();
    });
    it('上游超时经现有机制归类', async () => {
        const provider = new TestProvider();
        provider.complete.mockRejectedValue(new Error('timeout'));
        await expect(provider.classifyMistakeCauses([item])).rejects.toThrow('AI_TIMEOUT_ERROR');
    });
});


describe("补全题干基类能力", () => {
    const input = { image: { base64: "image", mimeType: "image/png" }, questionText: "见表求解", subject: "数学", language: "zh" as const };
    it("图片与题干传入 complete，返回严格解析的建议", async () => {
        const provider = new TestProvider();
        const result = { questionText: "共用条件\n\n见表求解", changed: true, needsFigure: false, note: "已补充" };
        provider.complete.mockResolvedValue(JSON.stringify(result));
        expect(await provider.completeQuestionStem(input)).toEqual(result);
        expect(provider.complete).toHaveBeenCalledWith(expect.objectContaining({ task: "analyze", image: input.image, system: expect.stringContaining("只转写印刷内容") }));
    });
    it("非法响应与上游错误经过现有错误归类", async () => {
        const provider = new TestProvider();
        provider.complete.mockResolvedValue("{}");
        await expect(provider.completeQuestionStem(input)).rejects.toThrow("AI_RESPONSE_ERROR");
        provider.complete.mockRejectedValue(new Error("timeout"));
        await expect(provider.completeQuestionStem(input)).rejects.toThrow("AI_TIMEOUT_ERROR");
    });
});
