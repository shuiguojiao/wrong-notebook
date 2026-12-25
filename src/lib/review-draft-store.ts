import type { AnswerInputMode } from '@/components/handwriting/answer-input';
import type { InkHistory } from '@/lib/handwriting/strokes';
import type { GeneratedReviewVariant } from '@/lib/hooks/use-review-variants';
import type { ReviewOutcome } from '@/lib/review-session';
import type { ReviewSessionItem } from '@/types/api';

/** 一道题没提交完的作答；题面用来确认恢复时仍是同一道题。 */
export interface ReviewAnswerDraft {
    question: string;
    typedAnswer: string;
    choiceAnswer: string;
    notes: string;
    ink: InkHistory;
    photos: string[];
    mode: AnswerInputMode;
    elapsedSec: number;
}

/** 没做完的一组复习；只在同一账户、同一应用日历日恢复。 */
export interface StoredReviewSession {
    mode: 'today' | 'extra' | 'brave';
    subjectId: string;
    items: ReviewSessionItem[];
    outcomes: ReviewOutcome[];
    startedAt?: string;
}
export type StoredReviewVariants = Record<string, GeneratedReviewVariant>;

const STORE = 'entries';
/** dayKey 由服务端返回，格式为“用户:日期”，不同账户和日期互不可见。 */
export const reviewSessionKey = (dayKey: string) => `${dayKey}|session`;
export const reviewVariantsKey = (dayKey: string) => `${dayKey}|variants`;
export const reviewAnswerKey = (dayKey: string, itemId: string, variant: boolean) => `${dayKey}|${variant ? 'variant' : 'original'}|${itemId}`;

function openStore(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('review-drafts', 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
    const db = await openStore();
    try {
        return await new Promise<T | undefined>((resolve, reject) => {
            const tx = db.transaction(STORE, mode);
            const request = run(tx.objectStore(STORE));
            tx.oncomplete = () => resolve(request ? request.result : undefined);
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
        });
    } finally { db.close(); }
}

// 写入与删除依次执行，较早的保存不会在删除之后再写回。
let pending: Promise<unknown> = Promise.resolve();
function enqueue(run: (store: IDBObjectStore) => void): Promise<void> {
    if (typeof indexedDB === 'undefined') return Promise.resolve();
    // 隐私模式或空间不足时只是没有草稿，不影响继续作答。
    const next = pending.then(() => transact('readwrite', run)).then(() => undefined, () => undefined);
    pending = next;
    return next;
}

/** 浏览器存储偶尔不响应，读取最多等 1.5 秒，超时按没有草稿处理。 */
export async function readReviewDraft<T>(key: string): Promise<T | undefined> {
    if (typeof indexedDB === 'undefined') return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            pending.then(() => transact<T>('readonly', store => store.get(key) as IDBRequest<T>)),
            new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), 1500); }),
        ]);
    } catch {
        return undefined;
    } finally { clearTimeout(timer); }
}

export const writeReviewDraft = (key: string, value: ReviewAnswerDraft | StoredReviewSession | StoredReviewVariants) => enqueue(store => { store.put(value, key); });
export const deleteReviewDraft = (key: string) => enqueue(store => { store.delete(key); });

/** 只留当前账户当天的草稿，手写和照片不会越积越多。 */
export const purgeReviewDrafts = (dayKey: string) => enqueue(store => {
    const request = store.getAllKeys();
    request.onsuccess = () => {
        for (const key of request.result) if (!String(key).startsWith(`${dayKey}|`)) store.delete(key);
    };
});

/** 退出登录或删除账户时清空，避免下一位使用者看到。 */
export const clearReviewDrafts = () => enqueue(store => { store.clear(); });
