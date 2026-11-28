# 石墨 + 香槟金 P4-B 剧本关系与残留清理实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给剧本人物页加同场关系迷你图，并完成 P3/P4 残留的浅色 accent、全屏视频条、账户金额色与库卡焦点清理。

**Architecture:** 先用现有 `characters` + `scenes[].characters` 生成静态 SVG 关系图，再做机械清理；不改剧本领域模型。

**Spec:** `docs/superpowers/specs/2026-11-28-graphite-champagne-redesign-design.md`

## Global Constraints

- 只改本计划文件；不要触碰工作区里并行的 request-timeout/services 改动。
- 不新增依赖；关系图为静态 SVG，不做力导向动画。
- 不执行构建/测试；P4-B 未提交，提交需授权。

---

### Task 1: 剧本人物关系迷你图

**Files:**
- Create: `web/src/app/(user)/script/components/script-character-graph.tsx`
- Modify: `web/src/app/(user)/script/components/script-characters-panel.tsx`

- [ ] **Step 1: 创建关系图组件**

```tsx
"use client";

import { useMemo } from "react";

import type { ScriptCharacter, ScriptScene } from "../types";

const COLORS = ["var(--brand)", "var(--mint)", "var(--lavender)", "var(--rose)", "var(--cyan)"];

export function ScriptCharacterGraph({ characters, scenes }: { characters: ScriptCharacter[]; scenes: ScriptScene[] }) {
    const { nodes, edges } = useMemo(() => {
        const named = characters.filter((character) => character.name.trim()).slice(0, 8);
        const index = new Map(named.map((character, position) => [character.name.trim(), position]));
        const counts = new Map<string, number>();
        for (const scene of scenes) {
            const ids = Array.from(new Set(scene.characters.map((name) => name.trim()).filter((name) => index.has(name))));
            for (let i = 0; i < ids.length; i++) {
                for (let j = i + 1; j < ids.length; j++) {
                    const a = Math.min(index.get(ids[i])!, index.get(ids[j])!);
                    const b = Math.max(index.get(ids[i])!, index.get(ids[j])!);
                    const key = `${a}:${b}`;
                    counts.set(key, (counts.get(key) || 0) + 1);
                }
            }
        }
        return {
            nodes: named.map((character, position) => {
                const angle = (position / named.length) * Math.PI * 2 - Math.PI / 2;
                return {
                    name: character.name.trim(),
                    x: 160 + Math.cos(angle) * 112,
                    y: 108 + Math.sin(angle) * 78,
                    color: COLORS[position % COLORS.length],
                };
            }),
            edges: Array.from(counts.entries()).map(([key, count]) => {
                const [a, b] = key.split(":").map(Number);
                return { a, b, count };
            }),
        };
    }, [characters, scenes]);

    if (nodes.length < 2) return null;

    return (
        <section className="rounded-xl border border-border/70 bg-card/40 p-4" aria-label="人物关系">
            <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">人物关系</h3>
                <span className="text-[10px] text-muted-foreground">同场次数 · 最多 8 人</span>
            </div>
            <svg viewBox="0 0 320 216" className="mt-2 h-auto w-full" role="img" aria-label="人物同场关系">
                {edges.map((edge) => (
                    <line
                        key={`${edge.a}:${edge.b}`}
                        x1={nodes[edge.a].x}
                        y1={nodes[edge.a].y}
                        x2={nodes[edge.b].x}
                        y2={nodes[edge.b].y}
                        stroke="var(--brand)"
                        strokeOpacity={Math.min(0.75, 0.18 + edge.count * 0.12)}
                        strokeWidth={Math.min(3, 1 + edge.count * 0.4)}
                    />
                ))}
                {nodes.map((node) => (
                    <g key={node.name}>
                        <circle cx={node.x} cy={node.y} r={6} fill={node.color} style={{ filter: `drop-shadow(0 0 5px ${node.color})` }} />
                        <text x={node.x} y={node.y - 10} textAnchor="middle" fontSize="9" fill="var(--foreground)">{node.name.slice(0, 8)}</text>
                    </g>
                ))}
            </svg>
            {!edges.length ? <p className="mt-1 text-center text-[10px] text-muted-foreground">还没有同场记录，分场里勾选角色后会自动连线。</p> : null}
        </section>
    );
}
```

- [ ] **Step 2: 接入人物页**

在 `ScriptCharactersPanel` 的标题行之后、空态/列表之前加入：

```tsx
{project.characters.length >= 2 ? <ScriptCharacterGraph characters={project.characters} scenes={project.episodes.flatMap((episode) => episode.scenes)} /> : null}
```

并引入组件。

- [ ] **Step 3: 验证**

- 两人以上出现关系图；同场次数越多线越粗。
- 无同场记录显示提示文案；人物改名/分场角色变化后图更新。
- 人物编辑/新增/删除逻辑不变。

---

### Task 2: 残留清理

**Files:**
- Modify: `web/src/app/(user)/canvas/[id]/components/fullscreen-preview.tsx`
- Modify: `web/src/app/(user)/account/page.tsx`
- Modify: `web/src/app/(user)/film/library/page.tsx`
- Modify: `web/src/app/(user)/comic/library/page.tsx`
- Modify: 含 hover / `text-acid/NN` 的 `.tsx` 文件（约 15 个）

- [ ] **Step 1: 全屏视频进度条**

把 `fullscreen-preview.tsx` 中 `linear-gradient(to right, #67e8f9 ...` 的 `#67e8f9` 改为 `var(--brand)`。

- [ ] **Step 2: 账户积分流水金额色**

`account/page.tsx` 积分流水表的 `text-[var(--acid-ink)]` / `text-[var(--hot)]` 改为 `text-green-ink` / `text-rose-ink`，与最近活动时间线一致。

- [ ] **Step 3: hover / 半透明 text-acid**

只处理浅色低对比的状态用法，保留公告条 `text-acid`：
- `hover:text-acid` → `hover:text-acid-ink`
- `group-hover:text-acid` → `group-hover:text-acid-ink`
- `hover:!text-acid` → `hover:text-acid-ink!`
- `text-acid/70|80|90` → `text-acid-ink/70|80|90`
- 不修改 `text-acid-ink`、`text-acid`（公告条）、`bg-acid`、`border-acid`、`decoration-acid`。

- [ ] **Step 4: 库卡焦点/占位光晕**

- 影视卡光晕 span 加 `group-focus-visible:opacity-100 motion-reduce:transition-none`。
- 漫画 `LibraryImage` 仅在 `src` 存在时加 `shadow-[0_0_24px_-10px_var(--brand)]` 与内部径向光晕；无图占位保持原样。

- [ ] **Step 5: 验证**

- 全屏预览视频条为香槟；积分流水金额与最近活动同色。
- `grep -rn "text-acid" web/src | grep -v "text-acid-ink"` 只剩公告条 1 处（允许保留的 `text-acid` 深底）。
- 影视卡键盘聚焦可见光晕；漫画无图占位无光晕。
- 不改并行 timeout 文件。

---

### Task 3: 文档与验收

**Files:**
- Modify: `docs/progress/pending-test.md`
- Modify: `docs/progress/todo.md`
- Modify: `CHANGELOG.md`

- [ ] **Step 1: pending-test P4-B**

```md
## 石墨 + 香槟金视觉重构（P4-B 剧本与残留）

- 剧本人物页新增同场关系迷你图（最多 8 人，同场次数决定线宽）。
- 全屏预览视频条改香槟；账户积分流水金额与最近活动统一绿/玫瑰色。
- 浅色 hover / 半透明 text-acid 换 ink；影视卡键盘聚焦可见光晕，漫画无图占位不再带光晕。
- 未实测：关系图布局/多人密度、hover/focus 光晕、全屏视频条、金额色、浅色 hover 对比。
```

- [ ] **Step 2: todo 收敛**

P4-B 小节保留未完成项：场次泳道、canvas status ink、text/剧本色相、antd Tag、acid 别名清理（若本轮未做）。删除已完成项。

- [ ] **Step 3: CHANGELOG**

```md
+ [优化] 视觉重构（P4-B）：剧本人物关系图、全屏视频条与浅色 accent 清理。
```
