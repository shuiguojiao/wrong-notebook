import { describe, expect, it } from "vitest";
import { generateQuestionStemRequest } from "@/lib/ai/prompts/question-stem";
import { parseQuestionStem } from "@/lib/ai/response-parser";

const result = { questionText: "共用条件\n\n| 项目 | 数据 |\n| --- | --- |\n| A | 2 |\n\n（2）结合表中数据求解", changed: true, needsFigure: false, note: "补充了共用表格" };

describe("补全题干解析与提示词", () => {
    it.each([JSON.stringify(result), `说明\n\`\`\`json\n${JSON.stringify(result)}\n\`\`\``, `<think>推理</think>${JSON.stringify(result)}`])("容忍包裹文字、围栏与思考标签，保留 Markdown 表格", text => {
        expect(parseQuestionStem(text, "旧题干")).toEqual(result);
    });
    it.each(["", "{}", '{"questionText":"被截断', JSON.stringify({ ...result, changed: "true" }), JSON.stringify({ ...result, needsFigure: undefined }), JSON.stringify({ ...result, questionText: "  " }), JSON.stringify({ ...result, note: "字".repeat(61) })])("拒绝非法输出 %s", text => {
        expect(() => parseQuestionStem(text, "旧题干")).toThrow("AI_RESPONSE_ERROR");
    });
    it("未变化时保留原文，相同原文也不产生可采用建议", () => {
        expect(parseQuestionStem(JSON.stringify({ ...result, changed: false }), "原文\n ")).toMatchObject({ changed: false, questionText: "原文\n " });
        expect(parseQuestionStem(JSON.stringify(result), result.questionText).changed).toBe(false);
    });
    it("提示词保留印刷转写、共用表格、小问边界、缺图及完整题规则", () => {
        const input = { image: { base64: "image" }, questionText: "（2）见表", subject: "数学", language: "zh" as const, regions: [{ x: 0.1, y: 0.2, width: 0.4, height: 0.3 }] };
        const prompt = generateQuestionStemRequest(input);
        for (const rule of ["只转写印刷内容", "忽略学生手写作答、老师批改痕迹和分数", "本小问原有文字保持原样", "不要把其他小问的文字带进来", "不写答案和解析", "Markdown 表格", "表头分隔行", "所有单元格", "单位和注释", "[?]", "结构说明 + 简化表格 + 注释", "needsFigure=true", "changed=false", "≤60 字", "本小问在此区域", "空行"]) expect(prompt.system).toContain(rule);
        expect(JSON.parse(prompt.user)).toMatchObject({ regions: input.regions, questionText: input.questionText, subject: "数学" });
        expect(generateQuestionStemRequest({ ...input, language: "en" }).system).toContain("英文");
    });
});
