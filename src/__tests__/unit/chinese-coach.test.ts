import { describe, expect, it } from 'vitest';
import { parseChineseCoach } from '@/lib/ai/response-parser';
import { canCoach, readCoachLog } from '@/lib/chinese-coach';

describe('语文教练', () => {
    const feedback = { focus: 'reasoning', observation: '有依据', status: 'revise', question: '原因呢？', hint: '前一句', transcription: '' };
    const reference = '动作变化写出好奇心';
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
