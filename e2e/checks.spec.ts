import { test, expect } from "./support/fixtures";
import { directEntry, viewports } from "./support/flows";

for (const profile of viewports) {
    test.describe(`需要看一眼 ${profile.name}`, () => {
        test.use({ viewport: profile.viewport, isMobile: profile.isMobile, hasTouch: profile.hasTouch });
        test("缺共用题干的小问先对照表格，采用后才写入", async ({ page, scenario }) => {
            const questionText = `（2）请结合表中数据求解。${scenario.marker}`;
            const item = await scenario.db.errorItem.create({ data: {
                userId: scenario.user.id, subjectId: scenario.book.id, questionText, answerText: "答案", analysis: "解析",
                originalImageUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=",
                checkedAt: new Date(), checkVersion: 3, checkStatus: "flagged", checkIssues: JSON.stringify([{ code: "missing_source_context", field: "questionText", severity: "minor", visibility: "user", source: "rules" }]),
            } });
            await scenario.login(page); await page.goto(`/checks?id=${item.id}`);
            await page.getByRole("button", { name: "补全题干", exact: true }).click();
            await expect(page.getByRole("heading", { name: "现在的题干", exact: true })).toBeVisible();
            await expect(page.getByRole("heading", { name: "补全后", exact: true })).toBeVisible();
            await expect(page.getByRole("table")).toBeVisible();
            expect((await scenario.db.errorItem.findUniqueOrThrow({ where: { id: item.id } })).questionText).toBe(questionText);
            await page.getByRole("button", { name: "采用", exact: true }).click();
            await expect(page.getByRole("heading", { name: "都处理好了", exact: true })).toBeVisible();
            const saved = await scenario.db.errorItem.findUniqueOrThrow({ where: { id: item.id } });
            expect(saved.questionText).toContain("| 项目 | 数值 |"); expect(saved.answerText).toBe("答案"); expect(saved.analysis).toBe("解析");
        });
        test("导入后通过入口核对，处理完成后入口消失", async ({ page, scenario }) => {
            await scenario.login(page);
            // 缺图规则同步产生真实检查记录，无需等待或依赖外部 AI。
            const saved = await directEntry(page, scenario, `如图，求三角形面积。${scenario.marker}`);
            await page.goto("/");
            await page.getByRole("button", { name: "1 道题需要看一眼 · 去看看", exact: true }).click();
            await expect(page).toHaveURL(/\/checks$/);
            await expect(page.getByRole("button", { name: "补原图", exact: true })).toBeVisible();
            await page.getByRole("button", { name: "没问题", exact: true }).click();
            await expect(page.getByRole("heading", { name: "都处理好了", exact: true })).toBeVisible();
            await expect(page.locator('main section[aria-live="polite"] button')).toHaveCount(1);
            const item = await scenario.db.errorItem.findUniqueOrThrow({ where: { id: saved.id } });
            expect(JSON.parse(item.checkIssues!)).toEqual(expect.arrayContaining([expect.objectContaining({ code: "missing_figure", dismissed: true })]));
            await page.getByRole("button", { name: "回今天", exact: true }).click();
            await expect(page.getByRole("button", { name: /道题需要看一眼/ })).toHaveCount(0);
        });
    });
}
