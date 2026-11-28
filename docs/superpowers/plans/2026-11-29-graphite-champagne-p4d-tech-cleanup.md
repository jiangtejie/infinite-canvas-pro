# 石墨 + 香槟金 P4-D 技术收尾 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 收掉石墨香槟重构遗留的技术债：画布状态色主题化、antd Tag 统一、acid/hot/punk 旧命名清理、后台金额语义色与场次泳道无障碍。

**Architecture:** 先做 4 个小范围的语义/无障碍修正；再做一次全量机械重命名（acid→brand、hot→red、punk→surface/signal）与 Tag 覆盖统一；最后补文档。业务逻辑、布局结构、画布交互不变。

**Tech Stack:** Next.js App Router、React、TypeScript、Tailwind CSS v4、antd 6、CSS 自定义属性。

**Spec:** `docs/superpowers/specs/2026-11-28-graphite-champagne-redesign-design.md`

## Global Constraints

- 所有颜色来自 token；不在组件写死 `stone`/`slate`/`black`/`white`。
- 浅色与深色两套主题都不得出现低对比正文。
- 不新增依赖、不改业务逻辑、不改画布交互与布局结构、不动无关文件。
- 不运行构建、类型检查或测试；用户自行执行。
- 不提交 Git；每批由用户单独授权提交。
- 生成物 `web/next-env.d.ts` 不纳入改动。

---

### Task 1: 语义色与无障碍收尾

**Files:**
- Modify: `web/src/app/(user)/canvas/lib/canvas-palette.ts`
- Modify: `web/src/app/(admin)/admin/credit-logs/components/credit-log-table-columns.tsx`
- Modify: `web/src/app/(user)/script/components/script-scenes-panel.tsx`
- Modify: `web/src/lib/app-theme.ts`

**Interfaces:**
- Consumes: 现有 `canvasStatusColors`、`Tag` 组件、`scriptSceneHeading`。
- Produces: 主题感知的 `canvasStatusColors`（CSS 变量字符串）；antd Tag 的中性默认 token。

- [ ] **Step 1: 画布状态色改为主题感知 CSS 变量**

`web/src/app/(user)/canvas/lib/canvas-palette.ts` 顶部改为：

```ts
/** 画布语义色：使用全局语义 token，随浅/深主题自动切换。 */
export const canvasStatusColors = {
    success: "var(--green-ink)",
    loading: "var(--brand-ink)",
    error: "var(--red-ink)",
} as const;
```

其余 `canvasNodeTypeColors` 不动。

- [ ] **Step 2: 后台算力流水金额改用语义色**

`credit-log-table-columns.tsx`：

1. 增加 `import { cn } from "@/lib/utils";`
2. 把金额列渲染改为：

```tsx
render: (_, item) => (
    <span className={cn("tabular-nums", item.amount >= 0 ? "text-green-ink" : "text-rose-ink")}>
        {item.amount > 0 ? `+${item.amount}` : item.amount}
    </span>
),
```

保留文件内 `Typography.Text` 的其他用途与 import。

- [ ] **Step 3: 场次泳道补 aria 与长标题 title**

`script-scenes-panel.tsx` 泳道容器加 `role="group"`：

```tsx
<div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="场次泳道">
```

每个泳道按钮加 `title`：

```tsx
title={scriptSceneHeading(scene)}
```

其他结构不改。

- [ ] **Step 4: Tag 默认外观统一到中性 token**

`web/src/lib/app-theme.ts` 的 `Tag` 配置改为：

```ts
Tag: {
    borderRadiusSM: 6,
    defaultBg: dark ? "rgba(236, 236, 233, 0.06)" : "rgba(28, 27, 24, 0.04)",
    defaultColor: dark ? "#d6d3d1" : "#57534e",
},
```

- [ ] **Step 5: 自查**

Run:

```bash
grep -n "success:\|loading:\|error:" "web/src/app/(user)/canvas/lib/canvas-palette.ts"
grep -n "text-green-ink\|text-rose-ink" "web/src/app/(admin)/admin/credit-logs/components/credit-log-table-columns.tsx"
grep -n "role=\"group\"\|title={scriptSceneHeading" "web/src/app/(user)/script/components/script-scenes-panel.tsx"
grep -n "defaultBg\|defaultColor" web/src/lib/app-theme.ts
```

Expected: 四处均命中；画布状态色无十六进制值。

---

### Task 2: 旧命名清理与 Tag 覆盖统一

**Files:**
- Modify: `web/src/app/globals.css`
- Modify: `web/src/styles/account.css`
- Modify: `web/src/styles/admin.css`
- Modify: `web/src/styles/film.css`
- Modify: `web/src/styles/filter-tags.css`
- Rename: `web/src/components/ui/punk-aura.tsx` → `web/src/components/ui/brand-aura.tsx`
- Modify: 所有含 `acid` / `hot` / `punk-` / `<Tag` className 的前端文件（约 80 个，见步骤）

**Interfaces:**
- Consumes: Task 1 的 Tag token；现有 `--brand`、`--brand-ink`、`--red`、`--red-ink`、`--signal` token。
- Produces: 不再存在 `acid` / `--hot` / `punk-*` 旧名；`BrandAura` 组件；Tag 的 `!` 覆盖一致。

- [ ] **Step 1: 删除别名 token 与映射**

`web/src/app/globals.css`：

1. `@theme inline` 删除这四行：

```css
--color-acid: var(--acid);
--color-acid-ink: var(--acid-ink);
--color-hot: var(--hot);
--color-signal: var(--signal);
```

2. `:root` 与 `.dark` 删除 `--acid`、`--acid-ink`、`--acid-soft`、`--hot` 定义（保留 `--brand*` 与 `--signal`）。
3. 删除重复的「旧类名别名：P4 统一改名后删除」注释块。

- [ ] **Step 2: acid / hot 工具类替换**

在 `web/src` 的 `.tsx` / `.ts` / `.css` 中按顺序替换（先长后短）：

| 旧 | 新 |
| --- | --- |
| `--acid-ink` | `--brand-ink` |
| `--acid-soft` | `--brand-soft` |
| `--acid` | `--brand` |
| `var(--hot)` | `var(--red-ink)` |
| `text-acid-ink` | `text-brand-ink` |
| `chip-acid` | `chip-brand` |
| `border-acid` | `border-brand` |
| `bg-acid` | `bg-brand` |
| `ring-acid` | `ring-brand` |
| `via-acid` | `via-brand` |
| `decoration-acid` | `decoration-brand` |
| `text-acid` | `text-brand` |
| `text-hot` | `text-red-ink` |
| `border-hot` | `border-red` |
| `bg-hot` | `bg-red` |

同时：
- `.chip-acid` 定义改名为 `.chip-brand`。
- `overview-widgets.tsx` 的 `tone="acid"` 与 `"acid" | "muted"` 改为 `"brand"`。
- CSS 注释里的 `acid`/`hot` 文案同步改成 `brand`/`red`。

- [ ] **Step 3: punk 类名重命名**

| 旧 | 新 |
| --- | --- |
| `.punk-card-loud` | `.surface-card-loud` |
| `.punk-card` | `.surface-card` |
| `.punk-panel` | `.surface-panel` |
| `.punk-rule` | `.brand-rule` |
| `.punk-signal` | `.signal-dot` |
| `.punk-aura` | `.brand-aura` |
| `@keyframes punk-signal` | `@keyframes signal-pulse` |
| `PunkAura` | `BrandAura` |
| `punk-aura.tsx` | `brand-aura.tsx` |

细节：
- `.signal-dot` 装饰点保持 `var(--brand)`；`TaskStatusTag` 的「生成中」状态点改用 `var(--signal)`，让 signal 只承担生成中语义。
- `@keyframes signal-pulse` 内的 `--brand` 保持不变。
- 删除未被使用的 `.punk-lite` 规则块（含其 `.neon-bloom` 子规则）。
- `account.css` 的 `.acct-card.punk-card`、`film.css` 的 `.film-card-hover.punk-card` 同步改为 `.surface-card`。
- 更新 4 处 `PunkAura` import：`canvas/page.tsx`、`film/page.tsx`、`not-found.tsx`、`components/film/film-ambient.tsx`。

- [ ] **Step 4: Tag 的 important 覆盖统一**

只处理 `<Tag` 元素的 `className`：
- `m-0` → `!m-0`
- `text-[10px]` → `!text-[10px]`
- `text-[11px]` → `!text-[11px]`
- `text-[9px]` → `!text-[9px]`
- `text-xs` → `!text-xs`

已经带 `!` 的不重复加；`ml-auto`、`shrink-0`、`max-w-full`、`truncate`、`backdrop-blur` 等布局类不动。不要改非 `<Tag` 组件。antd 6 默认 variant 已是 `filled`，保留现有显式 `variant="filled"`。

- [ ] **Step 5: 自查**

Run:

```bash
grep -rn "acid\|--hot\|punk-" web/src --include=*.tsx --include=*.ts --include=*.css
grep -rn "PunkAura\|punk-aura" web/src
grep -rn "<Tag" web/src --include=*.tsx | grep "className=\"[^\"]*[^!]m-0"
grep -rn "<Tag" web/src --include=*.tsx | grep "className=\"[^\"]*[^!]text-\[10px\]"
grep -rn "BrandAura" web/src --include=*.tsx
```

Expected: 前三条无输出；`BrandAura` 在 4 个使用文件与组件定义中命中。

---

### Task 3: 文档收尾

**Files:**
- Modify: `docs/progress/pending-test.md`
- Modify: `docs/progress/todo.md`
- Modify: `CHANGELOG.md`

- [ ] **Step 1: pending-test 新增 P4-D 小节**

在文件顶部 P4-C 小节之前加入：

```md
## 石墨 + 香槟金视觉重构（P4-D 技术收尾）

- 画布状态色改用 `--green-ink` / `--brand-ink` / `--red-ink`，浅色正文对比度恢复；后台算力流水金额与概览统一绿/玫瑰语义色。
- 旧命名清理：`acid` → `brand`、`hot` → `red`、`punk-*` → `surface-*` / `signal-dot` / `brand-aura`；`PunkAura` 改名 `BrandAura`。
- antd Tag 默认底色/文字统一到中性 token，Tag 的 `m-0` / 小字号覆盖统一加 `!`；场次泳道补 `role="group"` 与长标题 `title`。
- 未实测，待人工验收：浅色/深色下画布状态色、Tag 间距与字号、导航/卡片/面板重命名后的视觉、泳道分组语义与长标题提示、后台流水金额色。
```

- [ ] **Step 2: todo 删除已完成的 P4-D 小节**

删除 `## 石墨 + 香槟金 P4-D 技术收尾` 整节；若没有其他石墨香槟遗留项，不保留空标题。

- [ ] **Step 3: CHANGELOG 增加一行**

在 `Unreleased` 的 P4-C 行后加入：

```md
+ [优化] 视觉重构（P4-D）：画布状态色主题化、Tag 统一与 acid/hot/punk 旧命名清理。
```

- [ ] **Step 4: 自查**

Run:

```bash
grep -n "P4-D" CHANGELOG.md docs/progress/pending-test.md docs/progress/todo.md
```

Expected: CHANGELOG 与 pending-test 命中；todo 无 P4-D 标题。
