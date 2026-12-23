import "server-only";

import { studyRequest, parseStudy } from './prompts/coach-study';
import type { StudyInput } from '../coach-study';
import type { CoachInput } from '../chinese-coach';
import { chineseCoachRequest } from './prompts/chinese-coach';
import { parseChineseCoach, parseCoachedGrade } from './response-parser';
import type { QuestionStemInput, QuestionStemResult } from "./question-stem";
import { generateQuestionStemRequest } from "./prompts/question-stem";
import { parseQuestionStem } from "./response-parser";
import { generateMistakeCauseRequest } from "./prompts/mistake-cause";
import { parseMistakeCauses } from "./response-parser";
import { MISTAKE_CAUSE_BATCH_SIZE } from "@/lib/question/mistake-cause-backfill";
import type { MistakeCauseInput, MistakeCauseResult } from "@/lib/question/mistake-cause-backfill";
import { normalizeMistakeCause } from "@/lib/question/mistake-cause";
import { generateExamLocationRequest } from './prompts/exam-location';
import { parseExamAnswers } from './response-parser';
import type { LocateExamAnswersInput, ExamPageLocation } from '@/lib/exam/exam-photo-schema';

import type { QuestionIntegrityInput, QuestionIntegrityResult } from './integrity';
import { generateIntegrityRequest } from './prompts/integrity';
import { parseQuestionIntegrity } from './response-parser';
import { extractTokenUsage } from "./token-usage";
import { MONTHLY_TOKEN_LIMIT_CODE, runWithMonthlyTokenLimit } from "../ai-monthly-quota";
import { captureAiUsage, recordAiTokens } from "../ai-usage-context";

import type { AIService, GradeLevel, ParsedQuestion, DifficultyLevel, ReanswerQuestionResult, GeogebraAnalysisResult, MasteryEvaluationInput, MasteryEvaluationResult, AnswerGradingInput, AnswerGradingResult, TagSuggestionInput, TagSuggestionResult, CandidateTags, FigureResult } from "./types";
import type { LatexFixInput, LatexFixResult } from './latex-fix';
import type { QuestionSplitInput, QuestionSplitResult } from './question-split';
import type { TextFixInput, TextFixResult } from './text-fix';
import { generateGradeRecognitionRequest, generateAnalyzeRequest, generateSimilarQuestionRequest, generateReanswerRequest, generateGeogebraRequest, generateMasteryRequest, generateGradingRequest, generateTagSuggestRequest, generateFigureRequest, generateSvgAnimationRequest, generateSvgNarrationRequest, generateLatexFixRequest, generateQuestionSplitRequest, generateTextFixRequest } from './prompt-requests';
import { parseNarration, sanitizeSvgAnimation } from '../svg-animation';
import type { NarrationSegment } from '../svg-animation';
import { parseLatexFix } from './latex-fix';
import { getAppConfig } from '../config';
import { parseGradeRecognition, parseMasteryEvaluation, normalizeSubject, parseTagSuggestion, parseDifficultyStars, parseQuestionType, parseFigure } from './schema';
import { parseAnswerImage } from "@/lib/handwriting/image";
import { parseAnswerGrading, extractTag, parseQuestionResponse, splitKnowledgePoints } from './response-parser';
import { prefetchSubjectTags } from './tag-service';
import { createLogger } from '../logger';
import { parseErrorCode } from './error-classification';
import { normalizeMistakeStatusForSave } from '@/lib/question/mistake-status';
import { parseRecognizedGrade } from '@/lib/question/question-grade';
import { normalizeGeneratedQuestion } from './generated-question';
import { normalizeAiQuestionTags } from './knowledge-points';
import { isImageUnsupportedError, parseQuestionSplit, AI_IMAGE_NOT_SUPPORTED } from './question-split';
import { parseTextFix } from './text-fix';

const logger = createLogger('ai:base');

/** 一次补全请求：system 为系统提示词，user 为用户提示词，image 为可选图片 */
export interface CompletionImage {
    base64: string;
    mimeType?: string;
}

export type CompletionTask =
    | 'analyze'
    | 'similar'
    | 'reanswer'
    | 'geogebra'
    | 'mastery'
    | 'recognize-grade'
    | 'grading'
    | 'mistake-cause'
    | 'tag-suggest'
    | 'figure'
    | 'latex-fix'
    | 'svg-animation'
    | 'svg-narration'
    | 'question-split'
    | 'text-fix'
    | 'integrity-check';

export interface CompletionRequest {
    task: CompletionTask;
    system: string;
    user: string;
    image?: CompletionImage;
    additionalImages?: CompletionImage[];
    /** 附加在图片后的额外文字（如配图重绘时的提示） */
    extraUserText?: string;
}

/**
 * AI 提供商公共基类：实现 AIService 的业务方法。
 * 子类只需实现 providerName（日志用）和 complete（调用各自 SDK 取文本）。
 */
export abstract class BaseAIProvider implements AIService {
    protected abstract readonly providerName: string;
    protected usageProvider?: string;

    /** 传输层只交回响应元数据；提取、归属与持久化统一在基类完成。 */
    protected async reportCompletion(response: unknown, model: string, task: CompletionTask): Promise<void> {
        if (task === 'mastery') return;
        const provider = this.usageProvider ?? ({ OpenAI: 'openai', Gemini: 'gemini', Anthropic: 'anthropic', 'Azure OpenAI': 'azure' }[this.providerName] ?? this.providerName);
        await recordAiTokens({ provider, model: response && typeof response === 'object' && 'model' in response && typeof response.model === 'string' ? response.model : model, ...extractTokenUsage(response) });
    }
    protected abstract complete(request: CompletionRequest): Promise<string>;

    private completeTracked(request: CompletionRequest): Promise<string> {
        if (request.task === 'mastery') return this.complete(request);
        return captureAiUsage(() => runWithMonthlyTokenLimit(() => this.complete(request)))();
    }

    private handleBusinessError(error: unknown): void {
        if (error instanceof Error && error.message === MONTHLY_TOKEN_LIMIT_CODE) throw error;
        this.handleError(error);
    }

    protected handleError(error: unknown): void {
        logger.error({ error }, 'AI provider error');
        if (error instanceof Error) {
            if (error.message.startsWith('AI_RESPONSE_ERROR:')) {
                throw error;
            }
        }
        const code = parseErrorCode(error);
        throw new Error(code, { cause: error });
    }

    async completeQuestionStem(input: QuestionStemInput): Promise<QuestionStemResult> {
        try {
            // 沿用图片识别传输，兼容各渠道的图片格式与模型输出上限。
            const text = await this.completeTracked({ task: "analyze", ...generateQuestionStemRequest(input), image: input.image });
            return parseQuestionStem(text, input.questionText);
        } catch (error) {
            this.handleBusinessError(error);
            throw error;
        }
    }

    async checkQuestionIntegrity(input: QuestionIntegrityInput): Promise<QuestionIntegrityResult> {
        const prompt = generateIntegrityRequest(input);
        try {
            return parseQuestionIntegrity(await this.completeTracked({
                task: 'integrity-check', ...prompt, image: input.image,
                additionalImages: input.sourcePages?.map(page => page.image),
            }));
        } catch (error) {
            this.handleBusinessError(error);
            throw error;
        }
    }

    async analyzeImage(imageBase64: string, mimeType: string = "image/jpeg", language: 'zh' | 'en' = 'zh', grade?: GradeLevel | null, subject?: string | null, gradeSemester?: string | null, candidateTags?: CandidateTags, referenceText?: string | null): Promise<ParsedQuestion> {
        const config = getAppConfig();
        const tagOptions = candidateTags ? { candidateTags } : await prefetchSubjectTags(subject, grade);
        const systemPrompt = generateAnalyzeRequest(language, grade, subject, {
            customTemplate: config.prompts?.analyze,
            ...tagOptions,
        }, gradeSemester, referenceText);

        logger.box('🔍 AI Image Analysis Request', {
            provider: this.providerName,
            imageSize: `${imageBase64.length} bytes`,
            mimeType,
            language,
            grade: grade || 'all'
        });

        logger.box('📝 Full System Prompt', systemPrompt.system);

        try {
            const text = await this.completeTracked({ task: 'analyze', system: systemPrompt.system, user: systemPrompt.user, image: { base64: imageBase64, mimeType } });
            logger.box('🤖 AI Raw Response', text);
            const parsedResult = normalizeAiQuestionTags(parseQuestionResponse(text), tagOptions);
            logger.box('✅ Parsed & Validated Result', JSON.stringify(parsedResult, null, 2));
            return parsedResult;
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during AI analysis');
            this.handleBusinessError(error);
            throw error;
        }
    }

    async generateSimilarQuestion(originalQuestion: string, knowledgePoints: string[], language: 'zh' | 'en' = 'zh', difficulty: DifficultyLevel = 'medium', gradeSemester?: string | null, originalFigureSvg?: string | null): Promise<ParsedQuestion> {
        const config = getAppConfig();
        const systemPrompt = generateSimilarQuestionRequest(language, originalQuestion, knowledgePoints, difficulty, {
            customTemplate: config.prompts?.similar,
            originalFigureSvg,
        }, gradeSemester);
        const userPrompt = systemPrompt.user;

        logger.info({ provider: this.providerName, difficulty, language }, 'Generate Similar Question Request');

        try {
            const text = await this.completeTracked({ task: 'similar', system: systemPrompt.system, user: userPrompt });
            logger.box('🤖 AI Raw Response', text);
            return normalizeGeneratedQuestion(parseQuestionResponse(text));
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during question generation');
            this.handleBusinessError(error);
            throw error;
        }
    }

    async reanswerQuestion(questionText: string, language: 'zh' | 'en' = 'zh', subject?: string | null, imageBase64?: string, gradeSemester?: string | null, candidateTags?: CandidateTags): Promise<ReanswerQuestionResult> {
        const prompt = generateReanswerRequest(language, questionText, subject, { candidateTags }, gradeSemester);

        logger.info({
            provider: this.providerName,
            questionLength: questionText.length,
            subject: subject || 'auto',
            hasImage: !!imageBase64
        }, 'Reanswer Question Request');

        try {
            const text = await this.completeTracked({ task: 'reanswer', system: prompt.system, user: prompt.user, image: imageBase64 ? { base64: imageBase64 } : undefined });
            logger.debug({ rawResponse: text }, 'AI raw response');

            const wrongAnswerText = extractTag(text, "wrong_answer_text") || "";
            return normalizeAiQuestionTags({
                answerText: extractTag(text, "answer_text") || "",
                analysis: extractTag(text, "analysis") || "",
                knowledgePoints: splitKnowledgePoints(extractTag(text, "knowledge_points")),
                wrongAnswerText,
                mistakeAnalysis: extractTag(text, "mistake_analysis") || "",
                mistakeCause: normalizeMistakeCause(extractTag(text, "mistake_cause")),
                mistakeStatus: normalizeMistakeStatusForSave(extractTag(text, "mistake_status"), wrongAnswerText),
                subject: normalizeSubject(extractTag(text, "subject")),
                gradeSemester: parseRecognizedGrade(extractTag(text, "grade_semester")),
                difficultyStars: parseDifficultyStars(extractTag(text, "difficulty_stars")),
                questionType: parseQuestionType(extractTag(text, "question_type")),
            }, { candidateTags });
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during reanswer');
            this.handleBusinessError(error);
            throw error;
        }
    }

    async analyzeForGeogebra(questionText: string, answerText: string, analysis: string, previousErrors?: string): Promise<GeogebraAnalysisResult> {
        const prompt = generateGeogebraRequest(questionText, answerText, analysis, previousErrors);
        logger.info({ provider: this.providerName, questionLength: questionText.length }, 'GeoGebra Analysis Request');

        try {
            const text = await this.completeTracked({ task: 'geogebra', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'GeoGebra AI raw response');
            const parsed = extractJsonObject(text) as { suitable?: unknown; commands?: unknown; description?: unknown };
            return {
                suitable: Boolean(parsed.suitable),
                commands: Array.isArray(parsed.commands) ? parsed.commands : [],
                description: typeof parsed.description === 'string' ? parsed.description : "",
            };
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during GeoGebra analysis');
            this.handleBusinessError(error);
            throw error;
        }
    }

    async evaluateMastery(input: MasteryEvaluationInput): Promise<MasteryEvaluationResult> {
        const prompt = generateMasteryRequest(input);
        logger.info({ provider: this.providerName, historyCount: input.history.length }, 'Mastery Evaluation Request');

        try {
            const text = await this.completeTracked({ task: 'mastery', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'Mastery AI raw response');
            return parseMasteryEvaluation(text);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during mastery evaluation');
            this.handleBusinessError(error);
            throw error;
        }
    }

    async recognizeGrade(questionText: string): Promise<string | null> {
        const prompt = generateGradeRecognitionRequest(questionText);
        try {
            const text = await this.completeTracked({ task: 'recognize-grade', system: prompt.system, user: prompt.user });
            return parseGradeRecognition(text);
        } catch (error) {
            logger.error({ error }, '识别题目年级失败');
            this.handleBusinessError(error);
            throw error;
        }
    }

    async locateExamAnswers(input: LocateExamAnswersInput): Promise<ExamPageLocation> {
        const image = parseAnswerImage(input.image);
        if (!image) throw new Error('Invalid exam image');
        const prompt = generateExamLocationRequest(input);
        return parseExamAnswers(await this.completeTracked({ task: 'grading', ...prompt, image }));
    }

    private answerImages(images: string[] = []) {
        return images.map(value => {
            const parsed = parseAnswerImage(value);
            if (!parsed) throw new Error('Invalid answer image');
            return parsed;
        });
    }

    async studyChinese(input: StudyInput) {
        const [image, ...additionalImages] = this.answerImages('task' in input ? input.images : undefined);
        return parseStudy(await this.completeTracked({ task: 'grading', ...studyRequest(input), image, additionalImages }), input);
    }

    async coachChinese(input: CoachInput) {
        const [image, ...additionalImages] = this.answerImages(input.images);
        const text = await this.completeTracked({ task: 'grading', ...chineseCoachRequest(input), image, additionalImages });
        return parseChineseCoach(text, input.reference, !!image);
    }

    async gradeAnswer(input: AnswerGradingInput): Promise<AnswerGradingResult> {
        const prompt = generateGradingRequest(input);
        logger.info({ provider: this.providerName }, 'Answer Grading Request');

        const images = [...new Set([...(input.answerImage !== undefined ? [input.answerImage] : []), ...(input.answerImages ?? [])])]
            .map(value => {
                const image = parseAnswerImage(value);
                if (!image) throw new Error('Invalid answer image');
                return image;
            });
        const [image, ...additionalImages] = images;
        try {
            const text = await this.completeTracked({ task: 'grading', system: prompt.system, user: prompt.user, image, additionalImages });
            logger.debug({ rawResponse: text }, 'Grading AI raw response');
            return input.chineseCoach ? parseCoachedGrade(text, input.answerText, !!image) : parseAnswerGrading(text);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during answer grading');
            this.handleBusinessError(error);
            throw error;
        }
    }

    async classifyMistakeCauses(items: MistakeCauseInput[]): Promise<MistakeCauseResult[]> {
        if (items.length === 0) return [];
        if (items.length > MISTAKE_CAUSE_BATCH_SIZE) throw new Error("错因分类每批最多 20 题");
        try {
            const text = await this.completeTracked({ task: "mistake-cause", ...generateMistakeCauseRequest(items) });
            return parseMistakeCauses(text, items.map(item => item.id));
        } catch (error) {
            this.handleBusinessError(error);
            throw error;
        }
    }

    async suggestKnowledgeTags(input: TagSuggestionInput): Promise<TagSuggestionResult> {
        const prompt = generateTagSuggestRequest(input);
        logger.info({ provider: this.providerName, subject: input.subject, allowedTagCount: input.allowedTags.length }, 'Tag Suggestion Request');

        try {
            const text = await this.completeTracked({ task: 'tag-suggest', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'Tag suggestion AI raw response');
            return parseTagSuggestion(text, input.allowedTags);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during tag suggestion');
            this.handleBusinessError(error);
            throw error;
        }
    }

    async generateFigureSvg(imageBase64: string, mimeType: string, questionText?: string | null): Promise<FigureResult> {
        const prompt = generateFigureRequest(questionText);
        logger.info({ provider: this.providerName, imageSize: imageBase64.length }, 'Figure SVG Request');

        try {
            const text = await this.completeTracked({ task: 'figure', system: prompt.system, user: prompt.user, image: { base64: imageBase64, mimeType }, extraUserText: '请重新绘制图中题目的配图。' });
            logger.debug({ rawResponse: text }, 'Figure SVG AI raw response');
            return parseFigure(extractTag(text, "has_figure"), extractTag(text, "figure_svg"));
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during figure SVG generation');
            this.handleBusinessError(error);
            throw error;
        }
    }

    async fixLatex(input: LatexFixInput): Promise<LatexFixResult> {
        const prompt = generateLatexFixRequest(input);
        logger.info({ provider: this.providerName, fields: Object.keys(input) }, 'LaTeX Fix Request');

        try {
            const text = await this.completeTracked({ task: 'latex-fix', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'LaTeX fix AI raw response');
            return parseLatexFix(text, input);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during LaTeX fix');
            this.handleBusinessError(error);
            throw error;
        }
    }

    async generateSvgAnimation(questionText: string, answerText: string, analysis: string, figureSvg?: string | null, language: 'zh' | 'en' = 'zh'): Promise<string | null> {
        const prompt = generateSvgAnimationRequest(questionText, answerText, analysis, figureSvg, language);
        logger.info({ provider: this.providerName, questionLength: questionText.length }, 'SVG Animation Request');

        try {
            const text = await this.completeTracked({ task: 'svg-animation', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'SVG animation AI raw response');
            return sanitizeSvgAnimation(extractTag(text, "svg_animation") || text);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during SVG animation generation');
            this.handleBusinessError(error);
            throw error;
        }
    }

    async generateSvgNarration(questionText: string, answerText: string, analysis: string, svgAnimation: string, language: 'zh' | 'en' = 'zh'): Promise<NarrationSegment[] | null> {
        const prompt = generateSvgNarrationRequest(questionText, answerText, analysis, svgAnimation, language);
        logger.info({ provider: this.providerName, svgLength: svgAnimation.length }, 'SVG Narration Request');

        try {
            const text = await this.completeTracked({ task: 'svg-narration', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'SVG narration AI raw response');
            return parseNarration(extractTag(text, "narration") || text);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during SVG narration generation');
            this.handleBusinessError(error);
            throw error;
        }
    }

    async splitQuestions(input: QuestionSplitInput): Promise<QuestionSplitResult> {
        const prompt = generateQuestionSplitRequest(input);
        logger.info({ provider: this.providerName, kind: input.kind }, 'Question Split Request');
        const image = input.kind === 'image' ? { base64: input.imageBase64, mimeType: input.mimeType } : undefined;

        try {
            const text = await this.completeTracked({ task: 'question-split', system: prompt.system, user: prompt.user, image });
            logger.debug({ rawResponse: text }, 'Question split AI raw response');
            return parseQuestionSplit(text, input);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during question split');
            if (input.kind === 'image' && isImageUnsupportedError(error)) throw new Error(AI_IMAGE_NOT_SUPPORTED, { cause: error });
            this.handleBusinessError(error);
            throw error;
        }
    }

    async fixQuestionText(input: TextFixInput): Promise<TextFixResult> {
        const prompt = generateTextFixRequest(input);
        logger.info({ provider: this.providerName, questions: input.length }, 'Text Fix Request');

        try {
            const text = await this.completeTracked({ task: 'text-fix', system: prompt.system, user: prompt.user });
            logger.debug({ rawResponse: text }, 'Text fix AI raw response');
            return parseTextFix(text, input);
        } catch (error) {
            logger.error({ error, stack: error instanceof Error ? error.stack : undefined }, 'Error during text fix');
            this.handleBusinessError(error);
            throw error;
        }
    }
}

/** 从模型回复中提取 JSON 对象（兼容 markdown 代码块） */
function extractJsonObject(text: string): Record<string, unknown> {
    let jsonStr = text.trim();
    const jsonMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (jsonMatch) {
        jsonStr = jsonMatch[1].trim();
    }
    const objStart = jsonStr.indexOf('{');
    const objEnd = jsonStr.lastIndexOf('}');
    if (objStart !== -1 && objEnd !== -1) {
        jsonStr = jsonStr.substring(objStart, objEnd + 1);
    }
    return JSON.parse(jsonStr);
}
