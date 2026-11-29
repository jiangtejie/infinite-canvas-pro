# TeamoRouter 视频 API P6（最终回归与交付）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 对 P0–P5 做最终契约覆盖、模拟全链路回归、全量测试与文档交付，明确真实上游待验收项和高级字段边界。

**Architecture:** 不改业务功能，只补路由注册测试、模拟生命周期测试、未声明高级字段守卫测试；跑 Go 全量/前端全量，记录已知基线；同步 pending-test/todo/CHANGELOG Unreleased，不擅自更新正式功能说明。

**Tech Stack:** Go test、Bun test。

**Spec:** `docs/superpowers/specs/2026-11-29-teamorouter-video-api-design.md`

## Global Constraints

- 只做回归、测试与文档，不改请求/UI 行为。
- 高级字段（elements/keyframes/camera/增强、`video_url` 编辑模型）仍不发送：官方目录没有能力标志；本轮只加守卫测试与文档，不按模型名猜测实现。
- 真实付费上游、真实 Seedance consent、账号代理 quote/list/conversations、跨设备媒体仍为人工验收；测试 mock 不冒充已验证。
- 不运行前端构建/typecheck（用户自行执行）；测试只跑测试命令。
- **Git 提交单独授权。**

---

### Task 1: 路由与端点契约覆盖

**Files:**
- Create: `router/router_test.go`
- Test: 现有 handler 测试

**Interfaces:**
- Consumes: `router.New()` 的 `Routes()`。
- Produces: 端点注册表测试，防止后续删路由。

- [ ] **Step 1: 写路由注册测试（先失败/可缺路由）**

Create `router/router_test.go`:

```go
package router

import (
	"testing"

	"github.com/gin-gonic/gin"
)

func TestTeamorouterVideoRoutesRegistered(t *testing.T) {
	gin.SetMode(gin.TestMode)
	routes := map[string]bool{}
	for _, route := range New().Routes() {
		routes[route.Method+" "+route.Path] = true
	}
	for _, want := range []string{
		"POST /api/v1/videos",
		"GET /api/v1/videos",
		"GET /api/v1/videos/:id",
		"GET /api/v1/videos/:id/content",
		"GET /api/v1/videos/:id/request",
		"DELETE /api/v1/videos/:id",
		"POST /api/v1/videos/quote",
		"GET /api/v1/videos/conversations",
		"POST /api/v1/videos/conversations",
		"PATCH /api/v1/videos/conversations/:id",
		"DELETE /api/v1/videos/conversations/:id",
	} {
		if !routes[want] {
			t.Errorf("missing route %s", want)
		}
	}
}
```

- [ ] **Step 2: 运行确认**

```bash
go test ./router -run TestTeamorouterVideoRoutesRegistered -count=1
```

Expected: PASS（如果失败说明 P0–P5 路由缺失，先修路由再继续）。

- [ ] **Step 3: 汇报，等待验收（不提交）**

---

### Task 2: 模拟全链路生命周期测试

**Files:**
- Create: `web/src/services/api/video/teamorouter-lifecycle.test.ts`

**Interfaces:**
- Consumes: P4 remote API、P5 conversation API、P3 创建流程与确认 store。
- Produces: 一条 mock 全链路测试，覆盖列表/request/删除/会话/quote/create/poll。

- [ ] **Step 1: 写全链路测试（先失败）**

Create `teamorouter-lifecycle.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";

import axios from "axios";

import { defaultConfig, type AiConfig } from "@/stores/use-config-store";
import { useVideoConfirmationStore } from "@/stores/use-video-confirmation-store";

import { createTeamorouterVideoTaskFlow } from "./teamorouter-task";
import {
    archiveTeamorouterConversation,
    createTeamorouterConversation,
    deleteTeamorouterRemoteTask,
    getTeamorouterRemoteRequest,
    listTeamorouterConversations,
    listTeamorouterRemoteTasks,
    parseTeamorouterConversations,
    parseTeamorouterRemoteRequest,
    renameTeamorouterConversation,
} from "./remote";

const spec = { durations: ["4s", "8s"], resolutions: ["720p"], aspectRatios: ["16:9"], imageInput: true, endImageInput: false, referenceImages: false, videoInput: false, audioInput: false, audio: false, audioConfigurable: false };
const config = {
    ...defaultConfig,
    channelMode: "local",
    baseUrl: "https://api.teamorouter.com",
    apiKey: "k",
    model: "m",
    videoModel: "m",
    models: ["m"],
    activeChannelId: "teamo",
    videoChannelId: "teamo",
    localChannels: [{ id: "teamo", protocol: "openai", name: "teamo", baseUrl: "https://api.teamorouter.com", apiKey: "k", models: ["m"], videoModelSpecs: { m: spec } }],
    videoSeconds: "8",
    vquality: "720p",
    size: "16:9",
} as AiConfig;

test("TeamoRouter 远端全链路 mock", async () => {
    const original = axios.defaults.adapter;
    const calls: Array<{ method: string; url: string; key: string }> = [];
    axios.defaults.adapter = async (request) => {
        const method = request.method?.toUpperCase() || "";
        const url = String(request.url);
        calls.push({ method, url, key: String(request.headers?.["Idempotency-Key"] || "") });
        if (url.includes("/videos/quote")) return { data: { quote: 0.5, quote_id: "q1", estimated: false, currency: "USD" }, status: 200, statusText: "OK", headers: {}, config: request };
        if (url.includes("/videos/conversations")) {
            if (method === "GET") return { data: { data: [{ id: "c1", title: "会话", queue_ids: ["v1"] }], has_more: true, last_id: "c1" }, status: 200, statusText: "OK", headers: {}, config: request };
            if (method === "POST") return { data: { id: "c1", title: "会话", queue_ids: ["v1"] }, status: 200, statusText: "OK", headers: {}, config: request };
            return { data: { ok: true }, status: 200, statusText: "OK", headers: {}, config: request };
        }
        if (method === "GET" && /\/videos\?/.test(url)) return { data: { object: "list", data: [{ id: "v1", object: "video", status: "completed", model: "m", seconds: "8", size: "1280x720" }], last_id: "v1", has_more: false }, status: 200, statusText: "OK", headers: {}, config: request };
        if (url.includes("/request")) return { data: { request: { prompt: "p", model: "m", seconds: "8", aspect_ratio: "16:9", resolution: "720p" } }, status: 200, statusText: "OK", headers: {}, config: request };
        if (method === "DELETE") return { data: { id: "v1", object: "video.deleted", deleted: true }, status: 200, statusText: "OK", headers: {}, config: request };
        return { data: { id: "v1", object: "video", status: "queued" }, status: 200, statusText: "OK", headers: {}, config: request };
    };
    const unsubscribe = useVideoConfirmationStore.subscribe((state) => {
        if (state.request?.kind === "quote") state.settle(true);
    });
    try {
        const page = await listTeamorouterRemoteTasks(config, "m");
        assert.equal(page.tasks[0]?.id, "v1");
        const requestPayload = await getTeamorouterRemoteRequest(config, "m", "v1");
        assert.equal(parseTeamorouterRemoteRequest(requestPayload, page.tasks[0]!).prompt, "p");

        const conversationPage = await listTeamorouterConversations(config, "m");
        assert.equal(parseTeamorouterConversations({ data: conversationPage.items, has_more: false }).items[0]?.title, "会话");
        await createTeamorouterConversation(config, "m", { id: "c1", title: "会话", queueIds: ["v1"] });
        await renameTeamorouterConversation(config, "m", "c1", "新标题");
        await archiveTeamorouterConversation(config, "m", "c1");
        await deleteTeamorouterRemoteTask(config, "m", "v1");

        const created = await createTeamorouterVideoTaskFlow({ config, model: "m", body: { model: "m", prompt: "p", seconds: "8", size: "1280x720" }, input: { references: [], videoReferences: [], audioReferences: [], firstFrame: null, lastFrame: null }, options: { clientTaskId: "client-e2e", conversationId: "c1", parentQueueId: "v0" }, startedAt: Date.now() });
        assert.equal(created.task.id, "v1");
        assert.ok(calls.some((call) => call.url.includes("/videos/quote")));
        assert.ok(calls.some((call) => call.method === "POST" && call.url.endsWith("/videos") && call.key === "teamorouter-client-e2e"));
    } finally {
        unsubscribe();
        axios.defaults.adapter = original;
    }
});
```

说明：此测试同时校验 quote 调用与创建请求的幂等键；body 的 `conversation_id/parent_queue_id` 已由 P5 contract 测试覆盖。

- [ ] **Step 2: 运行确认失败**

```bash
cd web && bun test src/services/api/video/teamorouter-lifecycle.test.ts
```

- [ ] **Step 3: 实现/修正测试所需最小改动**

如果测试失败，优先修测试 mock 或解析器真实缺口，不改变 P0–P5 行为。常见缺口：列表 `{data:[...]}` 根解析、会话 envelope、request 直接 body。按真实失败修正。

- [ ] **Step 4: 运行测试确认通过**

```bash
cd web && bun test src/services/api/video/teamorouter-lifecycle.test.ts
```

Expected: PASS。

- [ ] **Step 5: 汇报，等待验收（不提交）**

---

### Task 3: 未声明高级字段守卫

**Files:**
- Modify: `web/src/services/api/video/payload/teamorouter-payload.test.ts`

**Interfaces:**
- Consumes: `createTeamorouterVideoBody`。
- Produces: 守卫测试，确保没有能力标志时绝不发送 elements/keyframes/camera/enhancement/video_url。

- [ ] **Step 1: 追加守卫测试**

```ts
test("未声明能力时不发送高级字段", async () => {
    const body = await createTeamorouterVideoBody({
        config: {
            ...config(),
            videoElementList: [{ name: "角色", description: "", references: [] }],
            videoMultiPrompt: [{ prompt: "a", duration: "1" }],
            videoMode: "pro",
        } as never,
        model: "seedance-2-0-text-to-video-basic",
        prompt: "p",
        spec: spec() as never,
        input: input({ firstFrame: { id: "i", name: "i.png", type: "image/png", dataUrl: "data:image/png;base64,AAAA" } }),
    });
    for (const key of ["elements", "scene_image_urls", "keyframes", "camera_trajectory", "video_url"]) {
        assert.equal(key in body, false, key);
    }
});
```

- [ ] **Step 2: 运行测试**

```bash
cd web && bun test src/services/api/video/payload/teamorouter-payload.test.ts
```

Expected: PASS。

- [ ] **Step 3: 汇报，等待验收（不提交）**

---

### Task 4: 全量回归与基线记录

**Files:**
- 无代码改动；记录测试输出。

- [ ] **Step 1: Go 全量**

```bash
go test ./... -count=1
```

Expected: 0 失败；若有既有出网/代理失败，记录为基线并在汇报中区分。

- [ ] **Step 2: 前端全量**

```bash
cd web && bun test
```

Expected: 记录通过/失败数。已知历史基线存在 TeamoRouter 绝对 URL 隔离失败（2026-11-26：962 通过 / 3 失败）；本轮若仍出现，逐条确认是否为既有隔离问题，不当作新回归。

- [ ] **Step 3: 前端 P0–P5 目标集**

```bash
cd web && bun test src/lib/teamorouter-video.test.ts src/lib/gemini.test.ts src/stores/use-video-confirmation-store.test.ts src/services/api/video/payload/teamorouter-payload.test.ts src/services/api/video/payload/teamorouter-contract.test.ts src/services/api/video/payload/teamo.test.ts src/services/api/video/remote.test.ts src/services/api/video/teamorouter-lifecycle.test.ts "src/app/(user)/video/validation.test.ts" "src/app/(user)/video/history.test.ts"
```

Expected: 0 失败。

- [ ] **Step 4: 汇报结果，不自行修复无关失败**

---

### Task 5: 文档、CHANGELOG 与交付

**Files:**
- Modify: `docs/progress/pending-test.md`（P5 后追加 P6）
- Modify: `docs/progress/todo.md`
- Modify: `CHANGELOG.md`（仅 Unreleased 版本级归纳）
- 不修改 `docs/overview/features.md`：用户尚未完成真实验收，不能提前写入正式功能说明。

- [ ] **Step 1: 更新 pending-test**

```markdown
## Teamorouter 视频 API P6：最终回归

- 已补路由注册、模拟全链路、未声明高级字段守卫测试；P0–P5 端点在 mock 下贯通。
- 真实 Seedance consent、真实报价、账号代理 quote/列表/会话、媒体过期、Drawer/弹窗交互、浅深主题与移动端仍未实测；未运行构建与 typecheck。
- 高级字段（elements/keyframes/camera/增强、`video_url` 编辑）因上游目录无能力标志未发送，保留在 todo。
```

- [ ] **Step 2: 更新 todo**

```markdown
- 【渠道】TeamoRouter 视频 P0–P6 代码与 mock 回归完成；**待真实上游契约、账号代理、真实生成与跨设备验收**；高级字段需上游目录能力标志后再补。
```

- [ ] **Step 3: 更新 CHANGELOG Unreleased**

在 `CHANGELOG.md` 的 `Unreleased` 下追加版本级归纳（不逐条照抄）：

```markdown
### 优化
- TeamoRouter 视频接入完成双域名、模型目录驱动参数、素材与高级开关、报价/consent/幂等、远端任务工作区、会话与版本链；补充协议契约与 mock 全链路回归。
```

- [ ] **Step 4: 交付说明**

向用户汇报：

- 测试数字、已知基线失败、未实测项。
- 请用户执行 `bun run typecheck` / `bun run build` 与真实凭据验收；本轮未运行构建。
- 请求提交授权；建议信息：`test(video): TeamoRouter 视频最终回归与交付` 或按文档批次单独提交。
```

