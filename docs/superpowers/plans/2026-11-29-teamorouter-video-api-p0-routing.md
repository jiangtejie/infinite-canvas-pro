# TeamoRouter 视频 API P0（路由与认证）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 TeamoRouter 官方 `teamorouter.com` 与历史 `teamorouter.ai` 域名在前后端都被精确识别，视频创建/轮询/下载/代理/目录发现走同一套 `/v1/videos` 契约与 Bearer 认证。

**Architecture:** 只改识别与 URL 归一化两处公共入口（前端 `lib/gemini.ts` + `buildApiUrl`，后端 `service/gemini.go`），现有 TeamoRouter 视频适配器、代理协议表和模型发现逻辑通过既有 `IsTeamorouterBaseURL` 判断自动获得新域名支持；再用测试锁定前端直连 URL、后端代理路径和鉴权行为。

**Tech Stack:** Next.js + TypeScript（Bun test）、Go + Gin（go test）。

**Spec:** `docs/superpowers/specs/2026-11-29-teamorouter-video-api-design.md`

## Global Constraints

- 本计划只覆盖规格中的 **P0 路由与认证**；P1–P6（目录能力、参数/素材、报价/幂等、远端任务、会话、回归）在 P0 验收后另行编写计划。
- 精确 hostname 匹配：允许 `teamorouter.ai` / `teamorouter.com` 根域及其子域；禁止包含式匹配，`teamorouter.ai.example.com`、`teamorouter.com.attacker.test`、非法 URL 必须返回 false。
- 不新增数据库表，不改渠道配置结构。
- 不覆盖工作区已有未提交改动：`web/src/services/api/video/media.ts`、`media.test.ts`、`response.ts`、`web/src/services/request-timeout.ts` 及其他画布/首页文件必须原样保留。
- 按项目约定：不主动执行前端构建；前端只跑目标测试；Go 改动完成后跑全量 `go test ./...`。
- 每次文件修改在任务内完成并报告；**Git 提交必须单独获得用户授权**，计划内不自动 commit。
- 前端全量 `bun test` 存在已知 3 条 TeamoRouter 用例隔离失败（2026-11-26 基线：962 通过 / 3 失败）；只跑目标文件时 11/11 通过。不得把该已知失败当成本次回归。

---

### Task 1: 前端 TeamoRouter 双域名与视频 URL 归一化

**Files:**
- Create: `web/src/lib/gemini.test.ts`
- Modify: `web/src/lib/gemini.ts:6-13`
- Modify: `web/src/stores/use-config-store.ts:516-522`
- Test: `web/src/services/api/video/payload/teamo.test.ts`（文件末尾追加用例）

**Interfaces:**
- Consumes: 现有 `isTeamorouterBaseUrl(baseUrl: string): boolean`、`buildApiUrl(baseUrl: string, path: string): string`、`isTeamoVideoConfig(config: AiConfig): boolean`、`aiVideoPollUrl(config: AiConfig, model: string, id: string): string`。
- Produces: 同名函数签名不变；`isTeamorouterBaseUrl` 与 `buildApiUrl` 新增对 `teamorouter.com` 及 `/v1beta` 基础地址的支持。

- [ ] **Step 1: 新建前端 host 识别测试（先失败）**

Create `web/src/lib/gemini.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";

import { isTeamorouterBaseUrl } from "./gemini";

test("识别 TeamoRouter 官方与历史域名", () => {
    for (const url of [
        "https://api.teamorouter.ai",
        "https://api.teamorouter.ai/v1beta",
        "https://api.teamorouter.com",
        "https://api.teamorouter.com/v1",
        "https://TEAMOROUTER.COM",
    ]) {
        assert.equal(isTeamorouterBaseUrl(url), true, url);
    }
    for (const url of [
        "https://generativelanguage.googleapis.com",
        "https://teamorouter.ai.example.com",
        "https://teamorouter.com.attacker.test",
        "not a url",
    ]) {
        assert.equal(isTeamorouterBaseUrl(url), false, url);
    }
});
```

- [ ] **Step 2: 在 `teamo.test.ts` 末尾追加官方域名路由测试（先失败）**

Append to `web/src/services/api/video/payload/teamo.test.ts`:

```ts
test("官方 teamorouter.com 命中视频路由并把 /v1beta 基础地址归一到 /v1", async () => {
    const official = config({ baseUrl: "https://api.teamorouter.com/v1beta" });
    assert.equal(isTeamoVideoConfig(official), true);
    assert.equal(aiVideoPollUrl(official, "m", "vid_1"), "https://api.teamorouter.com/v1/videos/vid_1");
    const body = await createVideoRequestBody(official, "m", "p", emptyInput);
    assert.equal(body instanceof FormData, false);
    assert.equal((body as Record<string, unknown>).size, "1280x720");
});

test("TeamoRouter 云端渠道支持官方 teamorouter.com", () => {
    const remote = config({
        channelMode: "remote",
        baseUrl: "https://api.openai.com",
        activeChannelId: "teamo",
        videoChannelId: "teamo",
        publicChannels: [{ id: "teamo", protocol: "openai", baseUrl: "https://api.teamorouter.com/v1", models: [config().model] }],
    });
    assert.equal(isTeamoVideoConfig(remote), true);
});
```

- [ ] **Step 3: 运行目标测试，确认按预期失败**

Run:

```bash
cd web && bun test src/lib/gemini.test.ts src/services/api/video/payload/teamo.test.ts
```

Expected:
- `gemini.test.ts` 在 `https://api.teamorouter.com` 断言失败（`false !== true`）。
- `官方 teamorouter.com 命中视频路由...` 失败（`isTeamoVideoConfig` 为 false）。
- `TeamoRouter 云端渠道支持官方 teamorouter.com` 失败。

- [ ] **Step 4: 实现 host 允许列表与 URL 归一化**

Replace `web/src/lib/gemini.ts:6-13` with:

```ts
const TEAMOROUTER_ROOT_DOMAINS = ["teamorouter.ai", "teamorouter.com"];

/** TeamoRouter 官方与历史 API 使用 Bearer 鉴权，而不是 Google 的 x-goog-api-key。 */
export function isTeamorouterBaseUrl(baseUrl: string) {
    try {
        const host = new URL(baseUrl).hostname.toLowerCase();
        return TEAMOROUTER_ROOT_DOMAINS.some((root) => host === root || host.endsWith(`.${root}`));
    } catch {
        return false;
    }
}
```

Modify `buildApiUrl` in `web/src/stores/use-config-store.ts:516-522` to strip an existing TeamoRouter version suffix before appending `/v1`:

```ts
export function buildApiUrl(baseUrl: string, path: string) {
    let normalizedBaseUrl = baseUrl.trim().replace(/\/+$/, "");
    normalizedBaseUrl = normalizeVersionedBaseUrl(normalizedBaseUrl);
    if (isTeamorouterBaseUrl(normalizedBaseUrl)) {
        normalizedBaseUrl = normalizedBaseUrl.replace(/\/(?:v1|v1beta)$/i, "");
    }
    const lowerBaseUrl = normalizedBaseUrl.toLowerCase();
    const apiBaseUrl = lowerBaseUrl.endsWith("/v1") || lowerBaseUrl.endsWith("/api/v3") || lowerBaseUrl.endsWith("/api/plan/v3") || lowerBaseUrl.endsWith("/api/paas/v4") ? normalizedBaseUrl : `${normalizedBaseUrl}/v1`;
    return `${apiBaseUrl}${path}`;
}
```

- [ ] **Step 5: 运行目标测试，确认全部通过**

Run:

```bash
cd web && bun test src/lib/gemini.test.ts src/services/api/video/payload/teamo.test.ts
```

Expected: 全部通过（teamo 文件新增 2 条用例后应为 13/13，以 0 失败为准）。

- [ ] **Step 6: 汇报改动，等待验收（不提交）**

汇总 `git diff -- web/src/lib/gemini.ts web/src/lib/gemini.test.ts web/src/stores/use-config-store.ts web/src/services/api/video/payload/teamo.test.ts` 与测试输出，等待用户确认。**不要执行 git commit。**

---

### Task 2: 后端 TeamoRouter 双域名、URL 构建、代理路径与鉴权

**Files:**
- Modify: `service/gemini.go:14-21`
- Modify: `service/gemini_teamorouter_test.go`
- Modify: `service/model_protocol_contract_test.go:90-132`
- Modify: `handler/teamorouter_video_test.go`
- Test: 上述 Go 测试文件

**Interfaces:**
- Consumes: 现有 `service.IsTeamorouterBaseURL(baseURL string) bool`、`service.BuildGeminiChannelURL(channel model.ModelChannel, path string) string`、`handler.resolveAIProxyPath(channel model.ModelChannel, modelName, path string) string`、`service.SetModelChannelAuthHeader(request *http.Request, channel model.ModelChannel)`。
- Produces: 函数签名不变；两个域名的根域/子域都返回 true，`/videos` 路径统一为 `<host>/v1/videos...`，Bearer 鉴权与代理透传行为一致。

- [ ] **Step 1: 更新后端 host 与鉴权测试（先失败）**

Replace `service/gemini_teamorouter_test.go` with:

```go
package service

import (
	"net/http/httptest"
	"testing"

	"github.com/jiangtejie/infinite-canvas-pro/model"
)

func TestIsTeamorouterBaseURL(t *testing.T) {
	cases := []struct {
		baseURL string
		want    bool
	}{
		{"https://api.teamorouter.ai", true},
		{"https://api.teamorouter.ai/v1beta", true},
		{"https://TEAMOROUTER.AI", true},
		{"https://api.teamorouter.com", true},
		{"https://api.teamorouter.com/v1", true},
		{"https://teamorouter.com", true},
		{"https://generativelanguage.googleapis.com", false},
		{"https://teamorouter.ai.example.com", false},
		{"https://teamorouter.com.attacker.test", false},
		{"not a url", false},
	}
	for _, item := range cases {
		if got := IsTeamorouterBaseURL(item.baseURL); got != item.want {
			t.Fatalf("IsTeamorouterBaseURL(%q) = %v, want %v", item.baseURL, got, item.want)
		}
	}
}

func TestSetModelChannelAuthHeaderTeamorouter(t *testing.T) {
	for _, host := range []string{"https://api.teamorouter.ai", "https://api.teamorouter.com"} {
		channel := model.ModelChannel{Protocol: ModelChannelProtocolGemini, BaseURL: host, APIKey: "sk-teamo-test"}
		request := httptest.NewRequest("POST", host+"/v1beta/models/gemini-3.1-flash-image:generateContent", nil)
		SetModelChannelAuthHeader(request, channel)
		if got := request.Header.Get("Authorization"); got != "Bearer sk-teamo-test" {
			t.Fatalf("%s Authorization = %q", host, got)
		}
		if got := request.Header.Get("x-goog-api-key"); got != "" {
			t.Fatalf("%s x-goog-api-key should be empty, got %q", host, got)
		}
	}

	google := model.ModelChannel{Protocol: ModelChannelProtocolGemini, BaseURL: "https://generativelanguage.googleapis.com", APIKey: "google-key"}
	request := httptest.NewRequest("POST", "https://generativelanguage.googleapis.com/v1beta/models/gemini:generateContent", nil)
	SetModelChannelAuthHeader(request, google)
	if got := request.Header.Get("x-goog-api-key"); got != "google-key" {
		t.Fatalf("x-goog-api-key = %q", got)
	}
	if got := request.Header.Get("Authorization"); got != "" {
		t.Fatalf("Authorization should be empty, got %q", got)
	}
}
```

- [ ] **Step 2: 更新后端 URL 构建与目录发现测试（先失败）**

Replace `TestTeamorouterDiscoveryUsesVideoCatalogue`、`TestTeamorouterGeminiVideoURLUsesV1`、`TestTeamorouterGeminiImageURLKeepsV1Beta` in `service/model_protocol_contract_test.go` with:

```go
func TestTeamorouterDiscoveryUsesVideoCatalogue(t *testing.T) {
	for _, protocol := range []string{"openai", "gemini"} {
		for _, baseURL := range []string{"https://api.teamorouter.ai/v1", "https://api.teamorouter.com/v1"} {
			protocol := protocol
			baseURL := baseURL
			t.Run(protocol+" "+baseURL, func(t *testing.T) {
				calls := 0
				stubProtocolAdminHTTP(t, func(request *http.Request) (*http.Response, error) {
					calls++
					if request.URL.Path != "/v1/models" || request.Header.Get("Authorization") != "Bearer test-key" {
						t.Errorf("unexpected catalogue request: %s %v", request.URL, request.Header)
					}
					if request.URL.Query().Get("type") == "video" {
						return protocolAdminResponse(`{"data":[{"id":"seedance-2-0-text-to-video-basic","model_spec":{"offline":false}}]}`), nil
					}
					return protocolAdminResponse(`{"data":[{"id":"deepseek-flash"},{"id":"gpt-image-2"},{"id":"seedance-2.0"},{"id":"MiniMax-H3"}]}`), nil
				})
				got, err := AdminChannelModels(nil, model.ModelChannel{Protocol: protocol, BaseURL: baseURL, APIKey: "test-key"})
				want := []string{"deepseek-flash", "gpt-image-2", "seedance-2-0-text-to-video-basic"}
				if err != nil || !reflect.DeepEqual(got, want) || calls != 2 {
					t.Fatalf("got %v, %v, %d calls; want %v, 2 calls", got, err, calls, want)
				}
			})
		}
	}
}

func TestTeamorouterGeminiVideoURLUsesV1(t *testing.T) {
	for _, host := range []string{"https://api.teamorouter.ai", "https://api.teamorouter.com"} {
		for _, baseURL := range []string{host, host + "/v1", host + "/v1beta"} {
			for _, path := range []string{"/videos", "/videos/vid_1", "/videos/vid_1/content"} {
				got := BuildModelChannelURL(model.ModelChannel{Protocol: "gemini", BaseURL: baseURL}, path)
				if want := host + "/v1" + path; got != want {
					t.Errorf("BuildModelChannelURL(%q, %q) = %q, want %q", baseURL, path, got, want)
				}
			}
		}
	}
}

func TestTeamorouterGeminiImageURLKeepsV1Beta(t *testing.T) {
	const path = "/v1beta/models/gemini-nano-banana-2.1:generateContent"
	for _, host := range []string{"https://api.teamorouter.ai", "https://api.teamorouter.com"} {
		for _, baseURL := range []string{host, host + "/v1", host + "/v1beta"} {
			got := BuildModelChannelURL(model.ModelChannel{Protocol: "gemini", BaseURL: baseURL}, path)
			if want := host + path; got != want {
				t.Errorf("BuildModelChannelURL(%q, %q) = %q, want %q", baseURL, path, got, want)
			}
		}
	}
}
```

- [ ] **Step 3: 更新后端代理路径测试（先失败）**

Replace `handler/teamorouter_video_test.go` with:

```go
package handler

import (
	"strings"
	"testing"

	"github.com/jiangtejie/infinite-canvas-pro/model"
	"github.com/jiangtejie/infinite-canvas-pro/service"
)

func teamorouterChannels() []model.ModelChannel {
	return []model.ModelChannel{
		{Protocol: service.ModelChannelProtocolGemini, BaseURL: "https://api.teamorouter.ai", APIKey: "sk-teamo"},
		{Protocol: service.ModelChannelProtocolGemini, BaseURL: "https://api.teamorouter.com", APIKey: "sk-teamo"},
	}
}

func TestTeamorouterVideoUsesOpenAIVideosPath(t *testing.T) {
	google := model.ModelChannel{Protocol: service.ModelChannelProtocolGemini, BaseURL: "https://generativelanguage.googleapis.com", APIKey: "k"}
	for _, teamo := range teamorouterChannels() {
		for _, path := range []string{"/videos", "/videos/vid_1", "/videos/vid_1/content"} {
			if got := resolveAIProxyPath(teamo, "seedance-2-0-mini-text-to-video-basic", path); got != path {
				t.Fatalf("%s video path %q rewritten to %q, want unchanged OpenAI-Videos path", teamo.BaseURL, path, got)
			}
		}
		if got := resolveAIProxyPath(teamo, "gemini-3.1-flash-image", "/images/generations"); !strings.Contains(got, "generateContent") {
			t.Fatalf("%s image path = %q, want gemini generateContent", teamo.BaseURL, got)
		}
	}
	if got := resolveAIProxyPath(google, "veo-3.1-generate", "/videos"); !strings.Contains(got, "predictLongRunning") {
		t.Fatalf("google video path = %q, want gemini predictLongRunning", got)
	}
}

func TestTeamorouterVideoPrepareKeepsBody(t *testing.T) {
	body := `{"model":"seedance-2-0-mini-text-to-video-basic","prompt":"p","seconds":"5","size":"1280x720"}`
	for _, channel := range teamorouterChannels() {
		input := aiProtocolRequest{mode: aiProtocolVideoRequest, channel: channel, body: []byte(body), contentType: "application/json", endpoint: "/videos", modelName: "seedance-2-0-mini-text-to-video-basic"}
		out, id, err := prepareAIProtocolRequest(input)
		if err != nil {
			t.Fatalf("%s prepare err: %v", channel.BaseURL, err)
		}
		if id != "model:teamorouter-video" {
			t.Fatalf("%s prepared by %q, want model:teamorouter-video", channel.BaseURL, id)
		}
		if string(out.body) != body {
			t.Fatalf("%s teamo video body mutated: %s", channel.BaseURL, out.body)
		}
	}
}

func TestTeamorouterVideoResponsePassthrough(t *testing.T) {
	payload := []byte(`{"id":"v","object":"video","status":"completed"}`)
	for _, channel := range teamorouterChannels() {
		got := transformAIProtocolVideoPayload(payload, nil, channel, "m", true)
		if string(got) != string(payload) {
			t.Fatalf("%s teamo video response transformed: %s", channel.BaseURL, got)
		}
	}
}
```

- [ ] **Step 4: 运行后端目标测试，确认按预期失败**

Run:

```bash
go test ./service ./handler -run 'Teamorouter' -count=1
```

Expected:
- `IsTeamorouterBaseURL` 在 `.com` 用例失败。
- `BuildModelChannelURL` 对 `.com` 未归一化，返回 `.com/videos` 或 `.com/v1beta/videos` 等错误值。
- handler 代理路径测试在 `.com` 渠道因 `resolveAIProxyPath` 未命中 TeamoRouter 而失败（可能被 Gemini 改写为 `predictLongRunning`）。

- [ ] **Step 5: 实现后端 host 允许列表**

Replace `service/gemini.go:14-21` with:

```go
var teamorouterRootDomains = []string{"teamorouter.ai", "teamorouter.com"}

func IsTeamorouterBaseURL(baseURL string) bool {
	parsed, err := url.Parse(strings.TrimSpace(baseURL))
	if err != nil {
		return false
	}
	host := strings.ToLower(parsed.Hostname())
	for _, root := range teamorouterRootDomains {
		if host == root || strings.HasSuffix(host, "."+root) {
			return true
		}
	}
	return false
}
```

不需要改 `BuildGeminiChannelURL`：它已通过 `IsTeamorouterBaseURL` 分支统一剥离 `/v1`、`/v1beta` 并补 `/v1`。

- [ ] **Step 6: 运行后端目标测试，确认全部通过**

Run:

```bash
go test ./service ./handler -run 'Teamorouter' -count=1
```

Expected: PASS，0 失败。

- [ ] **Step 7: 汇报改动，等待验收（不提交）**

汇总 `git diff -- service/gemini.go service/gemini_teamorouter_test.go service/model_protocol_contract_test.go handler/teamorouter_video_test.go` 与测试输出，等待用户确认。**不要执行 git commit。**

---

### Task 3: P0 回归、文档同步与交付

**Files:**
- Modify: `docs/progress/pending-test.md`（顶部追加 P0 小节）
- Modify: `docs/progress/todo.md:44`（更新 TeamoRouter 剩余事项）
- Verify: 前端目标测试、Go 全量测试

**Interfaces:**
- Consumes: Task 1/2 的代码与测试。
- Produces: 可交付的 P0 变更记录，供用户人工验收；无新导出接口。

- [ ] **Step 1: 运行前端目标回归**

Run:

```bash
cd web && bun test src/lib/gemini.test.ts src/services/api/video/payload/teamo.test.ts
```

Expected: 0 失败。若单独运行仍出现 `ENOENT` 绝对 URL 隔离问题，记录原始输出并停止，不要修改测试绕过。

- [ ] **Step 2: 运行 Go 全量回归**

Run:

```bash
go test ./... -count=1
```

Expected: 0 失败。若出现既有出网/代理相关失败，先对比改动前基线并在汇报中区分，不要回滚无关改动。

- [ ] **Step 3: 更新待测试文档**

在 `docs/progress/pending-test.md` 的 frontmatter 之后、现有第一个 `##` 小节之前插入：

```markdown
## Teamorouter 视频 API P0：路由与认证

- 前端与后端同时精确识别 `teamorouter.ai` 与官方 `teamorouter.com` 根域及子域；`teamorouter.ai.example.com`、`teamorouter.com.attacker.test` 和非法 URL 不再命中。
- 前端本地直连的视频创建/轮询 URL 对 `/v1`、`/v1beta` 基础地址统一归一到 `<host>/v1/videos...`；后端代理路径、Bearer 鉴权、模型目录发现和视频模型筛选对两个域名一致。
- 未实测：真实 `api.teamorouter.com` 渠道的直连与账号代理创建/查询/下载、API Key 权限与余额；本次仅完成协议单测与代码核对，未调用付费上游。
```

- [ ] **Step 4: 更新 todo 的 TeamoRouter 剩余事项**

将 `docs/progress/todo.md:44` 中该条目的后半句更新为：

```markdown
- 【渠道】TeamoRouter 视频已适配本地直连与后端代理（OpenAI-Videos），官方 `teamorouter.com` 与历史 `teamorouter.ai` 双域名、目录合并与 MiniMax 分辨率/画幅/时长参数已修复；**待管理员登录后替换云端渠道旧视频型号为目录 ID 并更新默认视频模型**；剩余 P1–P6：模型 `model_spec` 约束、尾帧/多参考/音频/高级参数、报价与幂等、远端任务/会话工作台。
```

- [ ] **Step 5: 汇总 P0 验收清单**

向用户汇报：

- 改动文件清单与关键 diff。
- 前端目标测试与 Go 全量测试结果。
- 未实测项：真实 `.com` 渠道付费链路、账号代理生产网络、管理员目录刷新。
- 请求用户授权后再执行 Git 提交；提交信息建议：`fix(video): 支持 Teamorouter 官方域名与视频 URL 归一化`。
```
