# TeamoRouter 视频 API P4（远端任务工作区与对账）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在视频工作台提供独立的 TeamoRouter 远端任务视图：分页查看上游任务、读取状态/过期时间、下载或删除完成后任务、恢复创建参数到表单；同时为 P3 的不确定提交提供人工对账入口。

**Architecture:** 后端补齐远端任务 GET 列表、GET request、DELETE 与 content `variant=video` 代理；前端新增 `remote.ts` 客户端与容错解析，新增 Drawer 独立视图，通过工作台结果区按钮打开；恢复只填充表单，不自动重放。删除严格按官方语义只对 completed/failed 生效，不当作取消。

**Tech Stack:** Go/Gin、TypeScript、axios、antd Drawer、Bun test。

**Spec:** `docs/superpowers/specs/2026-11-29-teamorouter-video-api-design.md`

## Global Constraints

- 只覆盖 P4：远端任务列表/读取/内容/删除/request 恢复与不确定提交的人工对账；会话与版本链 P5。
- 远端任务视图与本地/账号历史分开，不混排、不共用 cursor。
- DELETE 只对 completed/failed 显示；明确提示会删除上游任务与媒体，不是取消生成。运行中任务不显示删除。
- 恢复 request 只填表单，不自动创建；失败/过期媒体不伪造本地地址。
- 工作台不确定提交优先用 P3 同键重试；远端视图用于人工核对最近任务，不自动绑定本地日志（上游列表未证明返回幂等键）。
- 保留工作区其他未提交改动；前端只跑目标测试，Go 只跑相关包；**Git 提交单独授权**。

## P4 范围决策

- 远端任务先以 Drawer 形式从“全部结果”工具栏进入，保持现有卡片流不变；P5 会话再决定是否升级为常驻视图。
- 远端任务下载先直接保存上游媒体到浏览器；缓存到云存储仍走现有完成任务链路，避免 P4 引入第二套媒体入库。恢复 request 的图片/视频/音频 URL 以 http/data URL 形式回填表单。
- 远端 request 响应结构官方未给出完整 schema，解析器按常见字段容错；真实上游契约验收为发布门槛。

---

### Task 1: 后端远端任务代理（列表/request/删除/content variant）

**Files:**
- Create: `handler/video_remote.go`
- Modify: `handler/ai.go:79-86`
- Modify: `router/router.go:66-76`
- Test: `handler/teamorouter_video_test.go`

**Interfaces:**
- Consumes: `proxyAIGetRequest`、`selectAIRequestChannel`、`resolveAIProxyPath`、`BuildModelChannelURL`、`SetModelChannelAuthHeader`、`copyAIResponse`。
- Produces: `AIVideosList`、`AIVideoRequest`、`AIVideoDelete`；content 透传 `variant`；纯 helper `videoListProxyPath`、`videoContentProxyPath`。

- [ ] **Step 1: 写路径 helper 测试（先失败）**

在 `handler/teamorouter_video_test.go` 追加：

```go
func TestVideoListProxyPathForwardsCursorParams(t *testing.T) {
	request := httptest.NewRequest("GET", "/api/v1/videos?model=m&limit=20&order=asc&after=last-1&other=1", nil)
	if got, want := videoListProxyPath(request), "/videos?after=last-1&limit=20&order=asc"; got != want {
		t.Fatalf("videoListProxyPath = %q, want %q", got, want)
	}
}

func TestVideoContentProxyPathForwardsVariant(t *testing.T) {
	request := httptest.NewRequest("GET", "/api/v1/videos/v1/content?variant=video", nil)
	if got, want := videoContentProxyPath(request, "v1"), "/videos/v1/content?variant=video"; got != want {
		t.Fatalf("videoContentProxyPath = %q, want %q", got, want)
	}
}
```

- [ ] **Step 2: 运行确认失败**

```bash
go test ./handler -run 'VideoListProxyPath|VideoContentProxyPath' -count=1
```

Expected: helper 未定义。

- [ ] **Step 3: 实现远端代理**

Create `handler/video_remote.go`:

```go
package handler

import (
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/jiangtejie/infinite-canvas-pro/service"
)

func AIVideosList(w http.ResponseWriter, r *http.Request) {
	if strings.TrimSpace(r.URL.Query().Get("model")) == "" {
		Fail(w, "缺少模型名称")
		return
	}
	proxyAIGetRequest(w, r, videoListProxyPath(r))
}

func videoListProxyPath(r *http.Request) string {
	values := url.Values{}
	for _, key := range []string{"limit", "order", "after"} {
		if value := strings.TrimSpace(r.URL.Query().Get(key)); value != "" {
			values.Set(key, value)
		}
	}
	if encoded := values.Encode(); encoded != "" {
		return "/videos?" + encoded
	}
	return "/videos"
}

func AIVideoRequest(w http.ResponseWriter, r *http.Request, id string) {
	proxyAIGetRequest(w, r, "/videos/"+url.PathEscape(id)+"/request")
}

func AIVideoDelete(w http.ResponseWriter, r *http.Request, id string) {
	startedAt := time.Now()
	user, ok := service.UserFromContext(r.Context())
	if !ok {
		Fail(w, "未登录或权限不足")
		return
	}
	modelName := strings.TrimSpace(r.URL.Query().Get("model"))
	if modelName == "" {
		Fail(w, "缺少模型名称")
		return
	}
	channel, _, err := selectAIRequestChannel(user, modelName, r.Header.Get("X-Model-Channel-ID"), r.Header.Get(userModelChannelHeader), true)
	if err != nil {
		failAIChannelSelect(w, err, "AI 接口请求失败")
		return
	}
	upstreamPath := resolveAIProxyPath(channel, modelName, "/videos/"+url.PathEscape(id))
	request, err := http.NewRequestWithContext(r.Context(), http.MethodDelete, service.BuildModelChannelURL(channel, upstreamPath), nil)
	if err != nil {
		Fail(w, "AI 接口请求失败")
		return
	}
	service.SetModelChannelAuthHeader(request, channel)
	copyAIResponse(w, request, channel, aiLogContext{
		StartedAt:       startedAt,
		Endpoint:        "/videos/delete",
		Method:          http.MethodDelete,
		Model:           modelName,
		Channel:         channel,
		UserID:          user.ID,
		UserDisplayName: firstNonEmpty(user.DisplayName, user.Username),
	}, nil)
}
```

- [ ] **Step 4: content 转发 variant**

在 `handler/ai.go` 的 `AIVideoContent` 中，把最终调用：

```go
	proxyAIGetRequest(w, r, "/videos/"+id+"/content")
```

替换为：

```go
	proxyAIGetRequest(w, r, videoContentProxyPath(r, id))
```

并在 `handler/video_remote.go` 增加：

```go
func videoContentProxyPath(r *http.Request, id string) string {
	path := "/videos/" + url.PathEscape(id) + "/content"
	if variant := strings.TrimSpace(r.URL.Query().Get("variant")); variant != "" {
		return path + "?variant=" + url.QueryEscape(variant)
	}
	return path
}
```

- [ ] **Step 5: 注册路由**

在 `router/router.go` 的 `v1.POST("/videos", ...)` 附近增加：

```go
	v1.GET("/videos", gin.WrapF(handler.AIVideosList))
	v1.GET("/videos/:id/request", func(c *gin.Context) {
		handler.AIVideoRequest(c.Writer, c.Request, c.Param("id"))
	})
	v1.DELETE("/videos/:id", func(c *gin.Context) {
		handler.AIVideoDelete(c.Writer, c.Request, c.Param("id"))
	})
```

- [ ] **Step 6: 运行 Go 目标测试**

```bash
go test ./handler ./router -run 'Video|Teamorouter' -count=1
```

Expected: PASS，路由可正常构建。

- [ ] **Step 7: 汇报，等待验收（不提交）**

---

### Task 2: 前端远端任务客户端与容错解析

**Files:**
- Create: `web/src/services/api/video/remote.ts`
- Create: `web/src/services/api/video/remote.test.ts`
- Modify: `web/src/services/api/video/index.ts`
- Modify: `web/src/services/api/video/media.ts:47`
- Test: `web/src/services/api/video/payload/teamo.test.ts:117`（更新 content URL 断言）

**Interfaces:**
- Consumes: `aiApiUrl`、`aiHeaders`、`normalizeVideoResponse`、`VideoRequestError`。
- Produces:
  - `TeamorouterRemoteTask`、`TeamorouterRemotePage`、`TeamorouterRemoteRequest`。
  - `listTeamorouterRemoteTasks`、`getTeamorouterRemoteRequest`、`deleteTeamorouterRemoteTask`、`downloadTeamorouterRemoteVideo`、`teamorouterRemoteContentUrl`。
  - `parseTeamorouterRemoteRequest(payload, task)`。

- [ ] **Step 1: 写解析测试（先失败）**

Create `remote.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";

import { parseTeamorouterRemoteRequest, teamorouterRemoteContentUrl } from "./remote";

test("解析远端 list 与 request 参数", () => {
    const request = parseTeamorouterRemoteRequest({
        request: {
            model: "seedance-2-0-text-to-video-basic",
            prompt: "镜头推近",
            seconds: "8",
            size: "3840x2160",
            aspect_ratio: "16:9",
            resolution: "4k",
            negative_prompt: "模糊",
            audio: false,
            image_url: "data:image/png;base64,AAAA",
            end_image_url: "https://cdn/end.png",
            reference_image_urls: ["https://cdn/ref.png"],
            reference_video_urls: ["https://cdn/ref.mp4"],
            reference_audio_urls: ["https://cdn/ref.mp3"],
        },
    }, { id: "v1", model: "seedance-2-0-text-to-video-basic" } as never);
    assert.equal(request.prompt, "镜头推近");
    assert.equal(request.seconds, "8");
    assert.equal(request.size, "3840x2160");
    assert.equal(request.aspectRatio, "16:9");
    assert.equal(request.negativePrompt, "模糊");
    assert.equal(request.audio, false);
    assert.equal(request.firstFrame?.dataUrl, "data:image/png;base64,AAAA");
    assert.equal(request.lastFrame?.url, "https://cdn/end.png");
    assert.equal(request.references[0]?.url, "https://cdn/ref.png");
    assert.equal(request.videoReferences[0]?.url, "https://cdn/ref.mp4");
    assert.equal(request.audioReferences[0]?.url, "https://cdn/ref.mp3");
});

test("content URL 使用 variant=video 并保留渠道选择模型", () => {
    const config = { channelMode: "local", baseUrl: "https://api.teamorouter.com" } as never;
    assert.equal(teamorouterRemoteContentUrl(config, "m", "v1"), "https://api.teamorouter.com/v1/videos/v1/content?model=m&variant=video");
});
```

- [ ] **Step 2: 运行确认失败**

```bash
cd web && bun test src/services/api/video/remote.test.ts
```

Expected: 模块不存在。

- [ ] **Step 3: 统一既有 content 下载为 variant=video**

`media.ts` 的 `cacheProtectedVideo` 内容 URL 仅对 TeamoRouter 追加 `variant=video`，避免影响其他视频渠道：

```ts
const variant = isTeamoVideoConfig(requestConfig) ? "&variant=video" : "";
const contentUrl = contentRequest ? url : `${aiApiUrl(requestConfig, `/videos/${encodeURIComponent(taskId)}/content`)}?model=${encodeURIComponent(model)}${variant}`;
```

`teamo.test.ts` 的轮询下载断言改为：

```ts
assert.equal(requests[1]?.url, "https://api.teamorouter.ai/v1/videos/video_1/content?model=seedance-2-0-mini-text-to-video-basic&variant=video");
```

- [ ] **Step 4: 实现 remote.ts**

Create `remote.ts`:

```ts
import axios from "axios";

import { aiApiUrl, aiHeaders } from "../ai-request";
import type { AiConfig } from "@/stores/use-config-store";
import type { ReferenceImage } from "@/types/image";
import type { ReferenceAudio, ReferenceVideo } from "@/types/media";
import { normalizeVideoResponse } from "./response";
import { VideoRequestError, type VideoResponse } from "./types";

export type TeamorouterRemoteTask = VideoResponse & { object?: string; expires_at?: number; completed_at?: number; prompt?: string };
export type TeamorouterRemotePage = { tasks: TeamorouterRemoteTask[]; nextCursor: string; hasMore: boolean };
export type TeamorouterRemoteRequest = {
    prompt: string;
    model: string;
    negativePrompt: string;
    seconds: string;
    size: string;
    aspectRatio: string;
    resolution: string;
    audio?: boolean;
    references: ReferenceImage[];
    videoReferences: ReferenceVideo[];
    audioReferences: ReferenceAudio[];
    firstFrame: ReferenceImage | null;
    lastFrame: ReferenceImage | null;
};

function record(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function text(...values: unknown[]) {
    return values.find((value): value is string => typeof value === "string" && Boolean(value.trim()))?.trim() || "";
}

function urls(value: unknown) {
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())) : [];
}

function image(url: string, name: string): ReferenceImage {
    return { id: `${name}-${url.slice(-24)}`, name, type: url.startsWith("data:") ? "image/png" : "image/*", dataUrl: url, url: url.startsWith("http") ? url : undefined };
}

export function parseTeamorouterRemoteRequest(payload: unknown, task: TeamorouterRemoteTask): TeamorouterRemoteRequest {
    const root = record(record(payload).data ?? payload);
    const body = record(root.request ?? root.body ?? root.input ?? root);
    const prompt = text(body.prompt, body.text, task.prompt);
    const imageUrls = urls(body.reference_image_urls);
    const firstUrl = text(record(body.input_reference).image_url, body.image_url);
    const lastUrl = text(body.end_image_url);
    return {
        prompt,
        model: text(body.model, task.model),
        negativePrompt: text(body.negative_prompt),
        seconds: text(body.seconds, body.duration).replace(/s$/i, ""),
        size: text(body.size),
        aspectRatio: text(body.aspect_ratio),
        resolution: text(body.resolution),
        audio: typeof body.audio === "boolean" ? body.audio : undefined,
        references: imageUrls.map((url, index) => image(url, `参考图${index + 1}`)),
        videoReferences: urls(body.reference_video_urls).map((url, index) => ({ id: `ref-video-${index}`, name: `参考视频${index + 1}`, type: "video/mp4", url })),
        audioReferences: urls(body.reference_audio_urls).map((url, index) => ({ id: `ref-audio-${index}`, name: `参考音频${index + 1}`, type: "audio/mpeg", url })),
        firstFrame: firstUrl ? image(firstUrl, "首帧") : null,
        lastFrame: lastUrl ? image(lastUrl, "尾帧") : null,
    };
}

export function teamorouterRemoteContentUrl(config: AiConfig, model: string, id: string) {
    return aiApiUrl(config, `/videos/${encodeURIComponent(id)}/content?model=${encodeURIComponent(model)}&variant=video`);
}

export async function listTeamorouterRemoteTasks(config: AiConfig, model: string, after = ""): Promise<TeamorouterRemotePage> {
    const params = new URLSearchParams({ model, limit: "20", order: "desc" });
    if (after) params.set("after", after);
    const response = await axios.get(aiApiUrl(config, `/videos?${params.toString()}`), { headers: aiHeaders(config) });
    const root = record(record(response.data).data ?? response.data);
    const tasks = (Array.isArray(root.data) ? root.data : []).map((item) => normalizeVideoResponse(item) as TeamorouterRemoteTask);
    return { tasks, nextCursor: text(root.last_id), hasMore: root.has_more === true };
}

export async function getTeamorouterRemoteRequest(config: AiConfig, model: string, id: string) {
    const response = await axios.get(aiApiUrl(config, `/videos/${encodeURIComponent(id)}/request?model=${encodeURIComponent(model)}`), { headers: aiHeaders(config) });
    return response.data;
}

export async function deleteTeamorouterRemoteTask(config: AiConfig, model: string, id: string) {
    const response = await axios.delete(aiApiUrl(config, `/videos/${encodeURIComponent(id)}?model=${encodeURIComponent(model)}`), { headers: aiHeaders(config) });
    const payload = record(response.data);
    if (typeof payload.code === "number" && payload.code !== 0) throw new VideoRequestError(text(payload.msg, payload.message) || "删除远端任务失败");
}

export async function downloadTeamorouterRemoteVideo(config: AiConfig, model: string, id: string) {
    const response = await fetch(teamorouterRemoteContentUrl(config, model, id), { headers: aiHeaders(config) });
    if (response.status === 409) throw new VideoRequestError("视频仍未完成，请稍后刷新");
    if (response.status === 404) throw new VideoRequestError("视频已过期、删除或不可访问");
    if (!response.ok) throw new VideoRequestError(`视频下载失败：${response.status}`);
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = `teamo-${id}.mp4`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}
```

在 `video/index.ts` 追加导出：

```ts
export { deleteTeamorouterRemoteTask, downloadTeamorouterRemoteVideo, getTeamorouterRemoteRequest, listTeamorouterRemoteTasks, parseTeamorouterRemoteRequest } from "./remote";
export type { TeamorouterRemotePage, TeamorouterRemoteRequest, TeamorouterRemoteTask } from "./remote";
```

- [ ] **Step 5: 运行解析与 content URL 回归**

```bash
cd web && bun test src/services/api/video/remote.test.ts src/services/api/video/payload/teamo.test.ts
```

Expected: PASS。

- [ ] **Step 6: 汇报，等待验收（不提交）**

---

### Task 3: 远端任务 Drawer 与结果区入口

**Files:**
- Create: `web/src/app/(user)/video/components/teamorouter-remote-tasks-drawer.tsx`
- Modify: `web/src/components/workbench/results-shell.tsx:59-90`
- Modify: `web/src/app/(user)/video/components/results-panel.tsx:20-100`
- Modify: `web/src/app/(user)/video/page.tsx`（渲染 Drawer 与入口）

**Interfaces:**
- Consumes: Task 2 的远端 API、Task 3 P3 的 `VideoConfirmationHost` 无直接依赖。
- Produces: `TeamorouterRemoteTasksDrawer({open, config, model, onClose, onRestore})`；结果工具栏 `onOpenRemoteTasks?`。

- [ ] **Step 1: 扩展结果工具栏**

`ResultsToolbarActions` 参数增加：

```ts
    onOpenRemoteTasks?: () => void;
```

在“新建”按钮后增加：

```tsx
{onOpenRemoteTasks ? (
    <Button size="small" type="text" className="!h-8 pointer-coarse:!h-10 !px-2.5 !text-muted-foreground hover:!text-foreground" icon={<Cloud className="size-3.5" />} onClick={onOpenRemoteTasks}>
        远端任务
    </Button>
) : null}
```

顶部从 lucide 导入 `Cloud`。

`ResultsPanel` props 增加 `onOpenRemoteTasks?: () => void`，传给 `ResultsToolbarActions`。

- [ ] **Step 2: 实现 Drawer**

Create `teamorouter-remote-tasks-drawer.tsx`，核心行为：

```tsx
"use client";

import { useCallback, useEffect, useState } from "react";
import { App, Button, Drawer, Spin, Tag } from "antd";
import { Download, RefreshCw, RotateCcw, Trash2 } from "lucide-react";

import { useConfirm } from "@/components/ui/confirm-dialog";
import { deleteTeamorouterRemoteTask, downloadTeamorouterRemoteVideo, getTeamorouterRemoteRequest, listTeamorouterRemoteTasks, parseTeamorouterRemoteRequest, type TeamorouterRemoteRequest, type TeamorouterRemoteTask } from "@/services/api/video";
import type { AiConfig } from "@/stores/use-config-store";

export function TeamorouterRemoteTasksDrawer({ open, config, model, onClose, onRestore }: {
    open: boolean;
    config: AiConfig;
    model: string;
    onClose: () => void;
    onRestore: (request: TeamorouterRemoteRequest) => void | Promise<void>;
}) {
    const { message } = App.useApp();
    const confirm = useConfirm();
    const [tasks, setTasks] = useState<TeamorouterRemoteTask[]>([]);
    const [cursor, setCursor] = useState("");
    const [hasMore, setHasMore] = useState(false);
    const [loading, setLoading] = useState(false);
    const [actingId, setActingId] = useState("");
    const [error, setError] = useState("");

    const load = useCallback(async (after = "") => {
        setLoading(true);
        setError("");
        try {
            const page = await listTeamorouterRemoteTasks(config, model, after);
            setTasks((value) => after ? [...value, ...page.tasks] : page.tasks);
            setCursor(page.nextCursor);
            setHasMore(page.hasMore);
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "读取远端任务失败");
        } finally {
            setLoading(false);
        }
    }, [config, model]);

    useEffect(() => {
        if (open) void load();
    }, [load, open]);

    const action = async (task: TeamorouterRemoteTask, kind: "download" | "restore" | "delete") => {
        if (!task.id) return;
        setActingId(task.id);
        try {
            if (kind === "download") await downloadTeamorouterRemoteVideo(config, model, task.id);
            if (kind === "restore") {
                const payload = await getTeamorouterRemoteRequest(config, model, task.id);
                await onRestore(parseTeamorouterRemoteRequest(payload, task));
            }
            if (kind === "delete") {
                const ok = await confirm({ title: "删除远端任务", description: "将删除上游任务与其媒体，无法恢复；不会取消运行中的生成。", confirmText: "删除", tone: "danger" });
                if (!ok) return;
                await deleteTeamorouterRemoteTask(config, model, task.id);
                setTasks((value) => value.filter((item) => item.id !== task.id));
                message.success("远端任务已删除");
            }
        } catch (reason) {
            message.error(reason instanceof Error ? reason.message : "远端操作失败");
        } finally {
            setActingId("");
        }
    };

    return (
        <Drawer open={open} onClose={onClose} size="min(920px, 96vw)" title="TeamoRouter 远端任务" destroyOnHidden>
            <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">远端任务独立于本地历史；媒体保留 7 天。</span>
                    <Button size="small" icon={<RefreshCw className="size-3.5" />} loading={loading && !tasks.length} onClick={() => void load()}>刷新</Button>
                </div>
                {error ? <div className="rounded-lg border border-red-500/30 px-3 py-2 text-xs text-red-500">{error}</div> : null}
                {loading && !tasks.length ? <div className="grid min-h-40 place-items-center"><Spin /></div> : null}
                {!loading && !tasks.length && !error ? <div className="grid min-h-40 place-items-center text-sm text-muted-foreground">暂无远端任务</div> : null}
                {tasks.map((task) => {
                    const deletable = ["completed", "complete", "done", "succeeded", "success", "failed", "fail", "error", "cancelled", "canceled"].includes((task.status || "").toLowerCase());
                    const expiry = task.expires_at ? new Date(task.expires_at * 1000).toLocaleString() : "";
                    return (
                        <div key={task.id} className="rounded-xl border border-border/60 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0">
                                    <div className="truncate text-sm font-medium">{task.prompt || task.id}</div>
                                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                                        <Tag>{task.status || "unknown"}</Tag>
                                        <span>{task.model || model}</span>
                                        {task.seconds ? <span>{task.seconds}s</span> : null}
                                        {task.size ? <span>{task.size}</span> : null}
                                        {expiry ? <span>到期 {expiry}</span> : null}
                                    </div>
                                </div>
                                <div className="flex flex-wrap gap-1">
                                    <Button size="small" icon={<RotateCcw className="size-3.5" />} disabled={actingId === task.id} onClick={() => void action(task, "restore")}>恢复参数</Button>
                                    <Button size="small" icon={<Download className="size-3.5" />} disabled={actingId === task.id || !["completed", "complete", "done", "succeeded", "success"].includes((task.status || "").toLowerCase())} onClick={() => void action(task, "download")}>下载</Button>
                                    <Button size="small" danger icon={<Trash2 className="size-3.5" />} disabled={actingId === task.id || !deletable} onClick={() => void action(task, "delete")}>删除</Button>
                                </div>
                            </div>
                            {task.error?.message ? <div className="mt-2 text-xs text-red-500">{task.error.message}</div> : null}
                        </div>
                    );
                })}
                {hasMore ? <div className="flex justify-center"><Button size="small" loading={loading} onClick={() => void load(cursor)}>加载更多</Button></div> : null}
            </div>
        </Drawer>
    );
}
```

- [ ] **Step 3: 页面接入入口与 Drawer**

`page.tsx`：

1. 导入 `isTeamoVideoConfig`（来自 `@/services/api/video/payload`）、`TeamorouterRemoteTasksDrawer` 与 `TeamorouterRemoteRequest`。
2. 增加状态：

```ts
const [remoteTasksOpen, setRemoteTasksOpen] = useState(false);
```

3. 计算：

```ts
const teamoRemoteEnabled = isTeamoVideoConfig(videoConfig);
```

4. `ResultsPanel` 增加：

```tsx
onOpenRemoteTasks={teamoRemoteEnabled ? () => setRemoteTasksOpen(true) : undefined}
```

5. 在页面 JSX 末尾渲染：

```tsx
{teamoRemoteEnabled ? <TeamorouterRemoteTasksDrawer open={remoteTasksOpen} config={videoConfig} model={videoConfig.videoModel || model} onClose={() => setRemoteTasksOpen(false)} onRestore={restoreRemoteRequest} /> : null}
```

- [ ] **Step 4: 运行前端目标测试与类型核对**

```bash
cd web && bun test src/services/api/video/remote.test.ts
```

Expected: PASS。

- [ ] **Step 5: 汇报 UI 未实测项，等待验收（不提交）**

说明：Drawer 视觉、移动端、分页/删除/下载交互未实测；本轮不运行构建。

---

### Task 4: 远端 request 恢复到表单与不确定提交对账

**Files:**
- Modify: `web/src/app/(user)/video/page.tsx`（新增 `restoreRemoteRequest`）
- Test: `web/src/app/(user)/video/history.test.ts` 或新增 `remote-restore.test.ts`（纯映射已由 Task 2 覆盖）

**Interfaces:**
- Consumes: Task 2 的 `TeamorouterRemoteRequest`。
- Produces: 页面恢复函数；不自动提交。

- [ ] **Step 1: 实现恢复回调**

在 `page.tsx` 增加：

```ts
const restoreRemoteRequest = useCallback(async (remote: TeamorouterRemoteRequest) => {
    if (!(await confirmDraftOverwrite())) return;
    setPreviewLog(null);
    setPrompt(remote.prompt || "");
    setNegativePrompt(remote.negativePrompt || "");
    setReferences(remote.references);
    setFirstFrame(remote.firstFrame);
    setLastFrame(remote.lastFrame);
    setVideoReferences(remote.videoReferences);
    setAudioReferences(remote.audioReferences);
    if (remote.model) {
        updateConfig("videoModel", remote.model);
    }
    updateConfig("videoNegativePrompt", remote.negativePrompt || "");
    if (remote.seconds) updateConfig("videoSeconds", remote.seconds);
    if (remote.aspectRatio) updateConfig("size", remote.aspectRatio);
    else if (remote.size) updateConfig("size", remote.size);
    if (remote.resolution) updateConfig("vquality", remote.resolution);
    if (remote.audio !== undefined) updateConfig("videoGenerateAudio", String(remote.audio));
    setRemoteTasksOpen(false);
    message.success("已恢复远端参数，可编辑后重新生成");
}, [confirmDraftOverwrite, message, updateConfig]);
```

注意：`confirmDraftOverwrite` 依赖当前草稿；恢复成功后只填表单，不触发生成。

- [ ] **Step 2: 不确定提交对账提示**

在 `page.tsx` 的 `retryResult` / `retryGenerationLog` 对 `errorCode === "submission_uncertain"` 的分支不改变同键重试逻辑；在远端 Drawer 打开时用户可人工核对最近任务。若需要更强提示，仅在结果错误文案追加“可在远端任务中核对”，不自动绑定远端任务。

- [ ] **Step 3: 运行目标测试**

```bash
cd web && bun test src/services/api/video/remote.test.ts src/app/\(user\)/video/history.test.ts
```

Expected: PASS。

- [ ] **Step 4: 汇报，等待验收（不提交）**

---

### Task 5: P4 回归、文档同步与交付

**Files:**
- Modify: `docs/progress/pending-test.md`（P3 小节后追加 P4）
- Modify: `docs/progress/todo.md`
- Verify: Go 相关包与前端目标测试

- [ ] **Step 1: Go 回归**

```bash
go test ./handler ./router -count=1
```

- [ ] **Step 2: 前端目标回归**

```bash
cd web && bun test src/services/api/video/remote.test.ts src/services/api/video/payload/teamorouter-contract.test.ts src/stores/use-video-confirmation-store.test.ts src/app/\(user\)/video/history.test.ts
```

- [ ] **Step 3: 更新 pending-test**

```markdown
## Teamorouter 视频 API P4：远端任务与对账

- 视频工作台结果区新增“远端任务”Drawer：分页读取列出上游任务、状态/过期时间，支持 completed/failed 删除、已完成下载与 request 参数恢复。
- 删除明确只删上游任务与媒体，不取消运行中生成；content 使用 `variant=video`，409/404 有独立提示。
- 恢复参数只填表单，不自动重放；工作台不确定提交优先同键重试，也可在远端任务中人工核对。
- 未实测：真实远端列表/request/删除、媒体过期、Drawer 交互与主题/移动端；本轮未运行构建。
```

- [ ] **Step 4: 更新 todo**

```markdown
- 【渠道】TeamoRouter 视频已完成 P0–P4；**待真实远端任务/request/删除契约与账号代理验收**；剩余 P5–P6：会话与版本、高级字段。
```

- [ ] **Step 5: 汇总并请求提交授权**

建议信息：`feat(video): Teamorouter 远端任务工作区`。
