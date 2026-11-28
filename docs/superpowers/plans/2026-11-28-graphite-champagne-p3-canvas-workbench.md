# 石墨 + 香槟金 P3 画布与工作台实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把画布连线流动扩展到选中/相关连线，替换画布旧彩虹语义色，并给生图/视频结果卡补生成脉冲与语义状态点。

**Architecture:** 复用现有 ConnectionPath 的 flowing 动画与任务状态组件，只改触发条件、色板值和状态样式；不重写画布引擎与任务链。

**Spec:** `docs/superpowers/specs/2026-11-28-graphite-champagne-redesign-design.md`

## Global Constraints

- 颜色只用 token 或统一色板常量；不新增依赖。
- 连线流动只出现在选中/相关连线与现有流程状态，不给全部连线持续动画。
- reduced-motion 下关闭新增扫描线。
- 不执行构建/测试；P3 未提交，提交需授权。

---

### Task 1: 画布语义色板与选中连线流动

**Files:**
- Modify: `web/src/app/(user)/canvas/lib/canvas-palette.ts`
- Modify: `web/src/app/(user)/canvas/[id]/components/canvas-stage-layer.tsx`

- [ ] **Step 1: 替换画布语义色板**

`canvasStatusColors` 改为：
```ts
success: "#3f8f6d",
loading: "#b08d4f",
error: "#d05a6e",
```
`canvasNodeTypeColors` 改为：
```ts
image: "#8f86c8",
panorama: "#8f86c8",
video: "#6fa8bf",
audio: "#b5718a",
config: "#b08d4f",
text: "#7d7a72",
source: "#4f9a82",
publish: "#3f8f6d",
group: "#8a857d",
director: "#c9a45f",
comic: "#b5718a",
comicPage: "#b5718a",
filmScript: "#6fa8bf",
filmScene: "#4f9a82",
filmShot: "#c9a45f",
filmCharacter: "#b5718a",
filmLocation: "#6fa8bf",
filmProp: "#8f86c8",
filmStyle: "#c9a45f",
filmBeat: "#b5718a",
```

- [ ] **Step 2: 选中/相关连线流动**

在 `canvas-stage-layer.tsx` 的连线 map 中抽 `active`：
```tsx
const active = selectedConnectionId === connection.id || relatedHighlight.connectionIds.has(connection.id);
return (
    <ConnectionPath
        ...
        active={active}
        flowing={active || isConnectionFlowing(from, to)}
        ...
    />
);
```
保留 `dimmed` 与现有结构。

- [ ] **Step 3: 验证**

- 选中节点后相关连线出现金色流动；未相关连线不动。
- 迷你地图节点颜色来自新色板；画布节点状态文字/边框颜色可读。

---

### Task 2: 工作台生成脉冲与状态点

**Files:**
- Modify: `web/src/app/globals.css`
- Modify: `web/src/components/workbench/task-result.tsx`

- [ ] **Step 1: 生成扫描线 utility**

在 utilities 中增加：
```css
    @keyframes pending-sweep {
        0% { transform: translateX(-120%); }
        100% { transform: translateX(420%); }
    }

    .pending-sweep {
        animation: pending-sweep 2.4s ease-in-out infinite;
    }
```
并在 `prefers-reduced-motion` 的 `!important` 组加入 `.pending-sweep { animation: none !important; opacity: 0; }`。

- [ ] **Step 2: TaskProgressState 顶部扫描线**

在 `TaskProgressState` 返回的最外层 fragment 里增加：
```tsx
<div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px overflow-hidden">
    <span className="pending-sweep block h-full w-1/3 bg-gradient-to-r from-transparent via-brand to-transparent" />
</div>
```
确保父级媒体容器为 relative（`PendingMediaCard` 已有）。进度条 `bg-acid`/`shadow-acid` 改为 `bg-brand`/`shadow-[0_0_8px_-2px_var(--brand)]`。

- [ ] **Step 3: TaskStatusTag 语义色与状态点**

把 `TaskStatusTag` 的 config 改为 token 类名 + dot：
```tsx
const config = {
    pending: { label: "生成中", className: "!border-brand/30 !bg-brand/10 !text-brand-ink", dot: "bg-brand shadow-[0_0_6px_var(--brand)]" },
    stopping: { label: "停止中", className: "!border-brand/30 !bg-brand/10 !text-brand-ink", dot: "bg-brand" },
    stopped: { label: "已停止", className: "!border-border !bg-muted/40 !text-muted-foreground" },
    success: { label: "成功", className: "!border-green/30 !bg-green/10 !text-green-ink", dot: "bg-green shadow-[0_0_6px_var(--green)]" },
    failed: { label: "失败", className: "!border-red/30 !bg-red/10 !text-red-ink", dot: "bg-red shadow-[0_0_6px_var(--red)]" },
    partial: { label: "部分失败", className: "!border-red/30 !bg-red/10 !text-red-ink", dot: "bg-red" },
    生成中: ...,
    停止中: ...,
    已停止: ...,
    成功: ...,
    失败: ...,
};
return (
    <Tag bordered={false} className={cn("m-0 inline-flex items-center gap-1 !text-[10px]", current.className)}>
        {current.dot ? <span aria-hidden className={cn("size-1.5 rounded-full", current.dot)} /> : null}
        {label || current.label}
    </Tag>
);
```

- [ ] **Step 4: 验证**

- 生图/视频生成中卡片顶部出现香槟扫描线；成功/失败/停止标签有语义色点。
- 原有进度、停止、重试、预览、复制、下载、保存素材流程不变。
- reduced-motion 下扫描线不显示。

---

### Task 3: 文档与验收

**Files:**
- Modify: `docs/progress/pending-test.md`
- Modify: `CHANGELOG.md`

- [ ] **Step 1: pending-test P3**

```md
## 石墨 + 香槟金视觉重构（P3 画布与工作台）

- 画布选中/相关连线出现香槟流动，迷你地图与画布节点色板切换到香槟/语义色。
- 生图/视频生成中卡片顶部增加香槟扫描线；成功/失败/停止状态标签改为语义色点。
- 未实测：画布选中多连线流动性能、深浅色色板可读性、生成中扫描线与 reduced-motion、状态点对比度。
```

- [ ] **Step 2: CHANGELOG**

```md
+ [优化] 视觉重构（P3）：画布语义色板与选中连线流动、工作台生成扫描线与状态点。
```
