import { describe, expect, it } from "vitest";
import { MISTAKE_CAUSE_TEXT_LIMIT, toMistakeCauseInput } from "@/lib/question/mistake-cause-backfill";

const item = {
    id: "q1", questionText: "题干", wrongAnswerText: "学生错答", answerText: "参考答案",
    mistakeAnalysis: "错因分析", mistakeStatus: "wrong_attempt",
};

describe("批量补错因输入", () => {
    it("逐字段映射题目和学科，不混淆学生错答与参考答案", () => {
        expect(toMistakeCauseInput(item, "数学")).toEqual({ ...item, subject: "数学" });
    });

    it.each(["questionText", "wrongAnswerText", "answerText", "mistakeAnalysis"] as const)("%s 独立截断至 1500 字，其余资料不变", field => {
        expect(MISTAKE_CAUSE_TEXT_LIMIT).toBe(1500);
        const text = "长".repeat(1500);
        const input = { ...item, [field]: `${text}超出` };
        expect(toMistakeCauseInput(input, "数学")).toEqual({ ...item, [field]: text, subject: "数学" });
        expect(input[field]).toBe(`${text}超出`);
    });

    it("四段文本同时超长时各自截断，保留 id、状态与学科", () => {
        const input = {
            ...item, questionText: "题".repeat(1600), wrongAnswerText: "错".repeat(1600),
            answerText: "答".repeat(1600), mistakeAnalysis: "析".repeat(1600),
        };
        expect(toMistakeCauseInput(input, "数学")).toEqual({
            ...item, questionText: "题".repeat(1500), wrongAnswerText: "错".repeat(1500),
            answerText: "答".repeat(1500), mistakeAnalysis: "析".repeat(1500), subject: "数学",
        });
    });

    it("保留缺失和空文本，不补造学生作答或分析", () => {
        const input = { ...item, questionText: null, wrongAnswerText: null, answerText: "", mistakeAnalysis: null, mistakeStatus: null };
        expect(toMistakeCauseInput(input, "英语")).toEqual({ ...input, subject: "英语" });
    });
});
