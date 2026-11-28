# 石墨 + 香槟金 P4-A 数据可视化与入口实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 增加环形进度与状态点原语，落到营销完整度与账户活动时间线，并给影视/漫画库卡片补香槟光晕、修掉视频进度条旧青色。

**Architecture:** 先做 `RingProgress`/`StatusDot`，再改营销与账户，最后处理库卡光晕和残留色。P4-B（剧本关系图/泳道、canvas status ink、Tag/色相）另出计划。

**Spec:** `docs/superpowers/specs/2026-11-28-graphite-champagne-redesign-design.md`

## Global Constraints

- 颜色只用 token；不新增依赖。
- 不改营销/账户/影视/漫画业务逻辑，只改展示与统计。
- 不执行构建/测试；P4-A 未提交，提交需授权。

---

### Task 1: RingProgress / StatusDot 与营销完整度

**Files:**
- Create: `web/src/components/ui/ring-progress.tsx`
- Create: `web/src/components/ui/status-dot.tsx`
- Modify: `web/src/app/(user)/marketing/page.tsx`

- [ ] **Step 1: RingProgress**

```tsx
"use client";

import { CountUp } from "@/components/ui/count-up";
import { cn } from "@/lib/utils";

export function RingProgress({ value, label, size = 112, className }: { value: number; label?: string; size?: number; className?: string }) {
    const clamped = Math.max(0, Math.min(100, value));
    const radius = (size - 14) / 2;
    const circumference = 2 * Math.PI * radius;
    return (
        <div className={cn("relative grid place-items-center", className)} style={{ width: size, height: size }} role="img" aria-label={`${label ? `${label} ` : ""}${Math.round(clamped)}%`}>
            <svg width={size} height={size} className="-rotate-90">
                <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--border)" strokeWidth={9} />
                <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--brand)" strokeWidth={9} strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={circumference * (1 - clamped / 100)} style={{ filter: "drop-shadow(0 0 6px color-mix(in oklch, var(--brand) 40%, transparent))", transition: "stroke-dashoffset 900ms cubic-bezier(.2,.8,.2,1)" }} />
            </svg>
            <div className="absolute inset-0 grid place-content-center text-center">
                <span className="text-2xl font-semibold tabular-nums"><CountUp value={clamped} suffix="%" /></span>
                {label ? <span className="mt-0.5 text-[10px] text-muted-foreground">{label}</span> : null}
            </div>
        </div>
    );
}
```

- [ ] **Step 2: StatusDot**

```tsx
import { cn } from "@/lib/utils";

const TONES = {
    brand: "bg-brand shadow-[0_0_8px_var(--brand)]",
    green: "bg-green shadow-[0_0_8px_var(--green)]",
    red: "bg-red shadow-[0_0_8px_var(--red)]",
    cyan: "bg-cyan shadow-[0_0_8px_var(--cyan)]",
    rose: "bg-rose shadow-[0_0_8px_var(--rose)]",
    muted: "bg-muted-foreground/50",
} as const;

export type StatusTone = keyof typeof TONES;

export function StatusDot({ tone = "muted", pulse = false, className }: { tone?: StatusTone; pulse?: boolean; className?: string }) {
    return <span aria-hidden className={cn("inline-block size-1.5 shrink-0 rounded-full", TONES[tone], pulse && "animate-pulse", className)} />;
}
```

- [ ] **Step 3: 营销完整度环图 + 状态点**

在 `marketing/page.tsx`：
- 计算：
```tsx
const readinessDone = readiness.filter((item) => !item.suggestions.length).length;
const readinessPercent = readiness.length ? Math.round((readinessDone / readiness.length) * 100) : 100;
```
- 把「可用于复刻的资料」里的 Tag 列表替换为：
```tsx
<div className="flex flex-col gap-4 sm:flex-row sm:items-center">
    <RingProgress value={readinessPercent} label="资料完整度" className="mx-auto shrink-0 sm:mx-0" />
    <div className="flex flex-1 flex-wrap gap-2">
        {readiness.map((item) => (
            <span key={`${item.scope}:${item.id}`} className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-card/40 px-2.5 py-1 text-[11px] text-muted-foreground">
                <StatusDot tone={item.suggestions.length ? "brand" : "green"} />
                {item.name || "未命名"} · {item.suggestions.length ? "建议补充" : "资料完整"}
            </span>
        ))}
    </div>
</div>
```
- 引入 RingProgress/StatusDot；保留 Alert 与现有逻辑。

- [ ] **Step 4: 验证**

- 营销「资料完整」数量/百分比与 readiness 一致；无资料时显示 100%。
- 环图与状态点在深浅色可读。

---

### Task 2: 账户活动时间线 + 库卡光晕 + 视频进度条

**Files:**
- Modify: `web/src/app/(user)/account/page.tsx`
- Modify: `web/src/app/(user)/film/library/page.tsx`
- Modify: `web/src/app/(user)/comic/library/page.tsx`
- Modify: `web/src/app/(user)/canvas/components/canvas-node.tsx`

- [ ] **Step 1: 账户最近算力活动**

在账户「概览」的三张统计卡之后加：
```tsx
<div className={cn(CARD, "mt-5 p-6")}>
    <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">最近算力活动</h2>
        <span className="text-xs text-muted-foreground">最近 {Math.min(logs.length, 5)} 条</span>
    </div>
    <div className="mt-4 space-y-3">
        {logs.slice(0, 5).map((log) => (
            <div key={log.id} className="flex items-center gap-3 border-b border-border/50 pb-3 last:border-0 last:pb-0">
                <StatusDot tone={log.type === "recharge" ? "green" : log.type === "ai_refund" ? "cyan" : log.type === "ai_consume" ? "rose" : "brand"} />
                <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{CREDIT_TYPE_LABELS[log.type] || log.type}</p>
                    <p className="text-[11px] text-muted-foreground">{new Date(log.createdAt).toLocaleString("zh-CN", { hour12: false })}</p>
                </div>
                <div className="text-right">
                    <p className={cn("text-sm tabular-nums", log.amount >= 0 ? "text-green-ink" : "text-rose-ink")}>{log.amount >= 0 ? "+" : ""}{Number(log.amount).toLocaleString("zh-CN", { maximumFractionDigits: 2 })}</p>
                    <p className="text-[10px] text-muted-foreground">余额 {Number(log.balance).toLocaleString("zh-CN", { maximumFractionDigits: 2 })}</p>
                </div>
            </div>
        ))}
        {!logs.length ? <p className="text-xs text-muted-foreground">暂无算力活动</p> : null}
    </div>
</div>
```
- 引入 StatusDot。

- [ ] **Step 2: 影视库卡片香槟光晕**

在 `film/library/page.tsx` 的卡片缩略图容器内加：
```tsx
<span aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,var(--brand-soft),transparent_70%)] opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
```
选中态 `border-acid/60` 保持（别名 brand）。

- [ ] **Step 3: 漫画库图片光晕**

在 `comic/library/page.tsx` 的 `LibraryImage` span 增加：
`shadow-[0_0_24px_-10px_var(--brand)]` 与 `relative`，并在内部图片上方加一个微弱径向渐变：
```tsx
<span aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,var(--brand-soft),transparent_70%)]" />
```

- [ ] **Step 4: 视频进度条旧青色**

`canvas-node.tsx` 中视频进度条（grep `#67e8f9`）改为 `theme.node.activeStroke`（同一组件已有 theme）。

- [ ] **Step 5: 验证**

- 账户概览出现最近 5 条算力活动，正负与类型点正确。
- 影视/漫画库卡片有香槟光晕；视频节点进度条为香槟。
- 原有库编辑/删除/使用统计、账户充值/开票不变。

---

### Task 3: 文档与验收

**Files:**
- Modify: `docs/progress/pending-test.md`
- Modify: `docs/progress/todo.md`
- Modify: `CHANGELOG.md`

- [ ] **Step 1: pending-test P4-A**

```md
## 石墨 + 香槟金视觉重构（P4-A 数据可视化）

- 营销资料新增完整度环图与状态点；账户概览新增最近算力活动时间线。
- 影视/漫画库卡片补香槟光晕；画布视频节点进度条改香槟。
- 未实测：环图百分比与 readiness 一致性、深浅色对比、账户活动正负与类型点、库卡光晕、视频进度条。
```

- [ ] **Step 2: todo 收敛**

P4 小节保留 P4-B 项（剧本关系图/泳道、canvas status ink、antd Tag、text/剧本色相），删除已完成的环图/时间线/光晕/视频条。

- [ ] **Step 3: CHANGELOG**

```md
+ [优化] 视觉重构（P4-A）：营销完整度环图、账户算力时间线、库卡光晕与视频进度条。
```
