# TeamoRouter 视频 API P1（模型目录与能力约束）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 TeamoRouter `/models?type=video` 的 `model_spec.constraints` 受控解析并持久化到渠道配置、投影到公开设置，再驱动前端视频设置面板的时长/分辨率/画幅/音频选项，替换按模型名猜测的硬编码。

**Architecture:** 后端在现有渠道 JSON 配置上新增可选 `videoModelSpecs`，扩展管理员模型发现返回结构并过滤公开投影；前端新增纯类型/归一化 helper，管理端与本地渠道发现都把 spec 带入配置，设置面板在存在 spec 时优先渲染目录驱动选项。P1 只负责“能力可见与可选”，请求体字段映射和提交校验留给 P2。

**Tech Stack:** Go + Gin（go test）、Next.js + TypeScript + antd（Bun test）。

**Spec:** `docs/superpowers/specs/2026-11-29-teamorouter-video-api-design.md`

## Global Constraints

- 只覆盖规格 P1：目录发现、`model_spec` 持久化/公开投影、offline 过滤、设置面板能力约束；不改请求 serializer、报价、任务/会话。
- 不新增数据库表；模型规格存于现有渠道 JSON 配置。
- 不保存/下发 pricing、provider、raw snake_case `model_spec`；只保存受控 camelCase 字段。
- 对未声明字段保持“未知”，不得推断为支持；手工添加但没有 spec 的模型继续走现有行为。
- 保留 P0 提交后的现状与工作区其他未提交改动；不覆盖 `docs/progress/*` 中用户既有修改。
- 前端只跑目标测试；Go 改动跑目标测试后跑全量 `go test ./...`。不主动构建。
- **Git 提交必须单独获得用户授权。**

---

### Task 1: 后端模型规格类型、Teamorouter 结构化发现与管理员 API

**Files:**
- Create: `model/teamorouter_video.go`
- Modify: `model/setting.go:17-36`、`model/setting.go:118-132`
- Modify: `service/model_channel_probe.go:290-340`
- Modify: `service/settings.go:125-131`
- Modify: `handler/settings.go:46-55`
- Test: `service/model_protocol_contract_test.go`

**Interfaces:**
- Consumes: 现有 `AdminChannelModels(index *int, channel model.ModelChannel) ([]string, error)`、`fetchTeamorouterAdminChannelModels`、`fetchAdminChannelModels`。
- Produces:
  - `model.TeamorouterVideoModelSpec`（camelCase JSON）。
  - `model.TeamorouterVideoModelSpecs map[string]model.TeamorouterVideoModelSpec`。
  - `service.AdminChannelModelDiscovery{Models []string; VideoModelSpecs model.TeamorouterVideoModelSpecs}`。
  - `service.AdminChannelModels(index *int, channel model.ModelChannel) (AdminChannelModelDiscovery, error)`。
  - `fetchTeamorouterAdminDiscovery(channel) ([]string, model.TeamorouterVideoModelSpecs, error)`。

- [ ] **Step 1: 新建后端规格类型**

Create `model/teamorouter_video.go`:

```go
package model

// TeamorouterVideoModelSpec 是 TeamoRouter 视频模型目录中与生成相关的受控子集。
type TeamorouterVideoModelSpec struct {
	Name                 string   `json:"name,omitempty"`
	Durations            []string `json:"durations,omitempty"`
	Resolutions          []string `json:"resolutions,omitempty"`
	AspectRatios         []string `json:"aspectRatios,omitempty"`
	PromptCharacterLimit int      `json:"promptCharacterLimit,omitempty"`
	ModelType            string   `json:"modelType,omitempty"`
	ImageInput           bool     `json:"imageInput,omitempty"`
	VideoInput           bool     `json:"videoInput,omitempty"`
	AudioInput           bool     `json:"audioInput,omitempty"`
	Audio                bool     `json:"audio,omitempty"`
	AudioConfigurable    bool     `json:"audioConfigurable,omitempty"`
	EndImageInput        bool     `json:"endImageInput,omitempty"`
	ReferenceImages      bool     `json:"referenceImages,omitempty"`
}

type TeamorouterVideoModelSpecs map[string]TeamorouterVideoModelSpec
```

- [ ] **Step 2: 在渠道与公开渠道结构上增加字段**

在 `model/setting.go` 的 `ModelChannel` 末尾（`ParameterTranslation` 之后）增加：

```go
	VideoModelSpecs TeamorouterVideoModelSpecs `json:"videoModelSpecs,omitempty"`
```

在 `PublicModelChannelInfo` 的 `ModelCapabilities` 之后增加：

```go
	VideoModelSpecs TeamorouterVideoModelSpecs `json:"videoModelSpecs,omitempty"`
```

- [ ] **Step 3: 先更新/新增后端发现测试（红灯）**

修改 `service/model_protocol_contract_test.go` 中已有调用：

- `TestModelProtocolStaticDiscoveryPrecedence`：`got, err := ...` 后改为使用 `got.Models`。
- `TestModelProtocolGeminiDiscoveryContract`：同样改为 `got.Models`。
- `TestTeamorouterDiscoveryUsesVideoCatalogue`：同样改为 `got.Models`，并把视频 stub payload 改为带完整 constraints，新增 spec 断言。

`TestTeamorouterDiscoveryUsesVideoCatalogue` 的 video 分支替换为：

```go
if request.URL.Query().Get("type") == "video" {
	return protocolAdminResponse(`{"data":[{"id":"seedance-2-0-text-to-video-basic","model_spec":{"name":"Seedance 2.0","offline":false,"constraints":{"durations":["4s","5s","15s"],"resolutions":["480p","720p","1080p","4k"],"aspect_ratios":["16:9","9:16","1:1","4:3","3:4","21:9"],"prompt_character_limit":2500,"model_type":"text-to-video","image_input":false,"video_input":false,"audio_input":false,"audio":true,"audio_configurable":true,"end_image_input":false,"reference_images":false}}},{"id":"offline-video","model_spec":{"offline":true}}]}`), nil
}
```

断言部分：

```go
want := []string{"deepseek-flash", "gpt-image-2", "seedance-2-0-text-to-video-basic"}
wantSpec := model.TeamorouterVideoModelSpec{
	Name:                 "Seedance 2.0",
	Durations:            []string{"4s", "5s", "15s"},
	Resolutions:          []string{"480p", "720p", "1080p", "4k"},
	AspectRatios:         []string{"16:9", "9:16", "1:1", "4:3", "3:4", "21:9"},
	PromptCharacterLimit: 2500,
	ModelType:            "text-to-video",
	Audio:                true,
	AudioConfigurable:    true,
}
if err != nil || !reflect.DeepEqual(got.Models, want) || calls != 2 {
	t.Fatalf("got %v, %v, %d calls; want %v, 2 calls", got.Models, err, calls, want)
}
if spec, ok := got.VideoModelSpecs["seedance-2-0-text-to-video-basic"]; !ok || !reflect.DeepEqual(spec, wantSpec) {
	t.Fatalf("video spec = %#v, %v; want %#v", spec, ok, wantSpec)
}
if _, ok := got.VideoModelSpecs["offline-video"]; ok {
	t.Fatal("offline video model spec should be filtered")
}
```

再追加 catalog 回填测试：

```go
func TestTeamorouterDiscoveryFillsSpecsFromCatalogue(t *testing.T) {
	calls := 0
	stubProtocolAdminHTTP(t, func(request *http.Request) (*http.Response, error) {
		calls++
		switch {
		case request.URL.Query().Get("type") == "video":
			return protocolAdminResponse(`{"data":[{"id":"seedance-2-0-text-to-video-basic","model_spec":{"offline":false}}]}`), nil
		case request.URL.Path == "/v1/videos/catalog":
			return protocolAdminResponse(`{"data":[{"id":"seedance-2-0-text-to-video-basic","model_spec":{"name":"Seedance 2.0","constraints":{"durations":["4s","15s"],"resolutions":["720p","4k"],"aspect_ratios":["16:9"],"audio":true,"audio_configurable":true}}}]}`), nil
		default:
			return protocolAdminResponse(`{"data":[{"id":"deepseek-flash"}]}`), nil
		}
	})
	got, err := AdminChannelModels(nil, model.ModelChannel{Protocol: "gemini", BaseURL: "https://api.teamorouter.com", APIKey: "test-key"})
	if err != nil || calls != 3 {
		t.Fatalf("got %v, %v, %d calls; want catalogue fallback in 3 calls", got.Models, err, calls)
	}
	spec := got.VideoModelSpecs["seedance-2-0-text-to-video-basic"]
	if !reflect.DeepEqual(spec.Durations, []string{"4s", "15s"}) || !reflect.DeepEqual(spec.Resolutions, []string{"720p", "4k"}) || !reflect.DeepEqual(spec.AspectRatios, []string{"16:9"}) || !spec.AudioConfigurable {
		t.Fatalf("catalogue spec = %#v", spec)
	}
}
```

- [ ] **Step 4: 运行后端发现测试确认失败**

Run:

```bash
go test ./service -run 'ModelProtocol|TeamorouterDiscovery' -count=1
```

Expected: 编译失败或断言失败（`AdminChannelModels` 仍返回 `[]string`，`got.Models` 不存在）。

- [ ] **Step 5: 实现结构化发现**

在 `service/model_channel_probe.go` 用以下内容替换现有 `fetchTeamorouterAdminChannelModels`：

```go
type teamorouterModelConstraints struct {
	Durations            []string `json:"durations"`
	Resolutions          []string `json:"resolutions"`
	AspectRatios         []string `json:"aspect_ratios"`
	PromptCharacterLimit int      `json:"prompt_character_limit"`
	ModelType            string   `json:"model_type"`
	ImageInput           bool     `json:"image_input"`
	VideoInput           bool     `json:"video_input"`
	AudioInput           bool     `json:"audio_input"`
	Audio                bool     `json:"audio"`
	AudioConfigurable    bool     `json:"audio_configurable"`
	EndImageInput        bool     `json:"end_image_input"`
	ReferenceImages      bool     `json:"reference_images"`
}

type teamorouterModelEntry struct {
	ID        string `json:"id"`
	ModelSpec struct {
		Name        string                      `json:"name"`
		Offline     bool                        `json:"offline"`
		Constraints teamorouterModelConstraints `json:"constraints"`
	} `json:"model_spec"`
}

type teamorouterModelPayload struct {
	Data []teamorouterModelEntry `json:"data"`
}

func (entry teamorouterModelEntry) videoSpec() model.TeamorouterVideoModelSpec {
	c := entry.ModelSpec.Constraints
	return model.TeamorouterVideoModelSpec{
		Name:                 strings.TrimSpace(entry.ModelSpec.Name),
		Durations:            c.Durations,
		Resolutions:          c.Resolutions,
		AspectRatios:         c.AspectRatios,
		PromptCharacterLimit: c.PromptCharacterLimit,
		ModelType:            c.ModelType,
		ImageInput:           c.ImageInput,
		VideoInput:           c.VideoInput,
		AudioInput:           c.AudioInput,
		Audio:                c.Audio,
		AudioConfigurable:    c.AudioConfigurable,
		EndImageInput:        c.EndImageInput,
		ReferenceImages:      c.ReferenceImages,
	}
}

func fetchTeamorouterAdminChannelModels(channel model.ModelChannel) ([]string, error) {
	models, _, err := fetchTeamorouterAdminDiscovery(channel)
	return models, err
}

func fetchTeamorouterAdminDiscovery(channel model.ModelChannel) ([]string, model.TeamorouterVideoModelSpecs, error) {
	models := []string{}
	videoModels := map[string]bool{}
	specs := model.TeamorouterVideoModelSpecs{}
	for _, query := range []string{"", "?type=video"} {
		request, err := http.NewRequest(http.MethodGet, BuildModelChannelURL(channel, "/models"+query), nil)
		if err != nil {
			return nil, nil, err
		}
		SetModelChannelAuthHeader(request, channel)
		response, err := adminModelHTTPClient.Do(request)
		if err != nil {
			return nil, nil, safeMessageError{message: "读取模型失败：上游接口无响应或网络不可达"}
		}
		body := readAdminModelTestBody(response.Body)
		response.Body.Close()
		if response.StatusCode >= http.StatusBadRequest {
			return nil, nil, readAdminChannelError(body, response.StatusCode, "读取模型失败")
		}
		var payload teamorouterModelPayload
		if json.Unmarshal(body, &payload) != nil {
			return nil, nil, safeMessageError{message: "读取模型失败：上游响应无法解析"}
		}
		for _, item := range payload.Data {
			name := strings.TrimSpace(item.ID)
			if name == "" || strings.Contains(strings.ToLower(name), "embed") {
				continue
			}
			if query == "" {
				if !isVideoModelName(name) {
					models = append(models, name)
				}
				continue
			}
			if item.ModelSpec.Offline {
				continue
			}
			videoModels[name] = true
			specs[name] = item.videoSpec()
		}
	}
	fillTeamorouterVideoSpecsFromCatalogue(channel, specs)
	for name := range videoModels {
		models = append(models, name)
	}
	models = uniqueModelNames(models)
	sort.Strings(models)
	if len(models) == 0 {
		return nil, nil, safeMessageError{message: "TeamoRouter 模型列表为空"}
	}
	return models, specs, nil
}

// /models?type=video 未声明 constraints 时，用公开视频目录补齐已授权模型的规格。
func fillTeamorouterVideoSpecsFromCatalogue(channel model.ModelChannel, specs model.TeamorouterVideoModelSpecs) {
	needsCatalogue := false
	for _, spec := range specs {
		if len(spec.Durations) == 0 || len(spec.Resolutions) == 0 {
			needsCatalogue = true
			break
		}
	}
	if !needsCatalogue {
		return
	}
	request, err := http.NewRequest(http.MethodGet, BuildModelChannelURL(channel, "/videos/catalog"), nil)
	if err != nil {
		return
	}
	response, err := adminModelHTTPClient.Do(request)
	if err != nil {
		return
	}
	defer response.Body.Close()
	if response.StatusCode >= http.StatusBadRequest {
		return
	}
	var payload teamorouterModelPayload
	if json.Unmarshal(readAdminModelTestBody(response.Body), &payload) != nil {
		return
	}
	for _, item := range payload.Data {
		name := strings.TrimSpace(item.ID)
		if _, ok := specs[name]; !ok || item.ModelSpec.Offline {
			continue
		}
		specs[name] = item.videoSpec()
	}
}
```

- [ ] **Step 6: 实现管理员发现返回结构与 handler**

在 `service/settings.go` 用以下内容替换 `AdminChannelModels`：

```go
type AdminChannelModelDiscovery struct {
	Models          []string                         `json:"models"`
	VideoModelSpecs model.TeamorouterVideoModelSpecs `json:"videoModelSpecs,omitempty"`
}

func AdminChannelModels(index *int, channel model.ModelChannel) (AdminChannelModelDiscovery, error) {
	resolved, err := resolveAdminChannel(index, channel)
	if err != nil {
		return AdminChannelModelDiscovery{}, err
	}
	if IsTeamorouterBaseURL(resolved.BaseURL) {
		models, specs, err := fetchTeamorouterAdminDiscovery(resolved)
		if err != nil {
			return AdminChannelModelDiscovery{}, err
		}
		return AdminChannelModelDiscovery{Models: models, VideoModelSpecs: specs}, nil
	}
	models, err := fetchAdminChannelModels(resolved)
	if err != nil {
		return AdminChannelModelDiscovery{}, err
	}
	return AdminChannelModelDiscovery{Models: models}, nil
}
```

`handler/settings.go` 的 `AdminChannelModels` 改为：

```go
	discovery, err := service.AdminChannelModels(request.Index, request.Channel)
	if err != nil {
		FailError(w, err)
		return
	}
	OK(w, discovery)
```

- [ ] **Step 7: 运行后端目标测试确认通过**

Run:

```bash
go test ./service ./handler -run 'ModelProtocol|Teamorouter' -count=1
```

Expected: PASS，0 失败。

- [ ] **Step 8: 汇报，等待验收（不提交）**

---

### Task 2: 后端公开投影只暴露已启用模型的规格

**Files:**
- Modify: `service/settings.go:840-900`（`publicChannelInfos`）
- Test: `service/settings_test.go`

**Interfaces:**
- Consumes: Task 1 的 `model.TeamorouterVideoModelSpecs` 与 `ModelChannel.VideoModelSpecs`。
- Produces: `PublicModelChannelInfo.VideoModelSpecs` 仅包含当前公开 `models` 中存在的 key。

- [ ] **Step 1: 新增投影测试（红灯）**

在 `service/settings_test.go` 末尾追加：

```go
func TestPublicChannelInfosProjectTeamorouterVideoSpecs(t *testing.T) {
	channel := model.ModelChannel{
		ID:       "teamo",
		Protocol: "openai",
		Name:     "teamo",
		BaseURL:  "https://api.teamorouter.com",
		Enabled:  true,
		Models:   []string{"enabled-video", "disabled-video"},
		VideoModelSpecs: model.TeamorouterVideoModelSpecs{
			"enabled-video":  {Durations: []string{"4s"}, Resolutions: []string{"720p"}},
			"disabled-video": {Durations: []string{"5s"}, Resolutions: []string{"1080p"}},
		},
	}
	got := publicChannelInfos([]model.ModelChannel{channel}, []string{"enabled-video"}, nil)
	if len(got) != 1 {
		t.Fatalf("channels = %d, want 1", len(got))
	}
	if len(got[0].VideoModelSpecs) != 1 {
		t.Fatalf("video specs = %#v, want only enabled-video", got[0].VideoModelSpecs)
	}
	spec, ok := got[0].VideoModelSpecs["enabled-video"]
	if !ok || !reflect.DeepEqual(spec.Durations, []string{"4s"}) || !reflect.DeepEqual(spec.Resolutions, []string{"720p"}) {
		t.Fatalf("enabled spec = %#v, %v", spec, ok)
	}
}
```

如果 `settings_test.go` 缺少 `reflect` 或 `model` 导入，补齐 import。

- [ ] **Step 2: 运行测试确认失败**

Run:

```bash
go test ./service -run TestPublicChannelInfosProjectTeamorouterVideoSpecs -count=1
```

Expected: `VideoModelSpecs` 为空或字段不存在（编译失败）。

- [ ] **Step 3: 实现公开投影过滤**

在 `service/settings.go` 的 `publicChannelInfos` 中，`models` 过滤完成后、构造 `result` 之前增加：

```go
		videoModelSpecs := model.TeamorouterVideoModelSpecs{}
		for _, name := range models {
			if spec, ok := channel.VideoModelSpecs[name]; ok {
				videoModelSpecs[name] = spec
			}
		}
```

并在该渠道的 `model.PublicModelChannelInfo{...}` 中增加：

```go
			VideoModelSpecs: videoModelSpecs,
```

- [ ] **Step 4: 运行目标测试确认通过**

Run:

```bash
go test ./service -run 'Teamorouter|PublicChannelInfos' -count=1
```

Expected: PASS。

- [ ] **Step 5: 汇报，等待验收（不提交）**

---

### Task 3: 前端规格类型、归一化与查询 helper

**Files:**
- Create: `web/src/lib/teamorouter-video.ts`
- Create: `web/src/lib/teamorouter-video.test.ts`
- Modify: `web/src/stores/use-config-store.ts:17-30`、`web/src/stores/use-config-store.ts:104`、`web/src/stores/use-config-store.ts:545-562`

**Interfaces:**
- Consumes: `AiConfig`、`channelIdForActiveModel`、`localChannelForActiveModel`。
- Produces:
  - `TeamorouterVideoModelSpec`、`TeamorouterVideoModelSpecs`。
  - `normalizeTeamorouterVideoModelSpec(raw)`、`normalizeTeamorouterRawVideoModelSpecs(value)`。
  - `teamorouterVideoSpec(config, model)`、`teamorouterDurationOptions(spec)`、`teamorouterRatioPreview(value)`。
  - `LocalModelChannel.videoModelSpecs` 与 `AiConfig.publicChannels[].videoModelSpecs`。

- [ ] **Step 1: 写 helper 测试（红灯）**

Create `web/src/lib/teamorouter-video.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";

import type { AiConfig } from "@/stores/use-config-store";

import { normalizeTeamorouterRawVideoModelSpecs, normalizeTeamorouterVideoModelSpec, teamorouterAspectRatio, teamorouterDurationOptions, teamorouterRatioPreview, teamorouterResolution, teamorouterVideoSpec } from "./teamorouter-video";

test("归一化 Teamorouter 视频目录字段并保留大小写标签", () => {
    const spec = normalizeTeamorouterVideoModelSpec({
        name: "MiniMax H3",
        constraints: {
            durations: ["4s", "15s"],
            resolutions: ["768P", "2k"],
            aspect_ratios: ["16:9", "9:16"],
            prompt_character_limit: 2500,
            model_type: "image-to-video",
            image_input: true,
            end_image_input: true,
            audio: true,
            audio_configurable: true,
        },
    });
    assert.equal(spec.name, "MiniMax H3");
    assert.deepEqual(spec.durations, ["4s", "15s"]);
    assert.deepEqual(spec.resolutions, ["768P", "2k"]);
    assert.deepEqual(spec.aspectRatios, ["16:9", "9:16"]);
    assert.equal(spec.promptCharacterLimit, 2500);
    assert.equal(spec.modelType, "image-to-video");
    assert.equal(spec.imageInput, true);
    assert.equal(spec.endImageInput, true);
    assert.equal(spec.audio, true);
    assert.equal(spec.audioConfigurable, true);
    assert.equal(spec.videoInput, false);
    assert.deepEqual(normalizeTeamorouterRawVideoModelSpecs({ m: { constraints: { durations: ["4s"] } } }).m.durations, ["4s"]);
});

test("时长选项解析为数字并忽略非法值", () => {
    assert.deepEqual(teamorouterDurationOptions(normalizeTeamorouterVideoModelSpec({ constraints: { durations: ["4s", "5s", "bad", "5s"] } })), [4, 5]);
    assert.deepEqual(teamorouterDurationOptions(normalizeTeamorouterVideoModelSpec({})), []);
});

test("画幅预览解析任意宽高比", () => {
    assert.deepEqual(teamorouterRatioPreview("16:9"), { width: 16, height: 9 });
    assert.deepEqual(teamorouterRatioPreview("audit"), { width: 1, height: 1 });
});

test("分辨率与画幅匹配兼容 720/720p 与像素尺寸", () => {
    const spec = normalizeTeamorouterVideoModelSpec({ constraints: { resolutions: ["768P", "2k"], aspect_ratios: ["16:9", "9:16"] } });
    assert.equal(teamorouterResolution(spec, "720"), "768P");
    assert.equal(teamorouterResolution(spec, "2k"), "2k");
    assert.equal(teamorouterAspectRatio(spec, "1280x720"), "16:9");
    assert.equal(teamorouterAspectRatio(spec, "9:16"), "9:16");
});

test("按当前渠道读取模型规格", () => {
    const config = {
        channelMode: "local",
        activeChannelId: "teamo",
        videoChannelId: "teamo",
        localChannels: [{ id: "teamo", protocol: "openai", name: "teamo", baseUrl: "https://api.teamorouter.com", apiKey: "k", models: ["m"], videoModelSpecs: { m: { durations: ["4s"], resolutions: ["720p"], aspectRatios: ["16:9"], imageInput: false, videoInput: false, audioInput: false, audio: false, audioConfigurable: false, endImageInput: false, referenceImages: false } } }],
    } as unknown as AiConfig;
    assert.deepEqual(teamorouterVideoSpec(config, "m")?.resolutions, ["720p"]);
    assert.equal(teamorouterVideoSpec(config, "other"), undefined);
});
```

- [ ] **Step 2: 运行确认失败**

```bash
cd web && bun test src/lib/teamorouter-video.test.ts
```

Expected: 模块不存在，失败。

- [ ] **Step 3: 新建 helper 模块**

Create `web/src/lib/teamorouter-video.ts`:

```ts
import { normalizeSeedanceRatio } from "@/lib/seedance-video";
import { channelIdForActiveModel, localChannelForActiveModel, type AiConfig } from "@/stores/use-config-store";

export type TeamorouterVideoModelSpec = {
    name?: string;
    durations: string[];
    resolutions: string[];
    aspectRatios: string[];
    promptCharacterLimit?: number;
    modelType?: string;
    imageInput: boolean;
    videoInput: boolean;
    audioInput: boolean;
    audio: boolean;
    audioConfigurable: boolean;
    endImageInput: boolean;
    referenceImages: boolean;
};

export type TeamorouterVideoModelSpecs = Record<string, TeamorouterVideoModelSpec>;

export type RawTeamorouterVideoModelSpec = {
    name?: string;
    constraints?: {
        durations?: string[];
        resolutions?: string[];
        aspect_ratios?: string[];
        prompt_character_limit?: number;
        model_type?: string;
        image_input?: boolean;
        video_input?: boolean;
        audio_input?: boolean;
        audio?: boolean;
        audio_configurable?: boolean;
        end_image_input?: boolean;
        reference_images?: boolean;
    };
};

export function normalizeTeamorouterVideoModelSpec(raw: RawTeamorouterVideoModelSpec = {}): TeamorouterVideoModelSpec {
    const constraints = raw.constraints || {};
    return {
        name: raw.name?.trim() || undefined,
        durations: Array.isArray(constraints.durations) ? constraints.durations : [],
        resolutions: Array.isArray(constraints.resolutions) ? constraints.resolutions : [],
        aspectRatios: Array.isArray(constraints.aspect_ratios) ? constraints.aspect_ratios : [],
        promptCharacterLimit: Number(constraints.prompt_character_limit) || undefined,
        modelType: constraints.model_type || undefined,
        imageInput: constraints.image_input === true,
        videoInput: constraints.video_input === true,
        audioInput: constraints.audio_input === true,
        audio: constraints.audio === true,
        audioConfigurable: constraints.audio_configurable === true,
        endImageInput: constraints.end_image_input === true,
        referenceImages: constraints.reference_images === true,
    };
}

export function normalizeTeamorouterRawVideoModelSpecs(value: unknown): TeamorouterVideoModelSpecs {
    if (!value || typeof value !== "object") return {};
    return Object.fromEntries(Object.entries(value as Record<string, RawTeamorouterVideoModelSpec>).filter(([model]) => Boolean(model)).map(([model, raw]) => [model, normalizeTeamorouterVideoModelSpec(raw)]));
}

export function teamorouterVideoSpec(config: AiConfig, model: string) {
    const channelId = channelIdForActiveModel(config);
    const channel = config.channelMode === "remote"
        ? config.publicChannels.find((item) => item.id === channelId)
        : localChannelForActiveModel(config);
    return channel?.videoModelSpecs?.[model];
}

export function teamorouterDurationOptions(spec: TeamorouterVideoModelSpec) {
    return Array.from(new Set(spec.durations.map((value) => Number(/^(\d+)s$/.exec(value.trim())?.[1])).filter((value) => Number.isFinite(value) && value > 0))).sort((a, b) => a - b);
}

export function teamorouterResolution(spec: TeamorouterVideoModelSpec, value: string) {
    const normalized = value.trim().toLowerCase();
    return spec.resolutions.find((item) => item.toLowerCase() === normalized || item.toLowerCase() === `${normalized}p`) || spec.resolutions[0] || "";
}

export function teamorouterAspectRatio(spec: TeamorouterVideoModelSpec, value: string) {
    const direct = value.trim();
    if (spec.aspectRatios.includes(direct)) return direct;
    const ratio = normalizeSeedanceRatio(direct);
    return spec.aspectRatios.includes(ratio) ? ratio : spec.aspectRatios[0] || "";
}

export function teamorouterRatioPreview(value: string) {
    const [width, height] = value.split(":").map((part) => Number(part) || 0);
    return width > 0 && height > 0 ? { width, height } : { width: 1, height: 1 };
}
```

注意：`channel?.videoModelSpecs` 依赖下一步给渠道类型加字段，否则 TS 报错；实现顺序先改类型再跑测试也可以，但本 Task 先写测试再一次性实现类型与模块。

- [ ] **Step 4: 给渠道类型加规格字段**

在 `web/src/stores/use-config-store.ts`：

1. `LocalModelChannel` 的 `modelCapabilities` 后增加：

```ts
    videoModelSpecs?: TeamorouterVideoModelSpecs;
```

并在文件顶部增加类型导入：

```ts
import type { TeamorouterVideoModelSpecs } from "@/lib/teamorouter-video";
```

2. `AiConfig.publicChannels` 每项类型中增加：

```ts
 videoModelSpecs?: TeamorouterVideoModelSpecs;
```

3. `normalizeLocalChannels` 的返回对象中增加：

```ts
        videoModelSpecs: channel.videoModelSpecs || {},
```

- [ ] **Step 5: 运行 helper 测试确认通过**

```bash
cd web && bun test src/lib/teamorouter-video.test.ts
```

Expected: PASS。

- [ ] **Step 6: 汇报，等待验收（不提交）**

---

### Task 4: 管理端与本地渠道发现把规格带入配置

**Files:**
- Modify: `web/src/services/api/admin.ts:183-201`、`229-242`、`379-387`
- Modify: `web/src/app/(admin)/admin/settings/settings-utils.ts:158-178`
- Modify: `web/src/app/(admin)/admin/settings/use-admin-settings.ts:326-363`
- Modify: `web/src/services/api/image/tasks.ts:230-289`
- Modify: `web/src/components/layout/app-config-modal.tsx:62-70`、`257-279`、`329-345`、`400-407`
- Test: `web/src/app/(admin)/admin/settings/settings-utils.test.ts`、修改 `web/src/services/api/image/tasks.test.ts`（追加用例，保留原有复刻审批测试）

**Interfaces:**
- Consumes: Task 3 的 `TeamorouterVideoModelSpecs`、`normalizeTeamorouterVideoModelSpec`；Task 1 的管理员返回 `{ models, videoModelSpecs }`。
- Produces:
  - `AdminChannelModelDiscovery` 类型与 `fetchChannelModels` 新返回。
  - `FetchedModelList = { models: string[]; videoModelSpecs?: TeamorouterVideoModelSpecs }`，`fetchImageModels` 返回该结构。
  - `fetchTeamorouterModels(baseUrl, apiKey)` 导出并返回 `FetchedModelList`。

- [ ] **Step 1: 先写 settings-utils 与本地目录测试（红灯）**

在 `web/src/app/(admin)/admin/settings/settings-utils.test.ts` 追加（若现有 `./settings-utils` import 未包含 `normalizeChannel`，先补入该导入，避免重复导入同一标识符）：

```ts
test("normalizeChannel 保留并过滤视频模型规格", () => {
    const channel = normalizeChannel({
        models: ["a"],
        videoModelSpecs: {
            a: { durations: ["4s"], resolutions: ["720p"], aspectRatios: ["16:9"], imageInput: false, videoInput: false, audioInput: false, audio: false, audioConfigurable: false, endImageInput: false, referenceImages: false },
            b: { durations: ["5s"], resolutions: ["1080p"], aspectRatios: ["9:16"], imageInput: false, videoInput: false, audioInput: false, audio: false, audioConfigurable: false, endImageInput: false, referenceImages: false },
        },
    } as never);
    assert.deepEqual(Object.keys(channel.videoModelSpecs || {}), ["a"]);
    assert.deepEqual(channel.videoModelSpecs?.a.resolutions, ["720p"]);
});
```

在已有 `web/src/services/api/image/tasks.test.ts` 顶部补入 `axios` 与 `fetchTeamorouterModels` 导入（保留原有复刻审批测试），并追加：

```ts
test("TeamoRouter 本地目录返回视频规格并过滤 offline", async () => {
    const originalAdapter = axios.defaults.adapter;
    axios.defaults.adapter = async (request) => {
        const url = String(request.url);
        if (url.includes("type=video")) {
            return {
                data: {
                    data: [
                        {
                            id: "seedance-2-0-text-to-video-basic",
                            model_spec: {
                                name: "Seedance 2.0",
                                offline: false,
                                constraints: {
                                    durations: ["4s", "15s"],
                                    resolutions: ["480p", "720p", "1080p", "4k"],
                                    aspect_ratios: ["16:9", "9:16"],
                                    audio: true,
                                    audio_configurable: true,
                                },
                            },
                        },
                        { id: "offline-video", model_spec: { offline: true } },
                    ],
                },
                status: 200,
                statusText: "OK",
                headers: {},
                config: request,
            };
        }
        return { data: { data: [{ id: "deepseek-chat" }, { id: "seedance-2.0" }] }, status: 200, statusText: "OK", headers: {}, config: request };
    };
    try {
        const result = await fetchTeamorouterModels("https://api.teamorouter.com/v1", "sk-teamo");
        assert.deepEqual(result.models, ["deepseek-chat", "seedance-2-0-text-to-video-basic"]);
        const spec = result.videoModelSpecs?.["seedance-2-0-text-to-video-basic"];
        assert.deepEqual(spec?.durations, ["4s", "15s"]);
        assert.deepEqual(spec?.resolutions, ["480p", "720p", "1080p", "4k"]);
        assert.equal(spec?.audioConfigurable, true);
        assert.equal(result.videoModelSpecs?.["offline-video"], undefined);
    } finally {
        axios.defaults.adapter = originalAdapter;
    }
});
```

- [ ] **Step 2: 运行确认失败**

```bash
cd web && bun test src/app/\(admin\)/admin/settings/settings-utils.test.ts src/services/api/image/tasks.test.ts
```

Expected: `videoModelSpecs` 不存在或 `fetchTeamorouterModels` 未导出。

- [ ] **Step 3: 更新 admin API 类型与返回结构**

`web/src/services/api/admin.ts`：

1. 顶部增加：

```ts
import type { TeamorouterVideoModelSpecs } from "@/lib/teamorouter-video";
```

2. `AdminModelChannel` 的 `modelCapabilities` 后增加：

```ts
    videoModelSpecs?: TeamorouterVideoModelSpecs;
```

3. `AdminPublicModelChannelInfo` 的 `modelCapabilities` 后增加同样字段。

4. 替换 `fetchChannelModels`：

```ts
export type AdminChannelModelDiscovery = {
    models: string[];
    videoModelSpecs?: TeamorouterVideoModelSpecs;
};

export async function fetchChannelModels(token: string, payload: AdminChannelActionRequest) {
    return apiPost<AdminChannelModelDiscovery>("/api/admin/settings/channel-models", payload, token);
}
```

- [ ] **Step 4: 更新管理端 normalizeChannel 与发现/保存流程**

`settings-utils.ts` 的 `normalizeChannel`：

- 在 `modelCapabilities` 后增加：

```ts
        videoModelSpecs: Object.fromEntries(Object.entries(item.videoModelSpecs || {}).filter(([model]) => (item.models || []).includes(model))),
```

`use-admin-settings.ts`：

1. `fetchChannelModelList` 改为：

```ts
    const fetchChannelModelList = async () => {
        if (!token) return;
        const channel = channelForm.getFieldsValue();
        if (!channel?.baseUrl) {
            message.warning("请先填写接口地址");
            return;
        }
        if (editingChannelIndex === null && !channel?.apiKey) {
            message.warning("请先填写 API Key");
            return;
        }
        const result = await fetchChannelModels(token, { index: editingChannelIndex ?? undefined, channel: normalizeChannel(channel) });
        if (result.videoModelSpecs) channelForm.setFieldsValue({ videoModelSpecs: result.videoModelSpecs });
        return result.models;
    };
```

2. `saveChannel` 的 `normalizeChannel({...})` 参数中，在 `parameterTranslation` 后增加：

```ts
        videoModelSpecs: channelForm.getFieldValue("videoModelSpecs"),
```

- [ ] **Step 5: 更新本地模型发现返回结构**

`web/src/services/api/image/tasks.ts`：

1. 顶部增加：

```ts
import { normalizeTeamorouterVideoModelSpec, type RawTeamorouterVideoModelSpec, type TeamorouterVideoModelSpecs } from "@/lib/teamorouter-video";
```

2. 在 `fetchImageModels` 前定义：

```ts
export type FetchedModelList = { models: string[]; videoModelSpecs?: TeamorouterVideoModelSpecs };
```

3. `fetchImageModels` 每个分支返回 `FetchedModelList`：

```ts
export async function fetchImageModels(config: AiConfig): Promise<FetchedModelList> {
    if (config.channelMode === "remote") return { models: config.models };
    const channel = localChannelForActiveModel(config);
    if (channel && isTeamorouterBaseUrl(channel.baseUrl)) return fetchTeamorouterModels(channel.baseUrl, channel.apiKey);
    if (channel?.protocol === "gemini") return { models: await fetchGeminiModels(channel.baseUrl, channel.apiKey) };
    if (channel?.protocol === "autodl") return { models: (await fetchAutoDLWorkflows(channel.baseUrl)).map((workflow) => workflow.uuid) };
    if (isMiniMaxChannel(channel)) return { models: [...miniMaxModels] };
    if (isMimoChannel(channel || { baseUrl: config.baseUrl })) return { models: [...mimoModels] };
    if (channel?.protocol === "ark" && buildApiUrl(channel.baseUrl, "").toLowerCase().endsWith("/api/plan/v3")) return {
        models: [
            "doubao-seed-2.0-mini",
            "doubao-seed-2.0-lite",
            "deepseek-v4-flash",
            "glm-5.3-flash",
            "doubao-seed-2.1-turbo",
            "doubao-seed-evolving",
            "minimax-m3",
            "glm-5.3",
            "kimi-k2.7-code",
            "deepseek-v4-pro",
            "kimi-k3",
            "deepseek-v4.1-flash",
            "doubao-seedance-2.5",
            "doubao-seedance-2.0",
            "doubao-seedance-2.0-fast",
            "doubao-seedance-2.0-mini",
            "doubao-seedance-1.5-pro",
        ],
    };
    try {
        const response = await axios.get<{ data?: Array<{ id?: string }>; error?: { message?: string } }>(buildApiUrl(config.baseUrl, "/models"), {
            headers: {
                Authorization: `Bearer ${config.apiKey}`,
                ...modelChannelAttributionHeaders(channel?.protocol || ""),
            },
            timeout: IMAGE_REQUEST_TIMEOUT_SECONDS * 1000,
        });
        return {
            models: (response.data.data || [])
                .map((model) => model.id)
                .filter((id): id is string => Boolean(id))
                .sort((a, b) => a.localeCompare(b)),
        };
    } catch (error) {
        throw new Error(readAxiosError(error, "读取模型失败"));
    }
}
```

4. 替换 `fetchTeamorouterModels`：

```ts
export async function fetchTeamorouterModels(baseUrl: string, apiKey: string): Promise<FetchedModelList> {
    const headers = { Authorization: `Bearer ${apiKey}` };
    const timeout = IMAGE_REQUEST_TIMEOUT_SECONDS * 1000;
    const [general, video] = await Promise.all([
        axios.get<{ data?: Array<{ id?: string }> }>(buildApiUrl(baseUrl, "/models"), { headers, timeout }),
        axios.get<{ data?: Array<{ id?: string; model_spec?: RawTeamorouterVideoModelSpec & { offline?: boolean } }> }>(buildApiUrl(baseUrl, "/models?type=video"), { headers, timeout }),
    ]);
    const videoEntries = (video.data.data || []).filter((item) => item.id && !item.model_spec?.offline);
    const videoModelSpecs: TeamorouterVideoModelSpecs = {};
    for (const item of videoEntries) {
        videoModelSpecs[item.id!] = normalizeTeamorouterVideoModelSpec(item.model_spec);
    }
    const models = [
        ...(general.data.data || []).map((item) => item.id || "").filter((name) => name && !/embed|embedding/i.test(name) && !/seedance|minimax-h3|video/i.test(name)),
        ...videoEntries.map((item) => item.id!),
    ];
    const unique = Array.from(new Set(models)).sort((a, b) => a.localeCompare(b));
    if (!unique.length) throw new Error("TeamoRouter 模型列表为空");
    return { models: unique, videoModelSpecs };
}
```

- [ ] **Step 6: 更新本地配置弹窗调用方**

`app-config-modal.tsx`：

1. `refreshModels` 内改为：

```ts
            updateLocalChannels(allChannels.map((channel) => {
                const result = updated.get(channel.id);
                return result?.status === "fulfilled" ? { ...channel, models: result.value.models, videoModelSpecs: result.value.videoModelSpecs || channel.videoModelSpecs } : channel;
            }));
```

2. 在 `modelSelectChannelId` 附近增加状态：

```ts
    const [localModelSpecs, setLocalModelSpecs] = useState<TeamorouterVideoModelSpecs>({});
```

顶部导入：

```ts
import type { TeamorouterVideoModelSpecs } from "@/lib/teamorouter-video";
```

3. `openLocalModelSelector` 改为：

```ts
    const openLocalModelSelector = (channel: LocalModelChannel) => {
        setLocalModelSpecs(channel.videoModelSpecs || {});
        setModelSelectChannelId(channel.id);
    };
```

`closeLocalModelSelector`：

```ts
    const closeLocalModelSelector = () => {
        setModelSelectChannelId("");
        setLocalModelSpecs({});
    };
```

4. `confirmLocalModelSelector` 的 `patchLocalChannel` 改为：

```ts
        patchLocalChannel(modelSelectChannelId, { models, modelCapabilities, videoModelSpecs: Object.fromEntries(Object.entries(localModelSpecs).filter(([model]) => models.includes(model))) });
```

5. `fetchLocalModelList` 改为：

```ts
    const fetchLocalModelList = async () => {
        if (!modelSelectChannel) return;
        if (!modelSelectChannel.baseUrl.trim() || !modelSelectChannel.apiKey.trim()) {
            message.error("请先填写该渠道的 Base URL 和 API Key");
            return;
        }
        const result = await fetchImageModels(configForLocalChannel(config, modelSelectChannel));
        setLocalModelSpecs(result.videoModelSpecs || {});
        return uniqueModels(result.models);
    };
```

- [ ] **Step 7: 运行目标测试确认通过**

```bash
cd web && bun test src/app/\(admin\)/admin/settings/settings-utils.test.ts src/services/api/image/tasks.test.ts src/lib/teamorouter-video.test.ts
```

Expected: PASS，0 失败。

- [ ] **Step 8: 汇报，等待验收（不提交）**

---

### Task 5: 视频设置面板按规格渲染选项

**Files:**
- Modify: `web/src/components/video-settings-panel.tsx:50-60`、`367-400`、`402-431`、`461-499`
- Test: 复用 `web/src/lib/teamorouter-video.test.ts` 的纯函数测试；UI 交互留待人工验收

**Interfaces:**
- Consumes: Task 3 的 `teamorouterVideoSpec`、`teamorouterDurationOptions`、`teamorouterRatioPreview`、`TeamorouterVideoModelSpec`。
- Produces: 存在 spec 时优先渲染 `TeamorouterVideoSettingsPanel`；无 spec 时保持现有分支不变。

- [ ] **Step 1: 在 `VideoSettingsPanel` 中插入 spec 分支**

在 `web/src/components/video-settings-panel.tsx` 顶部增加导入：

```ts
import { teamorouterAspectRatio, teamorouterDurationOptions, teamorouterRatioPreview, teamorouterResolution, teamorouterVideoSpec, type TeamorouterVideoModelSpec } from "@/lib/teamorouter-video";
```

在 Kling 分支之后、`isSeedanceVideoModel` 分支之前插入：

```ts
    const teamorouterSpec = teamorouterVideoSpec(config, model);
    if (teamorouterSpec) {
        return <TeamorouterVideoSettingsPanel config={config} spec={teamorouterSpec} onConfigChange={onConfigChange} theme={theme} showTitle={showTitle} className={className} visualOnly={visualOnly} />;
    }
```

- [ ] **Step 2: 新增面板函数**

在 `SeedanceVideoSettingsPanel` 之前增加：

```tsx
function TeamorouterVideoSettingsPanel({ config, spec, onConfigChange, theme, showTitle, className, visualOnly }: {
    config: AiConfig;
    spec: TeamorouterVideoModelSpec;
    onConfigChange: VideoSettingsPanelProps["onConfigChange"];
    theme: CanvasTheme;
    showTitle?: boolean;
    className: string;
    visualOnly: boolean;
}) {
    const resolution = teamorouterResolution(spec, config.vquality);
    const ratio = teamorouterAspectRatio(spec, config.size);
    const durations = teamorouterDurationOptions(spec);
    const audio = boolConfig(config.videoGenerateAudio, false);
    const capabilities = [
        spec.imageInput ? "首帧" : "",
        spec.endImageInput ? "尾帧" : "",
        spec.referenceImages ? "多图参考" : "",
        spec.videoInput ? "视频参考" : "",
        spec.audioInput ? "音频参考" : "",
    ].filter(Boolean).join(" / ");

    return (
        <ImageSettingsTheme theme={theme}>
            <div className={className} style={{ color: theme.node.text }} onMouseDown={(event) => event.stopPropagation()}>
                {showTitle ? <div className="text-lg font-semibold">视频设置</div> : null}
                {spec.resolutions.length ? (
                    <SettingGroup title="分辨率" color={theme.node.muted}>
                        <div className="grid grid-cols-3 gap-2.5">
                            {spec.resolutions.map((item) => (
                                <OptionPill key={item} selected={resolution === item} theme={theme} onClick={() => onConfigChange("vquality", item)}>
                                    {item}
                                </OptionPill>
                            ))}
                        </div>
                    </SettingGroup>
                ) : null}
                {spec.aspectRatios.length ? (
                    <SettingGroup title="比例" color={theme.node.muted}>
                        <div className="grid grid-cols-3 gap-2.5">
                            {spec.aspectRatios.map((item) => {
                                const preview = teamorouterRatioPreview(item);
                                return (
                                    <button
                                        key={item}
                                        type="button"
                                        className="flex h-[68px] cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border bg-transparent px-1 text-sm transition hover:opacity-80"
                                        style={{ borderColor: ratio === item ? theme.node.text : theme.node.stroke, color: theme.node.text }}
                                        onMouseDown={(event) => event.stopPropagation()}
                                        onClick={() => onConfigChange("size", item)}
                                    >
                                        <SizePreview width={preview.width} height={preview.height} color={theme.node.text} />
                                        <span>{item}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </SettingGroup>
                ) : null}
                {!visualOnly && durations.length ? (
                    <SettingGroup title="时长" color={theme.node.muted}>
                        <VideoDurationField value={config.videoSeconds} options={durations} theme={theme} onChange={(value) => onConfigChange("videoSeconds", value)} />
                    </SettingGroup>
                ) : null}
                {!visualOnly && spec.audioConfigurable ? (
                    <AudioGenerationSetting checked={audio} theme={theme} onChange={(checked) => onConfigChange("videoGenerateAudio", String(checked))} />
                ) : null}
                {!visualOnly && capabilities ? <div className="text-[11px] leading-4 opacity-55">支持输入：{capabilities}</div> : null}
            </div>
        </ImageSettingsTheme>
    );
}
```

- [ ] **Step 3: 运行前端目标测试与类型核对**

```bash
cd web && bun test src/lib/teamorouter-video.test.ts src/services/api/image/tasks.test.ts src/app/\(admin\)/admin/settings/settings-utils.test.ts
```

Expected: PASS。

- [ ] **Step 4: 汇报 UI 未实测项，等待验收（不提交）**

在汇报中写明：面板交互、浅/深主题、移动端未实测；本轮不运行构建。

---

### Task 6: P1 回归、文档同步与交付

**Files:**
- Modify: `docs/progress/pending-test.md`（顶部追加 P1 小节）
- Modify: `docs/progress/todo.md:44`（更新剩余事项）
- Verify: 前后端全量测试

**Interfaces:**
- Consumes: Task 1–5 的代码与测试。
- Produces: P1 可验收记录；无新导出接口。

- [ ] **Step 1: 运行前端目标回归**

```bash
cd web && bun test src/lib/teamorouter-video.test.ts src/services/api/image/tasks.test.ts src/app/\(admin\)/admin/settings/settings-utils.test.ts src/lib/gemini.test.ts src/services/api/video/payload/teamo.test.ts
```

Expected: 0 失败。

- [ ] **Step 2: 运行 Go 全量回归**

```bash
go test ./... -count=1
```

Expected: 0 失败。

- [ ] **Step 3: 更新待测试文档**

在 `docs/progress/pending-test.md` 的 P0 小节之后插入：

```markdown
## Teamorouter 视频 API P1：模型目录与能力约束

- 后端 `/models?type=video` 的 `model_spec.constraints` 解析为受控 `videoModelSpecs`，随渠道 JSON 保存并只投影已启用模型；pricing、provider 和 offline 模型不下发。
- 管理员“拉取模型列表”返回 `{ models, videoModelSpecs }`，本地渠道刷新与手动选择同样把视频规格写入渠道配置。
- 视频设置面板在存在规格时按目录渲染分辨率、画幅、时长与可配置音频；无规格模型保持原有行为。
- 未实测：管理员真实拉取与保存、本地渠道真实刷新、设置面板交互、浅/深主题与移动端；真实生成未执行。
```

- [ ] **Step 4: 更新 todo 剩余事项**

将 `docs/progress/todo.md:44` 的后半句更新为：

```markdown
- 【渠道】TeamoRouter 视频已适配本地直连与后端代理（OpenAI-Videos），官方 `teamorouter.com`/历史 `teamorouter.ai` 双域名、P1 模型目录 `model_spec` 约束与设置面板选项已接入；**待管理员登录后重新拉取模型列表并保存**；剩余 P2–P6：参数/素材 serializer、尾帧/多参考/音频/高级参数、报价与幂等、远端任务/会话工作台。
```

- [ ] **Step 5: 汇总 P1 验收清单，请求提交授权**

汇报：

- 改动文件与关键 diff。
- 前端目标测试与 Go 全量结果。
- 未实测项：真实管理员/本地渠道拉取、视频设置面板交互与主题/移动端、真实生成。
- 请求用户授权后再提交；建议信息：`feat(video): Teamorouter 视频模型目录与能力约束`。
```
