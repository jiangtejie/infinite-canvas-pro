# 石墨 + 香槟金 P2-B 画廊与性能实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 完成提示词库、我的素材、公共素材库的画廊语言，替换浅色低对比 `text-acid`，并把神经场渐变改为离屏 sprite。

**Architecture:** 先改两个共享卡片与三页 KPI，再做 text-acid 静态替换，最后优化 NeuralField。P2-B 不改列表页与画布业务逻辑。

**Spec:** `docs/superpowers/specs/2026-11-28-graphite-champagne-redesign-design.md`

## Global Constraints

- 颜色只用 token；不新增依赖。
- 画廊卡片保留现有交互（打开、复制、下载、编辑、删除、加入素材）。
- text-acid 只替换静态文字；保留 `hover:`/`focus:`/`group-hover:` 与公告条深底。
- 不执行构建/类型检查/测试；P2-B 未提交，提交需授权。

---

### Task 1: 画廊卡片与三页 KPI

**Files:**
- Modify: `web/src/components/prompts/prompt-card.tsx`
- Modify: `web/src/app/(user)/prompts/page.tsx`
- Modify: `web/src/components/assets/asset-browser.tsx`
- Modify: `web/src/app/(user)/assets/page.tsx`
- Modify: `web/src/app/(user)/asset-library/page.tsx`

- [ ] **Step 1: PromptCard 增加 index 与石墨遮罩**

- Props 增加 `index?: number`。
- 封面顶部：左侧编号（index 存在时）：
```tsx
{typeof index === "number" ? (
    <span className="absolute left-2.5 top-2.5 z-10 rounded-[4px] border border-brand/30 bg-[var(--brand-contrast)]/75 px-1.5 font-mono text-[10px] leading-5 text-brand-strong backdrop-blur" aria-hidden>
        #{String(index + 1).padStart(2, "0")}
    </span>
) : null}
```
- 分类徽标移到右上：`right-2.5 top-2.5`，文本色改 `text-mint`，边框 `border-mint/35`，底仍 `bg-[var(--brand-contrast)]/70`。
- 鼠标悬停遮罩改为石墨：
```tsx
bg-gradient-to-t from-[color-mix(in_oklch,var(--brand-contrast)_75%,transparent)] to-transparent
```
- 底部加 hover 发丝线：
```tsx
<span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-brand/50 opacity-0 transition-opacity group-hover:opacity-100" />
```

- [ ] **Step 2: prompts 页传 index 并加 KPI**

- 在 `<PromptCard>` 上传 `index={index}`。
- 引入 `StatBand`，在 `PageHeader` 之后加：
```tsx
<StatBand
    items={[
        { label: "提示词", value: totalPrompts, pending: query.isLoading },
        { label: "分类", value: promptCategoryOptions.length, pending: query.isLoading },
        { label: "标签", value: promptTags.length, pending: query.isLoading },
        { label: "当前结果", value: promptItems.length, pending: query.isLoading, accent: true },
    ]}
/>
```

- [ ] **Step 3: AssetBrowserCard 增加 index、kind 语义色与 hover 操作**

- `import type { CSSProperties } from "react"`。
- Props 增加 `index?: number`。
- 添加：
```tsx
const KIND_TONES: Record<AssetKind, { line: string; ink: string }> = {
    text: { line: "var(--mint)", ink: "var(--mint-ink)" },
    image: { line: "var(--lavender)", ink: "var(--lavender-ink)" },
    video: { line: "var(--cyan)", ink: "var(--cyan-ink)" },
    audio: { line: "var(--rose)", ink: "var(--rose-ink)" },
};
```
- 组件内 `const tone = KIND_TONES[item.kind];`，article 加：
```tsx
style={{ "--kind": tone.line, "--kind-ink": tone.ink } as CSSProperties}
```
- 封面左上编号（index 存在时），右上 kind 徽标：
```tsx
<span className="absolute right-2.5 top-2.5 ... border-[var(--kind)]/40 bg-[var(--brand-contrast)]/70 text-[var(--kind)] ...">{assetKindLabel(item.kind)}</span>
```
- 图片/视频封面加底部渐变：
```tsx
<span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[color-mix(in_oklch,var(--brand-contrast)_65%,transparent)] to-transparent opacity-80" />
```
- 操作区改为移动端常显、桌面 hover 显示：
`opacity-100 transition-opacity duration-200 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100`
- 底部加 kind 发丝线（hover 出现）。

- [ ] **Step 4: assets / asset-library 传 index 并加 KPI**

assets 页：
- `AssetBrowserCard` 传 `index={index}`。
- 计算：
```tsx
const kindCounts = useMemo(() => assets.reduce((acc, asset) => {
    acc[asset.kind] += 1;
    return acc;
}, { text: 0, image: 0, video: 0, audio: 0 }), [assets]);
```
- PageHeader 后加：
```tsx
<StatBand
    items={[
        { label: "素材", value: assets.length, pending: !assetsHydrated },
        { label: "文本", value: kindCounts.text, pending: !assetsHydrated },
        { label: "图片", value: kindCounts.image, pending: !assetsHydrated },
        { label: "音视频", value: kindCounts.video + kindCounts.audio, pending: !assetsHydrated, accent: true },
    ]}
/>
```
asset-library 页：
- `AssetBrowserCard` 传 `index={index}`。
- PageHeader 后加：
```tsx
<StatBand
    items={[
        { label: "素材", value: total, pending: query.isLoading },
        { label: "分类", value: categories.length, pending: query.isLoading },
        { label: "标签", value: availableTags.length, pending: query.isLoading },
        { label: "当前结果", value: items.length, pending: query.isLoading, accent: true },
    ]}
/>
```

- [ ] **Step 5: 验证**

- 提示词/素材卡片有编号、kind/分类语义色与石墨遮罩；桌面 hover 显示操作，移动端操作常显。
- 三页 KPI 数据来自现有 store/query，加载中显示「—」。
- 打开/复制/下载/编辑/删除/加入素材流程不变。

---

### Task 2: 浅色 text-acid 静态替换

**Files:**
- Modify: 18 个 `.tsx` 文件中的静态 `text-acid`。
- Exclude: `web/src/components/layout/announcement-banner.tsx`（始终深底）。

- [ ] **Step 1: 精确替换**

只替换独立类名 `text-acid`（含 `!text-acid`），不替换：
- `hover:text-acid`、`focus:text-acid`、`group-hover:text-acid`
- `text-acid/xx`
- `text-acid-ink`
- `decoration-acid`、`bg-acid`、`border-acid`

用正则：
`(?<![-:\w])text-acid(?![-/\w])` → `text-acid-ink`

- [ ] **Step 2: 验证**

```bash
grep -rn "text-acid\b" --include="*.tsx" web/src | grep -v "hover:text-acid\|group-hover:text-acid\|focus:text-acid\|text-acid-ink\|text-acid/"
```

Expected: 只剩 `components/layout/announcement-banner.tsx` 一处。
另查 `grep -rn "text-acid-ink-ink" web/src` 无输出。

---

### Task 3: NeuralField 离屏 sprite

**Files:**
- Modify: `web/src/components/ui/neural-field.tsx`

- [ ] **Step 1: 预烘焙光晕 sprite**

- 增加：
```ts
const makeGlowSprite = (color: string) => {
    const sprite = document.createElement("canvas");
    sprite.width = 64;
    sprite.height = 64;
    const context = sprite.getContext("2d");
    if (context) {
        const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
        gradient.addColorStop(0, color);
        gradient.addColorStop(1, "transparent");
        context.fillStyle = gradient;
        context.fillRect(0, 0, 64, 64);
    }
    return sprite;
};
```
- `readPalette` 内重建 `sprites = palette.map(makeGlowSprite)`；`let sprites: HTMLCanvasElement[] = [];`。
- 节点创建时保存 `sprite: sprites[index % sprites.length]`，节点类型加 `sprite`。
- `draw` 中节点光晕改为：
```ts
ctx.globalAlpha = 0.4;
ctx.drawImage(node.sprite, x + sway - node.r * 4.5, y - node.r * 4.5, node.r * 9, node.r * 9);
```
- 脉冲改为 `ctx.drawImage(sprites[0], x - 7, y - 7, 14, 14)`，透明度 0.75。
- 删除 draw 内每帧 `createRadialGradient`；只保留 makeGlowSprite 内的预烘焙。
- 保留 reduced/mobile 静态、主题重读、IO/尺寸 gate、cleanup。

- [ ] **Step 2: 验证**

```bash
grep -n "createRadialGradient" web/src/components/ui/neural-field.tsx
grep -n "drawImage" web/src/components/ui/neural-field.tsx
```

Expected: `createRadialGradient` 只在 makeGlowSprite 内一次；drawImage 至少两处。

---

### Task 4: 文档与验收

**Files:**
- Modify: `docs/progress/pending-test.md`
- Modify: `docs/progress/todo.md`
- Modify: `CHANGELOG.md`

- [ ] **Step 1: pending-test P2-B**

```md
## 石墨 + 香槟金视觉重构（P2-B 画廊与性能）

- 提示词库、我的素材、公共素材库卡片：编号、kind/分类语义色、石墨遮罩、桌面 hover 操作浮层；三页新增 KPI 带。
- 浅色静态 `text-acid` 替换为 `text-acid-ink`（26 处，公告条深底保留）。
- 神经场光晕改为离屏 sprite，减少每帧 createRadialGradient 的 GC 压力。
- 未实测：浅/深色、375/768/1280、卡片 hover/操作浮层、kind 语义色对比、KPI 数据、sprite 视觉与帧率。
```

- [ ] **Step 2: todo 收敛**

删除已完成的「## 石墨 + 香槟金 P2-B 画廊与性能补全」小节；若仍有 P3 项，保留到 P3。

- [ ] **Step 3: CHANGELOG**

```md
+ [优化] 视觉重构（P2-B）：提示词/素材/素材库画廊化、浅色 text-acid 对比度与神经场 sprite。
```
