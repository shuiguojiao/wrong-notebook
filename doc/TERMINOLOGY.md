# 界面术语表 / UI terminology

学生界面、无障碍名称、提示和使用文档统一使用下表。只调整显示文案，不重命名 i18n key、API、数据库字段或枚举值。

Use these terms consistently in the student interface, accessible names, messages and user documentation. Translation keys, APIs, database fields and enum values stay unchanged.

| 中文 | English | 使用场景 / Usage | 不要用 / Avoid |
| --- | --- | --- | --- |
| 再练一道 | One more like this | AI 生成同知识点新题的按钮、标题及奖励说明 / Buttons, titles and reward rules for AI-generated practice on the same knowledge points | 举一反三、再来一道类似的、加练、智能练习、生成练习题；Try a similar question、Similar questions、Similar-question practice、Smart Practice、Generate Practice Question |
| 再挑战 | Retry | 一组复习后的原题重做与记录标签；改正指标和奖励叫「趁热改正」 / Redo originals after a review group; metric and reward: “Corrected on retry” | 不与「再练一道」混用 / Do not confuse with “One more like this” |
| 变式题 | Variant | 今日复习自动替换原题的同类题及记录标签；设置开关为“复习时用变式题” / Automatically substituted questions in daily review and their record labels; setting: “Use variants during review” | 变式复习、后期复习用变式题；Variant review、Variant question、Use variants in later reviews |
| 需要看一眼 | Needs a look | AI 认为图文可能不一致的题：首页提示、导入完成提示、`/checks` 标题；动作统一“去看看” / “Review” / Possible image-text mismatches: Today notice, import summary and `/checks` title; action: “Review” | 核对卡片、待核对；Needs a quick look、Take a look（用于此动作时 / for this action） |
| 补全题干 | Complete question stem | 「需要看一眼」中补齐小问缺少的共用条件和表格；确认动作为「采用」/「Apply」 | 不叫换题图 / Do not call this image replacement |
| 导入记录 | Imports | `/import-tasks` 页面及各处入口 / The `/import-tasks` page and its entry points | 识别任务、上传记录、导入中心；Recognition tasks、Uploads、Import center |
| 动态演示 | Interactive demo | 交互式图形讲解入口、标题、提示和任务名称；设置页可注明 GeoGebra / Interactive figure explanations, titles, messages and task names; settings may mention GeoGebra | GeoGebra 演示、GeoGebra 动态演示；GeoGebra demo（设置括注除外 / except parenthetical settings labels） |
| 后台任务 | Background tasks | 长时间运行事务的进度面板 / Progress panel for long-running work | 不另起并列名称 / Do not introduce alternative names |

- “核对答案” / “Check answer”是复习提交动作，保留原名，与“需要看一眼”不同。
- “识别中 3” / “Recognizing 3”等进度描述可继续使用识别动词。
- “再来 5 题” / “5 more questions”是扩展复习队列，保留原名，与 AI 单题生成不同。
- AI 提示词、内部技术说明和数据标识不受界面命名替换影响。

“Check answer” submits review work, “Recognizing” describes progress, and “5 more questions” extends the review queue. Keep those names. AI prompts, internal technical descriptions and data identifiers are outside this display terminology change.
