import type { ComponentProps } from 'react';
import { CircleCheck, HelpCircle, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface ReviewAssessmentButtonProps extends ComponentProps<typeof Button> {
    tone: 'wrong' | 'unsure' | 'sure';
}

/** 图标和语义描边同时表达结果，主次仍由调用方的 variant 决定。 */
export function ReviewAssessmentButton({ tone, className, children, variant = 'outline', ...props }: ReviewAssessmentButtonProps) {
    const Icon = tone === 'wrong' ? RotateCcw : tone === 'unsure' ? HelpCircle : CircleCheck;
    return <Button {...props} variant={variant} data-variant={variant}
        className={cn('review-assessment-button', `review-assessment-${tone}`, 'motion-reduce:transition-none', className)}>
        <Icon aria-hidden="true" className="size-4" />{children}
    </Button>;
}
