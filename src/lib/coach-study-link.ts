export const STUDY_ANCHOR = 'coach-study';

/** 打开错题详情并直接展开陌生题复测。 */
export function studyLink(errorItemId: string) {
    return `/error-items/${encodeURIComponent(errorItemId)}#${STUDY_ANCHOR}`;
}
