# TeamoRouter 视频 API P3（报价、consent、幂等与创建可靠性）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** TeamoRouter 视频创建前完成报价确认；遇到 `needs_consent` 时暂停并逐项确认；创建请求携带稳定 `Idempotency-Key`，网络不确定时同键重试；用户取消不产生失败任务，提交结果未知可在工作台用同一请求键安全重试。

**Architecture:** 新增 Teamorouter 合约客户端（quote 体/响应、consent 解析、幂等 POST 重试）与全局确认弹窗；创建流程由 `teamorouter-task` 编排 quote → confirm → create → consent → retry；工作台把取消映射为“已停止”，把不确定提交记录为带 key/body 的失败，并在重试时复用。画布/影视复用全局确认弹窗与取消处理；画布不确定提交的手动对账留给 P4 远端任务工作区。

**Tech Stack:** Go/Gin 代理、TypeScript、axios、zustand、antd、Bun test。

**Spec:** `docs/superpowers/specs/2026-11-29-teamorouter-video-api-design.md`

## Global Constraints

- 只覆盖 P3：quote、consent、幂等/不确定重试、429/401/400 创建语义；不改 P4 远端任务/会话 UI。
- quote 只发送官方 quote schema 声明的字段；**不发送 `prompt`/`negative_prompt`/音频参考/镜头轨迹**。quote schema 与“绑定生成设置”的差异必须在真实上游契约测试中确认，未确认前不声称完全覆盖。
- 可报价模型必须确认；quote 明确“不支持”才直接生成并提示；网络/鉴权/服务错误阻断，不静默绕过。
- `needs_consent` 必须由用户勾选三项（条款/权利/审核知情）后才重试，不自动同意。
- 不确定提交只允许用同一 `Idempotency-Key` + 同一 body 重试；禁止新 key 盲目重发。工作台保存 key/body 供重试；画布/影视的不确定提交待 P4 对账，本轮明确标注。
- 不覆盖工作区既有未提交改动；**Git 提交单独授权**。

## P3 范围决策

- 画布/影视创建同样经过 quote/consent 全局弹窗，用户取消时通过任务运行器静默中止，不把节点标红。
- 画布/影视的 **不确定提交** 会显示“结果未知”，但不会持久化重试键；P4 用远端任务/会话列表对账。工作台（视频工作台）会持久化 key/body/quote_id 并支持同键重试。
- consent 目前按官方 schema 的 `consents.seedance` 三项生成；`needs_consent` 完整响应结构官方未给出，解析器兼容 2xx 与错误响应，并以真实 Seedance consent 测试为发布门槛。

---

### Task 1: 后端 quote 代理与 `Idempotency-Key` 透传

**Files:**
- Create: `handler/video_quote.go`
- Modify: `router/router.go:66-76`
- Modify: `handler/video_task.go:124-133`
- Test: `handler/teamorouter_video_test.go`

**Interfaces:**
- Consumes: 现有 `readAIRequest`、`selectAIRequestChannel`、`resolveAIProxyPath`、`BuildModelChannelURL`、`SetModelChannelAuthHeader`、`copyAIResponse`。
- Produces: `POST /api/v1/videos/quote` 代理；创建代理向上游透传 `Idempotency-Key`。

- [ ] **Step 1: 写代理头测试（先失败）**

在 `handler/teamorouter_video_test.go` 追加（并补 `net/http/httptest` 导入）：

```go
func TestVideoProxyRequestHeadersForwardIdempotencyKey(t *testing.T) {
	source := httptest.NewRequest("POST", "https://local.invalid/api/v1/videos", nil)
	source.Header.Set("Content-Type", "application/json")
	source.Header.Set("Idempotency-Key", "teamorouter-key-1")
	target := httptest.NewRequest("POST", "https://api.teamorouter.com/v1/videos", nil)
	copyVideoRequestHeaders(source, target)
	if got := target.Header.Get("Idempotency-Key"); got != "teamorouter-key-1" {
		t.Fatalf("Idempotency-Key = %q", got)
	}
	if got := target.Header.Get("Content-Type"); got != "application/json" {
		t.Fatalf("Content-Type = %q", got)
	}
}
```

- [ ] **Step 2: 运行确认失败**

```bash
go test ./handler -run TestVideoProxyRequestHeadersForwardIdempotencyKey -count=1
```

Expected: `copyVideoRequestHeaders` 未定义。

- [ ] **Step 3: 实现代理头复制与创建透传**

在 `handler/video_task.go` 增加：

```go
func copyVideoRequestHeaders(source *http.Request, target *http.Request) {
	if contentType := strings.TrimSpace(source.Header.Get("Content-Type")); contentType != "" {
		target.Header.Set("Content-Type", contentType)
	}
	if idempotencyKey := strings.TrimSpace(source.Header.Get("Idempotency-Key")); idempotencyKey != "" {
		target.Header.Set("Idempotency-Key", idempotencyKey)
	}
}
```

把 `proxyAIVideoTaskRequest` 中：

```go
	if contentType != "" {
		request.Header.Set("Content-Type", contentType)
	}
```

替换为：

```go
	copyVideoRequestHeaders(r, request)
```

- [ ] **Step 4: 实现 quote 代理 handler**

Create `handler/video_quote.go`:

```go
package handler

import (
	"bytes"
	"net/http"
	"time"

	"github.com/jiangtejie/infinite-canvas-pro/service"
)

// AIVideoQuote 只代理报价，不创建视频任务、不扣积分。
func AIVideoQuote(w http.ResponseWriter, r *http.Request) {
	startedAt := time.Now()
	body, contentType, modelName, err := readAIRequest(r)
	if err != nil {
		Fail(w, "AI 接口请求失败")
		return
	}
	user, ok := service.UserFromContext(r.Context())
	if !ok {
		Fail(w, "未登录或权限不足")
		return
	}
	channel, _, err := selectAIRequestChannel(user, modelName, r.Header.Get("X-Model-Channel-ID"), r.Header.Get(userModelChannelHeader), true)
	if err != nil {
		failAIChannelSelect(w, err, "AI 接口请求失败")
		return
	}
	upstreamPath := resolveAIProxyPath(channel, modelName, "/videos/quote")
	request, err := http.NewRequestWithContext(r.Context(), http.MethodPost, service.BuildModelChannelURL(channel, upstreamPath), bytes.NewReader(body))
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
		Endpoint:        "/videos/quote",
		Method:          http.MethodPost,
		Model:           modelName,
		Channel:         channel,
		UserID:          user.ID,
		UserDisplayName: firstNonEmpty(user.DisplayName, user.Username),
		RequestBody:     summarizeAIRequest(body, contentType),
	}, nil)
}
```

- [ ] **Step 5: 注册路由**

在 `router/router.go` 的 `v1.POST("/videos", ...)` 之前增加：

```go
	v1.POST("/videos/quote", gin.WrapF(handler.AIVideoQuote))
```

- [ ] **Step 6: 运行 Go 目标测试**

```bash
go test ./handler ./router -run 'Video|Teamorouter' -count=1
```

Expected: PASS。若 `router` 无测试文件，至少 `go test ./handler` 通过。

- [ ] **Step 7: 汇报，等待验收（不提交）**

---

### Task 2: Teamorouter 合约客户端（quote/consent/幂等）

**Files:**
- Modify: `web/src/services/api/video/payload/teamorouter-payload.ts`（导出媒体/时长 helper）
- Create: `web/src/services/api/video/payload/teamorouter-contract.ts`
- Modify: `web/src/services/api/video/types.ts`
- Test: `web/src/services/api/video/payload/teamorouter-contract.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `/videos/quote` 代理；P2 serializer 的 URL 转换与时长 helper。
- Produces:
  - `TeamorouterQuote`、`TeamorouterConsentChallenge`、`TeamorouterRetrySubmission`。
  - `createTeamorouterQuoteBody`、`requestTeamorouterQuote`、`isTeamorouterQuoteUnsupported`。
  - `parseTeamorouterConsentChallenge`、`teamorouterConsentAttestations`。
  - `teamorouterIdempotencyKey`、`postTeamorouterVideoCreate`。
  - `VideoTaskCancelledError`、`VideoSubmissionUncertainError`、`isVideoTaskCancelledError`。

- [ ] **Step 1: 导出 P2 的媒体/时长 helper**

在 `teamorouter-payload.ts` 把：

```ts
function durationSeconds(...)
async function imageUrl(...)
async function mediaUrl(...)
```

改名并导出为：

```ts
export function teamorouterDurationSeconds(...)
export async function teamorouterImageUrl(...)
export async function teamorouterMediaUrl(...)
```

同步替换文件内调用点。

- [ ] **Step 2: 增加错误类型**

在 `types.ts` 追加：

```ts
export class VideoTaskCancelledError extends VideoRequestError {
    cancelled = true;
    constructor(message = "已取消生成") {
        super(message);
        this.name = "VideoTaskCancelledError";
    }
}

export class VideoSubmissionUncertainError extends VideoRequestError {
    idempotencyKey: string;
    requestBody: Record<string, unknown>;
    quoteId?: string;

    constructor(message: string, idempotencyKey: string, requestBody: Record<string, unknown>, quoteId?: string) {
        super(message);
        this.name = "VideoSubmissionUncertainError";
        this.idempotencyKey = idempotencyKey;
        this.requestBody = requestBody;
        this.quoteId = quoteId;
    }
}

export function isVideoTaskCancelledError(error: unknown) {
    return error instanceof VideoTaskCancelledError || Boolean((error as { cancelled?: boolean } | null)?.cancelled);
}
```

- [ ] **Step 3: 写合约测试（先失败）**

Create `teamorouter-contract.test.ts`：

```ts
import assert from "node:assert/strict";
import test from "node:test";

import axios from "axios";

import { defaultConfig, type AiConfig } from "@/stores/use-config-store";

import { normalizeTeamorouterVideoModelSpec } from "@/lib/teamorouter-video";
import { createTeamorouterQuoteBody, isTeamorouterQuoteUnsupported, parseTeamorouterConsentChallenge, postTeamorouterVideoCreate, requestTeamorouterQuote, teamorouterIdempotencyKey } from "./teamorouter-contract";

const spec = normalizeTeamorouterVideoModelSpec({ constraints: { durations: ["4s", "8s"], resolutions: ["720p", "4k"], aspect_ratios: ["16:9"], image_input: true, end_image_input: true, reference_images: true, video_input: true, audio: true, audio_configurable: true } });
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
    vquality: "4k",
    size: "16:9",
    videoGenerateAudio: "true",
    videoNegativePrompt: "x",
} as AiConfig;

test("quote 体只含官方报价字段", async () => {
    const image = { id: "i", name: "i.png", type: "image/png", dataUrl: "data:image/png;base64,AAAA" };
    const body = await createTeamorouterQuoteBody({ config, model: "m", spec, input: { references: [image], videoReferences: [{ id: "v", name: "v.mp4", type: "video/mp4", url: "https://cdn/v.mp4", durationMs: 4000 }], audioReferences: [], firstFrame: image, lastFrame: image } });
    assert.equal(body.duration, "8s");
    assert.equal(body.aspect_ratio, "16:9");
    assert.equal(body.resolution, "4k");
    assert.equal(body.audio, true);
    assert.equal(body.image_url, image.dataUrl);
    assert.equal(body.end_image_url, image.dataUrl);
    assert.deepEqual(body.reference_image_urls, [image.dataUrl]);
    assert.deepEqual(body.reference_video_urls, ["https://cdn/v.mp4"]);
    assert.equal(body.reference_video_total_duration, 4);
    assert.equal("prompt" in body, false);
    assert.equal("negative_prompt" in body, false);
});

test("解析报价响应与 unsupported 错误", async () => {
    const original = axios.defaults.adapter;
    axios.defaults.adapter = async (request) => ({ data: { quote: 0.42, quote_id: "q1", estimated: true, currency: "USD" }, status: 200, statusText: "OK", headers: {}, config: request });
    try {
        const quote = await requestTeamorouterQuote(config, { model: "m", duration: "8s" });
        assert.equal(quote.quote, 0.42);
        assert.equal(quote.quoteId, "q1");
        assert.equal(quote.estimated, true);
    } finally {
        axios.defaults.adapter = original;
    }
    const unsupported = { isAxiosError: true, response: { status: 400, data: { error: { code: "quote_not_supported", message: "quote is not supported for this model" } } } };
    assert.equal(isTeamorouterQuoteUnsupported(unsupported), true);
});

test("解析 consent 挑战并生成固定幂等键", () => {
    const challenge = parseTeamorouterConsentChallenge({ status: "needs_consent", message: "请确认条款" });
    assert.equal(challenge?.message, "请确认条款");
    const nested = parseTeamorouterConsentChallenge({ error: { code: "needs_consent", message: "请确认" } });
    assert.equal(nested?.code, "needs_consent");
    assert.equal(parseTeamorouterConsentChallenge({ error: { code: "invalid_request", message: "bad" } }), null);
    assert.equal(teamorouterIdempotencyKey("client-1"), "teamorouter-client-1");
    assert.notEqual(teamorouterIdempotencyKey(), teamorouterIdempotencyKey());
});

test("创建 POST 网络失败同键重试后成功", async () => {
    const original = axios.defaults.adapter;
    let calls = 0;
    const keys: string[] = [];
    axios.defaults.adapter = async (request) => {
        calls++;
        keys.push(String(request.headers?.["Idempotency-Key"] || ""));
        if (calls < 3) throw Object.assign(new Error("socket hang up"), { code: "ECONNRESET" });
        return { data: { id: "v1", object: "video", status: "queued" }, status: 200, statusText: "OK", headers: {}, config: request };
    };
    try {
        const data = await postTeamorouterVideoCreate(config, { model: "m", prompt: "p" }, "teamorouter-key");
        assert.deepEqual(data, { id: "v1", object: "video", status: "queued" });
        assert.equal(calls, 3);
        assert.deepEqual(keys, ["teamorouter-key", "teamorouter-key", "teamorouter-key"]);
    } finally {
        axios.defaults.adapter = original;
    }
});
```

- [ ] **Step 4: 运行确认失败**

```bash
cd web && bun test src/services/api/video/payload/teamorouter-contract.test.ts
```

Expected: 模块不存在。

- [ ] **Step 5: 实现合约客户端**

Create `teamorouter-contract.ts`:

```ts
import axios from "axios";
import { nanoid } from "nanoid";

import { boolConfig } from "@/lib/seedance-video";
import { teamorouterAspectRatioMatch, teamorouterResolutionMatch, teamorouterVideoIssue, type TeamorouterVideoModelSpec } from "@/lib/teamorouter-video";
import type { AiConfig } from "@/stores/use-config-store";

import { aiApiUrl, aiHeaders } from "../../ai-request";
import { VideoRequestError, VideoSubmissionUncertainError, type VideoReferenceInput } from "../types";
import { teamorouterDurationSeconds, teamorouterImageUrl, teamorouterMediaUrl } from "./teamorouter-payload";

export type TeamorouterQuote = { quote: number; quoteId: string; estimated: boolean; currency: string; requestedAt: number };
export type TeamorouterConsentChallenge = { code: string; message: string; policyText: string; raw: unknown };
export type TeamorouterRetrySubmission = { idempotencyKey: string; requestBody: Record<string, unknown>; quoteId?: string };

function record(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function text(...values: unknown[]) {
    return values.find((value): value is string => typeof value === "string" && Boolean(value.trim()))?.trim() || "";
}

function unwrapEnvelope(value: unknown) {
    const root = record(value);
    if (typeof root.code === "number") {
        if (root.code !== 0) throw new VideoRequestError(text(root.msg, root.message, record(root.error).message) || "报价请求失败", value);
        return root.data;
    }
    return value;
}

export async function createTeamorouterQuoteBody({ config, model, spec, input }: { config: AiConfig; model: string; spec: TeamorouterVideoModelSpec; input: Required<VideoReferenceInput> }) {
    const issue = teamorouterVideoIssue({ config, spec, prompt: "", references: input.references, videoReferences: input.videoReferences, audioReferences: input.audioReferences, firstFrame: input.firstFrame, lastFrame: input.lastFrame });
    if (issue) throw new VideoRequestError(issue);
    const seconds = teamorouterDurationSeconds(config, spec);
    const body: Record<string, unknown> = { model, duration: seconds === "auto" || seconds === "-1" ? seconds : `${seconds}s` };
    const ratio = teamorouterAspectRatioMatch(spec, config.size);
    if (ratio) body.aspect_ratio = ratio;
    const resolution = teamorouterResolutionMatch(spec, config.vquality);
    if (resolution) body.resolution = resolution;
    if (spec.audioConfigurable) body.audio = boolConfig(config.videoGenerateAudio, false);
    const first = input.firstFrame || (!spec.referenceImages && spec.imageInput ? input.references[0] : null);
    if (first) body.image_url = await teamorouterImageUrl(first);
    if (input.lastFrame) body.end_image_url = await teamorouterImageUrl(input.lastFrame);
    if (spec.referenceImages && input.references.length) body.reference_image_urls = await Promise.all(input.references.map(teamorouterImageUrl));
    if (input.videoReferences.length) {
        body.reference_video_urls = await Promise.all(input.videoReferences.map((video) => teamorouterMediaUrl(video, 50 * 1024 * 1024, "参考视频")));
        const totalMs = input.videoReferences.reduce((sum, video) => sum + (video.durationMs || 0), 0);
        if (totalMs > 0) body.reference_video_total_duration = totalMs / 1000;
    }
    return body;
}

export async function requestTeamorouterQuote(config: AiConfig, body: Record<string, unknown>, signal?: AbortSignal): Promise<TeamorouterQuote> {
    const response = await axios.post(aiApiUrl(config, "/videos/quote"), body, { headers: aiHeaders(config), signal, timeout: 60_000 });
    const data = record(unwrapEnvelope(response.data));
    if (typeof data.quote !== "number" || !text(data.quote_id)) throw new VideoRequestError("报价接口没有返回有效金额");
    return { quote: data.quote, quoteId: text(data.quote_id), estimated: data.estimated === true, currency: text(data.currency) || "USD", requestedAt: Date.now() };
}

export function isTeamorouterQuoteUnsupported(error: unknown) {
    if (!axios.isAxiosError(error) || error.response?.status !== 400) return false;
    const payload = record(error.response.data);
    const errorRecord = record(payload.error);
    const message = text(errorRecord.message, payload.message, payload.msg);
    const code = text(errorRecord.code, payload.code);
    return /quote/i.test(`${code} ${message}`) && /(not supported|unsupported|unavailable|不支持)/i.test(`${code} ${message}`);
}

export function parseTeamorouterConsentChallenge(value: unknown): TeamorouterConsentChallenge | null {
    const root = record(value);
    const nested = record(root.data);
    const error = record(root.error);
    const errorNested = record(nested.error);
    const code = text(error.code, errorNested.code, root.code, nested.code);
    const status = text(root.status, nested.status);
    const needs = "needs_consent" in root || "needs_consent" in nested || code === "needs_consent" || status === "needs_consent";
    if (!needs) return null;
    const message = text(error.message, errorNested.message, root.message, nested.message) || "上游要求确认后才能继续生成";
    const policyText = text(root.policy, root.terms, nested.policy, nested.terms, record(root.needs_consent).message, record(nested.needs_consent).message);
    return { code: code || "needs_consent", message, policyText, raw: value };
}

export function teamorouterConsentAttestations() {
    return {
        seedance: {
            confirmed_terms_and_privacy: true,
            confirmed_legal_right: true,
            confirmed_screening_acknowledged: true,
        },
    };
}

export function teamorouterIdempotencyKey(clientTaskId?: string) {
    return `teamorouter-${text(clientTaskId) || nanoid()}`;
}

function wait(ms: number, signal?: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, ms);
        signal?.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(signal.reason);
        }, { once: true });
    });
}

function retryAfterMs(error: unknown) {
    if (!axios.isAxiosError(error)) return 0;
    const value = error.response?.headers?.["retry-after"];
    const seconds = Number(value);
    return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 30) * 1000 : 0;
}

export async function postTeamorouterVideoCreate(config: AiConfig, body: Record<string, unknown>, idempotencyKey: string, signal?: AbortSignal) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
            const response = await axios.post(aiApiUrl(config, "/videos"), body, { headers: { ...aiHeaders(config), "Idempotency-Key": idempotencyKey }, signal });
            return response.data;
        } catch (error) {
            const status = axios.isAxiosError(error) ? error.response?.status || 0 : 0;
            if (status === 429) {
                await wait(retryAfterMs(error) || 1500 * (attempt + 1), signal);
                continue;
            }
            if (status && status < 500) throw error;
            if (attempt < 2) {
                await wait(1000 * (attempt + 1), signal);
                continue;
            }
            throw new VideoSubmissionUncertainError("提交结果未知，请使用同一请求重试", idempotencyKey, body, typeof body.quote_id === "string" ? body.quote_id : undefined);
        }
    }
    throw new VideoSubmissionUncertainError("提交结果未知，请使用同一请求重试", idempotencyKey, body, typeof body.quote_id === "string" ? body.quote_id : undefined);
}
```

- [ ] **Step 6: 运行合约测试确认通过**

```bash
cd web && bun test src/services/api/video/payload/teamorouter-contract.test.ts
```

Expected: PASS。

- [ ] **Step 7: 汇报，等待验收（不提交）**

---

### Task 3: 全局确认弹窗与状态

**Files:**
- Create: `web/src/stores/use-video-confirmation-store.ts`
- Create: `web/src/components/video-confirmation-host.tsx`
- Modify: `web/src/components/layout/app-providers.tsx:34-46`
- Test: `web/src/stores/use-video-confirmation-store.test.ts`

**Interfaces:**
- Consumes: Task 2 的 `TeamorouterQuote`、`TeamorouterConsentChallenge`。
- Produces: `useVideoConfirmationStore`、`VideoConfirmationHost`；`requestQuote` / `requestConsent` 返回 `Promise<boolean>`，`notify` 显示一次性提示。

- [ ] **Step 1: 写 store 测试（先失败）**

Create `use-video-confirmation-store.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";

import { useVideoConfirmationStore } from "./use-video-confirmation-store";

test("报价与 consent 请求通过 settle 解析", async () => {
    const quote = { quote: 1.25, quoteId: "q1", estimated: false, currency: "USD", requestedAt: Date.now() };
    const pending = useVideoConfirmationStore.getState().requestQuote({ quote, model: "m", duration: "5s", resolution: "720p", ratio: "16:9" });
    assert.equal(useVideoConfirmationStore.getState().request?.kind, "quote");
    useVideoConfirmationStore.getState().settle(true);
    assert.equal(await pending, true);
    const consent = useVideoConfirmationStore.getState().requestConsent({ code: "needs_consent", message: "确认", policyText: "", raw: {} });
    useVideoConfirmationStore.getState().settle(false);
    assert.equal(await consent, false);
});
```

- [ ] **Step 2: 运行确认失败**

```bash
cd web && bun test src/stores/use-video-confirmation-store.test.ts
```

Expected: 模块不存在。

- [ ] **Step 3: 实现 store**

Create `use-video-confirmation-store.ts`:

```ts
"use client";

import { create } from "zustand";

import type { TeamorouterConsentChallenge, TeamorouterQuote } from "@/services/api/video/payload/teamorouter-contract";

type QuotePrompt = { quote: TeamorouterQuote; model: string; duration: string; resolution: string; ratio: string };
type Request =
    | { kind: "quote"; prompt: QuotePrompt; resolve: (value: boolean) => void }
    | { kind: "consent"; challenge: TeamorouterConsentChallenge; resolve: (value: boolean) => void };

type State = {
    request: Request | null;
    notice: string | null;
    requestQuote: (prompt: QuotePrompt) => Promise<boolean>;
    requestConsent: (challenge: TeamorouterConsentChallenge) => Promise<boolean>;
    settle: (value: boolean) => void;
    notify: (message: string) => void;
    clearNotice: () => void;
};

export const useVideoConfirmationStore = create<State>((set, get) => ({
    request: null,
    notice: null,
    requestQuote: (prompt) => new Promise((resolve) => {
        get().request?.resolve(false);
        set({ request: { kind: "quote", prompt, resolve } });
    }),
    requestConsent: (challenge) => new Promise((resolve) => {
        get().request?.resolve(false);
        set({ request: { kind: "consent", challenge, resolve } });
    }),
    settle: (value) => set((state) => {
        state.request?.resolve(value);
        return { request: null };
    }),
    notify: (message) => set({ notice: message }),
    clearNotice: () => set({ notice: null }),
}));
```

- [ ] **Step 4: 实现全局弹窗**

Create `video-confirmation-host.tsx`:

```tsx
"use client";

import { useEffect, useState } from "react";
import { App, Button, Checkbox, Modal, Tag, Typography } from "antd";

import { useVideoConfirmationStore } from "@/stores/use-video-confirmation-store";

export function VideoConfirmationHost() {
    const { message } = App.useApp();
    const request = useVideoConfirmationStore((state) => state.request);
    const notice = useVideoConfirmationStore((state) => state.notice);
    const settle = useVideoConfirmationStore((state) => state.settle);
    const clearNotice = useVideoConfirmationStore((state) => state.clearNotice);
    const [checks, setChecks] = useState([false, false, false]);

    useEffect(() => {
        if (!notice) return;
        message.info(notice);
        clearNotice();
    }, [clearNotice, message, notice]);

    useEffect(() => {
        if (request?.kind === "consent") setChecks([false, false, false]);
    }, [request]);

    const quote = request?.kind === "quote" ? request.prompt : null;
    const consent = request?.kind === "consent" ? request.challenge : null;
    const consentReady = checks.every(Boolean);
    const toggle = (index: number, checked: boolean) => setChecks((value) => value.map((item, current) => current === index ? checked : item));

    return (
        <>
            <Modal
                open={Boolean(quote)}
                title="确认生成费用"
                centered
                mask={{ closable: false }}
                destroyOnHidden
                onCancel={() => settle(false)}
                footer={[
                    <Button key="cancel" size="large" onClick={() => settle(false)}>取消</Button>,
                    <Button key="ok" size="large" type="primary" onClick={() => settle(true)}>确认生成</Button>,
                ]}
            >
                {quote ? (
                    <div className="space-y-3">
                        <div className="text-2xl font-semibold">{quote.quote.currency} {quote.quote.toFixed(4)}</div>
                        {quote.quote.estimated ? <Tag color="gold">估算价格</Tag> : null}
                        <Typography.Text type="secondary">{quote.model} · {quote.duration}{quote.resolution ? ` · ${quote.resolution}` : ""}{quote.ratio ? ` · ${quote.ratio}` : ""}</Typography.Text>
                        <Typography.Paragraph type="secondary" className="!mb-0">确认后才会创建视频任务并按上游报价扣费。</Typography.Paragraph>
                    </div>
                ) : null}
            </Modal>
            <Modal
                open={Boolean(consent)}
                title="提交前需要确认"
                centered
                width={560}
                mask={{ closable: false }}
                destroyOnHidden
                onCancel={() => settle(false)}
                footer={[
                    <Button key="cancel" size="large" onClick={() => settle(false)}>取消</Button>,
                    <Button key="ok" size="large" type="primary" disabled={!consentReady} onClick={() => settle(true)}>同意并继续</Button>,
                ]}
            >
                {consent ? (
                    <div className="space-y-4">
                        <Typography.Paragraph className="!mb-0">{consent.message}</Typography.Paragraph>
                        {consent.policyText ? <div className="max-h-48 overflow-auto rounded-lg border p-3 text-xs whitespace-pre-wrap">{consent.policyText}</div> : null}
                        <Checkbox checked={checks[0]} onChange={(event) => toggle(0, event.target.checked)}>我已阅读并同意当前服务条款与隐私政策</Checkbox>
                        <Checkbox checked={checks[1]} onChange={(event) => toggle(1, event.target.checked)}>我确认有权使用所提交的图片、视频和音频素材</Checkbox>
                        <Checkbox checked={checks[2]} onChange={(event) => toggle(2, event.target.checked)}>我知悉提交素材可能被审核</Checkbox>
                    </div>
                ) : null}
            </Modal>
        </>
    );
}
```

- [ ] **Step 5: 挂载到全局 Provider**

`app-providers.tsx` 导入 `VideoConfirmationHost`，放在 `ClientRootInit` 之后：

```tsx
<QueryClientProvider client={queryClient}>
    <ClientRootInit>{children}</ClientRootInit>
    <VideoConfirmationHost />
</QueryClientProvider>
```

- [ ] **Step 6: 运行 store 测试**

```bash
cd web && bun test src/stores/use-video-confirmation-store.test.ts
```

Expected: PASS。

- [ ] **Step 7: 汇报 UI 未实测项，等待验收（不提交）**

说明：弹窗视觉、移动端、浅/深主题未实测；本轮不运行构建。

---

### Task 4: 创建流程编排（quote → consent → 同键重试）

**Files:**
- Create: `web/src/services/api/video/teamorouter-task.ts`
- Modify: `web/src/services/api/video/tasks.ts:35-84`
- Modify: `web/src/services/api/video/types.ts:13-15`
- Test: 追加 `web/src/services/api/video/payload/teamorouter-contract.test.ts`（流程测试可放同文件）

**Interfaces:**
- Consumes: Task 2 合约客户端、Task 3 确认 store、P2 serializer、现有 `unwrapVideoResponseForConfig`。
- Produces: `createTeamorouterVideoTaskFlow({config, model, body, input, options, startedAt}): Promise<{task: VideoResponse; requestBody: Record<string,unknown>; idempotencyKey: string}>`。
- `VideoTaskCreateOptions` 增加 `idempotencyKey?`、`retrySubmission?`；`CreatedVideoGenerationTask` 增加 `idempotencyKey?: string`。

- [ ] **Step 1: 扩展 Types**

`types.ts`：

```ts
import type { TeamorouterRetrySubmission } from "./payload/teamorouter-contract";
...
export type CreatedVideoGenerationTask = { task: VideoResponse; pollId: string; startedAt: number; requestBody: unknown; idempotencyKey?: string };
export type VideoTaskCreateOptions = { signal?: AbortSignal; onServerTask?: () => void; clientTaskId?: string; source?: "video-workbench" | "canvas"; sourceId?: string; idempotencyKey?: string; retrySubmission?: TeamorouterRetrySubmission };
```

- [ ] **Step 2: 写流程测试（先失败）**

在 `teamorouter-contract.test.ts` 追加：

```ts
import { useVideoConfirmationStore } from "@/stores/use-video-confirmation-store";
import { createTeamorouterVideoTaskFlow } from "../teamorouter-task";

test("创建流程先报价确认再带 quote_id 创建，取消则不创建", async () => {
    const original = axios.defaults.adapter;
    const calls: Array<{ url?: string; body?: Record<string, unknown>; key?: string }> = [];
    axios.defaults.adapter = async (request) => {
        const body = typeof request.data === "string" ? JSON.parse(request.data) : request.data;
        calls.push({ url: request.url, body, key: String(request.headers?.["Idempotency-Key"] || "") });
        if (String(request.url).includes("/videos/quote")) return { data: { quote: 1, quote_id: "q1", estimated: false, currency: "USD" }, status: 200, statusText: "OK", headers: {}, config: request };
        return { data: { id: "v1", object: "video", status: "queued" }, status: 200, statusText: "OK", headers: {}, config: request };
    };
    const unsubscribe = useVideoConfirmationStore.subscribe((state) => {
        if (state.request?.kind === "quote") state.request.resolve(true);
    });
    try {
        const local = { ...config, channelMode: "local", baseUrl: "https://api.teamorouter.com", apiKey: "k", localChannels: [{ id: "teamo", protocol: "openai", name: "teamo", baseUrl: "https://api.teamorouter.com", apiKey: "k", models: ["m"], videoModelSpecs: { m: { durations: ["8s"], resolutions: ["4k"], aspectRatios: ["16:9"], imageInput: true, endImageInput: false, referenceImages: false, videoInput: false, audioInput: false, audio: false, audioConfigurable: false } } }], activeChannelId: "teamo", videoChannelId: "teamo" } as AiConfig;
        const created = await createTeamorouterVideoTaskFlow({ config: local, model: "m", body: { model: "m", prompt: "p", seconds: "8", size: "3840x2160" }, input: { references: [], videoReferences: [], audioReferences: [], firstFrame: null, lastFrame: null }, options: { clientTaskId: "client-1" }, startedAt: Date.now() });
        assert.equal(created.task.id, "v1");
        assert.equal(calls[1]?.body?.quote_id, "q1");
        assert.equal(calls[1]?.key, "teamorouter-client-1");
    } finally {
        unsubscribe();
        axios.defaults.adapter = original;
    }
});
```

- [ ] **Step 3: 运行确认失败**

```bash
cd web && bun test src/services/api/video/payload/teamorouter-contract.test.ts
```

Expected: `teamorouter-task` 模块不存在。

- [ ] **Step 4: 实现编排**

Create `teamorouter-task.ts`:

```ts
import axios from "axios";

import { teamorouterVideoSpec } from "@/lib/teamorouter-video";
import { useVideoConfirmationStore } from "@/stores/use-video-confirmation-store";
import type { AiConfig } from "@/stores/use-config-store";

import { unwrapVideoResponseForConfig } from "./response";
import { VideoRequestError, VideoTaskCancelledError, isVideoTaskCancelledError, type VideoReferenceInput } from "./types";
import { createTeamorouterQuoteBody, isTeamorouterQuoteUnsupported, parseTeamorouterConsentChallenge, postTeamorouterVideoCreate, requestTeamorouterQuote, teamorouterConsentAttestations, teamorouterIdempotencyKey, type TeamorouterConsentChallenge, type TeamorouterQuote } from "./payload/teamorouter-contract";

async function requestAndConfirmQuote({ config, model, input, signal }: { config: AiConfig; model: string; input: Required<VideoReferenceInput>; signal?: AbortSignal }) {
    const spec = teamorouterVideoSpec(config, model);
    if (!spec) return null;
    const quoteBody = await createTeamorouterQuoteBody({ config, model, spec, input });
    try {
        const quote = await requestTeamorouterQuote(config, quoteBody, signal);
        const accepted = await useVideoConfirmationStore.getState().requestQuote({ quote, model, duration: String(quoteBody.duration || ""), resolution: String(quoteBody.resolution || ""), ratio: String(quoteBody.aspect_ratio || "") });
        if (!accepted) throw new VideoTaskCancelledError();
        return quote;
    } catch (error) {
        if (isVideoTaskCancelledError(error)) throw error;
        if (isTeamorouterQuoteUnsupported(error)) {
            useVideoConfirmationStore.getState().notify("该模型暂未提供报价，已直接生成");
            return null;
        }
        throw error;
    }
}

async function confirmConsent({ config, model, body, challenge, quote, input, signal }: { config: AiConfig; model: string; body: Record<string, unknown>; challenge: TeamorouterConsentChallenge; quote: TeamorouterQuote | null; input: Required<VideoReferenceInput>; signal?: AbortSignal }) {
    const accepted = await useVideoConfirmationStore.getState().requestConsent(challenge);
    if (!accepted) throw new VideoTaskCancelledError();
    let next = { ...body, consents: teamorouterConsentAttestations() };
    if (quote && Date.now() - quote.requestedAt > 10 * 60_000) {
        const refreshed = await requestAndConfirmQuote({ config, model, input, signal });
        next = { ...next };
        if (refreshed) next.quote_id = refreshed.quoteId;
        else delete next.quote_id;
    }
    return next;
}

export async function createTeamorouterVideoTaskFlow({ config, model, body, input, options, startedAt }: { config: AiConfig; model: string; body: Record<string, unknown>; input: Required<VideoReferenceInput>; options: { signal?: AbortSignal; clientTaskId?: string; idempotencyKey?: string; retrySubmission?: { idempotencyKey: string; requestBody: Record<string, unknown>; quoteId?: string } }; startedAt: number }) {
    if (options.retrySubmission) {
        const submitted = await submitWithConsent(config, model, options.retrySubmission.requestBody, options.retrySubmission.idempotencyKey, null, input, options.signal);
        return { task: submitted.task, requestBody: submitted.requestBody, idempotencyKey: submitted.idempotencyKey };
    }
    const idempotencyKey = options.idempotencyKey || teamorouterIdempotencyKey(options.clientTaskId);
    const quote = await requestAndConfirmQuote({ config, model, input, signal: options.signal });
    const submitBody = quote ? { ...body, quote_id: quote.quoteId } : body;
    const submitted = await submitWithConsent(config, model, submitBody, idempotencyKey, quote, input, options.signal);
    return { task: submitted.task, requestBody: submitted.requestBody, idempotencyKey: submitted.idempotencyKey };
}

async function submitWithConsent(config: AiConfig, model: string, initialBody: Record<string, unknown>, idempotencyKey: string, quote: TeamorouterQuote | null, input: Required<VideoReferenceInput>, signal?: AbortSignal) {
    let body = initialBody;
    let key = idempotencyKey;
    for (let round = 0; round < 3; round += 1) {
        try {
            const payload = await postTeamorouterVideoCreate(config, body, key, signal);
            const challenge = parseTeamorouterConsentChallenge(payload);
            if (challenge) {
                body = await confirmConsent({ config, model, body, challenge, quote, input, signal });
                key = teamorouterIdempotencyKey();
                continue;
            }
            return { task: unwrapVideoResponseForConfig(config, model, payload), requestBody: body, idempotencyKey: key };
        } catch (error) {
            if (isVideoTaskCancelledError(error)) throw error;
            const challenge = parseTeamorouterConsentChallenge(axios.isAxiosError(error) ? error.response?.data : error);
            if (!challenge) throw error;
            body = await confirmConsent({ config, model, body, challenge, quote, input, signal });
            key = teamorouterIdempotencyKey();
        }
    }
    throw new VideoRequestError("上游多次要求确认，已停止创建");
}
```

注意：`submitWithConsent` 里 `unwrapVideoResponseForConfig` 接收的 payload 可能是 `{code:...}` 包装；现有函数可处理。

- [ ] **Step 5: 接入 `tasks.ts`**

在 `tasks.ts` 导入：

```ts
import { createTeamorouterVideoTaskFlow } from "./teamorouter-task";
import { isVideoTaskCancelledError, VideoSubmissionUncertainError } from "./types";
```

在 `createVideoGenerationTask` 中，把 `const body = await createVideoRequestBody(...)` 前保存：

```ts
const normalizedInput = normalizeVideoReferenceInput(references);
const body = await createVideoRequestBody(requestConfig, model, systemPrompt ? `${systemPrompt}\n\n${prompt}` : prompt, normalizedInput);
```

在 `try` 内、`directProvider` 分支之后增加 Teamo 分支：

```ts
        if (teamoVideo) {
            const createdTeamo = await createTeamorouterVideoTaskFlow({ config: requestConfig, model, body, input: normalizedInput, options: createOptions, startedAt });
            refreshRemoteUser(config);
            const task = await syncGeneratedVideo(createdTeamo.task, config);
            if (typeof task.progress === "number") onProgress?.(task.progress, task);
            return { task, pollId: videoPollId(model, task), startedAt, requestBody: createdTeamo.requestBody, idempotencyKey: createdTeamo.idempotencyKey };
        }
```

外层 `catch` 在 `readAxiosError` 之前增加：

```ts
        if (isVideoTaskCancelledError(error) || error instanceof VideoSubmissionUncertainError) {
            const { message: logMessage } = readAxiosError(error, "视频生成失败");
            void writeVideoAICallLog(config, model, "/videos", "POST", startedAt, axios.isAxiosError(error) ? error.response?.status || 0 : 0, stringifyLogPayload(summarizeVideoRequestBody(body)), stringifyLogPayload(error), logMessage);
            throw error;
        }
```

`readAxiosError` 与 `axios` 已在 `tasks.ts` 使用，无需新增导入。

- [ ] **Step 6: 运行流程测试**

```bash
cd web && bun test src/services/api/video/payload/teamorouter-contract.test.ts
```

Expected: PASS；quote 调用与 create 调用各一次，create 带 `quote_id` 和稳定 key。

- [ ] **Step 7: 汇报，等待验收（不提交）**

---

### Task 5: 工作台取消与“待确认”重试

**Files:**
- Modify: `web/src/app/(user)/video/task-types.ts:10-21`
- Modify: `web/src/app/(user)/video/history.ts:41-94`、`570-633`
- Modify: `web/src/app/(user)/video/hooks/use-video-generation.ts:69-88`
- Modify: `web/src/app/(user)/video/page.tsx:641-651`、`852-861`

**Interfaces:**
- Consumes: Task 4 的 `VideoTaskCancelledError`、`VideoSubmissionUncertainError`、`retrySubmission`。
- Produces: `GenerationResult/GenerationLog` 新字段 `errorCode/idempotencyKey/requestBody/quoteId`；取消映射为“已停止”；不确定提交重试复用 key/body。

- [ ] **Step 1: 扩展任务类型**

`task-types.ts` 的 `VideoGenerationSnapshot` 增加：

```ts
    retrySubmission?: { idempotencyKey: string; requestBody: Record<string, unknown>; quoteId?: string };
```

- [ ] **Step 2: 扩展历史类型与 normalize**

`history.ts` 的 `GenerationResult` 和 `GenerationLog` 增加：

```ts
    errorCode?: "submission_uncertain";
    idempotencyKey?: string;
    requestBody?: Record<string, unknown>;
    quoteId?: string;
```

`createResultFromLog` 增加：

```ts
        errorCode: log.errorCode,
        idempotencyKey: log.idempotencyKey,
        requestBody: log.requestBody,
        quoteId: log.quoteId,
```

`normalizeLog` 返回对象增加：

```ts
        errorCode: log.errorCode,
        idempotencyKey: log.idempotencyKey,
        requestBody: log.requestBody,
        quoteId: log.quoteId,
```

`serializeLog` 已使用展开，无需改。

- [ ] **Step 3: 处理取消与不确定提交**

`use-video-generation.ts` 导入：

```ts
import { isVideoTaskCancelledError, VideoSubmissionUncertainError } from "@/services/api/video";
```

在 `runVideoTask` 的 `catch` 内、`if (!active()) throw error;` 之后增加：

```ts
            if (isVideoTaskCancelledError(error)) {
                const nextLog = { ...pendingLog, status: "已停止" as const, durationMs: Date.now() - pendingLog.createdAt, lastPolledAt: Date.now(), error: undefined, errorDetail: undefined };
                await saveGenerationLog(nextLog, active);
                if (!active()) return nextLog;
                await persistVideoLog(nextLog);
                setResults((value) => updateResultByLogId(value, pendingLog.id, { status: "stopped", error: undefined, errorDetail: undefined }));
                return nextLog;
            }
            const uncertain = error instanceof VideoSubmissionUncertainError;
```

失败 `nextLog` 增加：

```ts
                ...(uncertain ? { errorCode: "submission_uncertain" as const, idempotencyKey: error.idempotencyKey, requestBody: error.requestBody, quoteId: error.quoteId } : {}),
```

结果 patch 增加：

```ts
...(uncertain ? { errorCode: "submission_uncertain" as const, idempotencyKey: error.idempotencyKey, requestBody: error.requestBody, quoteId: error.quoteId } : {}),
```

并把调用 `createVideoGenerationTask` 的 options 增加：

```ts
retrySubmission: snapshot.retrySubmission,
```

- [ ] **Step 4: 重试复用 key/body**

在 `page.tsx` 的 `retryResult` 与 `retryGenerationLog` 中，把：

```ts
const snapshot = buildRequestSnapshot({...});
if (!snapshot) return;
```

改为：

```ts
const baseSnapshot = buildRequestSnapshot({...});
if (!baseSnapshot) return;
const retrySubmission = result.errorCode === "submission_uncertain" && result.idempotencyKey && result.requestBody
    ? { idempotencyKey: result.idempotencyKey, requestBody: result.requestBody, quoteId: result.quoteId }
    : undefined;
const snapshot = { ...baseSnapshot, retrySubmission };
```

`retryGenerationLog` 用 `log` 的字段同理。

- [ ] **Step 5: 写历史归一化测试**

在 `history.test.ts` 追加：

```ts
test("uncertain submission fields survive normalize", async () => {
    const normalized = await normalizeLog({ id: "l1", status: "失败", errorCode: "submission_uncertain", idempotencyKey: "teamorouter-k", requestBody: { model: "m" }, quoteId: "q1" });
    assert.equal(normalized.errorCode, "submission_uncertain");
    assert.equal(normalized.idempotencyKey, "teamorouter-k");
    assert.deepEqual(normalized.requestBody, { model: "m" });
    assert.equal(normalized.quoteId, "q1");
});
```

（若测试文件未导入 `normalizeLog`，补导入。）

- [ ] **Step 6: 运行目标测试**

```bash
cd web && bun test src/app/\(user\)/video/history.test.ts src/services/api/video/payload/teamorouter-contract.test.ts
```

Expected: PASS。

- [ ] **Step 7: 汇报，等待验收（不提交）**

---

### Task 6: 画布/影视取消静默处理

**Files:**
- Modify: `web/src/app/(user)/canvas/[id]/hooks/use-canvas-task-runner.ts:40-43`

**Interfaces:**
- Consumes: `isVideoTaskCancelledError`。
- Produces: 用户取消 quote/consent 时中止 run，调用方的 `isNodeTaskActive` 检查跳过错误标记。

- [ ] **Step 1: 在任务运行器识别取消**

`use-canvas-task-runner.ts` 导入：

```ts
import { isVideoTaskCancelledError } from "@/services/api/video";
```

把 error handler 改为：

```ts
        }).then((task) => rememberNodeTask(nodeId, id, task), (error) => {
            if (isVideoTaskCancelledError(error)) {
                run.controller.abort();
                throw error;
            }
            if (!nodeTaskRunsRef.current.get(`${nodeId}:${id}`)?.task) rememberNodeTask(nodeId, id, { id, source: run.backend === "workflow" ? "workflow" : undefined, status: "failed", error: { message: errorMessage(error, "生成失败") } });
            throw error;
        });
```

- [ ] **Step 2: 运行画布任务相关目标测试**

```bash
cd web && bun test src/app/\(user\)/canvas/\[id\]/lib/canvas-task-helpers.test.ts
```

若该测试文件不存在，运行：

```bash
cd web && bun test src/app/\(user\)/canvas/\[id\]/lib
```

Expected: 现有画布 lib 测试通过。

- [ ] **Step 3: 汇报未实测项**

说明：画布/影视 quote/consent 弹窗、取消后节点状态、真实并发任务未实测；不确定提交依赖 P4 对账。

---

### Task 7: P3 回归、文档同步与交付

**Files:**
- Modify: `docs/progress/pending-test.md`（P2 小节后追加 P3）
- Modify: `docs/progress/todo.md:44`
- Verify: 前后端目标回归

- [ ] **Step 1: 运行 Go 相关回归**

```bash
go test ./handler ./router -count=1
```

若 router 无测试文件，至少 handler 通过。

- [ ] **Step 2: 运行前端目标回归**

```bash
cd web && bun test src/services/api/video/payload/teamorouter-contract.test.ts src/stores/use-video-confirmation-store.test.ts src/app/\(user\)/video/history.test.ts src/services/api/video/payload/teamorouter-payload.test.ts src/services/api/video/payload/teamo.test.ts src/lib/teamorouter-video.test.ts
```

Expected: 0 失败。

- [ ] **Step 3: 更新 pending-test**

在 `docs/progress/pending-test.md` 的 P2 小节后插入：

```markdown
## Teamorouter 视频 API P3：报价、consent 与幂等

- 可报价模型创建前展示 USD 金额与估算标记，用户确认后才提交；quote 明确不支持时提示并直接生成，网络/鉴权错误仍阻断。
- `needs_consent` 暂停创建并要求逐项勾选条款、素材权利与审核知情；未同意不创建。
- TeamoRouter 创建携带 `Idempotency-Key`，网络不确定时同键重试；工作台失败记录保存 key/body/quote_id，重试复用同一请求。账号代理新增 `/api/v1/videos/quote` 代理并透传幂等头。
- 工作台取消报价/consent 映射为“已停止”；画布/影视取消静默中止节点，不标红；画布/影视不确定提交的手动对账留待 P4。
- 未实测：真实 Seedance consent 响应、真实报价、账号代理 quote、工作台/画布/影视弹窗与取消、浅/深主题与移动端；本轮未运行构建。
```

- [ ] **Step 4: 更新 todo**

```markdown
- 【渠道】TeamoRouter 视频已适配双域名、P1 目录、P2 参数/素材与 P3 报价/consent/幂等；**待真实 Seedance consent 与报价契约验收**；剩余 P4–P6：远端任务对账、会话、高级字段。
```

- [ ] **Step 5: 汇总并请求提交授权**

建议信息：`feat(video): Teamorouter 报价与幂等创建流程`。
