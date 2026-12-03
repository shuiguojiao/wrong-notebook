import { splitChoiceOptions } from '@/lib/print/choice-options';
import { normalizeQuestionType } from '@/lib/question/question-type';

/** 从本题题面决定控件；无题型的旧题允许学生选一项或多项，不读取参考答案。 */
export function getReviewChoice(text: string, questionType?: string | null) {
    const type = normalizeQuestionType(questionType);
    if (type && type !== 'single_choice' && type !== 'multiple_choice') return null;
    const layout = splitChoiceOptions(text, 'review');
    if (!layout?.stem) return null;
    let kind = type;
    if (!kind && /多选|多项选择|不定项|哪些|select all|choose all/i.test(layout.stem)) kind = 'multiple_choice';
    if (!kind && /单选|单项选择|哪一?[项个种]|的一项|选[出择]一项|which one|choose one/i.test(layout.stem)) kind = 'single_choice';
    return { ...layout, kind };
}
