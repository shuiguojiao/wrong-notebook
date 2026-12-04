import { describe, expect, it, vi } from 'vitest';
import ReviewPage from '@/app/review/page';

const mocks = vi.hoisted(() => ({ redirect: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));

describe('旧复习入口', () => {
    it('直接重定向到今天页', () => {
        const redirected = new Error('重定向');
        mocks.redirect.mockImplementationOnce(() => { throw redirected; });
        expect(() => ReviewPage()).toThrow(redirected);
        expect(mocks.redirect).toHaveBeenCalledWith('/');
    });
});
