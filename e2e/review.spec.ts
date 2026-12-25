import { test, expect, type Page } from './support/fixtures';
import { ADMIN_PASSWORD } from './helpers';

async function login(page: Page, path = '/login') {
    await page.goto(path);
    await page.getByLabel(/邮箱|Email/).fill('admin@localhost');
    await page.getByLabel(/^密码$|^Password$/).fill(ADMIN_PASSWORD);
    await page.getByRole('button', { name: /登录|Login/ }).click();
    await page.waitForURL('**/', { timeout: 15000 });
}

test('旧复习登录回调回到今天页', async ({ page }) => {
    await login(page, '/login?callbackUrl=%2Freview');
    await expect(page).toHaveURL(new URL('/', page.url()).href);
});

test('收集册切换成就页签后显示已获得计数，刷新保留页签', async ({ page }) => {
    await login(page);
    await page.route('**/api/user', async route => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...await response.json(), rewardsEnabled: true } });
    });
    await page.route('**/api/rewards/badges', route => route.fulfill({ json: { badges: [] } }));
    await page.goto('/collection');
    await page.getByRole('tab', { name: '成就', exact: true }).click();
    await expect(page).toHaveURL(/tab=badges/);
    await expect(page.getByText('已获得 0 / 16 枚', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('tab', { name: '成就', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('已获得 0 / 16 枚', { exact: true })).toBeVisible();
});

test('收集册切到趣味贴纸显示收集计数', async ({ page }) => {
    await login(page);
    await page.route('**/api/user', async route => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...await response.json(), rewardsEnabled: true } });
    });
    await page.route('**/api/rewards/fun-stickers', route => route.fulfill({ json: { stickers: [], sets: [] } }));
    await page.goto('/collection');
    await page.getByRole('tab', { name: '趣味贴纸', exact: true }).click();
    await expect(page).toHaveURL(/tab=fun/);
    await expect(page.getByText('已收集 0 / 36 张', { exact: true })).toBeVisible();
});

test('做错的题按计划出现在今日复习中，首页显示今天要复习数量', async ({ page }) => {
    test.setTimeout(60000);
    await login(page);

    // 用化学学科：其他用例按「数学」查找错题本，名称匹配为子串匹配
    const notebookRes = await page.request.post('/api/notebooks', {
        data: { name: `复习测试-${Date.now()}`, stage: 'junior_high', subjectKey: 'chemistry' },
    });
    expect(notebookRes.ok()).toBeTruthy();
    const notebook = await notebookRes.json();
    const questionText = `水的化学式是什么？${Date.now() % 1000}`;
    const itemRes = await page.request.post('/api/error-items', {
        data: { subjectId: notebook.id, questionText, answerText: 'H₂O', analysis: '两个氢原子和一个氧原子。', knowledgePoints: ['化学式'] },
    });
    expect(itemRes.ok()).toBeTruthy();
    const item = await itemRes.json();

    // 七天前做错：已超过方法型首轮窗口上限，确保题目到期
    const takenAt = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const recordRes = await page.request.post('/api/practice/record', {
        data: { errorItemId: item.id, result: 'wrong', source: 'manual', takenAt },
    });
    expect(recordRes.ok()).toBeTruthy();

    try {
        await page.goto('/');
        await expect(page.getByRole('heading', { name: '今天要复习', exact: true })).toBeVisible({ timeout: 15000 });
        await expect(page.getByRole('link', { name: /^(开始复习|先做 10 题)/ })).toBeVisible();
        await expect(page.getByTestId('today-entry-toggle')).toHaveAttribute('aria-expanded', 'false');
        await page.goto('/review?legacy=1');
        await expect(page).toHaveURL(new URL('/', page.url()).href);
        const list = page.locator('#today-questions');
        await expect(page.locator('section[aria-label="今天要复习"] button[aria-controls="today-questions"]')).toHaveCount(0);
        await expect(list.locator('summary')).toContainText((page.viewportSize()?.width ?? 0) >= 768 ? '今天的' : '看看是哪');
        if (await list.getAttribute('open') === null) await list.locator('summary').click();
        const showAll = list.getByRole('button', { name: /查看全部/ });
        if (await showAll.count()) await showAll.click();
        const entry = page.locator('ol li').filter({ hasText: questionText });
        await expect(entry).toBeVisible();
        await expect(entry.getByRole('link')).toHaveAttribute('href', `/error-items/${item.id}`);
        await expect(entry).not.toContainText('轮');
        await expect(entry.getByRole('button', { name: '再练一道' })).toHaveCount(0);
    } finally {
        expect((await page.request.delete(`/api/error-items/${item.id}/delete`)).ok()).toBeTruthy();
        expect((await page.request.delete(`/api/notebooks/${notebook.id}`)).ok()).toBeTruthy();
    }
});


// 界面用例拦截 AI 与记录接口；归属、来源及调度恢复由集成测试覆盖。
const triangle = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 230" width="400" height="230">
  <path d="M90 35V185H330Z" fill="#eff6ff" stroke="#34456a" stroke-width="2.5"/>
  <path d="M90 173H102V185" fill="none" stroke="#34456a" stroke-width="1.5"/>
  <g font-family="sans-serif" font-size="16" fill="#273551">
    <text x="78" y="26">A</text><text x="71" y="204">O</text><text x="334" y="203">B</text>
    <text x="40" y="117">2 cm</text><text x="180" y="212">4 cm</text>
  </g>
</svg>`;

async function mockReview(page: Page, empty = false) {
    await page.route('**/api/review/due**', route => route.fulfill({ json: { dailyMinutes: 30, consumedMinutes: 0, remainingMinutes: 30, estimatedMinutes: empty ? 0 : 4, tomorrowMinutes: 4, todayDurationSec: 0, todayReviewed: 0, backlogHint: false, dayKey: 'review-ui:2026-11-08', items: empty ? [] : [
        { id: 'review-ui', estimatedSec: 240, subjectId: 'math', subjectName: '数学', questionPreview: '求 1+1', questionPreviewMarkdown: '求 $1+1$', nextReviewAt: '2026-11-08T00:00:00Z' },
    ] } }));
    await page.route('**/api/error-items/review-ui', route => route.fulfill({ json: {
        id: 'review-ui', questionText: '求 1+1', answerText: '2', analysis: '相加得到 2', wrongAnswerText: '3', originalImageUrl: '',
    } }));
    await page.route('**/api/practice/grade', route => route.fulfill({ json: { correct: true, reason: '答案一致' } }));
    await page.route('**/api/practice/record', route => {
        const saved = route.request().postDataJSON();
        return route.fulfill({ json: {
            id: 'review-ui-record', result: saved.result, source: saved.source, mistakeLesson: saved.mistakeLesson,
            durationSec: 125, reviewPlan: { stage: 1, nextReviewAt: '2026-11-10T00:00:00Z' },
        } });
    });
    await page.route('**/api/review/undo?*', route => route.fulfill({ json: { success: true } }));
}

test('手机专注复习：空提交提示、一步确认和最后一题撤销', async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await mockReview(page);
    await page.goto('/');
    const subjectRow = page.locator('section[aria-label="今天要复习"] ul a');
    await expect(subjectRow).toHaveAttribute('href', '/review/session?subjectId=math&autostart=1');
    await expect(subjectRow.getByRole('img', { name: '已复习 0 题，应复习 1 题', exact: true })).toHaveText('0/1');
    await expect(subjectRow.getByRole('checkbox')).toHaveCount(0);
    await page.locator('#today-questions summary').click();
    await expect(page.locator('ol .katex')).toBeVisible();
    await page.getByRole('link', { name: '开始复习', exact: true }).click();
    const current = () => page.locator('[data-review-question]:visible');
    await expect(current()).toContainText('第 1 / 1 题');
    await expect(page.getByRole('navigation')).toHaveCount(0);
    const submit = page.getByRole('button', { name: '核对答案', exact: true }).filter({ visible: true });
    await expect(submit).toBeEnabled();
    await submit.click();
    // Next 的路由播报也是 role=alert，按文字筛出表单提示
    await expect(page.getByRole('alert').filter({ hasText: '请先填写答案、手写作答或添加照片' })).toBeVisible();
    await page.getByRole('tab', { name: '打字', exact: true }).click();
    await page.getByLabel('我的答案', { exact: true }).fill('2');
    await submit.click();
    await expect(current()).toContainText('做对了');
    await expect(current().getByRole('button', { name: '跳过', exact: true })).toHaveCount(0);
    await expect(current().locator('details').filter({ hasText: '详细解析' })).not.toHaveAttribute('open');
    await current().locator('summary').filter({ hasText: '再练一道' }).click();
    await expect(current().getByRole('link', { name: '再练一道' })).toBeVisible();
    await current().getByRole('button', { name: '还不太熟', exact: true }).click();
    await expect(page.getByRole('heading', { name: '这一组做完啦' })).toBeVisible();
    await expect(page.locator('ol:visible .katex')).toBeVisible();
    await expect(page.locator('dd:visible')).toHaveText(['1', '0', '–']);
    await expect(page.getByText('1 题 · 用了 3 分钟', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '再来一组 · 还剩 1 题', exact: true })).toBeVisible();
    const undoRequest = page.waitForRequest(request => request.url().includes('/api/review/undo?') && request.method() === 'DELETE');
    await page.getByRole('button', { name: '撤销复习结果', exact: true }).click();
    expect((await undoRequest).url()).toContain('recordId=review-ui-record');
    await expect(current()).toContainText('做对了');
    await expect(current().getByRole('button', { name: '还不太熟', exact: true })).toBeEnabled();
    await expect(page.getByRole('heading', { name: '这一组做完啦' })).toHaveCount(0);
});

test('iPad 判错时在结果标题下显示第一处错误便签', async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 1180, height: 820 });
    await mockReview(page);
    await page.route('**/api/practice/grade', route => route.fulfill({ json: {
        correct: false, reason: '计算结果错误', firstMistake: '第 1 步 1+1 应为 2',
    } }));
    await page.goto('/review/session');
    await page.getByRole('tab', { name: '打字', exact: true }).click();
    await page.getByLabel('我的答案', { exact: true }).fill('1+1=3');
    await page.getByRole('button', { name: '核对答案', exact: true }).filter({ visible: true }).click();
    const note = page.locator('[data-paper="note"]').filter({ has: page.getByRole('heading', { name: '第一处错在这里', exact: true }) });
    await expect(note).toBeVisible();
    await expect(note).toContainText('第 1 步 1+1 应为 2');
    await expect(page.locator('dl [data-kind]')).toHaveCount(3);
});

for (const [width, height] of [[1180, 820], [820, 1180], [390, 844]] as const) {
    test(`${width}px 做错后参考答案不被错因面板挡住，可一键跳到错因`, async ({ page }) => {
        await login(page);
        await page.setViewportSize({ width, height });
        await mockReview(page);
        await page.route('**/api/practice/grade', route => route.fulfill({ json: { correct: false, reason: '计算结果错误', firstMistake: '第 1 步 1+1 应为 2' } }));
        await page.goto('/review/session');
        await page.getByRole('tab', { name: '打字', exact: true }).click();
        await page.getByLabel('我的答案', { exact: true }).fill('1+1=3');
        await page.getByRole('button', { name: '核对答案', exact: true }).filter({ visible: true }).click();
        const reference = page.locator('dl [data-kind="standard"]');
        // 参考答案中心点上最顶层的元素必须仍在参考答案内，既在屏幕内也没有被盖住。
        await expect.poll(() => reference.evaluate(element => {
            const box = element.getBoundingClientRect();
            const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
            return !!top && element.contains(top);
        })).toBe(true);
        const jump = page.getByRole('button', { name: '选错因，继续', exact: true });
        const cause = page.getByRole('button', { name: '审题出错', exact: true });
        // 撤回提示消失后才显示跳转按钮。
        await expect(page.getByRole('button', { name: '撤回，继续写', exact: true })).toHaveCount(0);
        if (await jump.isVisible()) await jump.click();
        await expect(cause).toBeInViewport({ ratio: 1 });
        await cause.click();
        await page.getByRole('button', { name: '明天再见', exact: true }).click();
        await expect(page.getByText('刚才有 1 题没做对，趁热再试一次？')).toBeVisible();
    });
}

test('写到一半刷新后恢复笔迹和文字，返回后清除', async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 1180, height: 820 });
    await mockReview(page);
    page.on('dialog', dialog => dialog.accept());
    await page.goto('/review/session');
    const paper = page.locator('[data-review-question]:visible canvas').first();
    const box = (await paper.boundingBox())!;
    await page.mouse.move(box.x + 60, box.y + 60);
    await page.mouse.down();
    await page.mouse.move(box.x + 160, box.y + 120, { steps: 8 });
    await page.mouse.up();
    await page.getByRole('tab', { name: '打字', exact: true }).click();
    await page.getByLabel('我的答案', { exact: true }).fill('写到一半');
    await expect(page.getByText('手写里也有内容')).toBeVisible();
    await page.waitForTimeout(700);
    await page.reload();
    await expect(page.getByText('已恢复上次没写完的答案')).toBeVisible();
    await expect(page.getByLabel('我的答案', { exact: true })).toHaveValue('写到一半');
    await expect(page.getByText('手写里也有内容')).toBeVisible();
    await page.getByRole('button', { name: '返回', exact: true }).click();
    await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: '确认', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto('/review/session');
    await expect(page.getByRole('button', { name: '不会做', exact: true })).toBeVisible();
    await expect(page.locator('.review-other-drafts')).toHaveCount(0);
});

test('保存失败停留判题页，可重新确认', async ({ page }) => {
    await login(page);
    await mockReview(page);
    await page.route('**/api/practice/record', route => route.fulfill({ status: 500, json: { message: '保存失败' } }));
    await page.goto('/review/session');
    await page.getByRole('tab', { name: '打字', exact: true }).click();
    await page.getByLabel('我的答案', { exact: true }).fill('2');
    await page.getByRole('button', { name: '核对答案', exact: true }).filter({ visible: true }).click();
    await page.getByRole('button', { name: '还不太熟', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: '保存' })).toBeVisible();
    await expect(page.getByRole('button', { name: '会了，下一题', exact: true })).toBeEnabled();
    await expect(page.locator('[data-review-question]:visible')).toContainText('你写的');
    await expect(page.getByRole('heading', { name: '这一组做完啦' })).toHaveCount(0);
});

for (const viewport of [{ width: 1180, height: 820 }, { width: 820, height: 1180 }, { width: 390, height: 844 }]) {
    test(`缺图表时自动展开原图并可放大且保留答案：${viewport.width}×${viewport.height}`, async ({ page }) => {
        await login(page);
        await page.setViewportSize(viewport);
        await mockReview(page);
        const imageUrl = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="white" /></svg>')}`;
        await page.route('**/api/error-items/review-ui', route => route.fulfill({ json: {
            id: 'review-ui', questionText: '请结合表中数据作答', answerText: '2', originalImageUrl: imageUrl,
        } }));
        await page.route('**/api/error-items/review-ui/source', route => route.fulfill({ json: {
            page: { id: 'source', imageUrl, width: 100, height: 100, fileName: '复习试卷', pageNumber: 1,
                origin: 'image', createdAt: '2026-11-10T00:00:00Z' },
            regions: [{ x: 0.1, y: 0.1, width: 0.8, height: 0.8, order: 0 }],
        } }));
        await page.goto('/review/session');
        await expect(page.getByRole('button', { name: '查看图片 · 原始问题', exact: true })).toBeVisible();
        await expect(page.getByText('题目里的表格/图在原图上', { exact: true })).toBeVisible();
        await expect(page.getByText('原图上可能有答案', { exact: true })).toHaveCount(0);
        await expect(page.locator('.review-prompt img[data-question-crop]')).toBeVisible();
        await page.getByRole('tab', { name: '打字', exact: true }).click();
        await page.getByLabel('我的答案', { exact: true }).fill('2');
        await page.getByRole('button', { name: '查看图片 · 原始问题', exact: true }).click();
        const viewer = page.getByRole('dialog');
        await expect(viewer).toBeVisible();
        await expect(viewer.locator('img')).toHaveAttribute('src', imageUrl);
        await viewer.getByRole('button', { name: '关闭', exact: true }).click();
        await expect(viewer).toHaveCount(0);
        await expect(page.getByLabel('我的答案', { exact: true })).toHaveValue('2');
        await page.getByRole('button', { name: '核对答案', exact: true }).filter({ visible: true }).click();
        await expect(page.getByRole('heading', { name: '试卷原图', exact: true })).toBeVisible();
        await expect(page.getByRole('button', { name: '看原图', exact: true })).toHaveCount(0);
    });
}

test('没有到期题时不显示题量和开始入口', async ({ page }) => {
    await login(page);
    await mockReview(page, true);
    await page.goto('/');
    await expect(page.getByText('今天没有需要复习的错题', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /^(开始复习|先做 10 题)/, exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: '还想做？再来 5 题', exact: true })).toHaveCount(0);
    await expect(page.getByText('明天约 4 分钟', { exact: true })).toBeVisible();
    await expect(page.locator('#today-questions summary')).toHaveCount(0);
});

test('会话空队列直接回今天页', async ({ page }) => {
    await login(page);
    await mockReview(page, true);
    await page.goto('/review/session?autostart=1');
    const back = page.getByRole('link', { name: '回今天', exact: true });
    await expect(back).toHaveAttribute('href', '/');
    await back.click();
    await expect(page).toHaveURL(new URL('/', page.url()).href);
    await expect(page.getByTestId('today-entry-toggle')).toBeVisible();
});

test('原题复习拍照裁剪后可直接提交进入对照', async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 1180, height: 820 });
    await mockReview(page);
    await page.goto('/review/session');
    await page.getByRole('tab', { name: '拍照', exact: true }).click();
    // 复用其他拍照 E2E 已有的本地图片夹具。
    await page.locator('input[type="file"]:not([capture])').setInputFiles('src/__tests__/fixtures/images/math_test.png');
    const cropper = page.getByRole('dialog');
    await expect(cropper).toContainText('只留下你的解答部分');
    await cropper.getByRole('button', { name: '确认', exact: true }).click();
    await expect(cropper).toBeHidden();
    await expect(page.getByRole('button', { name: '重拍', exact: true })).toBeVisible();
    const grading = page.waitForRequest(request => request.url().endsWith('/api/practice/grade') && request.method() === 'POST');
    await page.getByRole('button', { name: '核对答案', exact: true }).filter({ visible: true }).click();
    const body = (await grading).postDataJSON();
    expect(body.answerImages).toHaveLength(1);
    expect(body.answerImages[0]).toMatch(/^data:image\/jpeg;base64,/);
    await expect(page.locator('[data-kind="mine"] img')).toBeVisible();
    await expect(page.locator('[data-review-question]:visible')).toContainText('做对了');
    await page.locator('[data-kind="mine"]').getByRole('button').click();
    await expect(page.getByRole('dialog').locator('img')).toBeVisible();
});

test('手写续纸变高，展开再收起仍保留笔迹', async ({ page }, testInfo) => {
    await login(page);
    await page.setViewportSize({ width: 1180, height: 820 });
    await mockReview(page);
    await page.route('**/api/error-items/review-ui', route => route.fulfill({ json: {
        id: 'review-ui', questionType: 'solution', figureSvg: triangle,
        questionText: '如图，△AOB 在 O 点处是直角。求三角形的面积，并写出计算过程。', answerText: '4 平方厘米',
    } }));
    await page.goto('/review/session');
    await expect(page.getByRole('tab', { name: '手写', exact: true })).toHaveAttribute('aria-selected', 'true');
    const canvas = page.getByLabel('手写作答画布', { exact: true });
    const paperHeight = async () => Number(await canvas.getAttribute('data-paper-height'));
    await expect.poll(paperHeight).toBeGreaterThan(0);
    const before = await paperHeight();
    const paperSettings = page.getByRole('button', { name: '手写工具', exact: true });
    const toolbar = page.getByRole('group', { name: '手写工具', exact: true });
    const modes = page.getByRole('tablist', { name: '作答方式' });
    const modeBox = (await modes.boundingBox())!;
    const toolsBox = (await toolbar.boundingBox())!;
    expect(Math.abs(toolsBox.y + toolsBox.height / 2 - modeBox.y - modeBox.height / 2)).toBeLessThan(4);
    expect(toolsBox.height).toBeGreaterThanOrEqual(44);
    const rect = (await canvas.boundingBox())!;
    expect(rect.height).toBeGreaterThan(450);
    const eraser = toolbar.getByRole('button', { name: '橡皮' });
    await eraser.click();
    await expect(eraser).toHaveAttribute('aria-pressed', 'true');
    await toolbar.getByRole('button', { name: '笔', exact: true }).click();
    await expect(page.locator('body')).toHaveCSS('background-image', 'none');
    await expect(page.locator('[data-review-ink-sheet] .ink-paper-frame')).toHaveCSS('background-color', 'rgb(249, 245, 235)');
    await expect.poll(() => canvas.evaluate((element: HTMLCanvasElement) => {
        // 整列像素须为同一暖白纸色，能检查画布底色及意外残留的线格。
        const context = element.getContext('2d')!;
        const pixels = context.getImageData(Math.floor(element.width / 2), 0, 1, element.height).data;
        const paper = [249, 245, 235, 255];
        return pixels.every((channel, index) => channel === paper[index % 4]);
    })).toBe(true);
    // 用真实指针逐笔写出 S = ½ × 4 × 2 与下一行的面积，分数、运算符和单位都纳入撤销和续纸验证。
    const strokes: [number, number][][] = [
        [[47, 39], [43, 36], [37, 36], [32, 39], [31, 43], [34, 47], [41, 50], [43, 54], [41, 59], [36, 62], [29, 61], [26, 58]],
        [[58, 46], [73, 45]], [[57, 54], [72, 53]],
        [[91, 33], [97, 28], [95, 43]], [[83, 49], [107, 48]],
        [[86, 58], [89, 54], [95, 54], [98, 57], [96, 61], [86, 70], [99, 68]],
        [[119, 44], [132, 57]], [[132, 43], [119, 57]],
        [[162, 36], [148, 53], [168, 52]], [[163, 39], [160, 62]],
        [[182, 44], [195, 57]], [[195, 42], [182, 58]],
        [[210, 42], [213, 37], [221, 35], [226, 39], [225, 44], [219, 51], [208, 61], [228, 59]],
        [[58, 99], [73, 98]], [[57, 107], [72, 106]],
        [[102, 89], [88, 106], [108, 105]], [[103, 91], [100, 115]],
        [[135, 102], [132, 99], [126, 100], [122, 106], [122, 111], [126, 114], [133, 112]],
        [[140, 100], [138, 114], [140, 106], [145, 100], [149, 100], [149, 106], [147, 113], [150, 105], [155, 99], [159, 100], [158, 114]],
        [[165, 91], [169, 87], [174, 88], [174, 92], [165, 100], [175, 99]],
    ];
    for (const [start, ...points] of strokes) {
        await page.mouse.move(rect.x + start[0], rect.y + start[1]);
        await page.mouse.down();
        for (const [x, y] of points) await page.mouse.move(rect.x + x, rect.y + y);
        await page.mouse.up();
    }
    await expect(canvas).toHaveAttribute('data-stroke-count', String(strokes.length));
    await page.screenshot({ path: testInfo.outputPath('单题手写.png') });
    await page.locator('.review-drawer .review-response').screenshot({ path: testInfo.outputPath('手写区.png') });
    await toolbar.getByRole('button', { name: '撤销' }).click();
    await expect(canvas).toHaveAttribute('data-stroke-count', String(strokes.length - 1));
    await paperSettings.click();
    await expect(page.getByLabel('纸张背景')).toBeVisible();
    await expect(page.getByLabel('纸张背景')).toHaveValue('blank');
    await page.getByLabel('纸张背景').selectOption('grid');
    await page.getByLabel('纸张背景').selectOption('lines');
    await page.getByLabel('纸张背景').selectOption('blank');
    await page.getByRole('button', { name: '重做' }).click();
    await expect(canvas).toHaveAttribute('data-stroke-count', String(strokes.length));
    await paperSettings.click();
    await expect(page.getByLabel('纸张背景')).toBeHidden();
    await page.getByRole('button', { name: '再来一页', exact: true }).click();
    await expect.poll(paperHeight).toBeGreaterThan(before);
    const after = await paperHeight();
    await page.getByRole('button', { name: '展开', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '手写', exact: true });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: '收起', exact: true }).first().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(canvas).toHaveAttribute('data-stroke-count', String(strokes.length));
    expect(await paperHeight()).toBe(after);
});


test('复习一题后收工显示这次的能量豆', async ({ page }) => {
    await login(page);
    await mockReview(page);
    // 保留真实用户信息（含 AI 授权状态），只覆盖奖励设置，避免弹出授权对话框挡住作答
    await page.route('**/api/user', async route => {
        const response = await route.fetch();
        await route.fulfill({ response, json: { ...await response.json(), rewardsEnabled: true, weeklyGoalDays: 4 } });
    });
    await page.route('**/api/rewards/summary', route => route.fulfill({ json: {
        balance: 1, today: { day: '2026-11-08', points: 1, entries: [] },
        week: { start: '2026-11-02', goalDays: 4, completedDays: ['2026-11-08'] },
        streak: 1, reviewedToday: true, rulesVersion: 1, enabled: true,
        brave: null, recentBadges: [], badgeCount: 0,
        leave: { held: 0, max: 2, usedDay: null, earnedDay: null }, lastStreak: null, weekly: { reached: false, box: null },
    } }));
    await page.route('**/api/practice/record', route => route.fulfill({ json: {
        id: 'review-ui-record', result: 'correct', durationSec: 125,
        reviewPlan: { stage: 1, nextReviewAt: '2026-11-10T00:00:00Z' },
        rewards: [{ type: 'review', points: 1, meta: {}, createdAt: new Date().toISOString() }],
    } }));
    await page.goto('/review/session');
    await page.getByRole('tab', { name: '打字', exact: true }).click();
    await page.getByLabel('我的答案', { exact: true }).fill('2');
    await page.getByRole('button', { name: '核对答案', exact: true }).filter({ visible: true }).click();
    await page.getByRole('button', { name: '会了，下一题', exact: true }).click();
    const rewards = page.getByRole('region', { name: '这次的能量豆' });
    await expect(rewards).toBeVisible();
    await expect(rewards).toContainText('合计 1 颗');
    await expect(rewards).toContainText('现在一共 1 颗');
});

for (const multiple of [false, true]) {
    test(`iPad 单题复习直接点选${multiple ? '多选' : '单选'}，手动核对后记录答案`, async ({ page }, testInfo) => {
        await login(page);
        await page.setViewportSize({ width: 1180, height: 820 });
        await mockReview(page);
        const expected = multiple ? 'AC' : 'B';
        await page.route('**/api/error-items/review-ui', route => route.fulfill({ json: {
            id: 'review-ui', questionType: multiple ? 'multiple_choice' : 'single_choice',
            questionText: multiple ? '下列哪些数是质数？\nA. 2 B. 4 C. 7 D. 9' : '如图，直角三角形 AOB 的两条直角边分别长 2 cm 和 4 cm。它的面积是多少？\nA. 2 cm² B. 4 cm² C. 6 cm² D. 8 cm²',
            figureSvg: multiple ? null : triangle, answerText: expected, originalImageUrl: '',
        } }));
        await page.goto('/review/session');
        const options = page.getByRole(multiple ? 'checkbox' : 'radio');
        await expect(options).toHaveCount(4);
        await page.locator('.review-drawer fieldset label').nth(2).click();
        if (multiple) await page.locator('.review-drawer fieldset label').nth(0).click();
        else {
            await page.locator('.review-drawer fieldset label').nth(1).click();
            await expect(options.nth(2)).not.toBeChecked();
        }
        await expect(page.getByRole('button', { name: '写过程（可以不写）' })).toHaveAttribute('aria-expanded', 'false');
        await expect(page.getByRole('tablist', { name: '作答方式' })).toHaveCount(0);
        await expect(page.getByRole('button', { name: '核对答案', exact: true })).toBeVisible();
        await expect(page.getByText('做对了', { exact: true })).toHaveCount(0);
        const question = await page.locator('.review-prompt').boundingBox();
        const panel = await page.locator('.review-drawer').boundingBox();
        const button = await page.getByRole('button', { name: '核对答案', exact: true }).boundingBox();
        expect(panel!.x).toBeGreaterThan(question!.x + question!.width - 1);
        expect(button!.x).toBeGreaterThan(panel!.x + panel!.width / 2);
        expect(button!.y + button!.height).toBeLessThanOrEqual(820);
        await page.screenshot({ path: testInfo.outputPath('单题点选.png') });
        await page.getByRole('button', { name: '核对答案', exact: true }).click();
        await expect(page.locator('[data-kind="mine"]')).toContainText(expected);
        const saved = page.waitForRequest(r => r.url().endsWith('/api/practice/record') && r.method() === 'POST');
        await page.getByRole('button', { name: '会了，下一题' }).click();
        expect((await saved).postDataJSON().userAnswer).toBe(expected);
    });
}

test('iPad 打字作答写在米白横线纸上，符号键插入光标处并按学科记住', async ({ page }, testInfo) => {
    await login(page);
    await page.setViewportSize({ width: 1180, height: 820 });
    await mockReview(page);
    await page.route('**/api/error-items/review-ui', route => route.fulfill({ json: {
        id: 'review-ui', subjectId: 'math', questionText: '求面积', answerText: '4cm²', originalImageUrl: '',
    } }));
    await page.goto('/review/session');
    const tabs = page.getByRole('tablist', { name: '作答方式' });
    await expect(tabs.getByRole('tab', { name: '手写', exact: true })).toHaveAttribute('aria-selected', 'true');
    await tabs.getByRole('tab', { name: '打字', exact: true }).click();
    const field = page.getByLabel('我的答案', { exact: true });
    await expect(field).toHaveCSS('background-color', 'rgb(249, 245, 235)');
    await field.fill('S=4cm');
    await page.getByRole('button', { name: '插入平方' }).click();
    await expect(field).toHaveValue('S=4cm²');
    await expect(field).toBeFocused();
    await page.screenshot({ path: testInfo.outputPath('单题打字.png') });
    await page.getByRole('tablist', { name: '作答方式' }).getByRole('tab', { name: '手写', exact: true }).click();
    await expect(page.getByText('打字里也有内容，核对时会一起交')).toBeVisible();
    await page.getByRole('tablist', { name: '作答方式' }).getByRole('tab', { name: '打字', exact: true }).click();
    await page.reload();
    await expect(page.getByRole('tablist', { name: '作答方式' }).getByRole('tab', { name: '打字', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('这门课上次用的打字，这次也先打字')).toBeVisible();
});

for (const viewport of [{ width: 1180, height: 820 }, { width: 390, height: 844 }]) {
    test(`今天首屏以复习为主，奖励折叠且录入在最后（${viewport.width}）`, async ({ page, scenario }) => {
        await page.setViewportSize(viewport);
        await scenario.login(page);
        await mockReview(page);
        await page.route('**/api/rewards/summary', route => route.fulfill({ json: {
            enabled: true, balance: 120, brave: null, recentBadges: [],
            leave: { held: 0, max: 2, usedDay: null, earnedDay: null }, lastStreak: null,
            week: { start: '2026-11-09', completedDays: ['2026-11-09'], goalDays: 4 },
            today: { day: '2026-11-11', points: 0, entries: [] }, weekly: { reached: false, box: null },
        } }));
        await page.route('**/api/rewards/week?*', route => route.fulfill({ json: { empty: true } }));
        await page.goto('/');
        const review = page.getByRole('region', { name: '今天要复习', exact: true });
        await expect(review.getByRole('link', { name: '开始复习', exact: true })).toBeVisible();
        const harvest = page.getByTestId('week-harvest');
        await expect(harvest.locator(':scope > button')).toHaveAttribute('aria-expanded', 'false');
        await expect(harvest).toContainText('能量豆 120 · 本周 1/4 天');
        await expect(page.locator('header a[aria-label="能量豆 120 颗"]')).toHaveCount(0);
        const entry = page.getByTestId('today-entry-toggle');
        await expect(entry).toHaveAttribute('aria-expanded', 'false');
        const preview = page.locator('#today-questions');
        const reviewBox = (await review.boundingBox())!;
        const previewBox = (await preview.boundingBox())!;
        const harvestBox = (await harvest.boundingBox())!;
        const entryBox = (await entry.boundingBox())!;
        if (viewport.width >= 1024) {
            expect(previewBox.x).toBeGreaterThan(reviewBox.x + reviewBox.width);
            expect(harvestBox.y).toBeGreaterThanOrEqual(previewBox.y + previewBox.height);
        } else {
            expect(harvestBox.y).toBeGreaterThan(reviewBox.y + reviewBox.height);
            expect(previewBox.y).toBeGreaterThan(harvestBox.y);
        }
        expect(entryBox.y).toBeGreaterThanOrEqual(Math.max(previewBox.y + previewBox.height, harvestBox.y + harvestBox.height));
        await entry.click();
        await expect(page.getByTestId('entry-sources')).toBeVisible();
    });
}


test('复习做错先弄懂：展开解析、补错因后确认', async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 1180, height: 820 });
    await mockReview(page);
    await page.route('**/api/practice/grade', route => route.fulfill({ json: { correct: false, reason: '答案不一致' } }));
    await page.goto('/review/session');
    await page.getByRole('tab', { name: '打字', exact: true }).click();
    await page.getByLabel('我的答案', { exact: true }).fill('3');
    await page.getByRole('button', { name: '核对答案', exact: true }).filter({ visible: true }).click();
    const current = page.locator('[data-review-question]:visible');
    await expect(current.locator('details').filter({ hasText: '详细解析' })).toHaveAttribute('open');
    const understand = current.getByRole('region', { name: '弄懂一下' });
    await expect(understand).toBeVisible();
    await expect(understand.getByText('先选一个错因', { exact: true })).toBeVisible();
    await expect(understand.getByRole('button', { name: '明天再见', exact: true })).toBeDisabled();
    await understand.getByRole('button', { name: '审题出错', exact: true }).click();
    await understand.getByLabel('下次注意什么？（选填）', { exact: true }).fill('先圈出条件');
    const saved = page.waitForRequest(request => request.url().endsWith('/api/practice/record') && request.method() === 'POST');
    await understand.getByRole('button', { name: '明天再见', exact: true }).click();
    expect((await saved).postDataJSON()).toMatchObject({ source: 'review', result: 'wrong', mistakeCause: 'reading', mistakeLesson: '先圈出条件' });
    await expect(page.getByRole('heading', { name: '刚才有 1 题没做对，趁热再试一次？', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '先收工', exact: true }).click();
    await expect(page.getByRole('heading', { name: '这一组做完啦', exact: true })).toBeVisible();
});

for (const width of [1180, 390]) {
    test('语文教练隐藏解析、改答、自评保存首答 ' + width, async ({ page }, testInfo) => {
        await login(page);
        await page.setViewportSize({ width, height: 840 });
        await mockReview(page);
        await page.route('**/api/error-items/review-ui', route => route.fulfill({ json: {
            id: 'review-ui', subject: { name: '语文', subjectKey: 'chinese' }, questionType: 'reading', originalImageUrl: '',
            questionText: '松鼠猛地一缩，又从树后探出半个脑袋。请赏析“缩”和“探”的表达效果。',
            answerText: '两个动作写出胆怯和好奇。', analysis: '赏析示范',
        } }));
        await page.route('**/api/practice/grade', route => route.fulfill({ json: { correct: false, reason: '不能先展示的判题依据' } }));
        await page.route('**/api/review/coach', route => {
            const revised = route.request().postDataJSON().revision;
            return route.fulfill({ json: { focus: 'expression', status: revised ? 'complete' : 'revise',
                observation: revised ? '补充了动作变化' : '你关注到了缩。', transcription: '',
                question: revised ? '' : '为什么又探出头？', hint: '留意半个脑袋' } });
        });
        await page.goto('/review/session');
        await page.getByRole('tab', { name: '打字', exact: true }).click();
        await page.getByLabel('我的答案', { exact: true }).fill('它很害怕');
        await page.getByRole('button', { name: '核对答案', exact: true }).filter({ visible: true }).click();
        await page.getByText('跟教练改一次').click();
        await expect(page.getByText('不能先展示的判题依据')).toHaveCount(0);
        await expect(page.getByText('两个动作写出胆怯和好奇。')).toHaveCount(0);
        await page.getByText('给我一点提示').click();
        await expect(page.getByText('留意半个脑袋')).toBeVisible();
        await page.locator('.review-response textarea:visible').first().fill('先害怕又好奇');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await testInfo.attach('改答', { body: await page.screenshot({ fullPage: true }), contentType: 'image/png' });
        await page.getByText('对比两次作答').click();
        await expect(page.getByText('补充了动作变化')).toBeVisible();
        await page.getByText('看参考答案并自评').click();
        await expect(page.getByText('两个动作写出胆怯和好奇。')).toBeVisible();
        const understand = page.getByRole('region', { name: '弄懂一下' });
        await understand.getByRole('button', { name: '审题出错', exact: true }).click();
        const saved = page.waitForRequest('**/api/practice/record');
        await understand.getByRole('button', { name: '明天再见', exact: true }).click();
        const data = (await saved).postDataJSON();
        expect(data).toMatchObject({ userAnswer: '它很害怕', result: 'wrong' });
        expect(JSON.parse(data.coachLog)).toMatchObject({ revision: '先害怕又好奇', hinted: true });
    });
}

for (const status of ['complete', 'revise']) {
    test('语文判对自动点评，未改答也保存首答 ' + status, async ({ page }) => {
        await login(page);
        await page.setViewportSize({ width: status === 'complete' ? 1180 : 390, height: 820 });
        await mockReview(page);
        const answerText = '写出了小松鼠的好奇和胆怯';
        const first = status === 'complete' ? answerText : '松鼠既好奇又胆怯';
        await page.route('**/api/error-items/review-ui', route => route.fulfill({ json: {
            id: 'review-ui', subject: { name: '语文', subjectKey: 'chinese' }, questionType: 'reading', originalImageUrl: '',
            questionText: '松鼠从树后探出半个脑袋。赏析这句话。', answerText, analysis: '赏析示范',
        } }));
        const coach = { status, focus: 'expression', observation: '你读懂了松鼠的心理。', transcription: '',
            question: status === 'complete' ? '' : '哪个词能看出来？', hint: '' };
        let requests = 0;
        await page.route('**/api/practice/grade', route => {
            requests++;
            return route.fulfill({ json: { correct: true, reason: '要点正确', coach } });
        });
        await page.route('**/api/review/coach', route => { requests++; return route.abort(); });
        await page.goto('/review/session');
        await page.getByRole('tab', { name: '打字', exact: true }).click();
        await page.getByLabel('我的答案', { exact: true }).fill(first);
        await page.getByRole('button', { name: '核对答案', exact: true }).filter({ visible: true }).click();
        await expect(page.getByText('你读懂了松鼠的心理。')).toBeVisible();
        await expect(page.getByText(status === 'complete' ? '答得很棒' : '答对了，还能更好', { exact: true })).toBeVisible();
        if (status === 'revise') {
            await expect(page.getByText(answerText)).toHaveCount(0);
            await expect(page.getByText('我想再改一次')).toBeVisible();
            await page.getByText('直接对照答案').click();
        }
        const saved = page.waitForRequest('**/api/practice/record');
        await page.getByRole('button', { name: '会了，下一题', exact: true }).click();
        const data = (await saved).postDataJSON();
        expect(data).toMatchObject({ userAnswer: first, result: 'correct' });
        expect(JSON.parse(data.coachLog)).toEqual({ start: coach, firstCorrect: true, hinted: false });
        expect(requests).toBe(1);
    });
}

test('陌生题复测从今天页进入，手写作答在批改失败后仍保留并可重批', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1194, height: 834 });
    await login(page);
    await page.route('**/api/review/due**', route => route.fulfill({ json: { dailyMinutes: 30, consumedMinutes: 0, remainingMinutes: 30, estimatedMinutes: 0, tomorrowMinutes: 0,
        todayDurationSec: 0, todayReviewed: 0, backlogHint: false, dayKey: 'study-ui:2026-12-25', items: [],
        studyRetests: [{ id: 'study-ui', ungraded: false, questionPreview: '谁不会给猪八戒点赞？' }] } }));
    await page.route('**/api/error-items/study-ui', route => route.fulfill({ json: {
        id: 'study-ui', questionType: 'reading', questionText: '谁不会给猪八戒点赞？', answerText: '沙僧', analysis: '', wrongAnswerText: '孙悟空',
        originalImageUrl: '', tags: [], subject: { id: 'chinese', name: '语文', subjectKey: 'chinese' }, createdAt: '2026-12-23T00:00:00Z', updatedAt: '2026-12-23T00:00:00Z',
    } }));
    const row = { key: '7b1c1d1e-0000-4000-8000-000000000001', date: '2026-12-23T00:00:00.000Z', opensAt: '2026-12-25T00:00:00.000Z', reflection: '没看清题目',
        verdict: 'partial', evidence: '理由写得具体', gap: '选了题目范围外的人', action: '圈出人选范围', task: '甲乙丙三位学生中，两位参加比赛，请选出两人并说明理由。' };
    const attempt = { answer: '', date: '2026-12-25T01:00:00.000Z', hasImages: true };
    const operations: { kind: string; images?: string[] }[] = [];
    let saved = false;
    await page.route('**/api/review/study', async route => {
        const { operation } = route.request().postDataJSON();
        operations.push(operation);
        if (operation.kind === 'submit') { saved = true; await route.fulfill({ status: 500, json: { message: 'Coach unavailable' } }); return; }
        const graded = { ...attempt, answer: '甲和乙，两人都跑得快', hasImages: false, result: 'met', evidence: '选满两人并说明理由', next: '继续圈画范围' };
        await route.fulfill({ json: { original: '孙悟空', draft: row.reflection, history: [{ ...row, ...(operation.kind === 'grade' ? { attempt: graded } : saved ? { attempt } : {}) }] } });
    });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: '语文陌生题复测', exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('今天页.png') });
    await page.getByRole('link', { name: /谁不会给猪八戒点赞/ }).click();
    const panel = page.locator('#coach-study');
    await panel.getByRole('button', { name: '开始独立复测' }).click();
    const submit = panel.getByRole('button', { name: '提交首答' });
    await expect(submit).toBeDisabled();
    const canvas = panel.locator('canvas').first();
    await canvas.scrollIntoViewIfNeeded();
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + 60, box.y + 60);
    await page.mouse.down();
    await page.mouse.move(box.x + 160, box.y + 90, { steps: 6 });
    await page.mouse.up();
    await expect(submit).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath('手写.png') });
    await submit.click();
    await expect(panel.getByText('已保存，待批改')).toBeVisible();
    expect(operations.find(operation => operation.kind === 'submit')?.images).toHaveLength(1);
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await panel.screenshot({ path: testInfo.outputPath('待批改-手机.png') });
    await panel.getByRole('button', { name: '批改已保存的答案' }).click();
    await expect(panel.getByText('本题已做到')).toBeVisible();
    await expect(panel.getByText('甲和乙，两人都跑得快')).toBeVisible();
});
