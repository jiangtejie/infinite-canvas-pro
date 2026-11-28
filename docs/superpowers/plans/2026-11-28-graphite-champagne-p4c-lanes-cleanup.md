# 石墨 + 香槟金 P4-C 场次泳道与收尾实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给剧本分场加横向场次泳道，并统一后台金额色与 text/剧本语义色。

**Architecture:** 复用 `StatusDot` 与现有场次数据，只改三个 UI 文件；画布 status ink（31 个 film/canvas 组件）与命名清理留 P4-D。

**Spec:** `docs/superpowers/specs/2026-11-28-graphite-champagne-redesign-design.md`

## Global Constraints

- 不触碰工作区已有生成物 `web/next-env.d.ts`。
- 不执行构建/测试；P4-C 未提交，提交需授权。
- 场次泳道只做导航，不改场次 CRUD。

---

### Task 1: 场次泳道 + 语义色

**Files:**
- Modify: `web/src/app/(user)/script/components/script-scenes-panel.tsx`
- Modify: `web/src/app/(admin)/admin/page.tsx`
- Modify: `web/src/app/(user)/canvas/lib/canvas-palette.ts`

- [ ] **Step 1: 场次泳道**

在 `ScriptScenesPanel` 的标题行之后、空态/场次列表之前加：
```tsx
{scenes.length ? (
    <div className="flex gap-1.5 overflow-x-auto pb-1" aria-label="场次泳道">
        {scenes.map((scene) => (
            <button
                key={scene.id}
                type="button"
                onClick={() => onOpenEditor(scene.id)}
                className="flex shrink-0 items-center gap-1.5 rounded-full border border-border/60 bg-card/40 px-2.5 py-1 text-[10px] text-muted-foreground transition-colors hover:border-brand/40 hover:text-foreground"
            >
                <StatusDot tone={scriptSceneCompleteness(scene) >= 100 ? "green" : "brand"} />
                <span className="font-mono">{String(scene.no).padStart(2, "0")}</span>
                <span className="max-w-28 truncate">{scriptSceneHeading(scene)}</span>
            </button>
        ))}
    </div>
) : null}
```
引入 `StatusDot`；`scriptSceneCompleteness`、`scriptSceneHeading` 已在文件中导入。

- [ ] **Step 2: 后台金额色**

`admin/page.tsx` 中算力变动金额的 `text-[var(--acid-ink)]` / `text-[var(--hot)]` 改为 `text-green-ink` / `text-rose-ink`。

- [ ] **Step 3: text / 剧本色相**

`canvas-palette.ts`：
- `text: "#4f9a82"`
- `filmScript: "#4f9a82"`
其余键不变。

- [ ] **Step 4: 验证**

- 分场页顶部出现横向泳道，点击进入对应场次编辑；完成度 100% 绿点，否则香槟点。
- 后台算力金额正负绿/玫瑰；画布 text 与剧本节点为薄荷色。
- 场次增删改/排序不变。

---

### Task 2: 文档与 P4-D 收敛

**Files:**
- Modify: `docs/progress/pending-test.md`
- Modify: `docs/progress/todo.md`
- Modify: `CHANGELOG.md`

- [ ] **Step 1: pending-test P4-C**

```md
## 石墨 + 香槟金视觉重构（P4-C 场次泳道与收尾）

- 剧本分场新增横向场次泳道（完成度状态点，点击进入编辑）；后台算力金额统一绿/玫瑰色；画布 text 与剧本节点改薄荷色。
- 未实测：泳道横向滚动/长标题、状态点、后台金额色、画布节点色相。
```

- [ ] **Step 2: todo P4-D**

```md
## 石墨 + 香槟金 P4-D 技术收尾
- 画布 status ink：canvasStatusColors 在浅色当文字对比不足，需 theme-aware（涉及 31 个 film/canvas 组件）。
- antd Tag 统一 variant 与 important 覆盖复核。
- `border-acid`/`bg-acid`、`--hot`、`punk-*` 命名清理（spec 4.4/11.3）。
- 神经场 getContext 失败兜底与 DPR 感知 sprite（可选）。
```

- [ ] **Step 3: CHANGELOG**

```md
+ [优化] 视觉重构（P4-C）：剧本场次泳道、后台金额色与 text/剧本语义色。
```
