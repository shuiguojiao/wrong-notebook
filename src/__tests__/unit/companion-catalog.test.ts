import { describe, expect, it } from 'vitest';
import { getCompanionTemplate, isCompanionKey, matchCompanionKeys } from '@/lib/companion/catalog';
import { chineseLessons } from '@/lib/companion/chinese-lessons';
import { englishLessons } from '@/lib/companion/english-lessons';
import { mathLessons } from '@/lib/companion/math-lessons';
import type { CompanionSubject } from '@/lib/companion/types';

const lessons = [...chineseLessons, ...englishLessons, ...mathLessons];
const source = { tags: [], question: '', cause: null, lesson: null };

describe('伙伴课堂课例和回信', () => {
    it('课例编号不重复，双语共用学科、正确项和纪念品，每课有线索、订正及另一情境的回信', () => {
        expect(new Set(lessons.map(item => item.key)).size).toBe(lessons.length);
        for (const { key, subject, correct, souvenir } of lessons) {
            expect(isCompanionKey(key)).toBe(true);
            for (const language of ['zh', 'en'] as const) {
                const template = getCompanionTemplate(key, language)!;
                expect(template).toMatchObject({ key, subject, correct, souvenir });
                expect(template.options).toHaveLength(2);
                expect(template.options[0]).not.toEqual(template.options[1]);
                expect(template.letter.length).toBeGreaterThanOrEqual(2);
                expect(template.letter.join('')).not.toContain(template.question);
                expect(template.letter.join('')).not.toContain('前天');
                expect(template.draft.length).toBeGreaterThan(0);
                expect(template.correction.length).toBeGreaterThan(0);
                expect(template.draft).not.toEqual(template.correction);
                const copy = [template.title, template.topic, template.question, template.ask, template.tip, template.reaction,
                    template.hint, ...template.options, ...template.draft, ...template.correction, ...template.letter];
                expect(copy.every(line => line.trim().length > 0), key).toBe(true);
                expect(template).not.toHaveProperty('match');
                expect(template).not.toHaveProperty('strategies');
            }
        }
    });

    it('插旗草稿、订正和挂照片回信共用同一个间隔规则', () => {
        const lesson = getCompanionTemplate('flags', 'zh')!;
        expect(lesson.flags).toBe(true);
        expect(lesson.options[lesson.correct]).toContain('起点');
        expect(lesson.draft[0]).toContain('4（面）');
        expect(lesson.correction).toEqual(['12 ÷ 3 = 4（段）', '4 + 1 = 5（面）']);
        expect(lesson.letter.join('')).toContain('5 张照片');
        expect(lessons.filter(item => item.flags).map(item => item.key)).toEqual(['flags']);
    });

    it('未定义的编号不回退到别的课程', () => {
        for (const key of ['', '__proto__', 'constructor', 'FLAGS', 'unknown']) {
            expect(isCompanionKey(key)).toBe(false);
            expect(getCompanionTemplate(key, 'en')).toBeUndefined();
        }
    });
});

describe('从学科、知识点和错因选伙伴课', () => {
    const examples: [CompanionSubject, string, string][] = [
        ['math', '植树问题', 'flags'], ['math', '数轴', 'distance'], ['math', '绝对值的化简与计算', 'distance'],
        ['math', '含分母的一元一次方程', 'denominator'], ['math', '整式的加减', 'terms'], ['math', '方程与方程的解', 'equation'],
        ['math', '分段计费与方案选择', 'fare'], ['math', '有理数的加减乘除混合运算', 'order'],
        ['math', '乘方的运算与符号规律', 'powers'], ['math', '单位换算', 'units'],
        ['chinese', '主旨与情感', 'reading'], ['chinese', '字音字形', 'sound'], ['chinese', '文言文阅读', 'classical'],
        ['chinese', '词句理解与赏析', 'metaphor'], ['chinese', '错别字', 'characters'],
        ['english', '一般过去时', 'past'], ['english', '过去式', 'past'], ['english', '动词不定式', 'infinitive'], ['english', '固定搭配', 'phrase'],
        ['english', '介词', 'phrase'], ['english', '名词单复数', 'plural'], ['english', '一般现在时动词第三人称单数', 'third-person'],
        ['english', '阅读理解', 'clue'], ['english', '不定冠词a/an用法', 'article'],
    ];
    it.each(examples)('%s 标签 %s 优先匹配 %s', (subject, tag, key) => {
        const matches = matchCompanionKeys({ ...source, subject, tags: [tag] });
        expect(matches[0]).toBe(key);
        expect(matches.every(k => getCompanionTemplate(k, 'zh')?.subject === subject)).toBe(true);
    });

    it('同科多条线索按匹配程度排序，重复标签不产生重复课例', () => {
        const keys = matchCompanionKeys({ subject: 'english', tags: ['一般过去时', '一般过去时', '介词'],
            question: 'Yesterday I went to the park.', lesson: '先看 yesterday，再看动词', cause: 'memory' });
        expect(keys).toEqual(['past', 'phrase']);
    });

    it('可从题面或下次注意识别方法，不把原文带入课程', () => {
        const [key] = matchCompanionKeys({ ...source, subject: 'math', question: '河堤每隔 6 米种一棵树，两头都种。' });
        expect(key).toBe('flags');
        expect(JSON.stringify(getCompanionTemplate(key, 'zh'))).not.toContain('河堤');
        expect(matchCompanionKeys({ ...source, subject: 'math', lesson: '先去分母' })).toEqual(['denominator']);
    });

    it('只有匹配到有依据的同科方法才给出候选，缺少线索时不硬凑', () => {
        expect(matchCompanionKeys({ ...source, subject: 'english', tags: ['数轴'] })).toEqual([]);
        expect(matchCompanionKeys({ ...source, subject: 'math', cause: 'concept' })).toEqual(['distance']);
        expect(matchCompanionKeys({ ...source, subject: 'math', cause: 'calculation' })).toEqual(['order']);
        expect(matchCompanionKeys({ ...source, subject: 'math', cause: 'calculation', tags: ['合并同类项'] })).toEqual(['terms']);
        expect(matchCompanionKeys({ ...source, subject: 'chinese', cause: 'reading' })).toEqual(['reading']);
        expect(matchCompanionKeys({ ...source, subject: 'english', cause: 'reading' })).toEqual(['clue']);
    });
});
