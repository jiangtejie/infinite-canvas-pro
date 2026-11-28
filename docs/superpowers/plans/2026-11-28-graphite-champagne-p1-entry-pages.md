# 石墨 + 香槟金 P1 入口页实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 P0 基底上完成登录页石墨舞台与首页 hero 神经场、KPI 带和工具卡语义色。

**Architecture:** 先新增 `NeuralField`/`CountUp` 与 `--silver*`/`--faint`/`.stage-halo` 原语，再分别改造登录页和首页；粒子只在登录舞台与首页 hero 持续运行，移动端与 reduced-motion 静态化。

**Tech Stack:** Next.js App Router、React、TypeScript、Tailwind CSS v4、Canvas2D。

**Spec:** `docs/superpowers/specs/2026-11-28-graphite-champagne-redesign-design.md`

## Global Constraints

- 颜色来自 CSS token；Canvas 通过 `getComputedStyle` 读取 `--brand`、`--rose`、`--mint`、`--lavender`、`--cyan`、`--muted-foreground`。
- 粒子只在登录左栏与首页 hero 使用；移动端（≤768px）与 `prefers-reduced-motion` 不启动 rAF，只画一帧静态图。
- 页面隐藏时暂停；DPR 上限 2；每页最多一个 `NeuralField`。
- 不新增依赖；不引入 WebGL。
- 不修改登录/注册业务逻辑与首页创建画布流程。
- 不执行构建、类型检查或测试；由用户浏览器验收。
- P1 未提交；提交需用户单独授权。

---

### Task 1: P1 token、`NeuralField` 与 `CountUp`

**Files:**
- Modify: `web/src/app/globals.css`
- Create: `web/src/components/ui/neural-field.tsx`
- Create: `web/src/components/ui/count-up.tsx`

**Interfaces:**
- Produces: `--silver`、`--silver-ink`、`--faint`、`.stage-halo`、`NeuralField({ className?, density?, interactive? })`、`CountUp({ value, className?, suffix? })`。

- [ ] **Step 1: 增加 token 与呼吸光晕**

在 `:root` 语义色组中增加：

```css
    --silver: #57534e;
    --silver-ink: #44403c;
    --faint: #969086;
```

在 `.dark` 对应位置增加：

```css
    --silver: #d9dad6;
    --silver-ink: #ecece9;
    --faint: #75766f;
```

在 `@theme inline` 中增加：

```css
    --color-silver: var(--silver);
    --color-silver-ink: var(--silver-ink);
    --color-faint: var(--faint);
```

在 `.punk-signal` 附近增加：

```css
    @keyframes stage-breathe {
        50% { transform: scale(1.08); opacity: 0.72; }
    }

    .stage-halo {
        animation: stage-breathe 5.5s ease-in-out infinite;
    }
```

并在 `prefers-reduced-motion` 列表中增加 `.stage-halo { animation: none; }`。

- [ ] **Step 2: 创建 `NeuralField`**

创建 `web/src/components/ui/neural-field.tsx`：

```tsx
"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

const FALLBACK = ["#e6cf98", "#e3b3c4", "#ace0cf", "#c3bcf2", "#acd6e8"];

function seeded(seed: number) {
    let state = seed >>> 0;
    return () => ((state = (state * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export function NeuralField({ className, density = 28, interactive = false }: { className?: string; density?: number; interactive?: boolean }) {
    const ref = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
        const mobile = window.matchMedia("(max-width: 768px)");
        const style = getComputedStyle(canvas);
        const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
        const palette = [
            read("--brand", FALLBACK[0]),
            read("--rose", FALLBACK[1]),
            read("--mint", FALLBACK[2]),
            read("--lavender", FALLBACK[3]),
            read("--cyan", FALLBACK[4]),
        ];
        const linkColor = read("--muted-foreground", "#a5a6a1");

        let width = 0;
        let height = 0;
        let raf = 0;
        let running = false;
        let pointerX = 0;
        let pointerY = 0;
        let offsetX = 0;
        let offsetY = 0;
        let nodes: { x: number; y: number; r: number; color: string; seed: number }[] = [];
        let links: [number, number][] = [];

        const resize = () => {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            width = canvas.clientWidth;
            height = canvas.clientHeight;
            canvas.width = Math.max(1, Math.round(width * dpr));
            canvas.height = Math.max(1, Math.round(height * dpr));
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const random = seeded(19);
            nodes = Array.from({ length: density }, (_, index) => ({
                x: 0.08 + random() * 0.84,
                y: 0.1 + random() * 0.8,
                r: 1.2 + random() * 2.2,
                color: palette[index % palette.length],
                seed: random() * Math.PI * 2,
            }));
            links = [];
            for (let i = 0; i < nodes.length; i++) {
                for (let j = i + 1; j < nodes.length; j++) {
                    if (Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y) < 0.34 && links.length < density * 2) links.push([i, j]);
                }
            }
            draw(0);
        };

        const draw = (time: number) => {
            if (!width || !height) return;
            ctx.clearRect(0, 0, width, height);
            const t = time / 1000;
            const position = (node: { x: number; y: number }) => [node.x * width + offsetX, node.y * height + offsetY] as const;

            ctx.lineWidth = 1;
            for (const [a, b] of links) {
                const [x1, y1] = position(nodes[a]);
                const [x2, y2] = position(nodes[b]);
                const distance = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].y - nodes[b].y);
                ctx.strokeStyle = linkColor;
                ctx.globalAlpha = 0.08 + Math.max(0, 1 - distance / 0.34) * 0.12;
                ctx.beginPath();
                ctx.moveTo(x1, y1);
                ctx.lineTo(x2, y2);
                ctx.stroke();
            }

            ctx.globalCompositeOperation = "lighter";
            for (const node of nodes) {
                const [x, y] = position(node);
                const sway = reduced.matches || mobile.matches ? 0 : Math.sin(t * 0.4 + node.seed) * 2;
                const glow = ctx.createRadialGradient(x + sway, y, 0, x + sway, y, node.r * 4.5);
                glow.addColorStop(0, node.color);
                glow.addColorStop(1, "transparent");
                ctx.globalAlpha = 0.4;
                ctx.fillStyle = glow;
                ctx.beginPath();
                ctx.arc(x + sway, y, node.r * 4.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = 0.8;
                ctx.fillStyle = node.color;
                ctx.beginPath();
                ctx.arc(x + sway, y, node.r, 0, Math.PI * 2);
                ctx.fill();
            }

            if (!reduced.matches && !mobile.matches) {
                for (let index = 0; index < links.length; index += 3) {
                    const [a, b] = links[index];
                    const [x1, y1] = position(nodes[a]);
                    const [x2, y2] = position(nodes[b]);
                    const u = (t * 0.12 + index * 0.07) % 1;
                    const x = x1 + (x2 - x1) * u;
                    const y = y1 + (y2 - y1) * u;
                    const pulse = ctx.createRadialGradient(x, y, 0, x, y, 7);
                    pulse.addColorStop(0, palette[0]);
                    pulse.addColorStop(1, "transparent");
                    ctx.globalAlpha = 0.75;
                    ctx.fillStyle = pulse;
                    ctx.beginPath();
                    ctx.arc(x, y, 7, 0, Math.PI * 2);
                    ctx.fill();
                }
            }

            ctx.globalCompositeOperation = "source-over";
            ctx.globalAlpha = 1;
        };

        const frame = (time: number) => {
            if (!running) return;
            offsetX += ((interactive ? pointerX : 0) - offsetX) * 0.04;
            offsetY += ((interactive ? pointerY : 0) - offsetY) * 0.04;
            draw(time);
            raf = requestAnimationFrame(frame);
        };

        const start = () => {
            if (running || reduced.matches || mobile.matches || document.hidden) return;
            running = true;
            raf = requestAnimationFrame(frame);
        };

        const stop = () => {
            running = false;
            cancelAnimationFrame(raf);
        };

        const onPointer = (event: PointerEvent) => {
            if (!interactive) return;
            const rect = canvas.getBoundingClientRect();
            const inside = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
            pointerX = inside ? ((event.clientX - rect.left) / rect.width - 0.5) * 18 : 0;
            pointerY = inside ? ((event.clientY - rect.top) / rect.height - 0.5) * 12 : 0;
        };

        const onVisibility = () => {
            if (document.hidden) stop();
            else start();
        };

        const onMedia = () => {
            stop();
            draw(0);
            if (!reduced.matches && !mobile.matches) start();
        };

        resize();
        const observer = new ResizeObserver(() => {
            resize();
            if (running) draw(performance.now());
        });
        observer.observe(canvas);
        window.addEventListener("pointermove", onPointer, { passive: true });
        document.addEventListener("visibilitychange", onVisibility);
        reduced.addEventListener("change", onMedia);
        mobile.addEventListener("change", onMedia);
        start();

        return () => {
            stop();
            observer.disconnect();
            window.removeEventListener("pointermove", onPointer);
            document.removeEventListener("visibilitychange", onVisibility);
            reduced.removeEventListener("change", onMedia);
            mobile.removeEventListener("change", onMedia);
        };
    }, [density, interactive]);

    return <canvas ref={ref} className={cn("pointer-events-none", className)} aria-hidden="true" />;
}
```

- [ ] **Step 3: 创建 `CountUp`**

创建 `web/src/components/ui/count-up.tsx`：

```tsx
"use client";

import { useEffect, useRef, useState } from "react";

export function CountUp({ value, className, suffix = "" }: { value: number; className?: string; suffix?: string }) {
    const [display, setDisplay] = useState(0);
    const previous = useRef(0);

    useEffect(() => {
        const target = Number.isFinite(value) ? value : 0;
        const from = previous.current;
        previous.current = target;
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || from === target) {
            setDisplay(target);
            return;
        }
        let raf = 0;
        const start = performance.now();
        const run = (now: number) => {
            const progress = Math.min(1, (now - start) / 900);
            const eased = 1 - Math.pow(1 - progress, 3);
            setDisplay(from + (target - from) * eased);
            if (progress < 1) raf = requestAnimationFrame(run);
        };
        raf = requestAnimationFrame(run);
        return () => cancelAnimationFrame(raf);
    }, [value]);

    return (
        <span className={className}>
            {Math.round(display).toLocaleString("zh-CN")}
            {suffix}
        </span>
    );
}
```

- [ ] **Step 4: 验证**

Run:

```bash
grep -n -- "--silver\|--faint\|stage-breathe\|stage-halo" web/src/app/globals.css
grep -n "export function NeuralField\|export function CountUp" web/src/components/ui/neural-field.tsx web/src/components/ui/count-up.tsx
```

Expected: 四类 token/规则存在，两个组件导出存在。

---

### Task 2: 登录页石墨舞台

**Files:**
- Modify: `web/src/app/(user)/login/page.tsx`

**Interfaces:**
- Consumes: `NeuralField`、`.stage-halo`、`--silver`。

- [ ] **Step 1: 替换 imports**

删除 `PunkAura` 导入，新增：

```tsx
import { NeuralField } from "@/components/ui/neural-field";
```

- [ ] **Step 2: 左栏改为强制深色舞台**

把 `<aside>` 改为：

```tsx
<aside className="dark relative isolate hidden flex-col justify-between overflow-hidden border-r border-border/70 bg-background p-10 lg:flex">
    <NeuralField className="absolute inset-0 h-full w-full opacity-70" density={34} interactive />
    <div aria-hidden className="stage-halo pointer-events-none absolute -left-16 top-1/4 size-[360px] rounded-full bg-[radial-gradient(circle,var(--brand-soft),transparent_70%)] blur-2xl" />
    <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_35%,transparent_15%,var(--background)_92%)]" />
    <div className="relative">...</div>
    <ul className="relative mt-10 ...">...</ul>
    <p className="relative mt-10 ...">...</p>
</aside>
```

删除原来的 `PunkAura`、两个 `neon-bloom` 和点阵 `div`。

- [ ] **Step 3: 标题改香槟渐变**

把左栏 `h2` 改为：

```tsx
<h2 className="mt-7 bg-gradient-to-br from-foreground via-silver to-brand bg-clip-text text-[2.6rem] font-semibold leading-[1.06] tracking-[-0.045em] text-transparent">
    登录，
    <br />
    让灵感继续。
</h2>
```

- [ ] **Step 4: 验证**

- 左栏在浅色主题下仍为石墨底，标题渐变、勾选块和列表可读。
- 右栏表单主题不变；登录/注册逻辑未改。
- 移动端仍只显示表单。

---

### Task 3: 首页神经场、KPI 与工具卡语义色

**Files:**
- Modify: `web/src/app/(user)/page.tsx`

**Interfaces:**
- Consumes: `NeuralField`、`CountUp`、`--silver*`、语义 token。
- Produces: 首页 KPI 与工具卡 tone。

- [ ] **Step 1: 增加 imports 与 KPI 数据**

新增：

```tsx
import { CountUp } from "@/components/ui/count-up";
import { NeuralField } from "@/components/ui/neural-field";
import type { NavigationToolSlug } from "@/constant/navigation-tools";
import { useAssetStore } from "@/stores/use-asset-store";
```

在组件内增加：

```tsx
const assetCount = useAssetStore((state) => state.assets.length);
const [promptTotal, setPromptTotal] = useState(0);
```

在 `loadPromptShowcase` 的成功分支增加：

```tsx
setPromptTotal(data.total);
```

- [ ] **Step 2: hero 加神经场与 composer 光晕**

把 hero section 改为 `relative isolate`，并在 section 内、内容之前加入：

```tsx
<div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[560px] overflow-hidden [mask-image:radial-gradient(ellipse_70%_60%_at_50%_20%,#000_20%,transparent_80%)]">
    <NeuralField className="absolute inset-0 h-full w-full opacity-60" density={30} interactive />
</div>
```

在 composer 的外层 `div className="relative mt-9 w-full max-w-[860px]"` 内、composer 之前加入：

```tsx
<div aria-hidden className="stage-halo pointer-events-none absolute -inset-8 -z-10 rounded-[40px] bg-[radial-gradient(ellipse_at_center,var(--brand-soft),transparent_70%)] blur-2xl" />
```

- [ ] **Step 3: 增加 KPI 带**

在 hero section 之后、工作台 section 之前加入：

```tsx
<section className="relative mt-10 w-full max-w-[860px]" aria-label="创作概览">
    <div className="grid grid-cols-2 border-y border-border/60 sm:grid-cols-4">
        {[
            { label: "画布", value: hydrated ? projects.length : 0 },
            { label: "创作入口", value: navigationTools.length },
            { label: "提示词", value: promptTotal },
            { label: "素材", value: assetCount },
        ].map((item, index) => (
            <div key={item.label} className={cn("px-4 py-5 text-center", index > 0 && "border-l border-border/60", index === 2 && "max-sm:border-l-0 max-sm:border-t max-sm:border-border/60", index === 3 && "max-sm:border-t max-sm:border-border/60")}>
                <p className="text-2xl font-semibold tabular-nums text-foreground"><CountUp value={item.value} /></p>
                <p className="mt-1 text-xs text-muted-foreground">{item.label}</p>
            </div>
        ))}
    </div>
</section>
```

- [ ] **Step 4: 工具卡语义色与悬停连线**

在 `HOME_TOOL_COPY` 后增加：

```tsx
const HOME_TOOL_TONES: Record<NavigationToolSlug, { line: string; ink: string }> = {
    canvas: { line: "var(--silver)", ink: "var(--silver-ink)" },
    image: { line: "var(--lavender)", ink: "var(--lavender-ink)" },
    video: { line: "var(--cyan)", ink: "var(--cyan-ink)" },
    comic: { line: "var(--rose)", ink: "var(--rose-ink)" },
    workflows: { line: "var(--brand)", ink: "var(--brand-ink)" },
    film: { line: "var(--cyan)", ink: "var(--cyan-ink)" },
    script: { line: "var(--mint)", ink: "var(--mint-ink)" },
    assets: { line: "var(--rose)", ink: "var(--rose-ink)" },
    marketing: { line: "var(--brand)", ink: "var(--brand-ink)" },
    prompts: { line: "var(--mint)", ink: "var(--mint-ink)" },
};
```

把工具卡 `Link` 改为：

```tsx
<Link
    key={slug}
    href={`/${slug}`}
    className="group relative flex min-h-[112px] items-start gap-4 overflow-hidden rounded-xl border border-border bg-card/60 p-5 transition-[transform,border-color,background-color] duration-300 before:absolute before:left-0 before:top-5 before:bottom-5 before:w-px before:bg-[var(--tool)] before:opacity-30 before:transition-opacity hover:-translate-y-0.5 hover:border-[color-mix(in_oklch,var(--tool)_45%,var(--border))] hover:before:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    style={{ "--enter-index": index + 4, "--tool": HOME_TOOL_TONES[slug].line, "--tool-ink": HOME_TOOL_TONES[slug].ink } as CSSProperties}
>
```

图标容器改为：

```tsx
<span
    className="relative grid size-10 shrink-0 place-items-center rounded-[6px] border transition-colors"
    style={{
        borderColor: "color-mix(in oklch, var(--tool) 40%, var(--border))",
        backgroundColor: "color-mix(in oklch, var(--tool) 10%, transparent)",
        color: "var(--tool-ink)",
    }}
>
    <Icon className="size-[18px]" />
    <span aria-hidden className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-[var(--tool)] shadow-[0_0_10px_var(--tool)]" />
</span>
```

箭头改为：

```tsx
<ArrowUpRight className="size-3.5 -translate-y-px text-muted-foreground/0 transition group-hover:text-[var(--tool-ink)]" aria-hidden />
```

并把工具卡上的 `punk-card` 去掉，保留 `enter-up`。

- [ ] **Step 5: 验证**

- 首页 hero 有低密度神经场；移动端与 reduced-motion 为静态图。
- KPI 数字滚动；画布/提示词/素材数据来自现有 store/API。
- 工具卡悬停出现对应语义色描边、左侧细线与光点，无绿色残留。
- 首页原有创作流程、轮播、提示词展示不受影响。

---

### Task 4: 文档与验收

**Files:**
- Modify: `docs/progress/pending-test.md`
- Modify: `CHANGELOG.md`

- [ ] **Step 1: pending-test 新增 P1 小节**

```md
## 石墨 + 香槟金视觉重构（P1 入口页）

- 登录页左栏改为石墨舞台：神经粒子、呼吸光晕、香槟渐变标题；右栏表单不变。
- 首页 hero 增加低密度神经场与 composer 光晕；新增画布/创作入口/提示词/素材 KPI 带。
- 工具卡按入口语义色显示左侧细线、图标底与光点，悬停描边随语义色变化。
- 未实测：浅色/深色首屏、375/768/1280、移动端粒子关闭、reduced-motion 静态化、KPI 数据在游客/登录态下的准确性、低性能设备帧率。
```

- [ ] **Step 2: CHANGELOG Unreleased 追加**

```md
+ [优化] 视觉重构（P1）：登录页石墨舞台与首页神经场、KPI 带、工具卡语义色。
```

- [ ] **Step 3: 最终验收**

登录页、首页在浅/深色与三档宽度下检查；确认移动端不启动粒子、reduced-motion 无动画、页面隐藏后停止绘制。不执行构建/测试，不提交。
