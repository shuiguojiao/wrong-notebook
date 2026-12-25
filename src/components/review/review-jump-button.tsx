"use client";

import { useEffect, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';

/** 错因面板排在答案和解析之后；还没滚到时，留一个小按钮直达，不遮住正文。 */
export function ReviewJumpButton() {
    const { t } = useLanguage();
    const anchor = useRef<HTMLSpanElement>(null);
    const [away, setAway] = useState(false);
    useEffect(() => {
        const panel = anchor.current?.parentElement;
        if (!panel || typeof IntersectionObserver === 'undefined') return;
        // 面板露出一小截就收起按钮，避免压在错因选项上；已滚过面板时也不再提示。
        const observer = new IntersectionObserver(([entry]) => setAway(!entry.isIntersecting && entry.boundingClientRect.top > 0 && entry.boundingClientRect.height > 0),
            { rootMargin: '0px 0px -72px 0px' });
        observer.observe(panel);
        return () => observer.disconnect();
    }, []);
    return <>
        <span ref={anchor} hidden />
        {away && <Button type="button" className="review-jump min-h-11 rounded-full shadow-lg" onClick={() => {
            const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            anchor.current?.parentElement?.scrollIntoView({ block: 'end', behavior: reduced ? 'auto' : 'smooth' });
        }}>{t.review.jumpToCause}<ArrowDown className="size-4" aria-hidden="true" /></Button>}
    </>;
}
