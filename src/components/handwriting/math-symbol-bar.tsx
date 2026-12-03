"use client";

import { useLanguage } from '@/contexts/LanguageContext';
import type { Translations } from '@/lib/translations';

type SymbolName = keyof Translations['review']['symbolNames'];

const SYMBOLS: readonly { name: SymbolName; label: string; text: string }[] = [
    { name: 'square', label: 'x²', text: '²' }, { name: 'cube', label: 'x³', text: '³' }, { name: 'sqrt', label: '√', text: '√' },
    { name: 'pi', label: 'π', text: 'π' }, { name: 'times', label: '×', text: '×' }, { name: 'divide', label: '÷', text: '÷' },
    { name: 'plusMinus', label: '±', text: '±' }, { name: 'le', label: '≤', text: '≤' }, { name: 'ge', label: '≥', text: '≥' },
    { name: 'ne', label: '≠', text: '≠' }, { name: 'degree', label: '°', text: '°' }, { name: 'angle', label: '∠', text: '∠' },
    { name: 'triangle', label: '△', text: '△' }, { name: 'perpendicular', label: '⊥', text: '⊥' }, { name: 'parallel', label: '∥', text: '∥' },
    { name: 'because', label: '∵', text: '∵' }, { name: 'therefore', label: '∴', text: '∴' },
];

interface MathSymbolBarProps {
    disabled: boolean;
    onInsert: (text: string) => void;
}

/** 打字作答的常用数学符号；按下时不抢输入框焦点，iPad 软键盘保持弹起。 */
export function MathSymbolBar({ disabled, onInsert }: MathSymbolBarProps) {
    const { t } = useLanguage();
    return <div role="group" aria-label={t.review.mathSymbols} className="review-symbol-bar">
        {SYMBOLS.map(symbol => <button key={symbol.name} type="button" disabled={disabled}
            aria-label={t.review.insertSymbol.replace('{symbol}', t.review.symbolNames[symbol.name])}
            onPointerDown={event => event.preventDefault()} onClick={() => onInsert(symbol.text)}>{symbol.label}</button>)}
    </div>;
}
