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
});
