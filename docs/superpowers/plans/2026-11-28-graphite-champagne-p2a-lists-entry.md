# 石墨 + 香槟金 P2-A 列表与入口补全实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 抽取 `StatBand`，补齐 P1 首页入口（提示词画廊编号/遮罩、最近画布 chip、工具卡连线、离屏暂停），并给画布/影视/漫画/剧本列表加 KPI 带与卡片编号。

**Architecture:** 先做共享 `StatBand` 与 NeuralField/CountUp 小改，再改首页，最后改列表页与 `CanvasProjectCard`。P2-B（提示词/素材/素材库画廊）另出计划。

**Spec:** `docs/superpowers/specs/2026-11-28-graphite-champagne-redesign-design.md`

## Global Constraints

- 颜色只用 token；不新增依赖。
- 列表 KPI 数据来自现有 store/summary，不新增接口。
- 不执行构建/类型检查/测试；P2 未提交，提交需用户授权。
- 不改画布创建、影视/漫画/剧本业务逻辑，只改列表展示。

---

### Task 1: `StatBand` + NeuralField 离屏暂停 + CountUp 连续

**Files:**
- Create: `web/src/components/ui/stat-band.tsx`
- Modify: `web/src/components/ui/neural-field.tsx`
- Modify: `web/src/components/ui/count-up.tsx`

**Interfaces:**
- Produces: `StatBand({ items, className? })`，`items: { label: string; value: number; pending?: boolean; accent?: boolean }[]`。

- [ ] **Step 1: 创建 `StatBand`**

```tsx
"use client";

import { CountUp } from "@/components/ui/count-up";
import { cn } from "@/lib/utils";

export type StatBandItem = { label: string; value: number; pending?: boolean; accent?: boolean };

export function StatBand({ items, className }: { items: StatBandItem[]; className?: string }) {
    return (
        <section className={cn("grid grid-cols-2 border-y border-border/60 sm:grid-cols-4", className)} aria-label="统计概览">
            {items.map((item, index) => (
                <div
                    key={item.label}
                    className={cn(
                        "px-4 py-5 text-center",
                        index > 0 && "border-l border-border/60",
                        index === 2 && "max-sm:border-l-0 max-sm:border-t",
                        index === 3 && "max-sm:border-t",
                    )}
                >
                    <p className={cn("text-[32px] font-semibold tabular-nums", item.accent ? "text-acid-ink" : "text-foreground")}>
                        {item.pending ? "—" : <CountUp value={item.value} />}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">{item.label}</p>
                </div>
            ))}
        </section>
    );
}
```

- [ ] **Step 2: NeuralField 增加 IntersectionObserver 暂停**

在 `neural-field.tsx` 中：
- 增加 `let onScreen = true;`。
- `start()` 条件追加 `|| !onScreen`。
- 在 `start()` 前注册：
```ts
const screenObserver = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    if (!onScreen) stop();
    else start();
}, { threshold: 0 });
screenObserver.observe(canvas);
```
- cleanup 中 `screenObserver.disconnect();`。
目的：首页滚出视口后停止 rAF；登录舞台仍在视口时正常。

- [ ] **Step 3: CountUp 中途换值从当前显示继续**

在 `count-up.tsx`：
- 增加 `const displayRef = useRef(0);`。
- 所有 `setDisplay(...)` 前同步 `displayRef.current = ...`。
- rAF 内用 `const next = from + (target - from) * eased; displayRef.current = next; setDisplay(next);`。
- cleanup 改为 `cancelAnimationFrame(raf); previous.current = displayRef.current;`，使 value 中途变化时新动画从当前值继续，而不是回跳。
- reduced-motion/相同值分支：`displayRef.current = target; previous.current = target; setDisplay(target);`。

- [ ] **Step 4: 验证**

Run:

```bash
grep -n "export function StatBand" web/src/components/ui/stat-band.tsx
grep -n "IntersectionObserver\|displayRef" web/src/components/ui/neural-field.tsx web/src/components/ui/count-up.tsx
```

---

### Task 2: 首页入口补全

**Files:**
- Modify: `web/src/app/(user)/page.tsx`

- [ ] **Step 1: KPI 改用 StatBand**

删除现有内联 KPI 的 `<section>`，改为：

```tsx
<StatBand
    className="mx-auto mt-10 w-full max-w-[860px]"
    items={[
        { label: "画布", value: projects.length, pending: !hydrated },
        { label: "工具入口", value: navigationTools.length },
        { label: "提示词库", value: promptTotal, pending: promptShowcaseStatus !== "success", accent: true },
        { label: "素材", value: assetCount },
    ]}
/>
```

- [ ] **Step 2: 提示词画廊编号与石墨遮罩**

在首页提示词卡 `<button>` 内加编号：

```tsx
<span className="absolute left-3 top-3 z-10 inline-flex h-5 items-center rounded-[4px] border border-white/15 bg-[var(--brand-contrast)]/75 px-1.5 font-mono text-[10px] tracking-[0.1em] text-brand backdrop-blur">
    #{String(index + 1).padStart(2, "0")}
</span>
```

把遮罩 `bg-gradient-to-t from-black/90 via-black/45 to-transparent` 改为：

```tsx
bg-gradient-to-t from-[var(--brand-contrast)]/90 via-[var(--brand-contrast)]/45 to-transparent
```

把 hover 发丝线 `bg-acid/40` 改为 `bg-brand/50`。

- [ ] **Step 3: 最近画布改 chip**

把最近画布链接的 className 改为：

```tsx
"group flex min-w-0 flex-1 items-center gap-2 rounded-full border border-border/60 bg-card/50 px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:border-brand/40 hover:bg-card"
```

- [ ] **Step 4: 工具卡补悬停连接线**

在工具卡 `Link` 内、编号 span 之后加入：

```tsx
<span aria-hidden className="absolute left-0 top-[40px] h-px w-5 bg-[var(--tool)] opacity-0 transition-opacity group-hover:opacity-90" />
```

- [ ] **Step 5: 验证**

- 首页 KPI 与原先数据一致；提示词卡左上出现编号，遮罩为石墨色。
- 最近画布为 pill；工具卡 hover 出现横向连接线。

---

### Task 3: 项目列表 WorkCard 与 KPI

**Files:**
- Modify: `web/src/app/(user)/canvas/components/canvas-project-card.tsx`
- Modify: `web/src/app/(user)/canvas/page.tsx`
- Modify: `web/src/app/(user)/film/page.tsx`
- Modify: `web/src/app/(user)/comic/page.tsx`
- Modify: `web/src/app/(user)/script/page.tsx`

- [ ] **Step 1: CanvasProjectCard 编号与选中态**

在封面 `<div className="relative h-[104px] ...">` 内加：

```tsx
<span className="absolute left-2 top-2 z-10 rounded-[4px] border border-white/15 bg-[var(--brand-contrast)]/75 px-1.5 font-mono text-[10px] leading-5 text-brand backdrop-blur">
    {String(index + 1).padStart(2, "0")}
</span>
```

选中态：

```tsx
${selected ? "border-brand/60 shadow-[0_0_0_1px_var(--brand-soft)]" : "border-border"}
```

- [ ] **Step 2: 画布页 KPI**

在 `canvas/page.tsx` 计算：

```tsx
const totals = useMemo(() => projects.reduce((acc, project) => {
    const nodes = project.loaded ? project.nodes.length : project.summary?.nodeCount ?? 0;
    const connections = project.loaded ? project.connections.length : project.summary?.connectionCount ?? 0;
    const recent = Date.parse(project.updatedAt) > Date.now() - 7 * 864e5 ? 1 : 0;
    return { nodes: acc.nodes + nodes, connections: acc.connections + connections, recent: acc.recent + recent };
}, { nodes: 0, connections: 0, recent: 0 }), [projects]);
```

在 `PageHeader` 之后加：

```tsx
<StatBand
    items={[
        { label: "画布", value: projects.length, pending: !hydrated },
        { label: "节点", value: totals.nodes },
        { label: "连线", value: totals.connections },
        { label: "近 7 天更新", value: totals.recent, accent: true },
    ]}
/>
```

- [ ] **Step 3: 影视页 KPI**

在 `film/page.tsx` 计算：

```tsx
const totals = useMemo(() => projects.reduce((acc, project) => {
    const film = project.summary?.film;
    return {
        scenes: acc.scenes + (film?.scenes ?? 0),
        shots: acc.shots + (film?.shots ?? 0),
        videos: acc.videos + (film?.videos ?? 0),
    };
}, { scenes: 0, shots: 0, videos: 0 }), [projects]);
```

在 `PageHeader` 之后加：

```tsx
<StatBand
    items={[
        { label: "项目", value: projects.length, pending: !hydrated },
        { label: "场", value: totals.scenes },
        { label: "镜", value: totals.shots },
        { label: "已出视频", value: totals.videos, accent: true },
    ]}
/>
```

- [ ] **Step 4: 漫画页 KPI**

在 `comic/page.tsx` 计算：

```tsx
const totals = useMemo(() => ordered.reduce((acc, project) => {
    const comic = project.summary?.comic;
    return {
        pages: acc.pages + (comic?.pages ?? 0),
        composed: acc.composed + (comic?.composed ?? 0),
        missing: acc.missing + (comic?.missing ?? 0),
    };
}, { pages: 0, composed: 0, missing: 0 }), [ordered]);
```

在 `PageHeader` 之后加：

```tsx
<StatBand
    items={[
        { label: "项目", value: ordered.length, pending: !hydrated },
        { label: "页", value: totals.pages },
        { label: "已合成", value: totals.composed },
        { label: "缺页", value: totals.missing, accent: totals.missing > 0 },
    ]}
/>
```

- [ ] **Step 5: 剧本页 KPI**

在 `script/page.tsx` 增加：

```tsx
const totalCharacters = useMemo(() => summaries.reduce((total, project) => total + (project.characterCount || 0), 0), [summaries]);
```

在 `PageHeader` 所在 div 之后、`!ready` 之前加：

```tsx
<StatBand
    items={[
        { label: "剧本", value: summaries.length },
        { label: "场", value: totalScenes },
        { label: "角色", value: totalCharacters },
        { label: "字数", value: totalWords, accent: true },
    ]}
/>
```

- [ ] **Step 6: 验证**

- 四个列表页出现 KPI 带，数字来自现有 summary/store。
- 项目卡封面左上出现编号，选中为香槟描边与内环。

---

### Task 4: 文档与验收

**Files:**
- Modify: `docs/progress/pending-test.md`
- Modify: `docs/progress/todo.md`
- Modify: `CHANGELOG.md`

- [ ] **Step 1: pending-test P2-A 小节**

```md
## 石墨 + 香槟金视觉重构（P2-A 列表与入口）

- 抽取 StatBand，画布/影视/漫画/剧本列表新增画布/节点/连线、场/镜/视频、页/合成/缺页、剧本/场/角色/字数 KPI 带。
- 首页提示词画廊加编号与石墨遮罩；最近画布改 pill；工具卡补悬停连接线；KPI 改用 StatBand。
- 项目卡封面加编号，选中态改香槟描边 + 内环。
- 神经场增加 IntersectionObserver，滚出视口暂停；CountUp 中途换值从当前值继续。
- 未实测：浅/深色、375/768/1280、KPI 数据在登录/游客态、滚动暂停、CountUp 连续性、项目卡选中态。
```

- [ ] **Step 2: todo 更新**

把已完成的「提示词画廊覆盖层、最近画布 chip、悬停连线、IntersectionObserver、CountUp 回跳」从 P2 小节移除，只保留「提示词/素材/素材库画廊（P2-B）」「神经场离屏 sprite」。

- [ ] **Step 3: CHANGELOG**

```md
+ [优化] 视觉重构（P2-A）：列表 KPI 带、项目卡编号/选中态、首页入口补全与神经场离屏暂停。
```
