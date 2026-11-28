# 石墨 + 香槟金视觉重构 P0 基底实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把全站视觉基底切换为石墨 + 香槟金，让所有现有页面通过 token 与原语自动继承新气质，并移除朋克装饰。

**Architecture:** 先集中改造 `globals.css` 的 CSS 变量、背景与原语，再同步 antd 主题、画布主题、导航/页头与辅助样式。P0 不引入粒子、弹簧与新的数据可视化组件，也不改页面布局、业务逻辑和画布交互；这些属于 P1–P4。

**Tech Stack:** Next.js App Router、React、TypeScript、Tailwind CSS v4、antd 6、CSS custom properties。

**Spec:** `docs/superpowers/specs/2026-11-28-graphite-champagne-redesign-design.md`

## Global Constraints

- 香槟强调 token 统一使用 `--brand` / `--brand-ink` / `--brand-soft` / `--brand-contrast`。shadcn 的 `--accent` 继续承担中性 hover 背景，不得挪用。
- `--acid` / `--acid-ink` / `--acid-soft` 与 `--hot` 在 P0 只作为别名指向新 token，保证存量 `bg-acid`、`text-hot` 等类名不改动；P4 统一改名并删除别名。
- 浅色主题中，香槟文字与链接使用 `--brand-ink`；粉彩只做圆点、描边和低透明度底色，文字使用对应的 `*-ink`。
- 所有颜色来自 token；新增样式不得写死 `stone`、`slate`、`black`、`white` 或具体色值。
- 不新增依赖，不引入 WebGL；P0 不新增 `NeuralField`、`CountUp`、`WorkCard` 等 P1+ 组件。
- 画布底部工具条的布局、交互和扁平风格保持不变，只改画布主题色。
- 按 `AGENTS.md`，不执行构建、类型检查或测试；验收以 grep 检查和浏览器人工验收为准。
- 提交需单独授权；本计划不包含提交步骤。
- 每个 Task 开始前确认用户已同意该批次的文件改动。

---

### Task 1: 色板 token、背景与滚动条

**Files:**
- Modify: `web/src/app/globals.css`（`@property`、`@theme inline`、`:root`、`.dark`、`body`、`::selection`、滚动条）

**Interfaces:**
- Produces: CSS 变量 `--brand`、`--brand-strong`、`--brand-ink`、`--brand-soft`、`--brand-contrast`、`--signal`、`--rose*`、`--mint*`、`--lavender*`、`--cyan*`、`--red*`、`--green*`；保留 `--acid*`、`--hot` 别名。
- 映射说明：spec 中的 `--surface` / `--surface-2` 在本项目分别使用现有 `--card` / `--muted`，不新增重复变量。
- Consumes: 无。

- [ ] **Step 1: 删除不再使用的光束角度属性**

删除文件顶部的：

```css
@property --neon-beam-angle {
    syntax: "<angle>";
    inherits: false;
    initial-value: 0deg;
}
```

- [ ] **Step 2: 替换 `:root` 的朋克色组**

从 `/* 朋克双色：酸性黄绿 + 荧光洋红。浅色下压暗，保证纸面可读性 */` 开始，到 `--input: oklch(0.88 0.004 95);` 结束，整段替换为：

```css
    /* 石墨 + 香槟：浅色为纸面，香槟分「线色」与「墨色」两级 */
    --brand: #c9a45f;
    --brand-strong: #d9bc7d;
    --brand-ink: #7d5f2a;
    --brand-soft: rgb(201 164 95 / 16%);
    --brand-contrast: #1c1b18;
    /* 旧类名别名：P4 统一改名后删除 */
    --acid: var(--brand);
    --acid-ink: var(--brand-ink);
    --acid-soft: var(--brand-soft);
    /* 原 acid 只保留为「生成中/在线」信号点 */
    --signal: #6f8000;
    --hot: #b23a4d;

    /* 环境光：左上香槟、右下石墨 */
    --ambient-1: rgb(201 164 95 / 5%);
    --ambient-2: rgb(87 83 78 / 4%);
    --glass-highlight: rgb(255 255 255 / 60%);
    --neon-a: rgb(201 164 95 / 10%);
    --neon-b: rgb(87 83 78 / 8%);
    --neon-line: rgb(201 164 95 / 32%);
    --neon-line-2: rgb(87 83 78 / 18%);
    --hairline: rgb(28 27 24 / 14%);
    --hairline-strong: rgb(28 27 24 / 26%);
    --grid-dot: rgb(125 95 42 / 14%);
    --field-bg: #ffffff;
    --vignette: rgb(60 57 51 / 6%);
    --border: rgb(28 27 24 / 14%);
    --ring: #7d5f2a;

    /* 语义色：浅色线条与文字分开 */
    --rose: #c98da0;
    --rose-ink: #96465c;
    --mint: #8fc4b2;
    --mint-ink: #2f6b55;
    --lavender: #a9a4d8;
    --lavender-ink: #5a5396;
    --cyan: #93bfd1;
    --cyan-ink: #3d6f85;
    --red: #d98a97;
    --red-ink: #b23a4d;
    --green: #8fcbae;
    --green-ink: #287a58;

    --background: #f2f1ec;
    --background-2: #eae9e3;
    --foreground: #1c1b18;
    --card: #fbfaf7;
    --card-foreground: #1c1b18;
    --popover: #fbfaf7;
    --popover-foreground: #1c1b18;
    --primary: #1c1b18;
    --primary-foreground: #f7f6f2;
    --secondary: #f4f2ec;
    --secondary-foreground: #1c1b18;
    --muted: #eae9e3;
    --muted-foreground: #6f6b63;
    --accent: #f4f2ec;
    --accent-foreground: #1c1b18;
    --destructive: #b23a4d;
    --input: rgb(28 27 24 / 20%);
```

- [ ] **Step 3: 调大基础圆角**

把 `--radius: 0.5rem;` 改为：

```css
    --radius: 0.75rem;
```

这样 `rounded-lg` 为 12px、`rounded-xl` 为 16px、`rounded-2xl` 约 22px，与卡片的 16px 和浮层的 18–20px 对齐。

- [ ] **Step 4: 替换 `.dark` 整块**

把 `.dark { ... }` 整块替换为：

```css
.dark {
    --brand: #e6cf98;
    --brand-strong: #f2e3bd;
    --brand-ink: #e6cf98;
    --brand-soft: rgb(230 207 152 / 12%);
    --brand-contrast: #161716;
    --acid: var(--brand);
    --acid-ink: var(--brand-ink);
    --acid-soft: var(--brand-soft);
    --signal: #d0ec00;
    --hot: #ff7385;

    --ambient-1: rgb(230 207 152 / 7%);
    --ambient-2: rgb(217 218 214 / 4%);
    --glass-highlight: rgb(255 255 255 / 6%);
    --neon-a: rgb(230 207 152 / 14%);
    --neon-b: rgb(217 218 214 / 8%);
    --neon-line: rgb(230 207 152 / 45%);
    --neon-line-2: rgb(217 218 214 / 25%);
    --hairline: rgb(236 236 233 / 12%);
    --hairline-strong: rgb(236 236 233 / 24%);
    --grid-dot: rgb(236 236 233 / 10%);
    --field-bg: #141515;
    --vignette: rgb(0 0 0 / 35%);
    --border: rgb(236 236 233 / 12%);
    --ring: #e6cf98;

    --rose: #e3b3c4;
    --rose-ink: #e3b3c4;
    --mint: #ace0cf;
    --mint-ink: #ace0cf;
    --lavender: #c3bcf2;
    --lavender-ink: #c3bcf2;
    --cyan: #acd6e8;
    --cyan-ink: #acd6e8;
    --red: #ff7385;
    --red-ink: #ff7385;
    --green: #6be3ad;
    --green-ink: #6be3ad;

    --background: #0d0e0e;
    --background-2: #131414;
    --foreground: #ecece9;
    --card: #161717;
    --card-foreground: #ecece9;
    --popover: #171818;
    --popover-foreground: #ecece9;
    --primary: #e6cf98;
    --primary-foreground: #161716;
    --secondary: #1f201f;
    --secondary-foreground: #ecece9;
    --muted: #1b1c1b;
    --muted-foreground: #a5a6a1;
    --accent: #222321;
    --accent-foreground: #ecece9;
    --destructive: #ff7385;
    --input: rgb(236 236 233 / 20%);
}
```

- [ ] **Step 5: 在 `@theme inline` 中注册新颜色**

在 `--color-hot: var(--hot);` 之后追加：

```css
    --color-brand: var(--brand);
    --color-brand-ink: var(--brand-ink);
    --color-brand-soft: var(--brand-soft);
    --color-signal: var(--signal);
    --color-rose: var(--rose);
    --color-rose-ink: var(--rose-ink);
    --color-mint: var(--mint);
    --color-mint-ink: var(--mint-ink);
    --color-lavender: var(--lavender);
    --color-lavender-ink: var(--lavender-ink);
    --color-cyan: var(--cyan);
    --color-cyan-ink: var(--cyan-ink);
    --color-red: var(--red);
    --color-red-ink: var(--red-ink);
    --color-green: var(--green);
    --color-green-ink: var(--green-ink);
```

保留现有的 `--color-acid`、`--color-acid-ink`、`--color-hot`、`--color-accent` 映射。

- [ ] **Step 6: 替换页面背景**

把 `body { ... }` 与紧随其后的 `@media (max-width: 640px)` 背景规则替换为：

```css
    body {
        @apply text-foreground;
        background-color: var(--background);
        background-image:
            radial-gradient(ellipse 70% 55% at 18% 0%, var(--ambient-1), transparent 68%),
            radial-gradient(ellipse 55% 50% at 92% 100%, var(--ambient-2), transparent 70%),
            radial-gradient(ellipse 78% 62% at 50% 38%, transparent 42%, var(--vignette) 100%);
        background-repeat: no-repeat;
        background-attachment: fixed;
    }

    @media (max-width: 640px) {
        body {
            background-attachment: scroll;
        }
    }
```

删除对 `--scanline`、`--grid-dot`、噪点 SVG 和 `background-size` 的引用。

- [ ] **Step 7: 更新选中文字**

`::selection` 改为：

```css
    ::selection {
        background: var(--brand);
        color: var(--brand-contrast);
    }
```

- [ ] **Step 8: 滚动条改用前景色 token**

把 `.thin-scrollbar`、`.hover-scrollbar`、`.hover-scrollbar-hint::after` 里的 `rgba(120, 113, 108, ...)` 全部替换为：

```css
color-mix(in oklch, var(--foreground) 30%, transparent)
```

轨道和提示线使用 12%，滑块悬停使用 35%。

- [ ] **Step 9: 验证**

Run:

```bash
grep -n "oklch(0.72 0.17 118\|oklch(0.89 0.21 118\|0.6 0.24 355\|0.72 0.26 355\|--scanline" web/src/app/globals.css
```

Expected: 无输出。

浏览器检查 `/` 与 `/login`：浅色为纸面 + 淡香槟环境光，深色为石墨 + 淡香槟，无扫描线、点阵和噪点。

---

### Task 2: 原语与装饰改造

**Files:**
- Modify: `web/src/app/globals.css`（utilities 区）
- Modify: `web/src/app/(user)/page.tsx`（移除 `brackets`）
- Modify: `web/src/components/workflows/workflow-cards.tsx`（移除 `brackets`）
- Modify: `web/src/components/ui/state-panel.tsx`（移除 `hazard-tape`）
- Modify: `web/src/app/not-found.tsx`（移除 `hazard-tape`）
- Modify: `web/src/app/(user)/canvas/[id]/components/canvas-stage-layer.tsx`（移除 `hazard-tape`）

**Interfaces:**
- Consumes: Task 1 的 `--brand*`、`--hairline*`、`--glass-highlight`。
- Produces: 新的 `.eyebrow`、`.punk-rule`、`.punk-panel`、`.punk-card`、`.punk-signal`、`.glass-panel` 视觉规则。

- [ ] **Step 1: 重写 eyebrow**

```css
    .eyebrow {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        font-family: var(--font-sans);
        font-size: 11px;
        font-weight: 600;
        line-height: 1;
        letter-spacing: 0.22em;
        text-transform: uppercase;
        color: color-mix(in oklch, var(--brand-ink) 86%, var(--foreground));
    }

    .eyebrow::before {
        content: none;
    }
```

- [ ] **Step 2: 更新章节标尺**

```css
    .punk-rule {
        height: 1px;
        width: 100%;
        background: linear-gradient(90deg, var(--brand) 0 40px, var(--hairline) 40px, transparent 100%);
    }
```

- [ ] **Step 3: 把 punk-panel 改为玻璃面板**

```css
    .punk-panel {
        position: relative;
        border: 1px solid var(--border);
        background: linear-gradient(160deg, rgb(255 255 255 / 86%), rgb(251 250 247 / 72%));
        box-shadow:
            inset 0 1px 0 var(--glass-highlight),
            0 24px 60px -32px rgb(28 25 23 / 35%);
        backdrop-filter: blur(18px) saturate(1.25);
        -webkit-backdrop-filter: blur(18px) saturate(1.25);
    }

    .dark .punk-panel {
        background: linear-gradient(160deg, rgb(52 53 52 / 50%), rgb(14 15 15 / 70%));
        box-shadow:
            inset 0 1px 0 var(--glass-highlight),
            0 24px 60px rgb(0 0 0 / 35%);
    }
```

- [ ] **Step 4: 更新卡片悬停**

```css
    .punk-card:hover {
        transform: translateY(-3px);
        border-color: var(--hairline-strong);
        box-shadow:
            0 1px 0 rgb(0 0 0 / 4%),
            0 18px 40px -28px rgb(28 25 23 / 40%);
    }

    .dark .punk-card:hover {
        box-shadow:
            0 2px 8px rgb(0 0 0 / 45%),
            0 20px 48px rgb(0 0 0 / 45%);
    }

    .punk-card-loud:hover {
        transform: translate(-1px, -1px);
        border-color: color-mix(in oklch, var(--brand) 42%, var(--border));
        box-shadow: 3px 3px 0 -1px color-mix(in oklch, var(--brand) 16%, transparent);
        transition-timing-function: var(--ease-bounce);
    }
```

保留 `prefers-reduced-motion` 下的 `transform: none`。

- [ ] **Step 5: 删除四角准星**

删除整个 `.brackets::before` / `.brackets::after` 规则块，并从以下两处移除 `brackets` 类：

```tsx
// web/src/app/(user)/page.tsx
"punk-card enter-up group relative flex min-h-[112px] items-start gap-4 overflow-hidden rounded-xl border border-border bg-card/60 p-5"

// web/src/components/workflows/workflow-cards.tsx
"punk-card group relative flex min-h-[240px] flex-col overflow-hidden rounded-xl border border-border bg-card"
```

- [ ] **Step 6: 删除危险胶带**

删除 `.hazard-tape` 规则块，并删除以下装饰元素：

```tsx
// components/ui/state-panel.tsx
<div aria-hidden className="hazard-tape absolute -right-3 -top-3 size-8 rounded-[3px]" />

// app/not-found.tsx
<div aria-hidden className="hazard-tape absolute right-0 top-0 h-1.5 w-24 opacity-60" />

// app/(user)/canvas/[id]/components/canvas-stage-layer.tsx
<span aria-hidden className="hazard-tape absolute -top-7 left-1/2 h-2 w-24 -translate-x-1/2 rounded-[2px]" />
```

- [ ] **Step 7: 删除旋转激光与未使用的光晕**

删除以下整块规则、关键帧与 `@supports` 兼容块：

- `.neon-ring`
- `.neon-ring::before` / `.neon-ring::after`
- `.neon-laser`
- `.neon-glow`
- `.neon-panel`
- `@keyframes neon-beam-spin`
- `@supports not (mask-composite: intersect)`

保留 `.neon-bloom-a` / `.neon-bloom-b`，颜色经 `--neon-*` 自动变为香槟/银灰。

- [ ] **Step 8: 重新着色信号点**

```css
    .punk-signal {
        position: relative;
        display: inline-block;
        width: 6px;
        height: 6px;
        flex: none;
        border-radius: 999px;
        background: var(--brand);
        box-shadow: 0 0 0 0 color-mix(in oklch, var(--brand) 58%, transparent);
        animation: punk-signal 2.8s cubic-bezier(0.4, 0, 0.2, 1) infinite;
    }

    @keyframes punk-signal {
        0%,
        100% {
            opacity: 1;
            box-shadow: 0 0 0 0 color-mix(in oklch, var(--brand) 48%, transparent);
        }

        50% {
            opacity: 0.62;
            box-shadow: 0 0 0 5px transparent;
        }
    }
```

- [ ] **Step 9: 更新 glass-panel 投影**

```css
    .glass-panel {
        box-shadow:
            inset 0 1px 0 var(--glass-highlight),
            0 24px 60px -32px rgb(28 25 23 / 35%);
    }

    .dark .glass-panel {
        box-shadow:
            inset 0 1px 0 var(--glass-highlight),
            0 24px 60px rgb(0 0 0 / 35%);
    }
```

- [ ] **Step 10: 清理 punk-lite 与移动端规则**

`punk-lite` 只保留隐藏 `.punk-signal`、`.neon-bloom-a`、`.neon-bloom-b`；删除对已移除类的引用。`prefers-reduced-motion` 只保留 `.punk-signal`、`.enter-up`、`.neon-bloom-a`、`.neon-bloom-b`，删除 `.neon-ring`、`.neon-laser`、`.hazard-tape`。移动端规则只保留 `neon-bloom` 的显示控制、`punk-panel` 的减负投影，并关闭玻璃的 backdrop blur：

```css
@media (max-width: 640px) {
    .punk-panel {
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
    }
}
```

- [ ] **Step 11: 验证**

Run:

```bash
grep -rn "brackets\|hazard-tape\|neon-ring\|neon-laser\|neon-glow\|neon-panel\|scanline" web/src
```

Expected: 无输出。

浏览器检查 `/`、`/canvas`、`/workflows`：工具卡无四角准星，空状态无胶带，卡片悬停为 3px 上移。

---

### Task 3: antd 主题

**Files:**
- Modify: `web/src/lib/app-theme.ts`

**Interfaces:**
- Consumes: Task 1 的色值。
- Produces: `getAntThemeConfig(dark)` 的新返回；组件 token 供全站 antd 控件使用。

- [ ] **Step 1: 删除朋克品牌常量**

删除 `punkAccent` 导出，色值直接写入下面的 `neutral` 对象；不要保留未使用的别名。

- [ ] **Step 2: 替换 neutral.light**

```ts
    light: {
        primary: "#7d5f2a",
        primaryHover: "#6b5022",
        primaryText: "#f7f6f2",
        link: "#7d5f2a",
        linkHover: "#5f471d",
        menuBg: "#f4f2ec",
        menuText: "#1c1b18",
        selectActiveBg: "#f4f2ec",
        selectSelectedBg: "#efece4",
        selectText: "#1c1b18",
        tableSelectedBg: "rgba(201, 164, 95, 0.16)",
        tableSelectedHoverBg: "rgba(201, 164, 95, 0.22)",
    },
```

- [ ] **Step 3: 替换 neutral.dark**

```ts
    dark: {
        primary: "#e6cf98",
        primaryHover: "#f2e3bd",
        primaryText: "#161716",
        link: "#e6cf98",
        linkHover: "#f2e3bd",
        menuBg: "#222321",
        menuText: "#ecece9",
        selectActiveBg: "#222321",
        selectSelectedBg: "#2a2b27",
        selectText: "#ecece9",
        tableSelectedBg: "rgba(230, 207, 152, 0.12)",
        tableSelectedHoverBg: "rgba(230, 207, 152, 0.18)",
    },
```

- [ ] **Step 4: 更新 token 与组件配置**

在 `getAntThemeConfig` 中：

```ts
        token: {
            colorPrimary: color.primary,
            colorPrimaryHover: color.primaryHover,
            colorInfo: color.primary,
            colorLink: color.link,
            colorLinkHover: color.linkHover,
            colorLinkActive: color.link,
            colorTextLightSolid: color.primaryText,
            colorBgElevated: dark ? "#171818" : "#fbfaf7",
            ...(dark ? { colorTextSecondary: "#b3b3b3", colorTextTertiary: "#9e9e9e", colorTextPlaceholder: "#9a9a9a" } : {}),
            fontFamily: appFontFamily,
            borderRadius: 10,
            borderRadiusLG: 14,
            borderRadiusSM: 6,
            controlHeight: 34,
        },
        components: {
            Button: {
                primaryColor: color.primaryText,
                primaryShadow: "none",
                defaultShadow: "none",
                fontWeight: 500,
                borderRadius: 10,
            },
            Modal: { borderRadiusLG: 18 },
            Drawer: { borderRadiusLG: 18 },
            Input: { borderRadius: 10 },
            Tag: { borderRadiusSM: 6 },
            Menu: {
                itemActiveBg: color.menuBg,
                itemHoverBg: color.menuBg,
                itemSelectedBg: color.menuBg,
                itemSelectedColor: color.menuText,
                darkItemHoverBg: neutral.dark.menuBg,
                darkItemSelectedBg: neutral.dark.menuBg,
                darkItemSelectedColor: neutral.dark.menuText,
            },
            Select: {
                borderRadius: 10,
                optionActiveBg: color.selectActiveBg,
                optionSelectedBg: color.selectSelectedBg,
                optionSelectedColor: color.selectText,
            },
            Table: {
                rowSelectedBg: color.tableSelectedBg,
                rowSelectedHoverBg: color.tableSelectedHoverBg,
            },
            Segmented: {
                itemSelectedBg: color.tableSelectedBg,
                itemSelectedColor: color.menuText,
                trackBg: dark ? "rgba(255,255,255,0.05)" : "rgba(28,27,24,0.05)",
            },
        },
```

- [ ] **Step 5: 验证**

Run:

```bash
grep -n "punkAccent\|#d0ec00\|#ff3ead" web/src/lib/app-theme.ts
```

Expected: 无输出（`#d0ec00` 只应出现在 `globals.css` 的 `--signal`）。

浏览器检查任意页面的按钮、下拉、表格选中态：浅色主按钮为石墨底白字，深色为香槟渐变深字。

---

### Task 4: 画布主题

**Files:**
- Modify: `web/src/lib/canvas-theme.ts`

**Interfaces:**
- Consumes: Task 1 的色值。
- Produces: `canvasThemes.light` / `canvasThemes.dark` 的新 canvas/node/toolbar/shadow 值；所有画布组件通过现有读取方式自动生效。

- [ ] **Step 1: 替换 light 主题**

```ts
    light: {
        canvas: {
            background: "#f3f2ed",
            dot: "rgba(60,57,51,.22)",
            line: "rgba(60,57,51,.09)",
            guideStroke: "#1c1b18",
            selectionStroke: "#7d5f2a",
            selectionFill: "rgba(125,95,42,.08)",
            selectionSoft: "rgba(125,95,42,.18)",
            vignette: "rgba(60,57,51,.10)",
            ambient: "rgba(255,255,255,.5)",
            grain: 0.02,
            gridOpacity: 0.30,
        },
        node: {
            label: "#57534e",
            fill: "#eceae4",
            panel: "#fbfaf7",
            stroke: "#dcd9d1",
            activeStroke: "#7d5f2a",
            placeholder: "#8a8479",
            text: "#292524",
            muted: "#78716c",
            faint: "#a8a29e",
        },
        toolbar: {
            panel: "rgba(251,250,247,.96)",
            border: "#dcd9d1",
            item: "#57534e",
            itemHover: "#eceae4",
            activeBg: "#efece4",
            activeText: "#292524",
        },
        shadow: {
            float: "0 12px 32px rgba(28,25,23,.24)",
            panel: "0 16px 40px rgba(28,25,23,.12)",
            nodeHover: "0 2px 6px rgba(28,25,23,.08), 0 16px 40px rgba(28,25,23,.14)",
            nodeRelated: "0 18px 48px rgba(28,25,23,.14)",
        },
    },
```

- [ ] **Step 2: 替换 dark 主题**

```ts
    dark: {
        canvas: {
            background: "#0d0e0e",
            dot: "rgba(236,236,232,.16)",
            line: "rgba(236,236,232,.07)",
            guideStroke: "#ecece9",
            selectionStroke: "#e6cf98",
            selectionFill: "rgba(230,207,152,.10)",
            selectionSoft: "rgba(230,207,152,.24)",
            vignette: "rgba(0,0,0,.44)",
            ambient: "rgba(230,207,152,.05)",
            grain: 0.02,
            gridOpacity: 0.55,
        },
        node: {
            label: "#d6d3d1",
            fill: "#1b1c1b",
            panel: "#141515",
            stroke: "#3a3b37",
            activeStroke: "#e6cf98",
            placeholder: "#a8a29e",
            text: "#f5f4f0",
            muted: "#d6d3d1",
            faint: "#78716c",
        },
        toolbar: {
            panel: "rgba(20,21,20,.92)",
            border: "#34352f",
            item: "#d6d3d1",
            itemHover: "#1b1c1b",
            activeBg: "#2a2b26",
            activeText: "#f5f4f0",
        },
        shadow: {
            float: "0 12px 32px rgba(0,0,0,.32)",
            panel: "0 18px 45px rgba(0,0,0,.36)",
            nodeHover: "0 2px 6px rgba(0,0,0,.5), 0 18px 44px rgba(0,0,0,.45)",
            nodeRelated: "0 18px 48px rgba(0,0,0,.4)",
        },
    },
```

- [ ] **Step 3: 验证**

打开 `/canvas` 进入任意画布，切换浅色/深色：

- 画布网格、节点、工具条均为石墨/香槟，无绿色残留。
- 框选与节点选中描边为香槟墨/香槟，清晰可辨。
- 底部工具条布局、按钮尺寸和菜单行为不变。

---

### Task 5: 导航与页头

**Files:**
- Modify: `web/src/components/layout/app-top-nav.tsx`
- Modify: `web/src/components/ui/page-header.tsx`

**Interfaces:**
- Consumes: `--brand*`、`--border*`、`--muted-foreground`。
- Produces: 圆角 pill 导航、香槟选中态、无信号点的页头 eyebrow。

- [ ] **Step 1: 导航项基类去掉下划线**

```ts
const navItemClass = "relative flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12.5px] leading-6 transition-colors";
```

- [ ] **Step 2: 导航容器改为 pill**

```tsx
<nav ref={navRef} className="hidden h-10 min-w-0 items-center gap-1 rounded-full border border-border/60 bg-card/45 p-1 backdrop-blur md:flex" aria-label="主站导航">
```

- [ ] **Step 3: 更新板块触发器选中态**

把 `sectionActive || isOpen` 的三元分支替换为：

```tsx
sectionActive || isOpen
    ? "bg-acid/[0.10] font-medium text-acid-ink! shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--acid)_28%,transparent)]"
    : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
```

- [ ] **Step 4: 更新普通导航链接选中态**

```tsx
active
    ? "bg-acid/[0.10] font-medium text-acid-ink! shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--acid)_28%,transparent)]"
    : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
```

- [ ] **Step 5: 调整下拉面板**

```tsx
className="nav-panel-enter absolute left-0 top-[calc(100%+6px)] z-40 w-[280px] rounded-2xl border border-border/70 bg-popover/95 p-1.5 shadow-[0_28px_60px_-30px_rgba(0,0,0,0.85)] backdrop-blur-2xl"
```

子项：

```tsx
active
    ? "bg-acid/[0.10]! font-medium text-acid-ink!"
    : "text-foreground/80 hover:bg-acid/[0.06]! hover:text-foreground",
```

图标容器非选中态：

```tsx
"border-border/60 bg-muted/40 text-muted-foreground"
```

- [ ] **Step 6: 页头去掉信号点**

```tsx
{eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
```

- [ ] **Step 7: 验证**

浏览器 768 / 1024 / 1280 三档：

- 导航在 pill 内不溢出，下拉从触发器下方 6px 展开。
- 选中项为香槟软底 + 1px 内描边，非选中项为中性灰。
- 页头 eyebrow 为香槟色、无圆点、无 `//` 前缀。

---

### Task 6: antd 控件覆盖

**Files:**
- Modify: `web/src/app/globals.css`（antd 覆盖区）

**Interfaces:**
- Consumes: Task 1 的 `--brand*`、`--glass-highlight`、`--popover`。
- Produces: 主按钮、输入聚焦、弹窗/抽屉顶部线、分段控件、表格选中态的新视觉。

- [ ] **Step 1: 主按钮配方**

在 `.ant-btn { font-weight: 500; }` 之后追加：

```css
.ant-btn-primary:not(:disabled) {
    border: 0;
    background: var(--primary);
    color: var(--primary-foreground);
    box-shadow: 0 6px 20px -12px rgb(28 25 23 / 45%);
}

.ant-btn-primary:not(:disabled):hover {
    background: color-mix(in oklch, var(--primary) 88%, var(--foreground));
    color: var(--primary-foreground);
}

.dark .ant-btn-primary:not(:disabled) {
    background: linear-gradient(135deg, var(--brand-strong), var(--brand));
    color: var(--brand-contrast);
    box-shadow: 0 6px 20px -14px rgb(230 207 152 / 40%);
}

.dark .ant-btn-primary:not(:disabled):hover {
    background: linear-gradient(135deg, var(--brand-strong), color-mix(in oklch, var(--brand) 86%, white));
    color: var(--brand-contrast);
}
```

- [ ] **Step 2: 弹窗与抽屉顶部线改用新 token**

把 `.ant-modal .ant-modal-header::after` 与 `.ant-drawer .ant-drawer-header::after` 的 `background: var(--acid)` 改为：

```css
background: var(--brand);
```

- [ ] **Step 3: 浮层玻璃底**

在现有模态/抽屉/下拉规则中补充玻璃底，覆盖 `var(--popover)` 的实心底：

```css
body .ant-modal .ant-modal-container,
body .ant-drawer .ant-drawer-section,
.ant-popover .ant-popover-inner,
.ant-select-dropdown {
    background: linear-gradient(160deg, rgb(255 255 255 / 92%), rgb(251 250 247 / 82%));
    backdrop-filter: blur(18px) saturate(1.2);
    -webkit-backdrop-filter: blur(18px) saturate(1.2);
}

.dark body .ant-modal .ant-modal-container,
.dark body .ant-drawer .ant-drawer-section,
.dark .ant-popover .ant-popover-inner,
.dark .ant-select-dropdown {
    background: linear-gradient(160deg, rgb(52 53 52 / 55%), rgb(14 15 15 / 86%));
}
```

- [ ] **Step 4: 分段控件与分页**

把 `.ant-segmented` 选中态、分页选中态的 `var(--acid)` / `var(--acid-soft)` 改为 `var(--brand)` / `var(--brand-soft)`，选中文字保持 `var(--foreground)`。

- [ ] **Step 5: 表格与下拉选中态**

确认以下规则使用新 token（别名已生效，可保留或改为 `--brand`）：

```css
.ant-table-wrapper .ant-table-thead > tr > th {
    background: var(--muted);
    color: var(--muted-foreground);
    font-weight: 500;
}

.ant-select-dropdown .ant-select-item-option-selected:not(.ant-select-item-option-disabled) {
    background: var(--brand-soft);
    color: var(--foreground);
}
```

- [ ] **Step 6: 验证**

打开 `/prompts`、`/admin/settings`、任意带弹窗的页面：

- 浅色主按钮石墨底白字；深色主按钮香槟渐变深字。
- 输入聚焦为香槟光晕；弹窗/抽屉顶部为 32–40px 香槟短线。
- 表格选中行与下拉选中项为香槟软底，文字对比清晰。

---

### Task 7: 辅助样式与残留清理

**Files:**
- Modify: `styles/admin.css`（分页选中文字色）
- Modify: `styles/film.css`（移除 film-beam 扫光）
- Modify: `components/film/film-ambient.tsx`（移除 film-beam 元素）
- Modify: `app/(admin)/admin/layout.tsx`、`app/(user)/login/page.tsx`、`app/(user)/canvas/components/canvas-assistant-composer.tsx`、`components/layout/announcement-banner.tsx`（`#0b0b09` 替换）

**Interfaces:**
- Consumes: `--brand-contrast`、`--background-2`。
- Produces: 无硬编码品牌色残留；影视环境层无扫光。

- [ ] **Step 1: 替换 `#0b0b09`**

把以下位置的 `#0b0b09` 改为 `var(--brand-contrast)`：

- `app/(admin)/admin/layout.tsx:65` 的 logo mask 底色
- `app/(user)/login/page.tsx:89` 的勾选块
- `app/(user)/login/page.tsx:103` 的 logo mask 底色
- `app/(user)/canvas/components/canvas-assistant-composer.tsx:211` 的发送按钮文字色
- `styles/admin.css:384` 的分页选中文字色

`components/layout/announcement-banner.tsx:50` 的背景改为 `bg-[var(--brand-contrast)]`，在两个主题下都保持深色条与浅色文字。

- [ ] **Step 2: 移除 film-beam 扫光**

从 `components/film/film-ambient.tsx` 删除：

```tsx
<div className="film-beam absolute inset-0" />
```

从 `styles/film.css` 删除：

- `@keyframes film-beam-sweep`
- `.film-beam::after`
- 移动端对 `.film-beam` 的引用

保留 `.film-float`、`.film-shimmer`、`.film-stage-enter` 与 `.film-card-hover`，它们只改颜色或入场，不构成扫光。

- [ ] **Step 3: 验证**

Run:

```bash
grep -rn "#0b0b09\|film-beam\|hazard-tape\|brackets" web/src
```

Expected: 无输出。

浏览器检查 `/script`、`/film`、`/admin`、`/login`：无扫光、无胶带、logo 与勾选块在香槟底上为深色。

---

### Task 8: 文档与验收

**Files:**
- Modify: `docs/progress/pending-test.md`
- Modify: `docs/progress/todo.md`（仅当存在相关条目）
- Modify: `CHANGELOG.md`（`Unreleased`）

**Interfaces:**
- Consumes: Task 1–7 的实际变更。
- Produces: 可测试变更记录与版本级摘要。

- [ ] **Step 1: 记录 pending-test**

在 `docs/progress/pending-test.md` 顶部新增一节：

```md
## 石墨 + 香槟金视觉重构（P0 基底）

- 全站切换石墨 + 香槟金色板，浅色为纸面 + 香槟墨，深色为石墨 + 香槟。
- 顶部导航改为圆角 pill，选中项为香槟软底 + 1px 内描边。
- 卡片悬停改为 3px 上移；删除四角准星、危险胶带、旋转激光与扫描线。
- antd 主按钮：浅色石墨底白字，深色香槟渐变深字；弹窗/抽屉顶部为香槟短线。
- 画布主题同步：选中描边改为香槟，节点、工具条、网格换为新色板。
- 待验收：浅色/深色逐页检查、375/768/1280 三档、画布选中与框选辨识度、后台表格与下拉。
```

- [ ] **Step 2: 检查 todo**

打开 `docs/progress/todo.md`，若存在「视觉重构 / 石墨 / 香槟 / 朋克换肤」相关条目，更新为已进入 P0；若不存在，不新增条目。

- [ ] **Step 3: 更新 CHANGELOG Unreleased**

在 `Unreleased` 下追加一条版本级归纳：

```md
- 视觉重构（P0）：全站切换石墨 + 香槟金基底，移除朋克装饰，画布主题同步。
```

- [ ] **Step 4: 最终验收**

按以下顺序人工检查，不执行构建：

1. `/`：浅色/深色背景、工具卡悬停、提示词画廊。
2. `/login`：双栏、表单、错误态。
3. `/canvas` 与任意画布：浅色/深色画布、节点选中、框选、工具条、菜单。
4. `/image`、`/video`：侧栏面板、结果卡、生成按钮。
5. `/prompts`、`/assets`、`/asset-library`：卡片、筛选、空状态。
6. `/film`、`/comic`、`/script`：列表卡与环境层。
7. `/admin`：概览、表格、设置页、弹窗。
8. 375 / 768 / 1280 三档无横向溢出。
9. `prefers-reduced-motion` 下无持续动画。

- [ ] **Step 5: 等待提交授权**

不执行 `git add` / `git commit`。把验收结果交给用户，按项目规则单独确认提交范围与信息。

---

## 后续批次

P0 验收通过后，再分别编写并执行：

- P1：登录页石墨舞台 + 首页 hero 神经场 + `NeuralField`、`CountUp` 原语。
- P2：项目列表与素材库画廊化（WorkCard、KPI 带）。
- P3：生图/视频工作台动效与画布连线脉冲。
- P4：影视库/漫画库/剧本详情/营销/账户/后台数据可视化，并清理 `acid`/`hot`/`punk-*` 旧命名。

每个批次单独成计划，避免一份计划跨越多个可独立验收的子系统。
