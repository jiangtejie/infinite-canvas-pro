# TeamoRouter 视频 API P5（会话与版本链）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在远端任务 Drawer 中管理 TeamoRouter 会话（创建/重命名/归档），按会话过滤任务，并支持“基于此任务新版本”：恢复参数后提交带 `conversation_id` 与 `parent_queue_id` 的新任务。

**Architecture:** 后端补会话列表/创建/重命名/归档代理；前端在 `remote.ts` 增加容错会话解析与 CRUD；P4 Drawer 扩展“任务/会话”双视图；工作台快照新增 lineage 字段，由 `teamorouter-task` 合并进创建 body。归档只删除会话组织关系，不删除视频。

**Tech Stack:** Go/Gin、TypeScript、antd Drawer/Segmented、Bun test。

**Spec:** `docs/superpowers/specs/2026-11-29-teamorouter-video-api-design.md`

## Global Constraints

- 只覆盖 P5：conversation CRUD、任务按会话过滤、新版本 lineage；不改 P4 远端任务下载/删除语义。
- `DELETE /videos/conversations/{id}` 仅归档会话，不删除视频；UI 必须明确提示。
- 新版本只填表单并设置 lineage，不自动提交；提交时 body 才带 `conversation_id` / `parent_queue_id`。
- 会话列表响应官方未给完整 schema，解析器容错；真实契约验收为发布门槛。
- 保留工作区其他未提交改动；**Git 提交单独授权**。

---

### Task 1: 后端会话代理

**Files:**
- Create: `handler/video_conversations.go`
- Modify: `router/router.go`
- Test: `handler/teamorouter_video_test.go`

**Interfaces:**
- Consumes: `selectAIRequestChannel`、`resolveAIProxyPath`、`BuildModelChannelURL`、`SetModelChannelAuthHeader`、`copyAIResponse`、`readAIRequest`。
- Produces: GET/POST `/videos/conversations`、PATCH/DELETE `/videos/conversations/:id`；helper `videoConversationListPath`。

- [ ] **Step 1: 写路径 helper 测试（先失败）**

```go
func TestVideoConversationListPathForwardsCursor(t *testing.T) {
	request := httptest.NewRequest("GET", "/api/v1/videos/conversations?model=m&limit=50&cursor=abc&other=1", nil)
	if got, want := videoConversationListPath(request), "/videos/conversations?cursor=abc&limit=50"; got != want {
		t.Fatalf("videoConversationListPath = %q, want %q", got, want)
	}
}
```

- [ ] **Step 2: 运行确认失败**

```bash
go test ./handler -run TestVideoConversationListPath -count=1
```

- [ ] **Step 3: 实现会话代理**

Create `handler/video_conversations.go`:

```go
package handler

import (
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/jiangtejie/infinite-canvas-pro/service"
)

func AIVideoConversations(w http.ResponseWriter, r *http.Request) {
	if strings.TrimSpace(r.URL.Query().Get("model")) == "" {
		Fail(w, "缺少模型名称")
		return
	}
	switch r.Method {
	case http.MethodGet:
		proxyAIVideoExtension(w, r, http.MethodGet, videoConversationListPath(r), nil, "")
	case http.MethodPost:
		body, contentType, _, err := readAIRequest(r)
		if err != nil {
			Fail(w, "AI 接口请求失败")
			return
		}
		proxyAIVideoExtension(w, r, http.MethodPost, "/videos/conversations", body, contentType)
	default:
		Fail(w, "不支持的请求方法")
	}
}

func AIVideoConversation(w http.ResponseWriter, r *http.Request, id string) {
	if strings.TrimSpace(r.URL.Query().Get("model")) == "" {
		Fail(w, "缺少模型名称")
		return
	}
	path := "/videos/conversations/" + url.PathEscape(id)
	switch r.Method {
	case http.MethodPatch:
		body, contentType, _, err := readAIRequest(r)
		if err != nil {
			Fail(w, "AI 接口请求失败")
			return
		}
		proxyAIVideoExtension(w, r, http.MethodPatch, path, body, contentType)
	case http.MethodDelete:
		proxyAIVideoExtension(w, r, http.MethodDelete, path, nil, "")
	default:
		Fail(w, "不支持的请求方法")
	}
}

func videoConversationListPath(r *http.Request) string {
	values := url.Values{}
	for _, key := range []string{"limit", "cursor"} {
		if value := strings.TrimSpace(r.URL.Query().Get(key)); value != "" {
			values.Set(key, value)
		}
	}
	if encoded := values.Encode(); encoded != "" {
		return "/videos/conversations?" + encoded
	}
	return "/videos/conversations"
}

func proxyAIVideoExtension(w http.ResponseWriter, r *http.Request, method, path string, body []byte, contentType string) {
	startedAt := time.Now()
	user, ok := service.UserFromContext(r.Context())
	if !ok {
		Fail(w, "未登录或权限不足")
		return
	}
	modelName := strings.TrimSpace(r.URL.Query().Get("model"))
	channel, _, err := selectAIRequestChannel(user, modelName, r.Header.Get("X-Model-Channel-ID"), r.Header.Get(userModelChannelHeader), true)
	if err != nil {
		failAIChannelSelect(w, err, "AI 接口请求失败")
		return
	}
	upstreamPath := resolveAIProxyPath(channel, modelName, path)
	request, err := http.NewRequestWithContext(r.Context(), method, service.BuildModelChannelURL(channel, upstreamPath), bytesReader(body))
	if err != nil {
		Fail(w, "AI 接口请求失败")
		return
	}
	service.SetModelChannelAuthHeader(request, channel)
	if contentType != "" {
		request.Header.Set("Content-Type", contentType)
	}
	copyAIResponse(w, request, channel, aiLogContext{
		StartedAt:       startedAt,
		Endpoint:        "/videos/conversations",
		Method:          method,
		Model:           modelName,
		Channel:         channel,
		UserID:          user.ID,
		UserDisplayName: firstNonEmpty(user.DisplayName, user.Username),
	}, nil)
}
```

把 `proxyAIVideoExtension` 中的 `bytesReader(body)` 直接写成 `bytes.NewReader(body)`，并在文件 import 中加入 `"bytes"`。

- [ ] **Step 4: 注册路由**

```go
	v1.GET("/videos/conversations", gin.WrapF(handler.AIVideoConversations))
	v1.POST("/videos/conversations", gin.WrapF(handler.AIVideoConversations))
	v1.PATCH("/videos/conversations/:id", func(c *gin.Context) {
		handler.AIVideoConversation(c.Writer, c.Request, c.Param("id"))
	})
	v1.DELETE("/videos/conversations/:id", func(c *gin.Context) {
		handler.AIVideoConversation(c.Writer, c.Request, c.Param("id"))
	})
```

- [ ] **Step 5: 运行 Go 目标测试**

```bash
go test ./handler ./router -run 'Conversation|Video' -count=1
```

Expected: PASS；若 Gin 路由冲突会在此暴露。

- [ ] **Step 6: 汇报，等待验收（不提交）**

---

### Task 2: 前端会话客户端与解析

**Files:**
- Modify: `web/src/services/api/video/remote.ts`
- Modify: `web/src/services/api/video/index.ts`
- Test: `web/src/services/api/video/remote.test.ts`

同时修正 P4 的 `listTeamorouterRemoteTasks` 列表根解析：当响应是 `{ data: [...] }` 时不能把数组当成根对象。使用：

```ts
const outer = record(response.data);
const root = Array.isArray(outer.data) ? outer : record(outer.data ?? response.data);
```

**Interfaces:**
- Produces: `TeamorouterConversation`、`parseTeamorouterConversations`、`listTeamorouterConversations`、`createTeamorouterConversation`、`renameTeamorouterConversation`、`archiveTeamorouterConversation`。

- [ ] **Step 1: 写解析测试（先失败）**

在 `remote.test.ts` 追加：

```ts
import { parseTeamorouterConversations } from "./remote";

test("解析会话列表的容错字段", () => {
    const page = parseTeamorouterConversations({ data: [{ id: "c1", title: "短剧", queue_ids: ["v1", "v2"] }, { id: "c2", name: "备用", videos: ["v3"] }], has_more: true, last_id: "c2" });
    assert.equal(page.items.length, 2);
    assert.equal(page.items[0]?.title, "短剧");
    assert.deepEqual(page.items[0]?.queueIds, ["v1", "v2"]);
    assert.equal(page.items[1]?.title, "备用");
    assert.deepEqual(page.items[1]?.queueIds, ["v3"]);
    assert.equal(page.hasMore, true);
    assert.equal(page.nextCursor, "c2");
});
```

- [ ] **Step 2: 运行确认失败**

```bash
cd web && bun test src/services/api/video/remote.test.ts
```

- [ ] **Step 3: 实现会话客户端**

在 `remote.ts` 追加：

```ts
export type TeamorouterConversation = { id: string; title: string; queueIds: string[]; parentIds: string[]; createdAt?: number; updatedAt?: number };
export type TeamorouterConversationPage = { items: TeamorouterConversation[]; nextCursor: string; hasMore: boolean };

function conversation(value: unknown): TeamorouterConversation {
    const item = record(value);
    return {
        id: text(item.id, item.conversation_id),
        title: text(item.title, item.name) || "未命名会话",
        queueIds: urls(item.queue_ids, item.queueIds, item.video_ids, item.videos),
        parentIds: urls(item.parent_ids, item.parentIds),
        createdAt: typeof item.created_at === "number" ? item.created_at : undefined,
        updatedAt: typeof item.updated_at === "number" ? item.updated_at : undefined,
    };
}

export function parseTeamorouterConversations(payload: unknown): TeamorouterConversationPage {
    const outer = record(payload);
    const root = Array.isArray(outer.data) ? outer : record(outer.data ?? payload);
    const list = Array.isArray(root.data) ? root.data : Array.isArray(root.conversations) ? root.conversations : [];
    return { items: list.map(conversation).filter((item) => item.id), nextCursor: text(root.last_id, root.next_cursor), hasMore: root.has_more === true };
}

export async function listTeamorouterConversations(config: AiConfig, model: string, cursor = "") {
    const params = new URLSearchParams({ model, limit: "50" });
    if (cursor) params.set("cursor", cursor);
    const response = await axios.get(aiApiUrl(config, `/videos/conversations?${params.toString()}`), { headers: aiHeaders(config) });
    return parseTeamorouterConversations(response.data);
}

export async function createTeamorouterConversation(config: AiConfig, model: string, input: { id: string; title: string; queueIds?: string[] }) {
    const response = await axios.post(aiApiUrl(config, `/videos/conversations?model=${encodeURIComponent(model)}`), { id: input.id, title: input.title, queue_ids: input.queueIds || [] }, { headers: aiHeaders(config) });
    const payload = record(response.data);
    const created = record(payload.conversation ?? payload.data ?? payload);
    return conversation(created.id ? created : { id: input.id, title: input.title, queue_ids: input.queueIds || [] });
}

export async function renameTeamorouterConversation(config: AiConfig, model: string, id: string, title: string) {
    await axios.patch(aiApiUrl(config, `/videos/conversations/${encodeURIComponent(id)}?model=${encodeURIComponent(model)}`), { title }, { headers: aiHeaders(config) });
}

export async function archiveTeamorouterConversation(config: AiConfig, model: string, id: string) {
    await axios.delete(aiApiUrl(config, `/videos/conversations/${encodeURIComponent(id)}?model=${encodeURIComponent(model)}`), { headers: aiHeaders(config) });
}
```

`urls` 当前只接受单值；改为可变参数：

```ts
function urls(...values: unknown[]) {
    return values.flatMap((value) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())) : []);
}
```

并确认 `parseTeamorouterRemoteRequest` 的 `urls(body.reference_image_urls)` 仍可用。

在 `index.ts` 导出会话类型与函数。

- [ ] **Step 4: 运行解析测试**

```bash
cd web && bun test src/services/api/video/remote.test.ts
```

- [ ] **Step 5: 汇报，等待验收（不提交）**

---

### Task 3: Drawer 增加会话视图与新版本入口

**Files:**
- Modify: `web/src/app/(user)/video/components/teamorouter-remote-tasks-drawer.tsx`
- Modify: `web/src/app/(user)/video/page.tsx`（Drawer props）

**Interfaces:**
- Consumes: Task 2 会话 API、P4 任务 API、`usePrompt`。
- Produces: Drawer `onNewVersion(request, {conversationId,parentQueueId})`；任务/会话切换。

- [ ] **Step 1: 扩展 Drawer props 与状态**

Drawer 参数增加：

```ts
    onNewVersion: (request: TeamorouterRemoteRequest, lineage: { conversationId: string; parentQueueId: string }) => void | Promise<void>;
```

导入：

```ts
import { usePrompt } from "@/components/ui/confirm-dialog";
import { nanoid } from "nanoid";
import { archiveTeamorouterConversation, createTeamorouterConversation, listTeamorouterConversations, renameTeamorouterConversation, type TeamorouterConversation } from "@/services/api/video";
import { Segmented } from "antd";
```

新增状态：

```ts
    const ask = usePrompt();
    const [view, setView] = useState<"tasks" | "conversations">("tasks");
    const [conversations, setConversations] = useState<TeamorouterConversation[]>([]);
    const [conversationCursor, setConversationCursor] = useState("");
    const [conversationHasMore, setConversationHasMore] = useState(false);
    const [conversationLoading, setConversationLoading] = useState(false);
    const [selectedConversationId, setSelectedConversationId] = useState("");
```

- [ ] **Step 2: 加载会话与过滤任务**

```ts
    const loadConversations = useCallback(async (cursor = "") => {
        setConversationLoading(true);
        try {
            const page = await listTeamorouterConversations(config, model, cursor);
            setConversations((value) => cursor ? [...value, ...page.items] : page.items);
            setConversationCursor(page.nextCursor);
            setConversationHasMore(page.hasMore);
        } catch (reason) {
            message.error(reason instanceof Error ? reason.message : "读取会话失败");
        } finally {
            setConversationLoading(false);
        }
    }, [config, message, model]);

    useEffect(() => {
        if (open) {
            void loadConversations();
            setView("tasks");
            setSelectedConversationId("");
        }
    }, [loadConversations, open]);

    const selectedConversation = conversations.find((item) => item.id === selectedConversationId);
    const visibleTasks = selectedConversation
        ? tasks.filter((task) => selectedConversation.queueIds.includes(task.id))
        : tasks;
```

- [ ] **Step 3: 会话新建/重命名/归档**

```ts
    const createConversation = async () => {
        const title = (await ask({ title: "新建会话", description: "用于组织同一创作线的远端任务。", placeholder: "会话名称" }))?.trim();
        if (!title) return;
        try {
            const created = await createTeamorouterConversation(config, model, { id: `conv_${nanoid()}`, title });
            setConversations((value) => [created, ...value]);
            setSelectedConversationId(created.id);
            setView("tasks");
            message.success("会话已创建");
        } catch (reason) {
            message.error(reason instanceof Error ? reason.message : "创建会话失败");
        }
    };

    const renameConversation = async (item: TeamorouterConversation) => {
        const title = (await ask({ title: "重命名会话", defaultValue: item.title, placeholder: "会话名称" }))?.trim();
        if (!title || title === item.title) return;
        try {
            await renameTeamorouterConversation(config, model, item.id, title);
            setConversations((value) => value.map((current) => current.id === item.id ? { ...current, title } : current));
        } catch (reason) {
            message.error(reason instanceof Error ? reason.message : "重命名失败");
        }
    };

    const archiveConversation = async (item: TeamorouterConversation) => {
        const ok = await confirm({ title: "归档会话", description: "只删除会话组织关系，不会删除会话中的视频任务。", confirmText: "归档", tone: "danger" });
        if (!ok) return;
        try {
            await archiveTeamorouterConversation(config, model, item.id);
            setConversations((value) => value.filter((current) => current.id !== item.id));
            if (selectedConversationId === item.id) setSelectedConversationId("");
        } catch (reason) {
            message.error(reason instanceof Error ? reason.message : "归档会话失败");
        }
    };
```

- [ ] **Step 4: 任务行增加“新版本”**

```ts
    const newVersion = async (task: TeamorouterRemoteTask) => {
        let conversationId = selectedConversationId;
        try {
            if (!conversationId) {
                const title = (await ask({ title: "新建会话", description: `以「${task.prompt || task.id}」为起点创建版本会话。`, defaultValue: (task.prompt || "新会话").slice(0, 40), placeholder: "会话名称" }))?.trim();
                if (!title) return;
                const created = await createTeamorouterConversation(config, model, { id: `conv_${nanoid()}`, title, queueIds: [task.id] });
                conversationId = created.id;
                setConversations((value) => [created, ...value]);
                setSelectedConversationId(created.id);
            }
            const payload = await getTeamorouterRemoteRequest(config, model, task.id);
            await onNewVersion(parseTeamorouterRemoteRequest(payload, task), { conversationId, parentQueueId: task.id });
        } catch (reason) {
            message.error(reason instanceof Error ? reason.message : "创建新版本失败");
        }
    };
```

任务行按钮增加：

```tsx
<Button size="small" icon={<RotateCcw className="size-3.5" />} disabled={actingId === task.id} onClick={() => void newVersion(task)}>新版本</Button>
```

- [ ] **Step 5: Drawer 顶部切换与会话视图**

标题区增加：

```tsx
<Segmented size="small" value={view} onChange={(value) => setView(value as "tasks" | "conversations")} options={[{ label: "任务", value: "tasks" }, { label: "会话", value: "conversations" }]} />
```

会话视图内容：

```tsx
{view === "conversations" ? (
    <div className="space-y-2">
        <div className="flex justify-end"><Button size="small" onClick={() => void createConversation()}>新建会话</Button></div>
        {conversationLoading && !conversations.length ? <div className="grid min-h-32 place-items-center"><Spin /></div> : null}
        {conversations.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 p-3">
                <button type="button" className="min-w-0 text-left" onClick={() => { setSelectedConversationId(item.id); setView("tasks"); }}>
                    <div className="truncate text-sm font-medium">{item.title}</div>
                    <div className="mt-1 text-[11px] text-muted-foreground">{item.queueIds.length} 个任务</div>
                </button>
                <div className="flex gap-1">
                    <Button size="small" onClick={() => void renameConversation(item)}>重命名</Button>
                    <Button size="small" danger onClick={() => void archiveConversation(item)}>归档</Button>
                </div>
            </div>
        ))}
        {conversationHasMore ? <div className="flex justify-center"><Button size="small" loading={conversationLoading} onClick={() => void loadConversations(conversationCursor)}>加载更多</Button></div> : null}
    </div>
) : (
    {/* 现有任务视图；把 tasks.map 改为 visibleTasks.map，并显示当前会话过滤提示 */}
)}
```

任务视图顶部显示：

```tsx
{selectedConversation ? <div className="flex items-center justify-between rounded-lg border border-border/60 px-3 py-2 text-xs"><span>会话：{selectedConversation.title}</span><Button size="small" type="text" onClick={() => setSelectedConversationId("")}>显示全部</Button></div> : null}
```

- [ ] **Step 6: 运行前端目标测试**

```bash
cd web && bun test src/services/api/video/remote.test.ts
```

Expected: PASS。

- [ ] **Step 7: 汇报 UI 未实测项，等待验收（不提交）**

---

### Task 4: lineage 提交与页面接线

**Files:**
- Modify: `web/src/app/(user)/video/task-types.ts:10-22`
- Modify: `web/src/app/(user)/video/hooks/use-video-generation.ts`（options）
- Modify: `web/src/app/(user)/video/page.tsx`（lineage 状态与 snapshot）
- Modify: `web/src/services/api/video/types.ts`（options）
- Modify: `web/src/services/api/video/teamorouter-task.ts`（body 合并）
- Test: `web/src/services/api/video/payload/teamorouter-contract.test.ts`

**Interfaces:**
- Produces: `VideoGenerationSnapshot.conversationId/parentQueueId`、`VideoTaskCreateOptions.conversationId/parentQueueId`；创建 body 带 `conversation_id/parent_queue_id`。

- [ ] **Step 1: 扩展类型与快照**

`task-types.ts`：

```ts
    conversationId?: string;
    parentQueueId?: string;
```

`types.ts` 的 `VideoTaskCreateOptions` 增加：

```ts
conversationId?: string; parentQueueId?: string;
```

- [ ] **Step 2: 合并 lineage 到 Teamo body**

`teamorouter-task.ts` 增加：

```ts
function withLineage(body: Record<string, unknown>, options: { conversationId?: string; parentQueueId?: string }) {
    return {
        ...body,
        ...(options.conversationId ? { conversation_id: options.conversationId } : {}),
        ...(options.parentQueueId ? { parent_queue_id: options.parentQueueId } : {}),
    };
}
```

在 `createTeamorouterVideoTaskFlow` 中：

```ts
    const idempotencyKey = options.idempotencyKey || teamorouterIdempotencyKey(options.clientTaskId);
    const baseBody = withLineage(body, options);
    const quote = await requestAndConfirmQuote({ config, model, input, signal: options.signal });
    const submitBody = quote ? { ...baseBody, quote_id: quote.quoteId } : baseBody;
    const submitted = await submitWithConsent(config, model, submitBody, idempotencyKey, quote, input, options.signal);
```

`options` 类型增加 `conversationId?: string; parentQueueId?: string`。

- [ ] **Step 3: 页面 lineage 状态**

`page.tsx` 增加：

```ts
const [draftLineage, setDraftLineage] = useState<{ conversationId?: string; parentQueueId?: string; label?: string } | null>(null);
```

`createSession` 中清空：

```ts
setDraftLineage(null);
```

页面 Drawer 增加 `onNewVersion`：

```tsx
<TeamorouterRemoteTasksDrawer
    open={remoteTasksOpen}
    config={videoConfig}
    model={videoConfig.videoModel || videoConfig.model}
    onClose={() => setRemoteTasksOpen(false)}
    onRestore={restoreRemoteRequest}
    onNewVersion={(remote, lineage) => restoreRemoteRequest(remote, { ...lineage, label: "新版本" })}
/>
```

`restoreRemoteRequest` 签名增加可选 lineage：

```ts
const restoreRemoteRequest = useCallback(async (remote: TeamorouterRemoteRequest, lineage?: { conversationId?: string; parentQueueId?: string; label?: string }) => {
    ...
    setDraftLineage(lineage || null);
    ...
    message.success(lineage ? "已恢复为会话新版本，可编辑后生成" : "已恢复远端参数，可编辑后重新生成");
}, [...]);
```

`buildRequestSnapshot` 返回对象增加：

```ts
conversationId: draftLineage?.conversationId,
parentQueueId: draftLineage?.parentQueueId,
```

依赖数组加入 `draftLineage`。

- [ ] **Step 4: 传递到创建 options**

`use-video-generation.ts` 调用 `createVideoGenerationTask` 的 options 增加：

```ts
conversationId: snapshot.conversationId,
parentQueueId: snapshot.parentQueueId,
```

- [ ] **Step 5: 测试 body 带 lineage**

在 `teamorouter-contract.test.ts` 的“创建流程”用例 options 增加：

```ts
options: { clientTaskId: "client-1", conversationId: "conv-1", parentQueueId: "v0" },
```

并断言 create body：

```ts
assert.equal(calls[1]?.body?.conversation_id, "conv-1");
assert.equal(calls[1]?.body?.parent_queue_id, "v0");
```

- [ ] **Step 6: 运行目标测试**

```bash
cd web && bun test src/services/api/video/payload/teamorouter-contract.test.ts src/services/api/video/remote.test.ts
```

Expected: PASS。

- [ ] **Step 7: 汇报，等待验收（不提交）**

---

### Task 5: P5 回归、文档同步与交付

**Files:**
- Modify: `docs/progress/pending-test.md`、`docs/progress/todo.md`
- Verify: Go 相关包与前端目标测试

- [ ] **Step 1: Go 回归**

```bash
go test ./handler ./router -count=1
```

- [ ] **Step 2: 前端目标回归**

```bash
cd web && bun test src/services/api/video/remote.test.ts src/services/api/video/payload/teamorouter-contract.test.ts src/services/api/video/payload/teamorouter-payload.test.ts
```

- [ ] **Step 3: 更新 pending-test**

```markdown
## Teamorouter 视频 API P5：会话与版本链

- 远端任务 Drawer 增加“任务/会话”双视图：会话创建/重命名/归档、按会话过滤任务；“基于任务新版本”恢复参数并在提交时携带 `conversation_id` / `parent_queue_id`。
- 归档会话只删除组织关系，不删除视频；新版本只填表单不自动提交。
- 未实测：真实会话 CRUD/过滤/版本链、Drawer 交互与主题/移动端；本轮未运行构建。
```

- [ ] **Step 4: 更新 todo**

```markdown
- 【渠道】TeamoRouter 视频已完成 P0–P5；**待真实会话/版本链契约验收**；剩余 P6：高级字段与最终回归。
```

- [ ] **Step 5: 汇总并请求提交授权**

建议信息：`feat(video): Teamorouter 会话与版本链`。
