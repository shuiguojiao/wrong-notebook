import { describe, expect, it } from 'vitest';
import { parseChineseCoach, parseCoachedGrade } from '@/lib/ai/response-parser';
import { coachLevel, canCoach, readCoachLog } from '@/lib/chinese-coach';

describe('语文教练', () => {
    const feedback = { focus: 'reasoning', observation: '有依据', status: 'revise', question: '原因呢？', hint: '前一句', transcription: '' };
    const reference = '动作变化写出好奇心';
    it.each([[true, 'complete', 'excellent'], [true, 'revise', 'improve'], [false, 'revise', 'rethink'], [true, 'missing', 'neutral']] as const)(
        '首答 %s，点评 %s 显示 %s', (correct, status, level) => {
            const result = parseCoachedGrade(JSON.stringify({ correct, reason: '判题', coach: { ...feedback, status } }), reference, false);
            expect(coachLevel(result.coach!, result.correct)).toBe(level);
            expect(result.correct).toBe(status === 'missing' ? null : correct);
        });
    it('不采纳泄题点评，缺少手写转写时不判对', () => {
        const grade = { correct: true, reason: '判题' };
        expect(parseCoachedGrade(JSON.stringify({ ...grade, coach: { ...feedback, hint: reference } }), reference, false)).toEqual(grade);
        expect(parseCoachedGrade(JSON.stringify({ ...grade, coach: feedback }), reference, true)).toMatchObject({ correct: null, unreadable: true });
        expect(readCoachLog(JSON.stringify({ start: feedback, firstCorrect: true, hinted: true, revision: '缺对照' }))).toBeNull();
    });
    it('按学科和题型筛选', () => {
        expect(canCoach({ subject: { name: '语文' }, questionType: 'reading' })).toBe(true);
        expect(canCoach({ subject: { name: '语文' }, questionType: 'single_choice' })).toBe(false);
        expect(canCoach({ subject: { name: '数学' } })).toBe(false);
    });
    it('拒绝缺失追问、泄露参考答案和漏识别的响应', () => {
        expect(parseChineseCoach(JSON.stringify(feedback), reference, false)).toEqual(feedback);
        expect(() => parseChineseCoach(JSON.stringify({ ...feedback, question: '' }), reference, false)).toThrow();
        expect(() => parseChineseCoach(JSON.stringify({ ...feedback, hint: reference }), reference, false)).toThrow();
        expect(() => parseChineseCoach(JSON.stringify(feedback), reference, true)).toThrow();
        expect(readCoachLog('invalid')).toBeNull();
    });
});
