/** 伙伴课堂使用审核过的双语范例，只保存稳定的模板编号。 */
export type CompanionSubject = 'math' | 'chinese' | 'english';
export type Souvenir = 'flag' | 'star' | 'plane' | 'plant' | 'book' | 'pencil' | 'apple' | 'sun';

export interface CompanionEntry {
    dayKey: string;
    title: string;
    tip: string;
    subject: CompanionSubject;
    souvenir: Souvenir;
    opensOn: string;
    read: boolean;
    letter: string[] | null;
    flags?: boolean;
}

export interface CompanionSnapshot {
    today: string;
    offers: CompanionTemplate[];
    entries: CompanionEntry[];
}

export interface CompanionTemplate {
    key: string;
    subject: CompanionSubject;
    souvenir: Souvenir;
    title: string;
    topic: string;
    question: string;
    prompt?: string;
    draft: string[];
    ask: string;
    options: [string, string];
    correct: 0 | 1;
    hint: string;
    correction: string[];
    reaction: string;
    tip: string;
    letter: string[];
    /** 仅“路边插旗”展示 0、3、6、9、12 米五个可点按的路标。 */
    flags?: boolean;
}
