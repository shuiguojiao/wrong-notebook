import { expect, it } from 'vitest';
import { parseStudy, studyRequest } from '@/lib/ai/prompts/coach-study';
import { reflectionDraft, storedStudies } from '@/lib/coach-study';

const input = { language: 'zh' as const, question: '原来的一段材料与问题，限定选两人并陈述理由。', original: '甲', reference: '甲乙', reflection: '看漏了', past: [] };
const report = { verdict: 'partial', evidence: '选甲', gap: '人数', action: '圈数', task: '甲乙丙三位学生中，两位参加比赛，请选出两人并说明理由。' };
it('只预填反思，不带入教师附注', () => {
    expect(reflectionDraft('来源。学生反思：漏答\n老师版附注：参考')).toBe('漏答');
    expect(reflectionDraft(null)).toBe('');
});
it('拒绝重复题、泄题、畸形历史', () => {
    expect(parseStudy(JSON.stringify(report), input)).toEqual(report);
    for (const task of [input.question, report.task + '参考答案：甲', '']) {
        expect(() => parseStudy(JSON.stringify({ ...report, task }), input)).toThrow();
    }
    expect(() => parseStudy(JSON.stringify(report), { ...input, past: [report.task] })).toThrow();
    expect(storedStudies.safeParse('[{}]').success).toBe(false);
});
it('批改仅依据新题与独立作答', () => {
    const attempt = { language: 'zh' as const, task: report.task, answer: '乙' };
    expect(JSON.parse(studyRequest(attempt).user)).toEqual(attempt);
    expect(() => parseStudy(JSON.stringify(report), attempt)).toThrow();
});
