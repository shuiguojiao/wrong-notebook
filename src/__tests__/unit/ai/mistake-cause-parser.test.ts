import { describe, expect, it } from "vitest";
import { parseMistakeCauses } from "@/lib/ai/response-parser";
import { generateMistakeCauseRequest } from "@/lib/ai/prompts/mistake-cause";
import { DEFAULT_ANALYZE_TEMPLATE } from "@/lib/ai/prompts/analyze";
import { MISTAKE_CAUSE_RULES } from "@/lib/ai/prompts/mistake-cause-rules";

const parse = (items: unknown[], ids = ["a", "b", "c"]) => parseMistakeCauses(JSON.stringify({ items }), ids);
describe("错因批量分类解析", () => {
    it("按 id 对应乱序响应并忽略未知 id，缺项留空", () => {
        expect(parse([{ id: "b", mistakeCause: "memory" }, { id: "alien", mistakeCause: "method" }, { id: "a", mistakeCause: "reading" }])).toEqual([
            { id: "a", mistakeCause: "reading" }, { id: "b", mistakeCause: "memory" }, { id: "c", mistakeCause: null },
        ]);
    });
    it.each(["unknown", "计算粗心", "CONCEPT", "", null, 12, {}, ["method"]])("非法值 %j 留空", value => {
        expect(parse([{ id: "a", mistakeCause: value }], ["a"])).toEqual([{ id: "a", mistakeCause: null }]);
    });
    it("重复 id、缺少分类、无效行均留空", () => {
        expect(parse([{ id: "a", mistakeCause: "concept" }, { id: "a", mistakeCause: "method" }, { id: "b" }, null, "c"])).toEqual([
            { id: "a", mistakeCause: null }, { id: "b", mistakeCause: null }, { id: "c", mistakeCause: null },
        ]);
    });
    it("兼容 JSON 代码块，拒绝无效顶层响应", () => {
        expect(parseMistakeCauses('```json\n{"items":[]}\n```', ["a"])).toEqual([{ id: "a", mistakeCause: null }]);
        expect(() => parseMistakeCauses('{"other":[]}', ["a"])).toThrow("AI_RESPONSE_ERROR");
    });
    it("识题与补分类复用同一份完整规则", () => {
        expect(DEFAULT_ANALYZE_TEMPLATE).toContain(MISTAKE_CAUSE_RULES);
        expect(generateMistakeCauseRequest([]).system).toContain(MISTAKE_CAUSE_RULES);
    });
    it("补分类携带参考答案，按专用口径尽量判断且不编造作答，识题保持原规则", () => {
        const item = {
            id: "a", questionText: "化简 2(a-2b)-3(-2a+b)", wrongAnswerText: "8a-b",
            answerText: "8a-7b", mistakeAnalysis: null, mistakeStatus: "wrong_attempt", subject: "数学",
        };
        const request = generateMistakeCauseRequest([item]);
        expect(JSON.parse(request.user)).toEqual([item]);
        expect(request.system).toContain("answerText 是参考答案");
        expect(request.system).toContain("有学生错答且有参考答案时，比较二者");
        expect(request.system).toContain("选择最可能的一项错因，不要因为“不完全确定”而留空");
        expect(request.system).toContain("只有在没有学生错答、也没有错因分析时才留空");
        expect(request.system).toContain("若 mistake_status 为 not_attempted，仍填 method");
        expect(request.system).toContain("不编造学生作答，不把参考答案当作学生作答");
        expect(DEFAULT_ANALYZE_TEMPLATE).toContain("无法判断时留空");
        expect(DEFAULT_ANALYZE_TEMPLATE).not.toContain("批量补分类专用判定");
    });
});
