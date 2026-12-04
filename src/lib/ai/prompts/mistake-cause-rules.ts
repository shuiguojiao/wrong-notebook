import { MISTAKE_CAUSES } from "@/lib/question/mistake-cause";

export const MISTAKE_CAUSE_RULES = `只填写一个英文值（${MISTAKE_CAUSES.join('、')}），或留空。根据正式错误解答分类：concept 表示概念、性质或公式理解错误；method 表示不会下手或思路错误；reading 表示看错、漏看题目条件或答非所问；calculation 表示方法正确但计算、抄写或符号出错；memory 表示字词、默写或公式记忆遗漏。
若 mistake_status 为 not_attempted，填 method；英语或语文的字词默写类填 memory。无法判断时留空。`;
