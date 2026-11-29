# AI 漫画流水线 P1 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让新建漫画只需一句想法与少量选项，就能自动完成方案、排版、页格出图、自动贴字与拼页，并进入成页审核；P1 不含页内气泡编辑与单格重绘（P2）。

**Architecture:** 在既有 `CanvasProject(domain="comic") + ComicProject 投影` 上新增 `pipeline` 状态与页格任务字段；制作 runner 复用现有角色上下文编译器、画布图片任务系统、确定性布局模板、共享贴字渲染与页合成；工作台顶层由五阶段切换改为「制作 / 审核 / 高级编辑」。

**Tech Stack:** Next.js App Router、React 19、TypeScript、antd 6、Tailwind、Zustand、localforage、bun test（node:test）、现有画布图片任务 API。

**Spec:** `docs/superpowers/specs/2026-11-29-comic-ai-pipeline-design.md`

## Global Constraints

- 一个漫画项目 = 一个 `CanvasProject(domain="comic")`；不新增漫画 store、项目壳、同步域或后端任务表。
- 流水线状态随画布项目 JSON 保存；不新增后端接口，出图只走 `createCanvasImageTask / pollCanvasImageTaskStatus / stopCanvasTask`。
- 两道闸门固定：方案审核、成页审核；其余步骤自动推进。
- 预算以图片张数计，`usedImages` 在任务创建时计数（含在途、重试、定妆图）。
- 页图是派生缓存；`ComicPage.letters` 是工作台贴字真源。
- 旧五阶段编辑器保留为「高级编辑」，不出现第二套数据真源。
- 旧项目不迁移：无 `pipeline` 时进入「开始 AI 流水线」卡与高级编辑，不丢原数据。
- P1 不改画布漫画册贴字行为（只读边界属 P3）；带 `letters` 的页在 P1 仍可能被画布贴字，仅在新项目流程中不产生漫画册贴字。
- 不引入新依赖；测试命令在 `web/` 下执行：`bun test "<file>"`。
- 按 `AGENTS.md`，实施时跑单元测试即可；typecheck / build 由用户统一执行。
- 每次提交只包含当前 Task 的文件；不夹带并行工作区改动。

## File Structure

新增：

- `web/src/app/(user)/comic/pipeline/comic-pipeline-machine.ts`：纯状态、页状态、预算与进度派生。
- `web/src/app/(user)/comic/pipeline/comic-plan-ai.ts`：方案 prompt、解析、应用与定向合并。
- `web/src/app/(user)/comic/pipeline/comic-layout-templates.ts`：页漫/条漫确定性布局模板。
- `web/src/app/(user)/comic/pipeline/comic-lettering-layout.ts`：对白拆句、气泡分型、避让定位。
- `web/src/app/(user)/comic/pipeline/comic-panel-task.ts`：图片任务端口、页格生成、轮询与重试。
- `web/src/app/(user)/comic/pipeline/comic-pipeline-runner.ts`：定妆、排版、逐页出图、贴字、拼页与预算。
- `web/src/app/(user)/comic/pipeline/use-comic-pipeline.ts`：React 编排、自动续跑、暂停/恢复/通过。
- `web/src/app/(user)/comic/pipeline/components/comic-pipeline-view.tsx`：制作/审核/成品主视图与顶栏。
- `web/src/app/(user)/comic/pipeline/components/comic-plan-gate.tsx`：方案审核。
- `web/src/app/(user)/comic/pipeline/components/comic-review-queue.tsx`：P1 基础成页审核。
- `web/src/app/(user)/comic/pipeline/components/comic-advanced-editors.tsx`：高级编辑抽屉。
- `web/src/app/(user)/comic/components/comic-create-dialog.tsx`：新建漫画简报。
- `web/src/app/(user)/canvas/utils/comic-lettering-draw.ts`：共享气泡绘制。

修改：

- `comic/types.ts`、`comic/utils/comic-project.ts`：新类型、normalize、页格任务写回。
- `comic/utils/comic-page-composition.ts`：页渲染、气泡绘制、合成签名。
- `canvas/types.ts`、`canvas/utils/comic-lettering.ts`、`canvas/[id]/lib/comic-export.ts`：贴字类型迁移与共享绘制。
- `canvas/[id]/lib/comic-graph-types.ts`、`comic-canvas-projection.ts`、`comic-canvas-backup.ts`：pipeline/letters/task 投影与校验。
- `canvas/[id]/components/comic-workbench.tsx`：默认流水线视图、高级编辑抽屉、移除顶部五阶段切换。
- `canvas/stores/use-canvas-store.ts`、`canvas/utils/comic-canvas-project.ts`：创建时写入 pipeline。
- `comic/page.tsx`：新建简报弹窗。

---

### Task 1: 贴字类型迁移与共享绘制

**Files:**
- Modify: `web/src/app/(user)/comic/types.ts`
- Modify: `web/src/app/(user)/canvas/types.ts`
- Modify: `web/src/app/(user)/canvas/utils/comic-lettering.ts`
- Create: `web/src/app/(user)/canvas/utils/comic-lettering-draw.ts`
- Modify: `web/src/app/(user)/canvas/[id]/lib/comic-export.ts`
- Test: `web/src/app/(user)/canvas/utils/comic-lettering.test.ts`（现有）

**Interfaces:**
- Consumes: 现有 `ComicLetterElement` 数据结构与导出绘制逻辑。
- Produces: `ComicLetterKind / ComicLetterTemplate / ComicLetterElement` 从 `comic/types` 导出，`ComicLetterElement` 增加 `panelId?: string; source?: "ai" | "manual"`；`comic-lettering-draw.ts` 导出 `drawComicLettering(context: CanvasRenderingContext2D, elements: ComicLetterElement[], width: number, height: number): void` 与 `wrapComicCanvasText(context, text, maxWidth): string[]`。

- [ ] **Step 1: 跑现有贴字测试作为基线**

Run: `cd web && bun test "src/app/(user)/canvas/utils/comic-lettering.test.ts"`
Expected: PASS。

- [ ] **Step 2: 迁移类型**

在 `comic/types.ts` 增加：

```ts
export type ComicLetterKind = "speech" | "thought" | "caption" | "sfx";
export type ComicLetterTemplate = "oval" | "rounded" | "boxed" | "cloud" | "caption";

export type ComicLetterElement = {
    id: string;
    kind: ComicLetterKind;
    text: string;
    x: number;
    y: number;
    width: number;
    fontSize: number;
    align: "left" | "center" | "right";
    tail: "none" | "left" | "right";
    template?: ComicLetterTemplate;
    tailX?: number;
    panelId?: string;
    source?: "ai" | "manual";
};
```

把 `canvas/types.ts` 中原定义替换为：

```ts
export type { ComicLetterElement, ComicLetterKind, ComicLetterTemplate } from "@/app/(user)/comic/types";
```

把 `canvas/utils/comic-lettering.ts` 的 import 改为 `from "@/app/(user)/comic/types"`。

- [ ] **Step 3: 抽取共享绘制**

把 `comic-export.ts` 的 `drawLettering` 与 `wrapComicCanvasText` 原样移到新文件 `comic-lettering-draw.ts`：`drawLettering` 改名 `drawComicLettering` 并导出；`wrapComicCanvasText` 导出。`comic-export.ts` 改为：

```ts
import { drawComicLettering, wrapComicCanvasText } from "../../utils/comic-lettering-draw";
// drawLettering(...) 调用处改为 drawComicLettering(...)
```

删除 `comic-export.ts` 内的两份旧实现。

- [ ] **Step 4: 跑测试**

Run: `cd web && bun test "src/app/(user)/canvas/utils/comic-lettering.test.ts"`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add "web/src/app/(user)/comic/types.ts" "web/src/app/(user)/canvas/types.ts" "web/src/app/(user)/canvas/utils/comic-lettering.ts" "web/src/app/(user)/canvas/utils/comic-lettering-draw.ts" "web/src/app/(user)/canvas/[id]/lib/comic-export.ts"
git commit -m "refactor(comic): 迁移贴字类型并抽出共享绘制"
```

---

### Task 2: 流水线数据模型、投影与备份

**Files:**
- Modify: `web/src/app/(user)/comic/types.ts`
- Modify: `web/src/app/(user)/comic/utils/comic-project.ts`
- Modify: `web/src/app/(user)/canvas/[id]/lib/comic-graph-types.ts`
- Modify: `web/src/app/(user)/canvas/[id]/lib/comic-canvas-projection.ts`
- Modify: `web/src/app/(user)/canvas/[id]/lib/comic-canvas-backup.ts`
- Test: `web/src/app/(user)/comic/utils/comic-project.test.ts`
- Test: `web/src/app/(user)/canvas/[id]/lib/comic-canvas-projection.test.ts`
- Test: `web/src/app/(user)/canvas/[id]/lib/comic-canvas-backup.test.ts`

**Interfaces:**
- Consumes: `ComicProject`、`CanvasComicMeta`、`ComicPageNodeData`、`normalizeComicProject`、`selectComicProject / applyComicProject`。
- Produces: `ComicPipelinePhase / Stage / PauseReason / Brief / ImageConfig / Budget / State`、`ComicPanelTask`；`ComicPage.letters?: ComicLetterElement[]`、`ComicPanel.task?: ComicPanelTask`、`ComicProject.pipeline?: ComicPipelineState`、`ComicCharacter.isMain? / portraitPrompt? / planKey?`、`ComicLocation.planKey?`；normalize/projection/backup 保留新字段。

- [ ] **Step 1: 写失败测试**

在 `comic-project.test.ts` 追加：

```ts
test("pipeline, page letters and panel tasks survive normalization", () => {
    const input = {
        title: "流水线",
        pipeline: {
            phase: "producing" as const,
            stage: "panel" as const,
            cursor: { pageId: "p1", panelId: "p1-1" },
            budget: { estimatedImages: 12, maxImages: 14, usedImages: 3 },
            brief: { idea: "雨夜追凶", genre: "悬疑", style: "黑白网点", format: "page" as const, direction: "rtl" as const, targetPages: 12, autoCharacterPortraits: true },
            updatedAt: "2026-11-29T00:00:00.000Z",
        },
        chapters: [{
            id: "ch1",
            pages: [{
                id: "p1",
                panels: [{ id: "p1-1", task: { clientTaskId: "c1", taskId: "t1", status: "running" as const, attempts: 1 } }],
                letters: [{ id: "l1", kind: "speech" as const, text: "别回头", x: 0.1, y: 0.1, width: 0.3, fontSize: 0.02, align: "center" as const, tail: "none" as const, panelId: "p1-1", source: "ai" as const }],
            }],
        }],
    };
    const normalized = normalizeComicProject(input, "comic-pipeline");
    assert.equal(normalized.pipeline?.budget?.usedImages, 3);
    assert.equal(normalized.chapters[0]?.pages[0]?.panels[0]?.task?.taskId, "t1");
    assert.equal(normalized.chapters[0]?.pages[0]?.letters?.[0]?.text, "别回头");
    assert.deepEqual(normalizeComicProject(normalized, "comic-pipeline"), normalized);
});
```

在 `comic-canvas-projection.test.ts` 追加：

```ts
test("pipeline and page letters round trip through the canvas document", () => {
    const view = comicProject({
        pipeline: { phase: "producing", stage: "panel", budget: { estimatedImages: 10, maxImages: 12, usedImages: 2 }, updatedAt: "2026-11-29T00:00:00.000Z" },
        chapters: [{ id: "ch1", title: "第一幕", summary: "", pages: [{ ...page("p1", "ch1"), letters: [{ id: "l1", kind: "speech", text: "站住", x: 0.1, y: 0.1, width: 0.3, fontSize: 0.02, align: "center", tail: "none", source: "ai" }] }] }],
    });
    const committed = applyComicProject(buildComicCanvasProject("雨夜", context), view);
    assert.equal(committed.comic?.pipeline?.phase, "producing");
    const selected = selectComicProject(committed);
    assert.equal(selected?.pipeline?.budget?.usedImages, 2);
    assert.equal(selected?.chapters[0]?.pages[0]?.letters?.[0]?.text, "站住");
});
```

在 `comic-canvas-backup.test.ts` 增加一个 round-trip 用例（复用现有最小项目构造函数，给 `comic.pipeline` 与页 `letters` 赋值后 `parse(serialize(project))`，断言字段保留）。测试名：`"comic canvas backup keeps pipeline and page letters"`。

- [ ] **Step 2: 运行测试确认失败**

Run: `cd web && bun test "src/app/(user)/comic/utils/comic-project.test.ts" "src/app/(user)/canvas/[id]/lib/comic-canvas-projection.test.ts" "src/app/(user)/canvas/[id]/lib/comic-canvas-backup.test.ts"`
Expected: FAIL（类型字段不存在 / 字段丢失）。

- [ ] **Step 3: 增加类型**

在 `comic/types.ts` 增加 Task 1 的贴字类型之后：

```ts
export type ComicPipelinePhase = "idle" | "planning" | "plan_review" | "producing" | "page_review" | "completed" | "paused" | "failed";
export type ComicPipelineStage = "portrait" | "layout" | "panel" | "lettering" | "compose";
export type ComicPipelinePauseReason = "user" | "budget" | "error";
export type ComicPanelTaskStatus = "queued" | "running" | "completed" | "failed" | "stopped";

export type ComicPipelineBrief = {
    idea: string;
    genre: string;
    style: string;
    format: ComicFormat;
    direction: ComicDirection;
    targetPages: number;
    autoCharacterPortraits: boolean;
    sourceScript?: string;
};
export type ComicPipelineImageConfig = { model: string; size?: string; quality?: string };
export type ComicPipelineBudget = { estimatedImages: number; maxImages: number; usedImages: number };
export type ComicPipelineState = {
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
export type ComicPanelTask = {
    clientTaskId: string;
    taskId?: string;
    status: ComicPanelTaskStatus;
    attempts: number;
    error?: string;
    startedAt?: string;
    finishedAt?: string;
};
```

在 `ComicPanel` 增加 `task?: ComicPanelTask;`；在 `ComicPage` 增加 `letters?: ComicLetterElement[];`；在 `ComicProject` 增加 `pipeline?: ComicPipelineState;`；在 `ComicCharacter` 增加 `isMain?: boolean; portraitPrompt?: string; planKey?: string;`；在 `ComicLocation` 增加 `planKey?: string;`。

- [ ] **Step 4: normalize 保留新字段**

在 `normalizeComicProject` 的 panel 映射中加入 `task: panel.task`；page 映射加入 `letters: Array.isArray(page.letters) ? page.letters : undefined`；返回对象加入 `pipeline: project.pipeline`。`ComicCharacter` / `ComicLocation` normalize 保留 `isMain / portraitPrompt / planKey`。在 `comic-project.ts` 增加：

```ts
export function updateComicPipeline(project: ComicProject, patch: Partial<ComicPipelineState>): ComicProject {
    const base: ComicPipelineState = project.pipeline || { phase: "idle", updatedAt: new Date().toISOString() };
    return { ...project, pipeline: { ...base, ...patch, updatedAt: new Date().toISOString() } };
}

export function setComicPanelTask(project: ComicProject, chapterId: string, pageId: string, panelId: string, task: ComicPanelTask | undefined): ComicProject {
    return updateComicPanel(project, chapterId, pageId, panelId, { task });
}
```

- [ ] **Step 5: 投影与图类型**

`ComicPageNodeData` 自动包含 `letters`；`CanvasComicMeta` 增加 `pipeline?: ComicPipelineState`。在 `selectComicProject` 返回对象加入 `pipeline: comic.pipeline`；在 `applyComicProject` 的 `nextComic` 加入 `pipeline: next.pipeline`。`pageNodePayload` / `comicPageFromNode` 已整对象透传，无需额外字段。

- [ ] **Step 6: 备份校验**

在 `comic-canvas-backup.ts`：`validatePagePayload` 增加 `if (page.letters !== undefined) { ... }`（数组，元素走现有 `validateLetter`）；`validatePanel` 增加 task 校验：对象、`clientTaskId` 非空、`status` ∈ queued/running/completed/failed/stopped、`attempts` 有限数；`validateComicMeta` 所在校验处增加 `optionalRecord(comic.pipeline, "漫画流水线")` 与 `brief/budget` 的基础类型检查（phase 字符串、budget 三个有限数）。不要删除 `pendingPanelTask` 校验。

- [ ] **Step 7: 跑测试**

Run: `cd web && bun test "src/app/(user)/comic/utils/comic-project.test.ts" "src/app/(user)/canvas/[id]/lib/comic-canvas-projection.test.ts" "src/app/(user)/canvas/[id]/lib/comic-canvas-backup.test.ts"`
Expected: PASS。

- [ ] **Step 8: 提交**

```bash
git add "web/src/app/(user)/comic/types.ts" "web/src/app/(user)/comic/utils/comic-project.ts" "web/src/app/(user)/canvas/[id]/lib/comic-graph-types.ts" "web/src/app/(user)/canvas/[id]/lib/comic-canvas-projection.ts" "web/src/app/(user)/canvas/[id]/lib/comic-canvas-backup.ts" "web/src/app/(user)/comic/utils/comic-project.test.ts" "web/src/app/(user)/canvas/[id]/lib/comic-canvas-projection.test.ts" "web/src/app/(user)/canvas/[id]/lib/comic-canvas-backup.test.ts"
git commit -m "feat(comic): 增加流水线状态与页格任务数据模型"
```

---

### Task 3: 流水线纯状态机与页状态

**Files:**
- Create: `web/src/app/(user)/comic/pipeline/comic-pipeline-machine.ts`
- Test: `web/src/app/(user)/comic/pipeline/comic-pipeline-machine.test.ts`

**Interfaces:**
- Consumes: `ComicPage`、`ComicPipelineState`、`ComicProject`、现有 `comicPageIssues`。
- Produces:
  - `type ComicPagePipelineStatus = "queued" | "generating" | "composing" | "ready" | "approved" | "changes" | "failed"`
  - `comicPipelinePageStatus(page: ComicPage): ComicPagePipelineStatus`
  - `comicPipelineProgress(project: ComicProject): { totalPages; readyPages; approvedPages; failedPages; totalPanels; donePanels }`
  - `comicPipelineCanSubmitImage(state?: ComicPipelineState): boolean`
  - `comicPipelinePageIssues(page: ComicPage): Array<{ level: "error" | "warning"; message: string }>`
  - `comicPipelinePageApprovable(page: ComicPage): boolean`
  - `comicPipelineOutcome(project: ComicProject): "producing" | "page_review" | "failed"`

- [ ] **Step 1: 写失败测试**

```ts
import assert from "node:assert/strict";
import test from "node:test";

import { createComicPanel, createComicProject, updateComicPage, updateComicPanel } from "../utils/comic-project";
import { comicPipelineCanSubmitImage, comicPipelineOutcome, comicPipelinePageApprovable, comicPipelinePageIssues, comicPipelinePageStatus, comicPipelineProgress } from "./comic-pipeline-machine";

function onePageProject() {
    return createComicProject({ title: "状态机" });
}

test("page pipeline status follows task, image and review state", () => {
    let project = onePageProject();
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    const panel = page.panels[0]!;
    assert.equal(comicPipelinePageStatus(page), "queued");
    project = updateComicPanel(project, chapter.id, page.id, panel.id, { task: { clientTaskId: "c1", status: "running", attempts: 1 } });
    assert.equal(comicPipelinePageStatus(project.chapters[0]!.pages[0]!), "generating");
    project = updateComicPanel(project, chapter.id, page.id, panel.id, { task: undefined, image: { url: "blob:panel" } });
    assert.equal(comicPipelinePageStatus(project.chapters[0]!.pages[0]!), "composing");
    project = updateComicPage(project, chapter.id, page.id, { pageImage: { url: "blob:page" } });
    assert.equal(comicPipelinePageStatus(project.chapters[0]!.pages[0]!), "ready");
    project = updateComicPage(project, chapter.id, page.id, { reviewStatus: "approved" });
    assert.equal(comicPipelinePageStatus(project.chapters[0]!.pages[0]!), "approved");
    project = updateComicPanel(project, chapter.id, page.id, panel.id, { task: { clientTaskId: "c2", status: "failed", attempts: 3, error: "上游失败" } });
    assert.equal(comicPipelinePageStatus(project.chapters[0]!.pages[0]!), "failed");
});

test("budget guard and progress count in-flight tasks", () => {
    const project = onePageProject();
    const state = { phase: "producing" as const, budget: { estimatedImages: 2, maxImages: 2, usedImages: 1 }, updatedAt: "2026-11-29T00:00:00.000Z" };
    assert.equal(comicPipelineCanSubmitImage(state), true);
    assert.equal(comicPipelineCanSubmitImage({ ...state, budget: { ...state.budget, usedImages: 2 } }), false);
    assert.equal(comicPipelineCanSubmitImage({ ...state, phase: "paused" }), false);
    assert.deepEqual(comicPipelineProgress(project), { totalPages: 1, readyPages: 0, approvedPages: 0, failedPages: 0, totalPanels: 1, donePanels: 0 });
});

test("approval requires a composed page, all panel images and no failed task", () => {
    const project = onePageProject();
    const page = project.chapters[0]!.pages[0]!;
    assert.equal(comicPipelinePageApprovable(page), false);
    const withImage = { ...page, pageImage: { url: "blob:page" }, panels: [{ ...page.panels[0]!, image: { url: "blob:panel" } }] };
    assert.equal(comicPipelinePageApprovable(withImage), true);
    assert.ok(comicPipelinePageIssues({ ...withImage, panels: [{ ...withImage.panels[0]!, image: undefined }] }).some((issue) => issue.level === "error"));
    const failed = { ...withImage, panels: [{ ...withImage.panels[0]!, task: { clientTaskId: "c1", status: "failed" as const, attempts: 3 } }] };
    assert.equal(comicPipelinePageApprovable(failed), false);
});

test("outcome waits for every page and surfaces failures", () => {
    let project = onePageProject();
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    assert.equal(comicPipelineOutcome(project), "producing");
    project = updateComicPage(project, chapter.id, page.id, { pageImage: { url: "blob:page" } });
    assert.equal(comicPipelineOutcome(project), "page_review");
    project = updateComicPanel(project, chapter.id, page.id, page.panels[0]!.id, { task: { clientTaskId: "c1", status: "failed", attempts: 3 } });
    assert.equal(comicPipelineOutcome(project), "failed");
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd web && bun test "src/app/(user)/comic/pipeline/comic-pipeline-machine.test.ts"`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现状态机**

```ts
import type { ComicPage, ComicPipelineState, ComicProject } from "../types";
import { comicPageIssues } from "../utils/comic-project";

export type ComicPagePipelineStatus = "queued" | "generating" | "composing" | "ready" | "approved" | "changes" | "failed";
export type ComicPagePipelineIssue = { level: "error" | "warning"; message: string };

export function comicPipelinePageStatus(page: ComicPage): ComicPagePipelineStatus {
    if (page.panels.some((panel) => panel.task?.status === "failed")) return "failed";
    if (page.panels.some((panel) => panel.task?.status === "queued" || panel.task?.status === "running")) return "generating";
    if (page.panels.length && page.panels.some((panel) => !panel.image)) return "queued";
    if (!page.pageImage) return "composing";
    if (page.reviewStatus === "approved") return "approved";
    if (page.reviewStatus === "changes") return "changes";
    return "ready";
}

export function comicPipelineProgress(project: ComicProject) {
    const pages = project.chapters.flatMap((chapter) => chapter.pages);
    return {
        totalPages: pages.length,
        readyPages: pages.filter((page) => ["ready", "approved", "changes"].includes(comicPipelinePageStatus(page))).length,
        approvedPages: pages.filter((page) => page.reviewStatus === "approved" && Boolean(page.pageImage)).length,
        failedPages: pages.filter((page) => comicPipelinePageStatus(page) === "failed").length,
        totalPanels: pages.reduce((total, page) => total + page.panels.length, 0),
        donePanels: pages.reduce((total, page) => total + page.panels.filter((panel) => panel.image).length, 0),
    };
}

export function comicPipelineCanSubmitImage(state?: ComicPipelineState) {
    return Boolean(state?.phase === "producing" && state.budget && state.budget.usedImages < state.budget.maxImages);
}

export function comicPipelinePageIssues(page: ComicPage): ComicPagePipelineIssue[] {
    const issues: ComicPagePipelineIssue[] = [...comicPageIssues(page)];
    if (!page.panels.length) issues.push({ level: "error", message: "本页没有页格" });
    page.panels.forEach((panel, index) => {
        if (!panel.image) issues.push({ level: "error", message: `第 ${index + 1} 格没有图片` });
        if (panel.task?.status === "failed") issues.push({ level: "error", message: `第 ${index + 1} 格生成失败：${panel.task.error || "未知错误"}` });
    });
    if (!page.pageImage) issues.push({ level: "error", message: "成品页尚未合成" });
    return issues;
}

export function comicPipelinePageApprovable(page: ComicPage) {
    return comicPipelinePageIssues(page).every((issue) => issue.level !== "error") && Boolean(page.pageImage);
}

export function comicPipelineOutcome(project: ComicProject): "producing" | "page_review" | "failed" {
    const pages = project.chapters.flatMap((chapter) => chapter.pages);
    if (!pages.length) return "producing";
    if (pages.some((page) => comicPipelinePageStatus(page) === "failed")) return "failed";
    return pages.every((page) => Boolean(page.pageImage)) ? "page_review" : "producing";
}
```

- [ ] **Step 4: 跑测试**

Run: `cd web && bun test "src/app/(user)/comic/pipeline/comic-pipeline-machine.test.ts"`
Expected: PASS（4 tests）。

- [ ] **Step 5: 提交**

```bash
git add "web/src/app/(user)/comic/pipeline/comic-pipeline-machine.ts" "web/src/app/(user)/comic/pipeline/comic-pipeline-machine.test.ts"
git commit -m "feat(comic): 增加流水线页状态与预算守卫"
```

---

### Task 4: 方案 AI（整案生成 + 手动编辑，定向修订留 P2）

> P1 先支持「整案生成 + 带修改意见重生成」；按角色/章节/页的定向 AI 重写放 P2，方案闸门仍可手动改字段与打开高级编辑。

**Files:**
- Create: `web/src/app/(user)/comic/pipeline/comic-plan-ai.ts`
- Test: `web/src/app/(user)/comic/pipeline/comic-plan-ai.test.ts`

**Interfaces:**
- Consumes: `requestCanvasAgentTurn`、`cleanAiJsonText`、`jsonrepair`、`ComicPipelineBrief`、`createComicCharacter / createComicLocation / createComicPanel`。
- Produces:
  - `type ComicPlanDraft`（见下）
  - `parseComicPlanDraft(content: string, targetPages: number): ComicPlanDraft`
  - `applyComicPlanDraft(project: ComicProject, draft: ComicPlanDraft): ComicProject`
  - `comicPlanBriefContent(brief: ComicPipelineBrief, instruction?: string): string`
  - `comicCharacterPortraitPrompt(project: ComicProject, character: ComicCharacter): string`
  - `requestComicPlan(config: AiConfig, brief: ComicPipelineBrief, instruction?: string, signal?: AbortSignal): Promise<ComicPlanDraft>`

- [ ] **Step 1: 写失败测试**

```ts
import assert from "node:assert/strict";
import test from "node:test";

import { createComicProject } from "../utils/comic-project";
import { applyComicPlanDraft, parseComicPlanDraft } from "./comic-plan-ai";

const plan = {
    concept: { genre: "悬疑", audience: "青年", logline: "夜班保安追查失踪案", synopsis: "完整梗概", styleGuide: "黑白网点，强对比" },
    characters: [{ key: "c1", name: "沈迟", aliases: ["阿迟"], role: "主角", isMain: true, visualIdentity: { description: "风衣男", ageRange: "30", bodyProportions: "", face: "窄脸", hairstyle: "短发", skinTone: "", signatureFeatures: "左眉疤" }, defaultLook: { outfit: "黑风衣", palette: "黑白", fixedProps: "手电" }, behavior: { personality: "克制", speechStyle: "短句", expressionBaseline: "冷淡" }, constraints: { mustKeep: ["左眉疤"], forbidden: [] }, portraitPrompt: "黑白漫画风，风衣男半身定妆" }],
    locations: [{ key: "l1", name: "旧公寓", description: "六层老楼", atmosphere: "潮湿" }],
    chapters: [{ title: "第一章", summary: "失踪", pages: [{ title: "第 1 页", summary: "夜巡", panels: [{ description: "远景，楼道", dialogue: "沈迟：谁在那里？", caption: "", sfx: "咔", characterKeys: ["c1"], locationKey: "l1" }] }] }],
};

test("plan parser validates pages and bounds fields", () => {
    const parsed = parseComicPlanDraft(JSON.stringify(plan), 1);
    assert.equal(parsed.characters[0]?.key, "c1");
    assert.equal(parsed.chapters[0]?.pages[0]?.panels[0]?.characterKeys[0], "c1");
    assert.throws(() => parseComicPlanDraft(JSON.stringify({ ...plan, chapters: [] }), 1), /章节/);
    assert.throws(() => parseComicPlanDraft(JSON.stringify({ ...plan, concept: { ...plan.concept, logline: "" } }), 1), /logline/);
});

test("applying a plan writes ids, bindings and plan keys", () => {
    const project = applyComicPlanDraft(createComicProject({ title: "夜巡" }), parseComicPlanDraft(JSON.stringify(plan), 1));
    assert.equal(project.characters[0]?.name, "沈迟");
    assert.equal(project.characters[0]?.planKey, "c1");
    assert.equal(project.characters[0]?.isMain, true);
    assert.equal(project.locations[0]?.name, "旧公寓");
    assert.equal(project.chapters.length, 1);
    assert.equal(project.chapters[0]?.pages[0]?.panels[0]?.dialogue, "沈迟：谁在那里？");
    assert.equal(project.chapters[0]?.pages[0]?.panels[0]?.characterBindings[0]?.characterId, project.characters[0]?.id);
    assert.equal(project.chapters[0]?.pages[0]?.panels[0]?.characterBindings[0]?.source, "ai");
    assert.equal(project.stage, "script");
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd web && bun test "src/app/(user)/comic/pipeline/comic-plan-ai.test.ts"`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现解析与应用**

```ts
import { jsonrepair } from "jsonrepair";
import { nanoid } from "nanoid";

import { cleanAiJsonText } from "@/lib/ai-json";
import { requestCanvasAgentTurn } from "@/services/api/canvas-agent";
import type { AiConfig } from "@/stores/use-config-store";
import type { ComicCharacter, ComicPipelineBrief, ComicProject } from "../types";
import { createComicCharacter, createComicLocation, createComicPanel } from "../utils/comic-project";

export type ComicPlanDraft = {
    concept: { genre: string; audience: string; logline: string; synopsis: string; styleGuide: string };
    characters: Array<{ key: string; name: string; aliases: string[]; role: string; isMain: boolean; visualIdentity: ComicCharacter["visualIdentity"]; defaultLook: ComicCharacter["defaultLook"]; behavior: ComicCharacter["behavior"]; constraints: ComicCharacter["constraints"]; portraitPrompt: string }>;
    locations: Array<{ key: string; name: string; description: string; atmosphere: string }>;
    chapters: Array<{ title: string; summary: string; pages: Array<{ title: string; summary: string; panels: Array<{ description: string; dialogue: string; caption: string; sfx: string; characterKeys: string[]; locationKey?: string }> }> }>;
};

const PLAN_PROMPT = `你是一名资深漫画原作、分镜师和角色设计。根据用户简报生成一份可直接作画的完整漫画方案。
只输出一个 JSON 对象，不要 Markdown、不要解释。结构：
{"concept":{"genre":"","audience":"","logline":"","synopsis":"","styleGuide":""},
"characters":[{"key":"c1","name":"","aliases":[],"role":"","isMain":true,"visualIdentity":{"description":"","ageRange":"","bodyProportions":"","face":"","hairstyle":"","skinTone":"","signatureFeatures":""},"defaultLook":{"outfit":"","palette":"","fixedProps":""},"behavior":{"personality":"","speechStyle":"","expressionBaseline":""},"constraints":{"mustKeep":[],"forbidden":[]},"portraitPrompt":"角色定妆图提示词"}],
"locations":[{"key":"l1","name":"","description":"","atmosphere":""}],
"chapters":[{"title":"","summary":"","pages":[{"title":"","summary":"","panels":[{"description":"景别、机位、角色动作、背景、道具","dialogue":"角色：台词；多句换行","caption":"","sfx":"","characterKeys":["c1"],"locationKey":"l1"}]}]}]}
要求：
- 总页数必须等于 {targetPages} 页（允许 ±2 页），每页 2–6 格；
- 角色 key 与场景 key 唯一；页格 characterKeys/locationKey 只能引用已列出的 key；
- 对白写角色口吻；画面描述具体到构图与动作；
- 不写页格编号之外的解释，不确定内容用概括表达。`;

function text(value: unknown, max: number) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }
function record(value: unknown): value is Record<string, unknown> { return Boolean(value && typeof value === "object" && !Array.isArray(value)); }
function stringList(value: unknown, max = 20) { return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").slice(0, max) : []; }

export function parseComicPlanDraft(content: string, targetPages: number): ComicPlanDraft {
    const value = JSON.parse(jsonrepair(cleanAiJsonText(content))) as Record<string, unknown>;
    const concept = record(value.concept) ? value.concept : {};
    const logline = text(concept.logline, 300);
    const synopsis = text(concept.synopsis, 8000);
    if (!logline || !synopsis) throw new Error("AI 方案缺少 logline 或梗概");
    const characters = (Array.isArray(value.characters) ? value.characters : []).flatMap((raw, index) => {
        const item = record(raw) ? raw : {};
        const key = text(item.key, 40) || `c${index + 1}`;
        const name = text(item.name, 100);
        if (!name) return [];
        const identity = record(item.visualIdentity) ? item.visualIdentity : {};
        const look = record(item.defaultLook) ? item.defaultLook : {};
        const behavior = record(item.behavior) ? item.behavior : {};
        const constraints = record(item.constraints) ? item.constraints : {};
        return [{
            key, name, aliases: stringList(item.aliases), role: text(item.role, 100), isMain: item.isMain !== false,
            visualIdentity: {
                description: text(identity.description, 1000), ageRange: text(identity.ageRange, 100), bodyProportions: text(identity.bodyProportions, 300),
                face: text(identity.face, 300), hairstyle: text(identity.hairstyle, 300), skinTone: text(identity.skinTone, 100), signatureFeatures: text(identity.signatureFeatures, 300),
            },
            defaultLook: { outfit: text(look.outfit, 500), palette: text(look.palette, 300), fixedProps: text(look.fixedProps, 300) },
            behavior: { personality: text(behavior.personality, 300), speechStyle: text(behavior.speechStyle, 300), expressionBaseline: text(behavior.expressionBaseline, 300) },
            constraints: { mustKeep: stringList(constraints.mustKeep), forbidden: stringList(constraints.forbidden) },
            portraitPrompt: text(item.portraitPrompt, 1000) || `${text(identity.description, 300)}，${text(look.outfit, 300)}，${text(concept.styleGuide, 500)}`,
        }];
    });
    const locations = (Array.isArray(value.locations) ? value.locations : []).flatMap((raw, index) => {
        const item = record(raw) ? raw : {};
        const name = text(item.name, 100);
        return name ? [{ key: text(item.key, 40) || `l${index + 1}`, name, description: text(item.description, 1000), atmosphere: text(item.atmosphere, 500) }] : [];
    });
    const chapters = (Array.isArray(value.chapters) ? value.chapters : []).flatMap((raw) => {
        const chapter = record(raw) ? raw : {};
        const pages = (Array.isArray(chapter.pages) ? chapter.pages : []).flatMap((rawPage) => {
            const page = record(rawPage) ? rawPage : {};
            const panels = (Array.isArray(page.panels) ? page.panels : []).flatMap((rawPanel) => {
                const panel = record(rawPanel) ? rawPanel : {};
                const description = text(panel.description, 2000);
                return description ? [{ description, dialogue: text(panel.dialogue, 2000), caption: text(panel.caption, 1000), sfx: text(panel.sfx, 200), characterKeys: stringList(panel.characterKeys), locationKey: text(panel.locationKey, 40) || undefined }] : [];
            });
            return panels.length ? [{ title: text(page.title, 100), summary: text(page.summary, 2000), panels }] : [];
        });
        return pages.length ? [{ title: text(chapter.title, 100), summary: text(chapter.summary, 2000), pages }] : [];
    });
    if (!chapters.length) throw new Error("AI 方案没有可用的章节/页格");
    const totalPages = chapters.reduce((total, chapter) => total + chapter.pages.length, 0);
    if (totalPages > 80) throw new Error("AI 方案页数过多");
    if (Math.abs(totalPages - targetPages) > 2) throw new Error(`AI 方案页数 ${totalPages} 与目标 ${targetPages} 偏差过大`);
    return {
        concept: { genre: text(concept.genre, 100), audience: text(concept.audience, 100), logline, synopsis, styleGuide: text(concept.styleGuide, 5000) },
        characters: characters.slice(0, 20), locations: locations.slice(0, 30), chapters,
    };
}

export function applyComicPlanDraft(project: ComicProject, draft: ComicPlanDraft): ComicProject {
    const characterIds = new Map<string, ComicCharacter>();
    const characters = draft.characters.map((item, index) => {
        const character = createComicCharacter(index + 1);
        character.name = item.name;
        character.aliases = item.aliases;
        character.role = item.role;
        character.isMain = item.isMain;
        character.planKey = item.key;
        character.portraitPrompt = item.portraitPrompt;
        character.visualIdentity = { ...character.visualIdentity, ...item.visualIdentity };
        character.defaultLook = { ...character.defaultLook, ...item.defaultLook };
        character.behavior = { ...character.behavior, ...item.behavior };
        character.constraints = { ...character.constraints, ...item.constraints };
        characterIds.set(item.key, character);
        return character;
    });
    const locationIds = new Map<string, string>();
    const locations = draft.locations.map((item, index) => {
        const location = createComicLocation(index + 1);
        location.name = item.name;
        location.description = item.description;
        location.atmosphere = item.atmosphere;
        location.planKey = item.key;
        locationIds.set(item.key, location.id);
        return location;
    });
    const chapters = draft.chapters.map((chapter, chapterIndex) => ({
        id: nanoid(),
        title: chapter.title || `第 ${chapterIndex + 1} 章`,
        summary: chapter.summary,
        pages: chapter.pages.map((page, pageIndex) => ({
            id: nanoid(),
            title: page.title || `第 ${pageIndex + 1} 页`,
            summary: page.summary,
            reviewStatus: "draft" as const,
            reviewNotes: "",
            panels: page.panels.map((item) => {
                const panel = createComicPanel();
                const bindings = item.characterKeys.flatMap((key) => {
                    const character = characterIds.get(key);
                    return character ? [{ characterId: character.id, source: "ai" as const, characterNameSnapshot: character.name }] : [];
                });
                return { ...panel, description: item.description, dialogue: item.dialogue, caption: item.caption, sfx: item.sfx, characterBindings: bindings, characterSuggestions: [] };
            }),
        })),
    }));
    return {
        ...project,
        genre: draft.concept.genre,
        audience: draft.concept.audience,
        logline: draft.concept.logline,
        synopsis: draft.concept.synopsis,
        styleGuide: draft.concept.styleGuide,
        chapters,
        pageOrder: chapters.flatMap((chapter) => chapter.pages.map((page) => page.id)),
        characters,
        locations,
        stage: "script",
        updatedAt: new Date().toISOString(),
    };
}

export function comicPlanBriefContent(brief: ComicPipelineBrief, instruction = "") {
    return [
        `想法/标题：${brief.idea}`,
        `题材：${brief.genre || "由你决定"}；画风：${brief.style || "由你决定"}`,
        `成品形态：${brief.format === "strip" ? "条漫" : "页漫"}；阅读方向：${brief.direction === "rtl" ? "右→左" : "左→右"}`,
        `目标页数：${brief.targetPages}`,
        brief.sourceScript ? `已有剧本/大纲：\n${brief.sourceScript}` : "",
        instruction ? `修改要求：${instruction}` : "",
    ].filter(Boolean).join("\n");
}

export async function requestComicPlan(config: AiConfig, brief: ComicPipelineBrief, instruction = "", signal?: AbortSignal): Promise<ComicPlanDraft> {
    const systemPrompt = PLAN_PROMPT.replace("{targetPages}", String(brief.targetPages));
    const content = comicPlanBriefContent(brief, instruction);
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
        const turn = await requestCanvasAgentTurn({
            config,
            systemPrompt,
            messages: [{ role: "user", content: attempt ? `${content}\n上次输出不可用：${String(lastError)}。请严格按 JSON 结构重新输出。` : content }],
            tools: [],
            toolMode: "prompt-json",
            signal,
        });
        try {
            return parseComicPlanDraft(turn.content, brief.targetPages);
        } catch (error) {
            lastError = error instanceof Error ? error.message : error;
        }
    }
    throw new Error(`AI 方案生成失败：${String(lastError)}`);
}

export function comicCharacterPortraitPrompt(project: ComicProject, character: ComicCharacter) {
    return [
        "复古漫画角色定妆图，半身，正面，纯色背景",
        `画风：${project.styleGuide || "黑白网点，强对比"}`,
        `角色：${character.name}；${character.visualIdentity.description}`,
        character.visualIdentity.face ? `脸型：${character.visualIdentity.face}` : "",
        character.defaultLook.outfit ? `服装：${character.defaultLook.outfit}` : "",
        character.constraints.mustKeep.length ? `必须保留：${character.constraints.mustKeep.join("、")}` : "",
        character.portraitPrompt || "",
    ].filter(Boolean).join("；");
}
```

注意：`PLAN_PROMPT` 的模板占位不要用模板字符串 `${"{targetPages}"}` 的临时写法；实现时直接写成普通字符串并在 `.replace("{targetPages}", ...)`。测试只验证解析与应用；网络请求由后续 Task 与真实配置验收。

- [ ] **Step 4: 跑测试**

Run: `cd web && bun test "src/app/(user)/comic/pipeline/comic-plan-ai.test.ts"`
Expected: PASS（2 tests）。

- [ ] **Step 5: 提交**

```bash
git add "web/src/app/(user)/comic/pipeline/comic-plan-ai.ts" "web/src/app/(user)/comic/pipeline/comic-plan-ai.test.ts"
git commit -m "feat(comic): 增加结构化方案生成与落库"
```

---

### Task 5: 确定性页布局模板

**Files:**
- Create: `web/src/app/(user)/comic/pipeline/comic-layout-templates.ts`
- Test: `web/src/app/(user)/comic/pipeline/comic-layout-templates.test.ts`

**Interfaces:**
- Consumes: `ComicPanelLayout`、`ComicProject["format"]`、`ComicProject["direction"]`。
- Produces: `comicLayoutTemplateForPage({ format, direction, panelCount, pageIndex }): ComicPanelLayout[]`，返回与页格数量等长的归一化矩形。

- [ ] **Step 1: 写失败测试**

```ts
import assert from "node:assert/strict";
import test from "node:test";

import { comicLayoutTemplateForPage } from "./comic-layout-templates";

function overlaps(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

test("templates cover every panel count with in-bounds non-overlapping rects", () => {
    for (let count = 1; count <= 9; count += 1) {
        const rects = comicLayoutTemplateForPage({ format: "page", direction: "ltr", panelCount: count, pageIndex: 0 });
        assert.equal(rects.length, count);
        rects.forEach((rect) => {
            assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.w <= 1 && rect.y + rect.h <= 1, JSON.stringify(rect));
        });
        rects.forEach((rect, index) => rects.slice(index + 1).forEach((other) => assert.equal(overlaps(rect, other), false)));
    }
});

test("strip templates use full-width rows and rtl mirrors page templates", () => {
    const strip = comicLayoutTemplateForPage({ format: "strip", direction: "rtl", panelCount: 4, pageIndex: 0 });
    assert.ok(strip.every((rect) => rect.x < 0.1 && rect.w > 0.8));
    const ltr = comicLayoutTemplateForPage({ format: "page", direction: "ltr", panelCount: 2, pageIndex: 0 });
    const rtl = comicLayoutTemplateForPage({ format: "page", direction: "rtl", panelCount: 2, pageIndex: 0 });
    assert.ok(ltr[0]!.x < rtl[0]!.x);
    assert.ok(Math.abs(ltr[0]!.x - rtl[1]!.x) < 0.001);
    assert.ok(Math.abs(ltr[1]!.x - rtl[0]!.x) < 0.001);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd web && bun test "src/app/(user)/comic/pipeline/comic-layout-templates.test.ts"`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现模板**

```ts
import type { ComicPanelLayout } from "../types";

type TemplateInput = {
    format: "page" | "strip";
    direction: "rtl" | "ltr";
    panelCount: number;
    pageIndex: number;
};

const ROWS: Record<number, number[][]> = {
    1: [[1]],
    2: [[1, 1], [2]],
    3: [[1, 2], [2, 1]],
    4: [[2, 2], [1, 2, 1]],
    5: [[1, 2, 2], [2, 1, 2]],
    6: [[2, 2, 2], [1, 2, 1, 2]],
    7: [[1, 2, 2, 2]],
    8: [[2, 2, 2, 2]],
    9: [[2, 2, 2, 3]],
};

function fallbackRows(count: number) {
    const columns = count <= 4 ? 2 : 3;
    return Array.from({ length: Math.ceil(count / columns) }, (_, index) => {
        const remaining = count - index * columns;
        return Array.from({ length: Math.min(columns, remaining) }, () => 1);
    });
}

function rowLayout(rows: number[][], direction: "rtl" | "ltr"): ComicPanelLayout[] {
    const margin = 0.035;
    const gap = 0.02;
    const rowHeight = (1 - margin * 2 - gap * (rows.length - 1)) / rows.length;
    return rows.flatMap((columns, rowIndex) => {
        const cellWidth = (1 - margin * 2 - gap * (columns.length - 1)) / columns.length;
        return columns.map((_, columnIndex) => {
            const leftIndex = direction === "rtl" ? columns.length - 1 - columnIndex : columnIndex;
            return {
                x: margin + leftIndex * (cellWidth + gap),
                y: margin + rowIndex * (rowHeight + gap),
                w: cellWidth,
                h: rowHeight,
            };
        });
    });
}

export function comicLayoutTemplateForPage({ format, direction, panelCount, pageIndex }: TemplateInput): ComicPanelLayout[] {
    if (!panelCount) return [];
    if (format === "strip") return rowLayout(Array.from({ length: panelCount }, () => [1]), "ltr");
    const variants = ROWS[panelCount] || [fallbackRows(panelCount)];
    return rowLayout(variants[pageIndex % variants.length] || variants[0]!, direction);
}
```

- [ ] **Step 4: 跑测试**

Run: `cd web && bun test "src/app/(user)/comic/pipeline/comic-layout-templates.test.ts"`
Expected: PASS（2 tests）。

- [ ] **Step 5: 提交**

```bash
git add "web/src/app/(user)/comic/pipeline/comic-layout-templates.ts" "web/src/app/(user)/comic/pipeline/comic-layout-templates.test.ts"
git commit -m "feat(comic): 增加页漫与条漫布局模板"
```

---

### Task 6: 自动贴字布局

**Files:**
- Create: `web/src/app/(user)/comic/pipeline/comic-lettering-layout.ts`
- Test: `web/src/app/(user)/comic/pipeline/comic-lettering-layout.test.ts`

**Interfaces:**
- Consumes: `ComicPage`、`ComicProject["format"] / direction`、`comicPanelRect`、`fitComicLetterWidth`、`defaultComicLetterTemplate`。
- Produces: `buildComicPageLetters(page: ComicPage, options: { format; direction }): ComicLetterElement[]`，气泡带 `panelId` 与 `source: "ai"`。

- [ ] **Step 1: 写失败测试**

```ts
import assert from "node:assert/strict";
import test from "node:test";

import { createComicProject } from "../utils/comic-project";
import { buildComicPageLetters } from "./comic-lettering-layout";

test("dialogue, caption and sfx become bounded bubbles inside their panels", () => {
    const project = createComicProject({ title: "贴字", format: "page", direction: "rtl" });
    const page = project.chapters[0]!.pages[0]!;
    const panels = [
        { ...page.panels[0]!, id: "p1", dialogue: "沈迟：谁在那里？\n别动", caption: "雨夜，旧公寓", sfx: "咔" },
        { ...page.panels[0]!, id: "p2", dialogue: "", caption: "脚步声逼近", sfx: "" },
    ];
    const letters = buildComicPageLetters({ ...page, panels }, { format: "page", direction: "rtl" });
    assert.equal(letters.length, 5);
    assert.equal(letters[0]?.kind, "speech");
    assert.equal(letters[0]?.text, "谁在那里？");
    assert.equal(letters[1]?.text, "别动");
    assert.equal(letters[2]?.kind, "caption");
    assert.equal(letters[3]?.kind, "sfx");
    assert.equal(letters[0]?.panelId, "p1");
    assert.ok(letters.every((letter) => letter.source === "ai" && letter.x >= 0 && letter.y >= 0 && letter.x + letter.width <= 1));
    assert.equal(new Set(letters.map((letter) => letter.id)).size, letters.length);
});

test("empty text produces no bubbles", () => {
    const project = createComicProject({ title: "无声", format: "strip" });
    const page = project.chapters[0]!.pages[0]!;
    const letters = buildComicPageLetters({ ...page, panels: [{ ...page.panels[0]!, dialogue: "", caption: "", sfx: "" }] }, { format: "strip", direction: "ltr" });
    assert.deepEqual(letters, []);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd web && bun test "src/app/(user)/comic/pipeline/comic-lettering-layout.test.ts"`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现布局**

```ts
import { nanoid } from "nanoid";

import type { ComicLetterElement, ComicLetterKind, ComicPage } from "../types";
import { comicPanelRect } from "../utils/comic-project";
import { defaultComicLetterTemplate, fitComicLetterWidth } from "@/app/(user)/canvas/utils/comic-lettering";

type LetteringOptions = { format: "page" | "strip"; direction: "rtl" | "ltr" };

function dialogueLines(value: string) {
    return value.split(/\n+/).map((line) => line.replace(/^[^：:]{1,12}[：:]\s*/, "").trim()).filter(Boolean);
}

function panelOrder(page: ComicPage, direction: "rtl" | "ltr") {
    return [...page.panels].sort((left, right) => {
        const leftIndex = page.panels.indexOf(left);
        const rightIndex = page.panels.indexOf(right);
        const leftRect = comicPanelRect(page, left, leftIndex);
        const rightRect = comicPanelRect(page, right, rightIndex);
        if (Math.abs(leftRect.y - rightRect.y) > 0.001) return leftRect.y - rightRect.y;
        return direction === "rtl" ? rightRect.x - leftRect.x : leftRect.x - rightRect.x;
    });
}

export function buildComicPageLetters(page: ComicPage, options: LetteringOptions): ComicLetterElement[] {
    const fontSize = options.format === "strip" ? 0.028 : 0.022;
    const letters: ComicLetterElement[] = [];
    for (const panel of panelOrder(page, options.direction)) {
        const rect = comicPanelRect(page, panel, page.panels.indexOf(panel));
        const entries: Array<{ kind: ComicLetterKind; text: string }> = [
            ...dialogueLines(panel.dialogue).map((text) => ({ kind: "speech" as const, text })),
            ...dialogueLines(panel.caption).map((text) => ({ kind: "caption" as const, text })),
            ...dialogueLines(panel.sfx).map((text) => ({ kind: "sfx" as const, text })),
        ];
        let offset = rect.h * 0.08;
        for (const entry of entries) {
            const width = Math.min(rect.w * 0.86, Math.max(0.15, fitComicLetterWidth(entry.text, fontSize)));
            const height = fontSize * (1 + Math.ceil(entry.text.length / 10)) * 1.35;
            const y = Math.min(rect.y + rect.h * 0.92 - height, rect.y + offset);
            letters.push({
                id: nanoid(),
                kind: entry.kind,
                text: entry.text,
                x: Math.max(0, Math.min(1 - width, rect.x + (rect.w - width) / 2)),
                y: Math.max(0, y),
                width,
                fontSize,
                align: "center",
                tail: "none",
                template: defaultComicLetterTemplate(entry.kind),
                panelId: panel.id,
                source: "ai",
            });
            offset += height + fontSize * 0.6;
        }
    }
    return letters;
}
```

- [ ] **Step 4: 跑测试**

Run: `cd web && bun test "src/app/(user)/comic/pipeline/comic-lettering-layout.test.ts"`
Expected: PASS（2 tests）。

- [ ] **Step 5: 提交**

```bash
git add "web/src/app/(user)/comic/pipeline/comic-lettering-layout.ts" "web/src/app/(user)/comic/pipeline/comic-lettering-layout.test.ts"
git commit -m "feat(comic): 增加自动贴字布局"
```

---

### Task 7: 含字页渲染与合成签名

**Files:**
- Modify: `web/src/app/(user)/comic/utils/comic-page-composition.ts`
- Test: `web/src/app/(user)/comic/utils/comic-page-composition.test.ts`（新建）

**Interfaces:**
- Consumes: `drawComicLettering`（Task 1）、`page.letters`、现有页格绘制与上传。
- Produces:
  - `renderComicPageCanvas(project, page, options): Promise<{ canvas; width; height; missing; warnings }>`
  - `composeComicPage` 保持现有返回结构，但绘制含气泡并上传。
  - `comicPageCompositionInputSignature` 包含 `letters`。

- [ ] **Step 1: 写失败测试**

```ts
import assert from "node:assert/strict";
import test from "node:test";

import { createComicProject } from "./comic-project";
import { comicPageCompositionInputSignature } from "./comic-page-composition";

test("composition signature changes when lettering changes", () => {
    const project = createComicProject({ title: "签名" });
    const page = project.chapters[0]!.pages[0]!;
    const without = comicPageCompositionInputSignature(project, page);
    const withLetters = comicPageCompositionInputSignature(project, {
        ...page,
        letters: [{ id: "l1", kind: "speech", text: "站住", x: 0.1, y: 0.1, width: 0.3, fontSize: 0.02, align: "center", tail: "none", source: "ai" }],
    });
    assert.notEqual(without, withLetters);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd web && bun test "src/app/(user)/comic/utils/comic-page-composition.test.ts"`
Expected: FAIL（签名字段未包含 letters）。

- [ ] **Step 3: 扩展签名与渲染**

在 `comic-page-composition.ts`：

```ts
import { drawComicLettering } from "@/app/(user)/canvas/utils/comic-lettering-draw";

export async function renderComicPageCanvas(project: ComicProject, page: ComicPage, options: ComicPageCompositionOptions = {}) {
    const compositionWarnings = assertComicPageCompositionConfirmed(project, page, options.confirmedPanelIds || [], { model: options.model, size: options.size });
    const { width, height } = comicPageCompositionSize(project.format);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("当前浏览器不支持画布合成");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    let missing = 0;
    for (const [index, panel] of page.panels.entries()) {
        if (!panel.image) { missing += 1; continue; }
        const rect = comicPanelRect(page, panel, index);
        const x = Math.round(rect.x * width);
        const y = Math.round(rect.y * height);
        const w = Math.round(rect.w * width);
        const h = Math.round(rect.h * height);
        try {
            const source = await imageToDataUrl(panel.image);
            const image = await loadImage(source);
            drawCover(context, image, x, y, w, h);
            const border = Math.max(2, Math.round(width / 600));
            context.strokeStyle = "#111111";
            context.lineWidth = border;
            context.strokeRect(x + border / 2, y + border / 2, Math.max(0, w - border), Math.max(0, h - border));
        } catch {
            missing += 1;
        }
    }
    drawComicLettering(context, page.letters || [], width, height);
    return { canvas, context, width, height, missing, warnings: compositionWarnings };
}

export async function composeComicPage(project: ComicProject, page: ComicPage, options: ComicPageCompositionOptions = {}): Promise<ComicPageCompositionResult> {
    const rendered = await renderComicPageCanvas(project, page, options);
    const blob = await new Promise<Blob>((resolve, reject) => {
        rendered.canvas.toBlob((value) => value ? resolve(value) : reject(new Error("整页导出失败")), "image/png");
    });
    const uploaded = await uploadImage(blob);
    const hasWarnings = rendered.warnings.stalePanelIds.length || rendered.warnings.unrecordedPanelIds.length || rendered.warnings.incompletePanelIds.length;
    return {
        image: { url: uploaded.url, storageKey: uploaded.storageKey, width: uploaded.width || rendered.width, height: uploaded.height || rendered.height },
        missing: rendered.missing,
        compositionContext: hasWarnings ? {
            stalePanelIds: rendered.warnings.stalePanelIds,
            unrecordedPanelIds: rendered.warnings.unrecordedPanelIds,
            incompletePanelIds: rendered.warnings.incompletePanelIds,
            confirmedAt: rendered.warnings.stalePanelIds.length || rendered.warnings.unrecordedPanelIds.length ? new Date().toISOString() : undefined,
        } : undefined,
    };
}
```

删除旧 `composeComicPage` 中的重复循环与 `drawCover` 调用（`drawCover` 保留供 `renderComicPageCanvas` 使用）。在 `comicPageCompositionInputSignature` 的返回对象加入：

```ts
letters: (page.letters || []).map((letter) => ({
    id: letter.id,
    kind: letter.kind,
    text: letter.text,
    x: letter.x,
    y: letter.y,
    width: letter.width,
    fontSize: letter.fontSize,
    align: letter.align,
    tail: letter.tail,
    tailX: letter.tailX,
    template: letter.template,
})),
```

- [ ] **Step 4: 跑测试**

Run: `cd web && bun test "src/app/(user)/comic/utils/comic-page-composition.test.ts"`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add "web/src/app/(user)/comic/utils/comic-page-composition.ts" "web/src/app/(user)/comic/utils/comic-page-composition.test.ts"
git commit -m "feat(comic): 合成成品页时渲染工作台气泡"
```

---

### Task 8: 页格任务端口与生成重试

**Files:**
- Create: `web/src/app/(user)/comic/pipeline/comic-panel-task.ts`
- Test: `web/src/app/(user)/comic/pipeline/comic-panel-task.test.ts`

**Interfaces:**
- Consumes: `createCanvasImageTask / pollCanvasImageTaskStatus`、`stopCanvasTask`、`loadComicPanelReferences`、`createComicPanelGenerationSnapshot`、`createComicGenerationContext`、`createComicGeneratedPanelImage`、`recordComicPanelGenerationResult`。
- Produces:
  - `type ComicImageTaskPort = { create(input): Promise<CanvasImageTask>; poll(taskId, signal?): Promise<CanvasImageTask>; stop(taskId): Promise<void> }`
  - `createCanvasComicImageTaskPort(config: SeedableImageConfig, projectId: string, pageId: string): ComicImageTaskPort`
  - `comicImageRefFromTask(task: CanvasImageTask): ComicImageRef | null`
  - `runComicPanelGeneration(input: {...}): Promise<{ status: "completed"; image: ComicGeneratedPanelImage } | { status: "failed"; error: string } | { status: "stopped" }>`
  - `runComicPromptImage(input: {...}): Promise<ComicImageRef>`（定妆图等无页格上下文的图片）

- [ ] **Step 1: 写失败测试**

```ts
import assert from "node:assert/strict";
import test from "node:test";

import type { CanvasImageTask } from "@/services/api/image/types";
import { createComicProject } from "../utils/comic-project";
import { runComicPanelGeneration, type ComicImageTaskPort } from "./comic-panel-task";

function projectWithPage() {
    return createComicProject({ title: "任务", format: "page", direction: "rtl" });
}

function completed(url: string): CanvasImageTask {
    return { id: "task-1", status: "completed", image_url: url, storageKey: `image:${url}`, width: 800, height: 600 };
}

test("completed task writes image, clears task and invalidates page image", async () => {
    let project = projectWithPage();
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    project = { ...project, chapters: project.chapters.map((item) => item.id === chapter.id ? { ...item, pages: item.pages.map((current) => current.id === page.id ? { ...current, pageImage: { url: "blob:old" } } : current) } : item) };
    const port: ComicImageTaskPort = {
        create: async () => completed("blob:new"),
        poll: async () => completed("blob:new"),
        stop: async () => {},
    };
    const result = await runComicPanelGeneration({ projectId: project.id, project, chapterId: chapter.id, pageId: page.id, panelId: page.panels[0]!.id, config: { model: "test" }, port, signal: new AbortController().signal, update: (mutator) => project = mutator(project) });
    assert.equal(result.status, "completed");
    const updated = project.chapters[0]!.pages[0]!;
    assert.equal(updated.pageImage, undefined);
    assert.ok(updated.panels[0]!.image?.url);
    assert.equal(updated.panels[0]!.task, undefined);
});

test("failed attempt retries with a new clientTaskId", async () => {
    let project = projectWithPage();
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    const ids: string[] = [];
    const port: ComicImageTaskPort = {
        create: async (input) => {
            ids.push(input.clientTaskId);
            return ids.length === 1 ? { id: "t1", status: "failed", error: { message: "上游失败" } } : completed("blob:ok");
        },
        poll: async () => completed("blob:ok"),
        stop: async () => {},
    };
    const result = await runComicPanelGeneration({ projectId: project.id, project, chapterId: chapter.id, pageId: page.id, panelId: page.panels[0]!.id, config: { model: "test" }, port, signal: new AbortController().signal, pollIntervalMs: 0, update: (mutator) => project = mutator(project) });
    assert.equal(result.status, "completed");
    assert.equal(ids.length, 2);
    assert.notEqual(ids[0], ids[1]);
    assert.equal(project.chapters[0]!.pages[0]!.panels[0]!.task, undefined);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd web && bun test "src/app/(user)/comic/pipeline/comic-panel-task.test.ts"`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现端口与生成**

```ts
import type { CanvasImageTask } from "@/services/api/image/types";
import { createCanvasImageTask, pollCanvasImageTaskStatus } from "@/services/api/image/tasks";
import type { SeedableImageConfig } from "@/services/api/image";
import type { ReferenceImage } from "@/types/image";
import { stopCanvasTask } from "@/services/api/canvas-tasks";
import type { ComicGeneratedPanelImage, ComicImageRef, ComicPanelTask, ComicProject } from "../types";
import { createComicGeneratedPanelImage, createComicGenerationContext, createComicPanelGenerationSnapshot, loadComicPanelReferences } from "../utils/comic-image-generation";
import { recordComicPanelGenerationResult, resetComicReviewStatus, updateComicPage, updateComicPanel } from "../utils/comic-project";

export type ComicImageTaskPort = {
    create(input: { prompt: string; references: ReferenceImage[]; clientTaskId: string; signal?: AbortSignal }): Promise<CanvasImageTask>;
    poll(taskId: string, signal?: AbortSignal): Promise<CanvasImageTask>;
    stop(taskId: string): Promise<void>;
};

const COMPLETED = ["completed", "complete", "done", "succeeded", "success"];
const FAILED = ["failed", "error", "cancelled", "canceled", "refunded"];

export function createCanvasComicImageTaskPort(config: SeedableImageConfig, projectId: string, pageId: string): ComicImageTaskPort {
    return {
        create: (input) => createCanvasImageTask({ ...config, count: "1" } as SeedableImageConfig, input.prompt, input.references, {
            source: "canvas",
            sourceId: projectId,
            nodeId: pageId,
            clientTaskId: input.clientTaskId,
            signal: input.signal,
        }),
        poll: (taskId, signal) => pollCanvasImageTaskStatus(taskId, signal),
        stop: async (taskId) => { await stopCanvasTask("image", taskId, false, "canvas").catch(() => undefined); },
    };
}

export function comicImageRefFromTask(task: CanvasImageTask): ComicImageRef | null {
    const stored = task.imageStorage?.find(Boolean);
    const url = stored?.url || task.image_url || task.url || task.image_urls?.[0] || "";
    return url ? {
        url,
        storageKey: stored?.storageKey || task.storageKey,
        width: stored?.width || task.width,
        height: stored?.height || task.height,
    } : null;
}

function taskStatus(task: CanvasImageTask): ComicPanelTask["status"] {
    if (COMPLETED.includes(task.status.toLowerCase())) return "completed";
    if (FAILED.includes(task.status.toLowerCase())) return "failed";
    return "running";
}

type UpdateProject = (mutator: (current: ComicProject) => ComicProject) => ComicProject;

type GenerateInput = {
    projectId: string;
    project: ComicProject;
    chapterId: string;
    pageId: string;
    panelId: string;
    config: { model?: string; size?: string };
    port: ComicImageTaskPort;
    signal: AbortSignal;
    update: UpdateProject;
    anchor?: Parameters<typeof createComicPanelGenerationSnapshot>[3]["anchor"];
    pollIntervalMs?: number;
    maxAttempts?: number;
};

async function wait(ms: number) {
    if (ms <= 0) return;
    await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runComicPanelGeneration(input: GenerateInput): Promise<{ status: "completed"; image: ComicGeneratedPanelImage } | { status: "failed"; error: string } | { status: "stopped" }> {
    let project = input.project;
    const maxAttempts = input.maxAttempts ?? 3;
    const pollIntervalMs = input.pollIntervalMs ?? 1500;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        if (input.signal.aborted) return { status: "stopped" };
        const chapter = project.chapters.find((item) => item.id === input.chapterId);
        const page = chapter?.pages.find((item) => item.id === input.pageId);
        const panel = page?.panels.find((item) => item.id === input.panelId);
        if (!page || !panel) return { status: "failed", error: "页面或页格已删除" };
        const snapshot = createComicPanelGenerationSnapshot(project, page, panel, { anchor: input.anchor, model: input.config.model, size: input.config.size });
        const loaded = await loadComicPanelReferences(snapshot.context.referenceDescriptors);
        const clientTaskId = `comic:${input.projectId}:${input.pageId}:${input.panelId}:${attempt}`;
        project = input.update((current) => updateComicPanel(current, input.chapterId, input.pageId, input.panelId, {
            task: { clientTaskId, status: "queued", attempts: attempt, startedAt: new Date().toISOString() },
        }));
        try {
            let task = await input.port.create({ prompt: snapshot.context.prompt, references: loaded.references, clientTaskId, signal: input.signal });
            project = input.update((current) => updateComicPanel(current, input.chapterId, input.pageId, input.panelId, {
                task: { clientTaskId, taskId: task.id, status: taskStatus(task), attempts: attempt, startedAt: new Date().toISOString() },
            }));
            while (taskStatus(task) === "running") {
                await wait(pollIntervalMs);
                if (input.signal.aborted) return { status: "stopped" };
                task = await input.port.poll(task.id, input.signal);
            }
            if (taskStatus(task) === "completed") {
                const ref = comicImageRefFromTask(task);
                if (!ref) throw new Error("任务完成但没有图片");
                const context = createComicGenerationContext(snapshot.context, loaded, { model: input.config.model, size: input.config.size });
                const image = createComicGeneratedPanelImage(ref, context);
                project = input.update((current) => {
                    const currentPage = current.chapters.find((item) => item.id === input.chapterId)?.pages.find((item) => item.id === input.pageId);
                    const withImage = updateComicPanel(current, input.chapterId, input.pageId, input.panelId, { image, imageError: undefined, task: undefined });
                    return currentPage ? updateComicPage(withImage, input.chapterId, input.pageId, {
                        pageImage: undefined,
                        compositionContext: undefined,
                        reviewStatus: resetComicReviewStatus(currentPage.reviewStatus),
                    }) : withImage;
                });
                return { status: "completed", image };
            }
            const error = task.error?.message || task.error_detail || "图片任务失败";
            project = input.update((current) => updateComicPanel(current, input.chapterId, input.pageId, input.panelId, {
                task: { clientTaskId, taskId: task.id, status: "failed", attempts: attempt, error, startedAt: new Date().toISOString() },
            }));
            if (attempt === maxAttempts) return { status: "failed", error };
        } catch (error) {
            if (input.signal.aborted) return { status: "stopped" };
            const message = error instanceof Error ? error.message : "图片任务失败";
            project = input.update((current) => updateComicPanel(current, input.chapterId, input.pageId, input.panelId, {
                task: { clientTaskId, status: "failed", attempts: attempt, error: message, startedAt: new Date().toISOString() },
            }));
            if (attempt === maxAttempts) return { status: "failed", error: message };
        }
    }
    return { status: "failed", error: "图片任务失败" };
}

export async function runComicPromptImage(input: { prompt: string; port: ComicImageTaskPort; clientTaskId: string; signal: AbortSignal; pollIntervalMs?: number }): Promise<ComicImageRef> {
    let task = await input.port.create({ prompt: input.prompt, references: [], clientTaskId: input.clientTaskId, signal: input.signal });
    while (taskStatus(task) === "running") {
        await wait(input.pollIntervalMs ?? 1500);
        if (input.signal.aborted) throw new Error("已停止");
        task = await input.port.poll(task.id, input.signal);
    }
    const ref = comicImageRefFromTask(task);
    if (taskStatus(task) !== "completed" || !ref) throw new Error(task.error?.message || task.error_detail || "图片任务失败");
    return ref;
}
```

实现时补两条恢复语义：轮询中检测到 `signal.aborted` 且已经有 `task.id` 时，先 `await input.port.stop(task.id).catch(() => undefined)` 再返回 `stopped`；函数入口先读 `panel.task`，若是 running/queued 且有 `taskId`，用 `port.poll` 接管同一任务并走完成/失败分支，不创建新任务；只有任务丢失时才用 `comic:${projectId}:${pageId}:${panelId}:${attempt}` 的 `clientTaskId` 重新提交。

- [ ] **Step 4: 跑测试**

Run: `cd web && bun test "src/app/(user)/comic/pipeline/comic-panel-task.test.ts"`
Expected: PASS（2 tests）。

- [ ] **Step 5: 提交**

```bash
git add "web/src/app/(user)/comic/pipeline/comic-panel-task.ts" "web/src/app/(user)/comic/pipeline/comic-panel-task.test.ts"
git commit -m "feat(comic): 页格出图接入任务系统与重试"
```

---

### Task 9: 制作 runner（定妆、排版、出图、贴字、拼页、预算）

**Files:**
- Create: `web/src/app/(user)/comic/pipeline/comic-pipeline-runner.ts`
- Test: `web/src/app/(user)/comic/pipeline/comic-pipeline-runner.test.ts`

**Interfaces:**
- Consumes: Task 3/5/6/7/8 全部产出；`composeComicPage`、`createComicImageSlot`、`applyComicReferenceSlot`。
- Produces:
  - `type ComicProductionResult = { status: "done" } | { status: "budget" } | { status: "stopped" } | { status: "failed"; failures: Array<{ pageId: string; panelId: string; error: string }> }`
  - `runComicProduction(input): Promise<ComicProductionResult>`
  - `runComicCharacterPortraits(input): Promise<void>`

- [ ] **Step 1: 写失败测试**

```ts
import assert from "node:assert/strict";
import test from "node:test";

import type { CanvasImageTask } from "@/services/api/image/types";
import { createComicProject } from "../utils/comic-project";
import type { ComicImageTaskPort } from "./comic-panel-task";
import { runComicProduction } from "./comic-pipeline-runner";

function completed(id: string): CanvasImageTask {
    return { id, status: "completed", image_url: `blob:${id}`, storageKey: `image:${id}`, width: 800, height: 600 };
}

function port(): ComicImageTaskPort {
    let index = 0;
    return { create: async () => completed(`p${++index}`), poll: async () => completed("p1"), stop: async () => {} };
}

test("production lays out, generates, letters and composes every page", async () => {
    let project = createComicProject({ title: "制作", format: "page", direction: "rtl" });
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    project = { ...project, chapters: project.chapters.map((item) => item.id === chapter.id ? { ...item, pages: item.pages.map((current) => current.id === page.id ? { ...current, panels: [...current.panels, { ...current.panels[0]!, id: `${current.panels[0]!.id}-b`, dialogue: "别动" }] } : current) } : item) };
    project = { ...project, pipeline: { phase: "producing", budget: { estimatedImages: 2, maxImages: 4, usedImages: 0 }, updatedAt: "2026-11-29T00:00:00.000Z" } };
    const result = await runComicProduction({
        project,
        update: (mutator) => project = mutator(project),
        imageConfig: { model: "test" },
        port: port(),
        composePage: async () => ({ image: { url: "blob:page" }, missing: 0 }),
        signal: new AbortController().signal,
        pollIntervalMs: 0,
    });
    assert.equal(result.status, "done");
    const updated = project.chapters[0]!.pages[0]!;
    assert.ok(updated.panels.every((panel) => panel.image));
    assert.ok((updated.letters?.length || 0) > 0);
    assert.equal(updated.pageImage?.url, "blob:page");
    assert.equal(project.pipeline?.budget?.usedImages, 2);
});

test("budget stops before submitting an image over the cap", async () => {
    let project = createComicProject({ title: "预算" });
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    project = { ...project, chapters: project.chapters.map((item) => item.id === chapter.id ? { ...item, pages: item.pages.map((current) => current.id === page.id ? { ...current, panels: [...current.panels, { ...current.panels[0]!, id: `${current.panels[0]!.id}-b` }] } : current) } : item) };
    project = { ...project, pipeline: { phase: "producing", budget: { estimatedImages: 1, maxImages: 1, usedImages: 0 }, updatedAt: "2026-11-29T00:00:00.000Z" } };
    const result = await runComicProduction({
        project,
        update: (mutator) => project = mutator(project),
        imageConfig: { model: "test" },
        port: port(),
        composePage: async () => ({ image: { url: "blob:page" }, missing: 0 }),
        signal: new AbortController().signal,
        pollIntervalMs: 0,
    });
    assert.equal(result.status, "budget");
    assert.equal(project.pipeline?.budget?.usedImages, 1);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd web && bun test "src/app/(user)/comic/pipeline/comic-pipeline-runner.test.ts"`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现 runner**

```ts
import { comicPagesInBookOrder, updateComicPage, updateComicPipeline } from "../utils/comic-project";
import type { ComicImageRef, ComicPage, ComicProject } from "../types";
import { comicLayoutTemplateForPage } from "./comic-layout-templates";
import { buildComicPageLetters } from "./comic-lettering-layout";
import { runComicPanelGeneration, runComicPromptImage, type ComicImageTaskPort } from "./comic-panel-task";
import { composeComicPage } from "../utils/comic-page-composition";
import { comicCharacterPortraitPrompt } from "./comic-plan-ai";
import { createComicImageSlot } from "../utils/comic-image-slot";
import { applyComicReferenceSlot } from "../utils/comic-image-slot";

export type ComicProductionResult = { status: "done" } | { status: "budget" } | { status: "stopped" } | { status: "failed"; failures: Array<{ pageId: string; panelId: string; error: string }> };

type ComposePage = (project: ComicProject, page: ComicPage) => Promise<{ image: ComicImageRef; missing: number }>;

type ProductionInput = {
    project: ComicProject;
    update: (mutator: (current: ComicProject) => ComicProject) => ComicProject;
    imageConfig: { model?: string; size?: string };
    port: ComicImageTaskPort;
    composePage?: ComposePage;
    signal: AbortSignal;
    pollIntervalMs?: number;
};

export async function runComicCharacterPortraits(input: { project: ComicProject; update: ProductionInput["update"]; imageConfig: ProductionInput["imageConfig"]; port: ComicImageTaskPort; signal: AbortSignal; pollIntervalMs?: number }) {
    let project = input.project;
    const characters = project.characters.filter((character) => character.isMain && character.portraitPrompt && !character.references.primary).slice(0, 6);
    for (const character of characters) {
        if (input.signal.aborted) return;
        const reserved = reserveImage(input.update);
        if (!reserved) return;
        try {
            const image = await runComicPromptImage({
                prompt: comicCharacterPortraitPrompt(project, character),
                port: input.port,
                clientTaskId: `comic:${project.id}:portrait:${character.id}`,
                signal: input.signal,
                pollIntervalMs: input.pollIntervalMs,
            });
            project = input.update((current) => ({
                ...current,
                characters: current.characters.map((item) => item.id === character.id ? {
                    ...item,
                    references: { ...item.references, primary: applyComicReferenceSlot(item.references.primary, `${item.id}:primary`, createComicImageSlot(image)) },
                } : item),
            }));
        } catch {
            // 定妆图失败不阻断整本；页格生成会退回纯文字参考。
        }
    }
}

function reserveImage(update: ProductionInput["update"]) {
    let reserved = false;
    update((current) => {
        const budget = current.pipeline?.budget;
        if (!budget || budget.usedImages >= budget.maxImages) return current;
        reserved = true;
        return updateComicPipeline(current, { budget: { ...budget, usedImages: budget.usedImages + 1 } });
    });
    return reserved;
}

function layoutPage(project: ComicProject, page: ComicPage, pageIndex: number): ComicPage {
    if (page.panels.every((panel) => panel.layout)) return page;
    const rects = comicLayoutTemplateForPage({ format: project.format, direction: project.direction, panelCount: page.panels.length, pageIndex });
    return { ...page, panels: page.panels.map((panel, index) => panel.layout ? panel : { ...panel, layout: rects[index] }) };
}

function replacePage(project: ComicProject, pageId: string, patch: (page: ComicPage) => ComicPage) {
    return {
        ...project,
        chapters: project.chapters.map((chapter) => ({
            ...chapter,
            pages: chapter.pages.map((page) => page.id === pageId ? patch(page) : page),
        })),
    };
}

export async function runComicProduction(input: ProductionInput): Promise<ComicProductionResult> {
    let project = input.project;
    const update = (mutator: (current: ComicProject) => ComicProject) => {
        project = input.update(mutator);
        return project;
    };
    const compose = input.composePage || ((current, page) => composeComicPage(current, page));
    if (project.pipeline?.brief?.autoCharacterPortraits) {
        await runComicCharacterPortraits({ project, update, imageConfig: input.imageConfig, port: input.port, signal: input.signal, pollIntervalMs: input.pollIntervalMs });
        if (input.signal.aborted) return { status: "stopped" };
    }
    const entries = comicPagesInBookOrder(project);
    project = update((current) => ({
        ...current,
        chapters: current.chapters.map((chapter) => ({
            ...chapter,
            pages: chapter.pages.map((page) => layoutPage(current, page, entries.findIndex((entry) => entry.page.id === page.id))),
        })),
    }));
    const queue = entries.map((entry) => entry.page.id);
    const failures: Array<{ pageId: string; panelId: string; error: string }> = [];
    let budgetHit = false;
    const producePage = async (pageId: string) => {
        let page = project.chapters.flatMap((chapter) => chapter.pages).find((item) => item.id === pageId);
        if (!page || page.pageImage) return;
        const chapter = project.chapters.find((item) => item.pages.some((current) => current.id === pageId));
        if (!chapter) return;
        let anchor: Parameters<typeof runComicPanelGeneration>[0]["anchor"];
        for (const panel of [...page.panels]) {
            if (input.signal.aborted) return;
            const latestPanel = project.chapters.flatMap((item) => item.pages).flatMap((item) => item.panels).find((item) => item.id === panel.id);
            if (!latestPanel || latestPanel.image) continue;
            if (!reserveImage(update)) { budgetHit = true; return; }
            const result = await runComicPanelGeneration({
                projectId: project.id, project, chapterId: chapter.id, pageId, panelId: panel.id,
                config: input.imageConfig, port: input.port, signal: input.signal, update, anchor, pollIntervalMs: input.pollIntervalMs,
            });
            if (result.status === "stopped") return;
            if (result.status === "failed") { failures.push({ pageId, panelId: panel.id, error: result.error }); return; }
            if (!anchor && result.image) anchor = { panelId: panel.id, inputSignature: result.image.generationContext?.inputSignature || "", image: result.image };
        }
        page = project.chapters.flatMap((item) => item.pages).find((item) => item.id === pageId);
        if (!page || page.panels.some((panel) => !panel.image)) return;
        if (!page.letters) {
            page = update((current) => replacePage(current, pageId, (currentPage) => ({ ...currentPage, letters: buildComicPageLetters(currentPage, { format: current.format, direction: current.direction }) }))).chapters.flatMap((item) => item.pages).find((item) => item.id === pageId);
        }
        if (!page) return;
        try {
            const composed = await compose(project, page);
            update((current) => replacePage(current, pageId, (currentPage) => ({ ...currentPage, pageImage: composed.image, compositionContext: undefined, reviewStatus: "draft" })));
        } catch (error) {
            failures.push({ pageId, panelId: "", error: error instanceof Error ? error.message : "拼页失败" });
        }
    };
    let cursor = 0;
    const worker = async () => {
        while (cursor < queue.length && !budgetHit && !input.signal.aborted) {
            const pageId = queue[cursor++];
            if (pageId) await producePage(pageId);
        }
    };
    await Promise.all([worker(), worker()]);
    if (input.signal.aborted) return { status: "stopped" };
    if (budgetHit) return { status: "budget" };
    if (failures.length) return { status: "failed", failures };
    return { status: "done" };
}
```

实现时注意：`createComicImageSlot` 与 `applyComicReferenceSlot` 都从 `comic-image-slot.ts` 导入；`composeComicPage` 返回带 `compositionContext`，runner 只取 `image` 并清空旧上下文。`runComicProduction` 不直接改 phase，phase 由 hook 根据返回值落库。

- [ ] **Step 4: 跑测试**

Run: `cd web && bun test "src/app/(user)/comic/pipeline/comic-pipeline-runner.test.ts"`
Expected: PASS（2 tests）。

- [ ] **Step 5: 提交**

```bash
git add "web/src/app/(user)/comic/pipeline/comic-pipeline-runner.ts" "web/src/app/(user)/comic/pipeline/comic-pipeline-runner.test.ts"
git commit -m "feat(comic): 增加自动制作 runner"
```

---

### Task 10: 流水线 hook、简报与新建入口

**Files:**
- Create: `web/src/app/(user)/comic/pipeline/comic-pipeline-brief.ts`
- Test: `web/src/app/(user)/comic/pipeline/comic-pipeline-brief.test.ts`
- Create: `web/src/app/(user)/comic/pipeline/use-comic-pipeline.ts`
- Create: `web/src/app/(user)/comic/components/comic-create-dialog.tsx`
- Modify: `web/src/app/(user)/canvas/stores/use-canvas-store.ts`
- Modify: `web/src/app/(user)/canvas/utils/comic-canvas-project.ts`
- Modify: `web/src/app/(user)/comic/page.tsx`

**Interfaces:**
- Consumes: Task 3/4/8/9；`useModelConfig`、`createCanvasComicImageTaskPort`、`applyComicProjectUpdate`。
- Produces:
  - `estimateComicImages(targetPages: number, autoCharacterPortraits: boolean): number`
  - `createComicPipelineState(brief, imageConfig): ComicPipelineState`
  - `useComicPipeline({ project, commit }): { approvePlan; pause; resume; retryFailed; approvePage; returnPage; composePage; batchApprove; setBudgetLimit; startFromExisting; running }`
  - `createComicProject(title?: string, pipeline?: ComicPipelineState): string`
  - `ComicCreateDialog({ open, onClose })`

- [ ] **Step 1: 写简报纯函数测试**

```ts
import assert from "node:assert/strict";
import test from "node:test";

import { createComicPipelineState, estimateComicImages } from "./comic-pipeline-brief";

const brief = { idea: "雨夜追凶", genre: "悬疑", style: "黑白网点", format: "page" as const, direction: "rtl" as const, targetPages: 12, autoCharacterPortraits: true };

test("image estimate counts pages and portraits", () => {
    assert.equal(estimateComicImages(12, true), 60);
    assert.equal(estimateComicImages(12, false), 54);
});

test("new pipeline starts in planning with budget and image snapshot", () => {
    const state = createComicPipelineState(brief, { model: "img" });
    assert.equal(state.phase, "planning");
    assert.equal(state.budget?.estimatedImages, 60);
    assert.equal(state.budget?.maxImages, 60);
    assert.equal(state.budget?.usedImages, 0);
    assert.equal(state.imageConfig?.model, "img");
    assert.equal(state.brief?.targetPages, 12);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `cd web && bun test "src/app/(user)/comic/pipeline/comic-pipeline-brief.test.ts"`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现简报与状态**

```ts
import type { ComicPipelineBrief, ComicPipelineImageConfig, ComicPipelineState } from "../types";

export function estimateComicImages(targetPages: number, autoCharacterPortraits: boolean) {
    return Math.round(targetPages * 4.5) + (autoCharacterPortraits ? 6 : 0);
}

export function createComicPipelineState(brief: ComicPipelineBrief, imageConfig: ComicPipelineImageConfig): ComicPipelineState {
    const estimated = estimateComicImages(brief.targetPages, brief.autoCharacterPortraits);
    return {
        phase: "planning",
        brief,
        imageConfig,
        budget: { estimatedImages: estimated, maxImages: estimated, usedImages: 0 },
        updatedAt: new Date().toISOString(),
    };
}
```

- [ ] **Step 4: 扩展 store 与创建**

`comic-canvas-project.ts` 增加第三个参数并在 `comic` 上写入：

```ts
import type { ComicPipelineState } from "@/app/(user)/comic/types";

export function buildComicCanvasProject(title: string, context: ComicCanvasProjectContext, pipeline?: ComicPipelineState): CanvasProject {
    const bookId = `${context.id}-comic-book`;
    const book = createCanvasNode(CanvasNodeType.Comic, { x: 0, y: 0 }, {}, bookId);
    book.title = `${title.trim() || "未命名漫画"} 漫画册`;
    book.metadata = { ...book.metadata, comicBook: { pageNodeIds: [] } };
    const comic: CanvasComicMeta = {
        bookNodeId: bookId,
        stage: "concept",
        format: "page",
        direction: "rtl",
        genre: "",
        audience: "",
        logline: "",
        synopsis: "",
        styleGuide: "",
        status: "draft",
        chapterOrder: [],
        cast: { characters: [], locations: [] },
        pipeline,
    };
    return {
        id: context.id,
        title: title.trim() || "未命名漫画",
        createdAt: context.now,
        updatedAt: context.now,
        nodes: [book],
        connections: [],
        chatSessions: [],
        activeChatId: null,
        agentConfig: null,
        autoTitlePending: false,
        backgroundMode: "lines",
        showImageInfo: false,
        showConnections: true,
        viewport: context.viewport,
        sidePanel: context.sidePanel,
        agentPanel: context.agentPanel,
        domain: "comic",
        comic,
    };
}
```

`use-canvas-store.ts` 的接口与实现：

```ts
createComicProject: (title?: string, pipeline?: ComicPipelineState) => string;
// 实现（替换现有的 createComicProject 实现）
createComicProject: (title = "未命名漫画", pipeline) => {
    const project = buildComicCanvasProject(title, {
        id: nanoid(),
        now: new Date().toISOString(),
        viewport: initialViewport,
        sidePanel: DEFAULT_CANVAS_SIDE_PANEL,
        agentPanel: DEFAULT_CANVAS_AGENT_PANEL,
    }, pipeline);
    set((state) => ({ projects: [project, ...state.projects] }));
    queueProjectSave(project);
    return project.id;
},
```

`use-canvas-store.ts` 顶部补 `import type { ComicPipelineState } from "@/app/(user)/comic/types";`。

- [ ] **Step 5: 新建简报弹窗**

`comic/components/comic-create-dialog.tsx` 使用 antd `Modal / Input / Input.TextArea / Select / InputNumber / Switch / App.useApp`：

- 状态：`idea`、`genre`、`style`、`format`（默认 page）、`direction`（默认 rtl）、`targetPages`（默认 12）、`autoCharacterPortraits`（默认 true）、`sourceScript`。
- 提交：

```tsx
const imageConfig = resolveModelConfig("image");
if (!imageConfig) return;
const brief: ComicPipelineBrief = { idea, genre, style, format, direction, targetPages, autoCharacterPortraits, sourceScript: sourceScript.trim() || undefined };
const id = createComicProject(idea.trim().slice(0, 60) || "未命名漫画", createComicPipelineState(brief, { model: imageConfig.model, size: imageConfig.size }));
onClose();
router.push(`/comic/studio/${id}`);
```

- 弹窗文案：一句想法必填；页数 8–60；「主角定妆图会计入生成张数」。
- `/comic` 页把原来的 `const create = () => { const id = createComicProject(); router.push(...) }` 改为 `setCreateOpen(true)`，渲染 `<ComicCreateDialog open={createOpen} onClose={() => setCreateOpen(false)} />`。不要删除导入/JSON 逻辑。

- [ ] **Step 6: 流水线 hook**

`use-comic-pipeline.ts` 用 `useRef` 保存最新 project 与模型解析函数，避免闭包过期。核心：

```tsx
"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useModelConfig } from "@/hooks/use-model-config";
import { errorMessage } from "@/lib/utils";
import type { SeedableImageConfig } from "@/services/api/image";
import { createCanvasComicImageTaskPort } from "./comic-panel-task";
import { createComicPipelineState } from "./comic-pipeline-brief";
import { comicPipelineOutcome, comicPipelinePageApprovable } from "./comic-pipeline-machine";
import { applyComicPlanDraft, requestComicPlan } from "./comic-plan-ai";
import { runComicCharacterPortraits, runComicProduction } from "./comic-pipeline-runner";
import { composeComicPage } from "../utils/comic-page-composition";
import { updateComicPage, updateComicPipeline } from "../utils/comic-project";
import type { ComicPipelinePhase, ComicProject, ComicProjectUpdater } from "../types";

type Commit = (updater: ComicProjectUpdater) => ComicProject;

export function useComicPipeline({ project, commit }: { project: ComicProject; commit: Commit }) {
    const projectRef = useRef(project);
    projectRef.current = project;
    const resolveModelConfig = useModelConfig();
    const resolveModelRef = useRef(resolveModelConfig);
    resolveModelRef.current = resolveModelConfig;
    const abortRef = useRef<AbortController | null>(null);
    const runningRef = useRef(false);
    const planningRef = useRef("");
    const [running, setRunning] = useState(false);
    const update = useCallback((updater: ComicProjectUpdater) => {
        const next = commit(updater);
        projectRef.current = next;
        return next;
    }, [commit]);
    const setPhase = useCallback((phase: ComicPipelinePhase, patch: Partial<NonNullable<ComicProject["pipeline"]>> = {}) => {
        return update((current) => updateComicPipeline(current, { phase, ...patch }));
    }, [update]);

    const runPlanning = useCallback(async () => {
        const current = projectRef.current;
        const state = current.pipeline;
        if (!state?.brief) return setPhase("failed", { lastError: "缺少创作简报" });
        const key = `${current.id}:${state.updatedAt}`;
        if (planningRef.current === key || runningRef.current) return;
        planningRef.current = key;
        const controller = new AbortController();
        abortRef.current = controller;
        runningRef.current = true;
        setRunning(true);
        try {
            const textConfig = resolveModelRef.current("text");
            if (!textConfig) throw new Error("请先配置文本模型");
            const draft = await requestComicPlan(textConfig, state.brief, "", controller.signal);
            const next = update((latest) => applyComicPlanDraft(latest, draft));
            update((latest) => {
                const budget = latest.pipeline?.budget;
                if (!budget) return latest;
                const estimatedImages = latest.chapters.flatMap((chapter) => chapter.pages).reduce((total, page) => total + page.panels.length, 0) + latest.characters.filter((character) => character.isMain).slice(0, 6).length;
                return updateComicPipeline(latest, { budget: { ...budget, estimatedImages } });
            });
            const imageConfig = resolveModelRef.current("image");
            if (state.brief.autoCharacterPortraits && imageConfig) {
                const port = createCanvasComicImageTaskPort({ ...imageConfig, count: "1" } as SeedableImageConfig, next.id, "portrait");
                await runComicCharacterPortraits({ project: projectRef.current, update, imageConfig: { model: imageConfig.model, size: imageConfig.size }, port, signal: controller.signal });
            }
            setPhase("plan_review", { lastError: undefined, stage: undefined });
        } catch (error) {
            if (!controller.signal.aborted) setPhase("failed", { lastError: errorMessage(error, "方案生成失败") });
        } finally {
            if (abortRef.current === controller) abortRef.current = null;
            runningRef.current = false;
            setRunning(false);
        }
    }, [setPhase, update]);

    useEffect(() => {
        if (project.pipeline?.phase === "planning") void runPlanning();
    }, [project.pipeline?.phase, runPlanning]);

    const runProduction = useCallback(async () => {
        const state = projectRef.current.pipeline;
        if (state?.phase !== "producing" || runningRef.current) return;
        const imageConfig = resolveModelRef.current("image");
        if (!imageConfig) return setPhase("paused", { pauseReason: "error", lastError: "请先配置图片模型" });
        const controller = new AbortController();
        abortRef.current = controller;
        runningRef.current = true;
        setRunning(true);
        try {
            const port = createCanvasComicImageTaskPort({ ...imageConfig, count: "1" } as SeedableImageConfig, projectRef.current.id, "pipeline");
            const result = await runComicProduction({
                project: projectRef.current,
                update,
                imageConfig: { model: imageConfig.model, size: imageConfig.size },
                port,
                signal: controller.signal,
            });
            if (result.status === "budget") setPhase("paused", { pauseReason: "budget" });
            else if (result.status === "stopped") setPhase("paused", { pauseReason: "user" });
            else if (result.status === "failed") setPhase("failed", { lastError: `${result.failures.length} 个页格或页面失败` });
            else {
                const outcome = comicPipelineOutcome(projectRef.current);
                setPhase(outcome === "page_review" ? "page_review" : outcome === "failed" ? "failed" : "producing");
            }
        } catch (error) {
            if (!controller.signal.aborted) setPhase("failed", { lastError: errorMessage(error, "制作失败") });
        } finally {
            if (abortRef.current === controller) abortRef.current = null;
            runningRef.current = false;
            setRunning(false);
        }
    }, [setPhase, update]);

    useEffect(() => {
        if (project.pipeline?.phase === "producing") void runProduction();
    }, [project.pipeline?.phase, project.pipeline?.updatedAt, runProduction]);

    const approvePlan = () => setPhase("producing", { pauseReason: undefined, lastError: undefined });

    const pause = () => {
        abortRef.current?.abort();
        setPhase("paused", { pauseReason: "user" });
    };
    const resume = () => setPhase("producing", { pauseReason: undefined, lastError: undefined });
    const retryFailed = () => {
        update((current) => ({
            ...current,
            chapters: current.chapters.map((chapter) => ({
                ...chapter,
                pages: chapter.pages.map((page) => ({
                    ...page,
                    panels: page.panels.map((panel) => panel.task?.status === "failed" ? { ...panel, task: undefined, imageError: undefined } : panel),
                })),
            })),
        }));
        setPhase("producing", { pauseReason: undefined, lastError: undefined });
    };

    const composeForReview = async (pageId: string) => {
        const current = projectRef.current;
        const page = current.chapters.flatMap((chapter) => chapter.pages).find((item) => item.id === pageId);
        if (!page) throw new Error("页面不存在");
        const result = await composeComicPage(current, page);
        update((latest) => updateComicPage(latest, latest.chapters.find((chapter) => chapter.pages.some((item) => item.id === pageId))!.id, pageId, { pageImage: result.image }));
        return result.image;
    };

    const approvePage = async (pageId: string) => {
        let page = projectRef.current.chapters.flatMap((chapter) => chapter.pages).find((item) => item.id === pageId);
        if (!page) throw new Error("页面不存在");
        if (!page.pageImage) await composeForReview(pageId);
        page = projectRef.current.chapters.flatMap((chapter) => chapter.pages).find((item) => item.id === pageId);
        if (!page || !comicPipelinePageApprovable(page)) throw new Error("该页还有缺图、失败或未合成，暂不能通过");
        const chapter = projectRef.current.chapters.find((item) => item.pages.some((current) => current.id === pageId))!;
        update((current) => updateComicPage(current, chapter.id, pageId, { reviewStatus: "approved" }));
        const pages = projectRef.current.chapters.flatMap((item) => item.pages);
        if (pages.length && pages.every((item) => item.reviewStatus === "approved")) setPhase("completed");
    };

    const returnPage = (pageId: string, note: string) => {
        const chapter = projectRef.current.chapters.find((item) => item.pages.some((current) => current.id === pageId));
        if (chapter) update((current) => updateComicPage(current, chapter.id, pageId, { reviewStatus: "changes", reviewNotes: note }));
    };

    const batchApprove = async () => {
        const ids = projectRef.current.chapters.flatMap((chapter) => chapter.pages).filter((page) => page.pageImage && comicPipelinePageApprovable(page)).map((page) => page.id);
        for (const id of ids) await approvePage(id);
    };

    const setBudgetLimit = (maxImages: number) => update((current) => {
        const budget = current.pipeline?.budget;
        return budget ? updateComicPipeline(current, { budget: { ...budget, maxImages: Math.max(1, Math.round(maxImages)) } }) : current;
    });

    const startFromExisting = () => {
        const current = projectRef.current;
        const imageConfig = resolveModelRef.current("image");
        if (!imageConfig) return;
        const brief = {
            idea: current.logline || current.title,
            genre: current.genre,
            style: current.styleGuide,
            format: current.format,
            direction: current.direction,
            targetPages: current.targetPages || current.chapters.flatMap((chapter) => chapter.pages).length || 12,
            autoCharacterPortraits: true,
        };
        update((latest) => updateComicPipeline(latest, createComicPipelineState(brief, { model: imageConfig.model, size: imageConfig.size })));
    };

    const patchProject = (patch: Partial<ComicProject>) => update((current) => ({ ...current, ...patch }));

    useEffect(() => () => abortRef.current?.abort(), []);

    return { running, approvePlan, pause, resume, retryFailed, approvePage, returnPage, batchApprove, composeForReview, setBudgetLimit, startFromExisting, patchProject };
}
```

实现时把 `setPhase` 的复杂条件类型换成显式 `ComicPipelinePhase` 类型；`composeForReview` 的章节查找不能为空断言失败，先用 `find` 并抛错。

- [ ] **Step 7: 跑测试**

Run: `cd web && bun test "src/app/(user)/comic/pipeline/comic-pipeline-brief.test.ts"`
Expected: PASS。

- [ ] **Step 8: 提交**

```bash
git add "web/src/app/(user)/comic/pipeline/comic-pipeline-brief.ts" "web/src/app/(user)/comic/pipeline/comic-pipeline-brief.test.ts" "web/src/app/(user)/comic/pipeline/use-comic-pipeline.ts" "web/src/app/(user)/comic/components/comic-create-dialog.tsx" "web/src/app/(user)/canvas/stores/use-canvas-store.ts" "web/src/app/(user)/canvas/utils/comic-canvas-project.ts" "web/src/app/(user)/comic/page.tsx"
git commit -m "feat(comic): 增加新建简报与流水线编排"
```

---

### Task 11: 流水线视图、方案闸门、基础审核与高级编辑

**Files:**
- Create: `web/src/app/(user)/comic/pipeline/components/comic-pipeline-view.tsx`
- Create: `web/src/app/(user)/comic/pipeline/components/comic-plan-gate.tsx`
- Create: `web/src/app/(user)/comic/pipeline/components/comic-review-queue.tsx`
- Create: `web/src/app/(user)/comic/pipeline/components/comic-advanced-editors.tsx`
- Modify: `web/src/app/(user)/canvas/[id]/components/comic-workbench.tsx`

**Interfaces:**
- Consumes: `useComicPipeline`、`comicPipelineProgress`、`comicPipelinePageStatus`、`comicPipelinePageIssues`、现有四个阶段组件、`activeComicSlotImage`。
- Produces: 工作台默认流水线界面；旧项目「开始 AI 流水线」卡；P1 基础审核（只读页图 + 通过/退回/批量通过/更新成品页）；高级编辑抽屉。

- [ ] **Step 1: 给 hook 补两个动作**

在 `use-comic-pipeline.ts` 增加并返回：

```ts
const rewritePlan = (instruction: string) => {
    update((current) => updateComicPipeline(current, {
        phase: "planning",
        lastError: undefined,
        brief: current.pipeline?.brief ? {
            ...current.pipeline.brief,
            sourceScript: [current.pipeline.brief.sourceScript, `修改要求：${instruction}`].filter(Boolean).join("\n"),
        } : undefined,
    }));
};
const retryPlanning = () => setPhase("planning", { lastError: undefined });
```

并把 `rewritePlan`、`retryPlanning` 加入 hook 的 return；`PipelineView` 用 `pipeline.patchProject`、`pipeline.rewritePlan`、`pipeline.retryPlanning`。

- [ ] **Step 2: 方案闸门**

`comic-plan-gate.tsx` 接收：

```ts
type ComicPlanGateProps = {
    project: ComicProject;
    onPatch: (patch: Partial<ComicProject>) => void;
    onApprove: () => void;
    onRewrite: (instruction: string) => void;
    onOpenAdvanced: () => void;
    onBudgetChange: (maxImages: number) => void;
};
```

布局：

- 顶部：`方案审核`、估算 `预计 N 张 / 上限 M 张`、`通过并开始制作` 主按钮、`让 AI 重写`、`高级编辑`。
- 企划区：`Input` 作品名（改 title）、题材、目标读者、`Input.TextArea` logline/梗概/画风指南；每次 blur 调 `onPatch`。
- 角色区：卡片网格，每张显示 `activeComicSlotImage(character.references.primary?.slot)` 的定妆图（没有则占位），姓名/角色/外观摘要；点击可打开图片预览。
- 分镜区：按章列出页与页格数量、页标题、首格描述；只读，提示“细节去高级编辑”。
- 预算：`InputNumber` 修改上限，低于预计时显示红色提示但不阻止进入制作（制作会在上限处暂停）。
- 重写：`Modal` + `Input.TextArea` 收集修改意见，确认后调 `onRewrite`，提示会整案重生成并替换当前方案。

- [ ] **Step 3: 基础审核队列**

`comic-review-queue.tsx` 接收：

```ts
type ComicReviewQueueProps = {
    project: ComicProject;
    onApprove: (pageId: string) => Promise<void>;
    onReturn: (pageId: string, note: string) => void;
    onCompose: (pageId: string) => Promise<void>;
    onBatchApprove: () => Promise<void>;
};
```

- 顶部统计：待审 / 需修改 / 已通过 / 失败；状态筛选；`批量通过`（只处理有成品页且无错误的页）。
- 页卡：`page.pageImage` 缩略图、页标题、页格数、状态点、问题数；无成品页显示“待更新”与 `更新成品页`。
- 点击卡片打开 `Modal`（宽度 `min(960px, 96vw)`）：大图、页格问题列表、`退回修改`（TextArea 备注）、`通过`、`更新成品页`。
- 通过/退回用 `App.useApp().message` 提示错误；P1 不提供页内气泡编辑。

- [ ] **Step 4: 流水线主视图**

`comic-pipeline-view.tsx` 接收：

```ts
type ComicPipelineViewProps = {
    project: ComicProject;
    pipeline: ReturnType<typeof useComicPipeline>;
    onOpenAdvanced: () => void;
};
```

渲染规则：

- 顶栏：项目名、`pipeline.progress`（页/格/已通过）、`剩余额度`、阶段标签；`producing` 显示暂停/继续，`paused/failed` 显示原因与重试。
- `idle`：空态卡「用 AI 生成整本漫画」+ 简报摘要（已有企划），按钮 `从当前内容开始`（`pipeline.startFromExisting`）与 `高级编辑`。
- `planning`：骨架 + 当前阶段文案（生成方案 / 生成定妆图）。
- `plan_review`：`ComicPlanGate`。
- `producing`：四段进度（排版/出图/贴字拼页/待审）+ 页缩略图网格（缩略图用 `page.pageImage`，无图时显示状态文案），可先审 ready 页。
- `page_review` / `completed`：`ComicReviewQueue`；`completed` 顶部显示完成态与 `批量通过` 不再显示。
- `paused`：提示 `用户暂停` 或 `预算已用完`；预算态提供调高上限；错误态展示 `lastError` 与 `重试失败项`。

- [ ] **Step 5: 高级编辑抽屉**

`comic-advanced-editors.tsx`：

```tsx
<Drawer open={open} onClose={onClose} size="min(1180px, 96vw)" title="高级编辑"
    styles={{ body: { overflow: "auto" } }}>
    <Segmented value={stage} options={[{ label: "企划", value: "concept" }, { label: "设定", value: "cast" }, { label: "剧本", value: "script" }, { label: "页布局", value: "layout" }]} onChange={setStage} />
    {stage === "concept" ? <ComicConceptStage project={project} onPatch={patchConcept} /> : null}
    {stage === "cast" ? <ComicCastStage project={project} onChange={onChange} /> : null}
    {stage === "script" ? <ComicScriptStage project={project} onChange={onChange} /> : null}
    {stage === "layout" ? <ComicLayoutStage project={project} onChange={onChange} /> : null}
</Drawer>
```

- 复用 `patchConcept` 的格式/画风失效逻辑（从现 `ComicWorkbench` 搬入抽屉或传回调）。
- 抽屉顶部提示：改动会清空相关成品页并要求重新拼合；不会自动消耗图片额度。

- [ ] **Step 6: 接入工作台**

把 `comic-workbench.tsx` 的顶部 `Segmented` 与阶段条件渲染替换为：

```tsx
const pipeline = useComicPipeline({ project: view, commit });
const [advancedOpen, setAdvancedOpen] = useState(false);
return (
    <div className="absolute inset-x-0 bottom-0 top-[108px] overflow-y-auto max-sm:top-[116px]" style={{ background: theme.canvas.background, color: theme.node.text }}>
        <div className="page-shell py-6">
            <ComicPipelineView project={view} pipeline={pipeline} onOpenAdvanced={() => setAdvancedOpen(true)} />
        </div>
        <ComicAdvancedEditors
            open={advancedOpen}
            project={view}
            stage={view.stage === "review" ? "script" : view.stage}
            onChange={commit}
            onClose={() => setAdvancedOpen(false)}
        />
    </div>
);
```

- 删除 `Segmented`、`COMIC_STAGE_LABELS`、五个阶段条件渲染与 `ComicReviewStage` 引用；保留 `selectComicProject/applyComicProject` 与 `projectRef`。
- `commit` 现有实现直接传入；`patchConcept` 逻辑移到高级编辑抽屉。
- 工作台仍由 `ComicViewSwitch` 提供画布/工作台切换；P1 不新增导出按钮。

- [ ] **Step 7: 浏览器手工验收（P1）**

Run: `cd web && bun run dev`（用户已有 dev server 时不要重复启动）。
检查：

1. `/comic` 新建弹出简报，提交后进入 `/comic/studio/[id]`，显示 planning。
2. 配置文本/图片模型后，方案生成完成，出现方案闸门与定妆图（若图片模型可用）。
3. 通过方案后自动跑排版/出图/拼页；预算到上限时暂停，调高后继续。
4. 刷新页面后 producing 自动续跑；手动暂停后刷新保持 paused。
5. 审核页可打开大图、更新成品页、通过、退回、批量通过；全部通过后显示完成态。
6. 高级编辑抽屉能打开并保存企划/剧本/页布局；改动后成品页变为待更新。
7. 390/768/1440 宽度无横向溢出；深浅主题可读。

- [ ] **Step 8: 提交**

```bash
git add "web/src/app/(user)/comic/pipeline/components" "web/src/app/(user)/comic/pipeline/use-comic-pipeline.ts" "web/src/app/(user)/canvas/[id]/components/comic-workbench.tsx"
git commit -m "feat(comic): 工作台改为 AI 流水线与基础成页审核"
```

---

### Task 12: 文档、回归与收尾

**Files:**
- Modify: `docs/progress/pending-test.md`
- Modify: `CHANGELOG.md`

- [ ] **Step 1: 跑 P1 全部单测**

Run:

```bash
cd web
bun test "src/app/(user)/comic/pipeline/comic-pipeline-machine.test.ts" \
  "src/app/(user)/comic/pipeline/comic-plan-ai.test.ts" \
  "src/app/(user)/comic/pipeline/comic-layout-templates.test.ts" \
  "src/app/(user)/comic/pipeline/comic-lettering-layout.test.ts" \
  "src/app/(user)/comic/pipeline/comic-panel-task.test.ts" \
  "src/app/(user)/comic/pipeline/comic-pipeline-runner.test.ts" \
  "src/app/(user)/comic/pipeline/comic-pipeline-brief.test.ts" \
  "src/app/(user)/comic/utils/comic-page-composition.test.ts" \
  "src/app/(user)/comic/utils/comic-project.test.ts" \
  "src/app/(user)/canvas/utils/comic-lettering.test.ts" \
  "src/app/(user)/canvas/[id]/lib/comic-canvas-projection.test.ts" \
  "src/app/(user)/canvas/[id]/lib/comic-canvas-backup.test.ts"
```

Expected: 全部 PASS。

- [ ] **Step 2: 文档**

`docs/progress/pending-test.md` 顶部增加：

```md
## AI 漫画流水线 P1

- `/comic` 新建改为一句想法 + 题材/画风/页漫条漫/页数/方向简报；创建后进入流水线，AI 生成企划、角色定妆、分镜与页格方案，人只过方案闸门。
- 方案通过后自动排版、逐格出图、自动贴字、整页拼合，按图片张数预算暂停/续跑；刷新自动恢复 producing，手动暂停保持暂停。
- 页格出图改走画布图片任务系统，支持任务 ID、轮询、停止、失败重试；成品页含工作台气泡。
- 成页审核为只读页图 + 通过/退回/批量通过/更新成品页；P1 尚不支持页内气泡编辑与单格重绘。
- 五阶段编辑器收进「高级编辑」抽屉；旧项目无 pipeline 时显示「从当前内容开始」。
- 未实测：真实模型全流程、预算与断点恢复、定妆图失败降级、390/768/1440、深浅主题；页内编辑、导出与画布册贴字只读属 P2/P3。
```

`CHANGELOG.md` Unreleased 增加：

```md
+ [优化] 漫画工作台改为 AI 流水线 P1：一句想法生成方案，自动排版/出图/贴字/拼页，方案与成页两道审核，预算与断点续跑
```

- [ ] **Step 3: 自查**

- 确认没有改动 `pendingPanelTask` 的手动续跑逻辑（P2 再删）。
- 确认没有引入 `comicProjectId/pageProjectIds` 或新的后端接口。
- 确认 `letters/task/pipeline` 在备份、投影、normalize 往返后不丢。
- 确认 P1 未实现页内气泡编辑/导出/CBZ/PDF，文档写明。

- [ ] **Step 4: 提交**

```bash
git add "docs/progress/pending-test.md" "CHANGELOG.md"
git commit -m "docs(comic): 记录 AI 漫画流水线 P1 待测项"
```

---

## 计划自查（对照 Spec）

- 状态机、预算、恢复、任务系统：Task 2/3/8/9/10。
- 方案 AI、定妆图、布局模板、自动贴字、含字拼页：Task 4/5/6/7/9。
- 两道闸门与基础审核：Task 10/11；页内编辑与定向重跑明确留到 P2。
- 数据、投影、备份、旧项目兼容：Task 2；旧项目启动卡：Task 11。
- 导出与画布册只读边界明确留到 P3；P1 不改变手工漫画册行为。
- P1 不删除旧手动 `pendingPanelTask` 路径，避免与 P2 的删除任务冲突。
