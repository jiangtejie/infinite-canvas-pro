# AI 漫画流水线（Comic AI Pipeline）设计

> 状态：设计稿，待实施
>
> 日期：2026-11-29
>
> 关联：`web/src/app/(user)/comic/`、`web/src/app/(user)/canvas/[id]/components/comic-workbench.tsx`、`web/src/app/(user)/canvas/[id]/lib/comic-canvas-projection.ts`
>
> 硬约束：一个漫画项目仍然等于一个 `CanvasProject(domain="comic")`；不新增第二套 store、项目壳或后端任务表；漫画出图复用现有画布图片任务系统；不迁移旧项目数据。

## 1. 背景与问题

当前漫画工作台仍是「五步手工编辑器」：企划、设定、剧本、页布局、审稿。AI 只参与企划补全和按章拆页；角色、场景、页格、布局、贴字、拼页、导出都需要人逐步操作。

现状盘点（以代码为准）：

- 五阶段切换在 `canvas/[id]/components/comic-workbench.tsx` 的 `Segmented`；`comic-layout-stage.tsx` 负责手动拖拽/缩放页格并逐页拼合。
- 页格出图直接调用 `requestImages`（`comic-layout-stage.tsx`），没有任务 ID、轮询、停止和断点恢复；中断后只能靠 `pendingPanelTask` 手动续跑。
- 贴字只存在于画布漫画册 `comicBook.lettering`，工作台拼页不含文字；导出只能在画布漫画册完成。
- 审稿是逐页 `draft / pending / approved / changes`，没有队列、批量通过和局部重跑。
- 现有文档里提到的「工作台 ↔ 画布发送/回写」在当前代码中已不存在；漫画项目本身就是画布文档，页节点与漫画册同在 `CanvasProject` 内。本设计以代码现状为准，不重新引入发送/回写步骤。
- 已有可复用能力：角色上下文编译器 v3、首格构图锚点、参考槽位、页图合成、共享贴字模板与导出渲染。

目标用户是「不会写分镜、不会排版、不会贴字」的普通创作者：输入一句想法，AI 产出可读的带字漫画，人只做两次审核与必要修改。

## 2. 目标与非目标

### 2.1 目标

1. 新建漫画只需「一句想法 + 少量选项」，AI 完成企划、角色定妆、分镜、页格排版、逐格出图、自动贴字与整页拼合。
2. 人只保留两道必经闸门：方案审核、成页审核；其余步骤自动推进。
3. 成页审核所见即成品页，支持页内改字/拖气泡、单格重绘、换布局，修改只重跑受影响页或页格。
4. 关闭工作台后不再提交新任务；重新打开自动从断点续跑；用户手动暂停则保持暂停。
5. 工作台内直接导出 PDF / CBZ / 长图；画布漫画册继续负责翻页、页序和成品导出，并与工作台自动保持一致。
6. 旧五阶段编辑器保留为「高级编辑」，不再是主路径，不产生第二套数据真源。

### 2.2 非目标

- 不做服务端后台调度；浏览器关闭期间不保证零消耗（见风险）。
- 不做多人审核、审批流、发布版本或锁定发布。
- 不做基于视觉模型的自动气泡避脸；贴字采用「AI 断句分型 + 规则避让 + 人可拖拽」。
- 不新增后端表或接口；流水线状态随画布项目 JSON 保存。
- 不在本期生成 AI 封面；默认第一页作为封面，可在画布漫画册调整。
- 不改手工创建、无工作台页数据的普通漫画册贴字行为。

## 3. 用户流程与信息架构

### 3.1 新建与方案闸门

`/comic` 新建改为简报弹窗：

- 必填：想法/标题（一句话）。
- 选项：题材、画风、页漫/条漫、阅读方向、目标页数（8/12/16/24/32/自定义）、是否为每个主角生成定妆图（默认是）。
- 可选：粘贴已有剧本/大纲。
- 展示预计图片张数与上限（详见 5.4）。

创建后自动进入 `planning`，AI 生成方案并尝试生成主角定妆图，随后进入 `plan_review`：

- 一页内审阅：企划字段、角色卡（含定妆图）、场景、章节/页/页格大纲与对白。
- 支持直接改字段、按范围让 AI 重写（全局 / 单个角色 / 单章 / 单页）、重生成单个定妆图。
- 操作：`通过并开始制作`、`打开高级编辑`。
- 通过后方案锁定为制作基线，进入 `producing`。

### 3.2 制作

- 顶部显示四段进度：`排版 → 出图 → 贴字拼页 → 待审`，以及当前页、总页数、已用/上限张数。
- 主区为页缩略图网格，状态：排队、出图、贴字、待审、失败、已通过；先完成的页可先审。
- 操作：暂停、继续、停止、重试失败项、调整预算上限。
- 到达每页终态时写入页数据与成品页图，无需用户手动点「拼合」。

### 3.3 成页闸门

- 审核队列：左侧页列表（可按状态筛选），右侧成品页大图编辑器。
- 页内可改：对白/旁白/拟声文本、气泡类型、位置、宽度、字号、尾巴；选中页格重绘；切换页布局模板；调整页序。
- 页级操作：通过、退回重跑（可选整页重跑 / 只重绘问题格 / 只重贴字拼页）、标记需修改；支持多选批量通过。
- 通过条件：成品页存在且为最新、无失败页格、无缺图；提醒项不阻断。
- 全部页通过后进入 `completed`，可导出或打开画布漫画册。

### 3.4 工作台界面

- 顶栏：项目名、阶段、额度、`审核（N）`、`暂停/继续`、`导出`、`高级编辑`、`画布视图`。
- 主视图三种：
  - 制作：阶段时间线 + 页网格 + 当前页概览。
  - 审核：队列 + 页编辑器。
  - 成品：已通过页画廊、导出与打开画布册。
- 高级编辑抽屉：企划、设定、剧本、页布局四个旧阶段组件；审稿不再作为 tab。抽屉内改动会计算影响范围并要求确认重跑。
- 画布/工作台切换沿用现有 `ComicViewSwitch`；画布中页节点与漫画册已随项目实时更新，不需要额外发送。

## 4. 状态机与执行模型

### 4.1 顶层状态

```ts
type ComicPipelinePhase =
    | "idle"          // 旧项目或未开始
    | "planning"      // AI 生成方案 / 定妆图
    | "plan_review"   // 故事闸门
    | "producing"     // 自动制作
    | "page_review"   // 成页闸门
    | "completed"     // 全部通过
    | "paused"        // 用户暂停 / 预算耗尽
    | "failed";       // 存在未解决失败
```

| From | Event | To |
| --- | --- | --- |
| idle | 提交简报 | planning |
| planning | 方案解析完成 | plan_review |
| plan_review | 修改方案 | planning（定向重写） |
| plan_review | 通过 | producing |
| producing | 全部页就绪 | page_review |
| producing | 用户暂停 / 停止 | paused(`user`) |
| producing | 预算耗尽 | paused(`budget`) |
| producing | 仍有失败页格且队列已清空 | failed |
| paused | 继续 | producing |
| failed | 重试成功 | producing |
| page_review | 全部页通过 | completed |
| page_review | 退回某页 | producing（定向） |
| completed | 修改并重跑 | page_review 或 producing |

`producing` 期间允许打开已就绪页面审核，但只有全部页通过才进 `completed`。

### 4.2 制作顺序与并发

1. 若启用定妆图：为主角生成定妆图（并发 2，失败不阻断，降级为纯文字参考并警告）。
2. 全部页先写入布局模板（本地、零出图成本）。
3. 页队列按页序执行，最多 2 页并发；单页内页格串行，保留首格构图锚点。
4. 单页所有页格完成后：自动贴字 → 拼页 → 标记待审，写入项目。
5. 页队列清空后汇总：无失败 → `page_review`；有失败 → `failed`。

### 4.3 持久化与恢复

- 每次阶段变更、页格任务提交、页格完成、贴字、拼页、审核状态变化后立即写回项目。
- 打开 `producing` 项目时自动启动 runner；`paused`、`failed`、`plan_review`、`page_review` 不自动跑。
- 恢复时优先接管已存储的 `taskId`：运行中则轮询，已完成则落图；任务丢失则用同一 `clientTaskId` 重新提交，避免重复扣费（依赖后端幂等）。
- 用户暂停/停止：取消本地 AbortController，停止新提交，对远端任务调用 `stopCanvasTask`；已生成图片保留。
- 关闭页面前不主动清空状态；重新打开自动续跑。

### 4.4 预算

- `usedImages` 在任务创建时计数（含在途），重试与角色定妆图计入；文字生成不计入。
- 提交任何图片前检查 `usedImages < maxImages`，否则暂停并提示调整上限。
- 简报阶段估算：`目标页数 × 4.5 + 主角定妆数`；方案通过后按实际页格数 + 定妆数更新精确值。若超出上限，要求调高上限或缩减页数，不自动开跑。
- UI 展示预计/已用/上限与当前图片模型；模型在开始时快照，制作中修改需确认并影响剩余页格。

## 5. 数据模型与投影

### 5.1 类型扩展

```ts
// comic/types.ts
type ComicPipelineStage = "portrait" | "layout" | "panel" | "lettering" | "compose";
type ComicPipelinePauseReason = "user" | "budget" | "error";

type ComicPipelineBrief = {
    idea: string;
    genre: string;
    style: string;
    format: ComicFormat;
    direction: ComicDirection;
    targetPages: number;
    autoCharacterPortraits: boolean;
    sourceScript?: string;
};

type ComicPipelineImageConfig = { model: string; size?: string; quality?: string };

type ComicPipelineBudget = {
    estimatedImages: number;
    maxImages: number;
    usedImages: number;
};

type ComicPipelineState = {
    phase: ComicPipelinePhase;
    stage?: ComicPipelineStage;
    cursor?: { pageId?: string; panelId?: string };
    pauseReason?: ComicPipelinePauseReason;
    brief?: ComicPipelineBrief;
    budget?: ComicPipelineBudget;
    imageConfig?: ComicPipelineImageConfig;
    lastError?: string;
    updatedAt: string;
};

type ComicPanelTaskStatus = "queued" | "running" | "completed" | "failed" | "stopped";

type ComicPanelTask = {
    clientTaskId: string;
    taskId?: string;
    status: ComicPanelTaskStatus;
    attempts: number;
    error?: string;
    startedAt?: string;
    finishedAt?: string;
};

type ComicPanel = {
    // ...
    task?: ComicPanelTask;
};

type ComicPage = {
    // ...
    /** 工作台成品页的气泡；有该字段的页由工作台负责贴字。 */
    letters?: ComicLetterElement[];
    // pendingPanelTask 删除
};

type ComicProject = {
    // ...
    pipeline?: ComicPipelineState;
};

type ComicCharacter = {
    // ...
    isMain?: boolean;
};
```

`ComicLetterKind / ComicLetterTemplate / ComicLetterElement` 从 `canvas/types.ts` 迁到 `comic/types.ts`（漫画领域类型），`canvas/types.ts` 保留 re-export 兼容现有引用。`ComicLetterElement` 增加可选：

```ts
panelId?: string;        // 来源页格，用于布局变更时重新贴字
source?: "ai" | "manual";
```

### 5.2 投影与持久化

- `CanvasComicMeta` 增加 `pipeline?: ComicPipelineState`；`ComicPageNodeData` 随 `ComicPage` 自动包含 `letters` 与 `task`。
- `selectComicProject` / `applyComicProject` 读写 `pipeline`，并保留页上的 `letters`、`task`。
- `normalizeComicProject` 增加 `pipeline`、`letters`、`task` 默认值；旧项目没有这些字段时保持 `pipeline: undefined`、`letters: undefined`。
- JSON 备份校验（`comic-canvas-backup.ts`）放行新字段；备份格式仍为整份 `CanvasProject` 快照。
- 不新增后端表；项目列表摘要暂不增加流水线进度，P3 可扩展 `CanvasProjectComicSummary`。
- `comicProjectId` / `pageProjectIds` 不再引入；画布漫画册与页节点本来就在同一项目里。

### 5.3 页图与成品

- `pageImage` 是派生缓存：由页格图 + 布局 + `letters` 渲染上传；源真源是 `panels/layout/letters`。
- 合成签名（`comicPageCompositionInputSignature`）加入 `letters` 的 id/kind/text/geometry/template 与 `format`；签名变化即视为过期。
- 页面审核编辑器用同一渲染函数在本地画布预览；审核通过、导出前确保重新合成最新页图。

## 6. AI 生成链路

### 6.1 方案 AI

新增结构化方案 prompt（复用 `requestCanvasAgentTurn` / `jsonrepair` / 现有长度限制）：

```ts
type ComicPlanDraft = {
    concept: { genre; audience; logline; synopsis; styleGuide };
    characters: Array<{
        key: string;                 // AI 内部唯一键，如 "c1"
        name; aliases; role; isMain;
        visualIdentity; defaultLook; behavior; constraints;
        portraitPrompt;
    }>;
    locations: Array<{ key: string; name; description; atmosphere }>;
    chapters: Array<{
        title; summary;
        pages: Array<{
            title; summary;
            panels: Array<{
                description; dialogue; caption; sfx;
                characterKeys: string[]; // 引用 characters.key
                locationKey?: string;    // 引用 locations.key
            }>;
        }>;
    }>;
};
```

- 页数必须符合简报的 `targetPages`（允许 ±2 页，否则带纠错重试一次）；重试后仍不符则不自动裁页，在方案闸门显示页数偏差并要求人确认。总页数 ≤ 80，每页 ≤ 12 格；文本截断。
- 客户端把 `key` 映射为 `nanoid`，写入 `ComicCharacter` / `ComicLocation`，并直接生成 `ComicPanelCharacterBinding`（`source: "ai"`），不再要求人工确认建议。
- 方案修订按范围返回替换对象：`concept`、`character(key)`、`chapter(index)`、`page(chapterIndex,pageIndex)`；客户端只替换该范围，未选范围保留。
- 定妆图：`portraitPrompt` + 项目画风，走图片任务；成功后写入 `character.references.primary.slot` 的 active 图；失败重试 1 次后降级并提示。
- AI 提案必须包含 logline 与梗概；否则规划失败可重试，不走空方案。

### 6.2 排版

- 新增确定性模板库 `comic-layout-templates.ts`：按页格数量（1–6，>6 用等高网格）、页漫/条漫、阅读方向、页面宽高返回归一化矩形；带 2–3 个变体，按页序轮换。
- AI 只决定页与页格数量；矩形由模板产生，避免重叠与额外出图成本。
- 高级页布局仍可自由拖拽；手动布局视为显式覆盖，流水线重跑不覆盖已有自定义矩形（除非用户选择「重排版」）。

### 6.3 页格出图

- 使用现有 `buildComicPanelGenerationContext` / 编译器 v3 / 参考排序 / 首格锚点。
- 出图统一改走 `createCanvasImageTask`（本地渠道可能同步完成，代理渠道返回任务）；轮询 `pollCanvasImageTaskStatus`；停止 `stopCanvasTask`；`clientTaskId` 形如 `comic:${projectId}:${pageId}:${panelId}:${attempt}`。
- 成功后复用 `recordComicPanelGenerationResult` 写入图片、生成上下文与签名；失败重试 2 次，仍失败写 `task.status = "failed"`。
- 手动高级编辑的「生成页格图」也改用同一 runner，删除 `pendingPanelTask` 与同步 `requestImages` 路径。

### 6.4 自动贴字

- 数据：`ComicPage.letters`；从页格 `dialogue`（按换行拆句、去掉「角色：」前缀）、`caption`、`sfx` 生成气泡。
- 类型：对白 `speech`、旁白 `caption`、拟声 `sfx`；思考暂按旁白处理（可手动改）。
- 初始几何：在来源页格安全区内按阅读顺序堆叠；用 `fitComicLetterWidth` 估宽，字号按页宽比例；气泡之间做简单避让与边界裁剪；尾巴默认关闭或朝页格中心，人工可调。
- 阅读方向为右→左时，页格与气泡的初始排序反向。
- 首次流水线生成的气泡 `source: "ai"`；人工修改后 `source: "manual"`。
- 渲染：把 `comic-export.ts` 的 `drawLettering` 抽到共享 `comic-lettering-draw.ts`，工作台合成、审核预览、画布导出共用，保证所见即所得。

### 6.5 拼页与失效

- 合成函数扩展为 `renderComicPageCanvas(project, page, { lettering })` + `composeComicPage`（渲染并上传）。
- 变化映射：

| 改动 | 页格图 | 贴字 | 拼页 | 审核 |
| --- | --- | --- | --- | --- |
| 页格对白/旁白/拟声 | 保留 | 重算该格 AI 气泡，保留手动气泡 | 重拼 | 退回草稿 |
| 页格画面描述/绑定/变体 | 重绘该格 | 保留 | 重拼 | 退回草稿 |
| 页面布局/页序 | 保留（cover 裁切） | AI 气泡重定位，手动气泡保留 | 重拼 | 退回草稿 |
| 角色外观/参考/变体 | 重绘相关格 | 保留 | 重拼 | 退回草稿 |
| 场景 | 重绘相关格 | 保留 | 重拼 | 退回草稿 |
| 画风 / 成品形态 / 方向 | 画风重绘全部格；形态/方向只重排版与拼页 | 形态/方向重排 AI 气泡 | 重拼 | 退回草稿 |

- 「重排版」和「手动改布局」互斥：手动矩形存在时，流水线不自动覆盖；提供显式「恢复 AI 排版」。
- 任何上游改动清空 `pageImage` 并重置审核状态（沿用 `resetComicReviewStatus`）。

## 7. 审核与编辑

### 7.1 页状态

派生页状态：

- `queued`：无任务、无图。
- `generating`：任一会话格 `task.status` 为 queued/running。
- `lettering/composing`：图齐但无最新 `pageImage`。
- `ready`：最新 `pageImage` + `reviewStatus` 为 draft/pending。
- `approved`：`reviewStatus = approved`。
- `changes`：`reviewStatus = changes`。
- `failed`：任一页格 `task.status = failed`。

### 7.2 审核编辑器

- 大图区域由 `renderComicPageCanvas` 实时渲染页格图 + 气泡，不依赖预上传的成品页；编辑气泡即时反馈。
- 气泡：选中、拖动、改文字/类型/模板/宽度/字号/尾巴；文本框自动适配。
- 页格：点击选中，操作「重绘本格」（可附修改意见，走任务系统）、「查看生成上下文」。
- 页面：换布局模板、调整页序、重贴字、整页重跑。
- 保存策略：文本/几何修改立即写入项目并清空 `pageImage`；通过/导出前统一合成最新页图。队列缩略图对过期页显示「待更新」。
- 通过：先确保无失败页格与缺图，再合成页图，最后写 `approved`；批量通过只处理满足条件的页。
- 退回：写入 `changes` + 备注；按选择执行局部重跑。

### 7.3 高级编辑

- 抽屉入口：方案闸门、制作阶段卡、审核页、工作台菜单。
- 复用现有企划/设定/剧本/页布局组件；改动通过影响映射计算页/格/图片数量，展示「影响 X 页 / Y 张图」后确认。
- 高级编辑不改变流水线状态机，只把相关页标记为需重跑；预算不足时暂停等待。
- `ComicReviewStage` 不再作为 tab；其状态操作与问题检查逻辑并入新审核队列。

## 8. 交付与画布协同

- 工作台新增导出弹窗：PDF / CBZ / 长图，复用现有 `comic-export.ts` 的保存函数与 `ComicExportPreset`（DPI、页码、扉页）。默认只导出已通过页，可选择包含草稿并确认。
- 导出输入为按页序排列的成品页图；因为页图已含气泡，导出时不再叠加 `comicBook.lettering`，避免二次贴字。
- 画布漫画册仍可直接导出：同一份 `pageImage`，因此与工作台一致。
- 画布册贴字边界：
  - 页节点带有 `letters` 时，视为工作台成品页；该页在画布册的贴字入口只读，提示「请在漫画工作台修改贴字」。
  - 页节点没有 `letters` 的手工页保持现有画布贴字与导出。
  - 不新增 `comicProjectId` 映射，不恢复发送/回写弹窗。
- 页节点与漫画册的 `pageNodeIds` 继续由 `applyComicProject` 维护；工作台改动即时反映到画布视图。
- JSON 备份包含新字段；旧备份导入后流水线为 `idle`，高级编辑可用。

## 9. 组件与文件落点

新增（除注明外均位于 `web/src/app/(user)/comic/pipeline/`）：

- 流水线、简报、预算、页格任务类型统一定义在 `comic/types.ts`（`ComicProject.pipeline` 直接引用，避免 comic 反向依赖 pipeline）。
- `comic-pipeline-machine.ts`：纯状态迁移、预算检查、页状态派生。
- `comic-pipeline-impact.ts`：改动 → 受影响页/格映射与重跑计划。
- `comic-plan-ai.ts`：方案 prompt、解析、校验、按范围修订。
- `comic-layout-templates.ts`：页漫/条漫布局模板。
- `comic-lettering-layout.ts`：文本拆句、气泡分型、避让定位。
- `use-comic-pipeline.ts`：runner、任务提交/轮询/停止、断点恢复。
- `components/comic-pipeline-view.tsx`：制作视图与顶栏动作。
- `components/comic-plan-gate.tsx`：方案审核。
- `components/comic-page-review.tsx`：审核队列 + 页编辑器。
- `components/comic-delivery-panel.tsx`：导出与画布入口。
- `components/comic-advanced-editors.tsx`：高级编辑抽屉。

修改：

- `comic/types.ts`、`comic/utils/comic-project.ts`：新字段、normalize、按页/格更新、删除 `pendingPanelTask`。
- `comic/utils/comic-page-composition.ts`：渲染函数 + 气泡绘制 + 签名。
- `comic/utils/comic-image-generation.ts`：定妆图/局部重绘 prompt 复用。
- `comic/components/comic-layout-stage.tsx`：手动生成改任务系统。
- `comic/components/comic-review-stage.tsx`：移除或仅保留可复用检查逻辑。
- `canvas/[id]/components/comic-workbench.tsx`：默认渲染流水线；高级编辑抽屉；移除顶部五阶段 `Segmented`。
- `comic/page.tsx`：新建简报弹窗；项目卡展示流水线阶段/进度（P3）。
- `canvas/[id]/lib/comic-graph-types.ts`、`comic-canvas-projection.ts`：pipeline/letters/task 投影。
- `canvas/[id]/lib/comic-canvas-backup.ts`：新字段校验。
- `canvas/utils/comic-lettering.ts`、`canvas/[id]/lib/comic-export.ts`、`canvas/components/canvas-comic-book-overlay.tsx`：共享绘制与只读边界。
- `canvas/utils/comic-canvas-project.ts` / `store.createComicProject`：新建时写入 `pipeline: idle` 与简报（或创建后由页面初始化）。

不新增后端文件。

## 10. 实施切片

### P1：流水线基座

1. 类型、normalize、投影、备份校验、页格任务字段。
2. 状态机、预算、runner、断点恢复；画布任务系统接入。
3. 新建简报、方案 AI、方案闸门（含定妆图）；P1 支持手动编辑与整案重写，按角色/章节/页的定向 AI 重写放 P2。
4. 布局模板、自动贴字、共享渲染、自动拼页。
5. 制作视图与基础成页审核（只读预览、通过/退回、批量通过）。

P1 结束时：一句想法 → 方案 → 自动跑完整本（可按预算暂停/恢复）→ 逐页审核 → 画布册可见带字页；还不能页内改气泡或单格重绘。

### P2：页内编辑与定向重跑

1. 审核编辑器：气泡编辑/拖拽、单格重绘、布局模板切换、页序。
2. 影响映射、局部重跑、重贴字、预算调整、失败重试。
3. 高级编辑抽屉与失效提示；删除旧五阶段主路径与 `pendingPanelTask`。

### P3：交付与打磨

1. 工作台 PDF/CBZ/长图导出；画布册贴字只读边界。
2. 项目列表流水线进度、移动端/深浅主题、长项目性能。
3. 真实模型小额度验收、完整回归、文档。

## 11. 验收标准

1. 新用户从 `/comic` 新建，只填想法与选项即可进入方案闸门，方案页可读、可改、可通过；不经过五个 tab。
2. 方案通过后无人工点击「生成页格图 / 合成整页」；页进度、预算与失败状态可见。
3. 制作中刷新/关闭再打开：`producing` 自动续跑，不重复扣费；手动暂停保持暂停；预算耗尽在超限前暂停。
4. 单格失败重试 2 次后进入失败态，可重试并继续；不出现静默空页。
5. 成页审核可改气泡文字与位置、重绘单格、换布局；只有受影响页重新拼合；通过后成品页与编辑器一致；支持批量通过。
6. 页图含文字；工作台导出的 PDF/CBZ/长图与画布册导出一致；画布册对带 `letters` 的页禁止二次贴字。
7. 旧项目不迁移也可打开：无 `pipeline` 时进入高级编辑/流水线启动卡，不丢失原页、角色与审稿状态。
8. 高级编辑与流水线共用同一份 `CanvasProject`，不存在第二套 store、同步域或任务记录。
9. 深浅主题、390/768/1440 宽度可用；无横向溢出。
10. 单测覆盖状态机、预算、影响映射、布局模板、贴字避让、投影往返；任务层用 mock 覆盖提交/轮询/重试/停止；typecheck 与 build 由实施后统一验证。

## 12. 风险与对策

- **关页计费**：浏览器关闭时最多有 1–2 个已提交任务可能继续并计费；页面关闭时用 `pagehide` + keepalive 尽力调用停止接口，但不保证。严格零消耗需要服务端调度，属非目标。
- **自动贴字观感**：规则避让无法理解画面重点；审核页可拖拽、改字号/宽度，后续可接入视觉模型。
- **预算估算偏差**：以图片张数为准而非金额；重试计入；方案后按实际页格数校正并要求确认。
- **投影丢字段**：新增字段必须补投影/备份往返测试；旧备份导入时 normalize 兜底。
- **本地渠道差异**：直连渠道可能同步返回，代理渠道异步；runner 同时支持 `completed` 直落图与轮询态。
- **编辑与生成竞态**：只允许审核已就绪页；生成中的页不开放编辑；恢复时以页格签名判断过期。
- **模型/价格变化**：制作开始时快照图片模型配置；中途修改需确认，已生成页保留。

## 13. 不做清单

- 不做服务端后台队列、离线生成、跨设备接力生成。
- 不做多人审核、审稿人身份、审批记录。
- 不做发布/版本/锁定。
- 不做 AI 视觉评审、自动避脸、自动判断气泡遮挡。
- 不做 AI 封面（默认第一页；封面在画布册调整）。
- 不恢复 `comicProjectId/pageProjectIds`、发送/回写弹窗或第二套漫画项目系统。
- 不把手工漫画册的贴字搬进工作台。

## 14. 关联

- 现有漫画并入画布设计：`docs/superpowers/specs/2026-11-24-comic-as-canvas-design.md`
- 漫画类型：`web/src/app/(user)/comic/types.ts`
- 投影：`web/src/app/(user)/canvas/[id]/lib/comic-canvas-projection.ts`
- 生成编译器：`web/src/app/(user)/comic/utils/comic-image-generation.ts`
- 合成：`web/src/app/(user)/comic/utils/comic-page-composition.ts`
- 贴字：`web/src/app/(user)/canvas/utils/comic-lettering.ts`
- 导出：`web/src/app/(user)/canvas/[id]/lib/comic-export.ts`
- 工作台壳：`web/src/app/(user)/canvas/[id]/components/comic-workbench.tsx`
