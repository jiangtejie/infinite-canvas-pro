# TeamoRouter 视频 API P2（参数与素材 serializer）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用 `videoModelSpecs` 驱动 TeamoRouter 视频请求体：标准/native 字段不冲突、时长/分辨率/画幅严格可用、首尾帧与多图/视频/音频参考按能力发送、负面提示词/音频/提示词上限正确，并在提交前给出可读错误而不是静默降级。

**Architecture:** 在 `lib/teamorouter-video.ts` 增加严格匹配与校验规则；新增纯 serializer 负责生成 body 和媒体 URL；P1 的 `teamo.ts` 在存在 spec 时调用新 serializer，无 spec 时保留旧逻辑；容量、提交校验和设置面板共用同一套规格。报价、consent、幂等留给 P3。

**Tech Stack:** TypeScript（Bun test）、Next.js/React、现有媒体与云存储工具。

**Spec:** `docs/superpowers/specs/2026-11-29-teamorouter-video-api-design.md`

## Global Constraints

- 只覆盖 P2：参数/素材序列化、UI 约束与提交校验；不做 quote/consent/幂等（P3）、远端任务/会话（P4/P5）。
- **不发送** `elements`、`scene_image_urls`、`keyframes`、`camera_trajectory` 或 Topaz/增强字段：官方视频目录当前没有这些能力标志，按“未声明能力不发送”不能用模型名猜测。待上游目录/API 暴露标志后再补（记录在 todo）。
- 视频参考统一使用 `reference_video_urls`；`video_url` 对应的视频编辑/升级模型没有独立能力字段，P2 不猜测混用，等目录能区分后再补。
- 未声明能力时省略字段；用户显式提供的素材/参数若模型不支持，必须报错，不能静默丢弃或降级。
- 有 spec 的模型严格使用目录；无 spec 的手工模型继续旧逻辑，不新增猜测。
- 本地素材只接受公网 HTTPS 或 data URL；转换失败/超限必须阻塞提交。
- 保留工作区其他未提交改动；前端只跑目标测试，Go 无改动则不需要重复全量；**Git 提交单独授权**。

---

### Task 1: 严格匹配、参考限额与统一校验规则

**Files:**
- Modify: `web/src/lib/teamorouter-video.ts`
- Test: `web/src/lib/teamorouter-video.test.ts`

**Interfaces:**
- Consumes: P1 的 `TeamorouterVideoModelSpec`、`teamorouterDurationOptions`、`teamorouterResolution`、`teamorouterAspectRatio`。
- Produces:
  - `TEAMOROUTER_REFERENCE_LIMITS`（30 图 / 10 视频 / 10 音频 / 视频 50MB / 音频 15MB / 15 秒总量）。
  - `teamorouterResolutionMatch(spec, value)`、`teamorouterAspectRatioMatch(spec, value)`：严格返回匹配值或空串，不静默回退。
  - `teamorouterSmartDuration(spec)`：返回 `"-1"`/`"auto"` 或空串。
  - `teamorouterVideoIssue({config, spec, prompt, references, videoReferences, audioReferences, firstFrame, lastFrame})`：返回中文错误或 null。

- [ ] **Step 1: 追加规则测试（先失败）**

在 `web/src/lib/teamorouter-video.test.ts` 追加：

```ts
import type { ReferenceAudio, ReferenceVideo } from "@/types/media";

const issueSpec = (patch: Record<string, unknown> = {}) => normalizeTeamorouterVideoModelSpec({
    constraints: {
        durations: ["4s", "8s", "15s"],
        resolutions: ["720p", "1080p", "4k"],
        aspect_ratios: ["16:9", "9:16"],
        image_input: true,
        end_image_input: false,
        reference_images: false,
        video_input: false,
        audio_input: false,
        audio: true,
        audio_configurable: true,
        prompt_character_limit: 20,
        ...patch,
    },
});

test("严格分辨率/画幅匹配不回退", () => {
    const spec = issueSpec();
    assert.equal(teamorouterResolutionMatch(spec, "720"), "720p");
    assert.equal(teamorouterResolutionMatch(spec, "4k"), "4k");
    assert.equal(teamorouterResolutionMatch(spec, "480p"), "");
    assert.equal(teamorouterAspectRatioMatch(spec, "1280x720"), "16:9");
    assert.equal(teamorouterAspectRatioMatch(spec, "1:1"), "");
});

test("Teamorouter 提交规则拦截不支持项", () => {
    const config = { videoSeconds: "8", vquality: "4k", size: "16:9", videoGenerateAudio: "false" } as unknown as AiConfig;
    const image = { id: "i1", name: "i.png", type: "image/png", dataUrl: "data:image/png;base64,AAAA" };
    const video: ReferenceVideo = { id: "v1", name: "v.mp4", type: "video/mp4", url: "https://cdn/v.mp4", durationMs: 4000 };
    const audio: ReferenceAudio = { id: "a1", name: "a.mp3", type: "audio/mpeg", url: "https://cdn/a.mp3", durationMs: 4000 };
    const base = { config, prompt: "镜头推近", references: [] as typeof image[], videoReferences: [] as ReferenceVideo[], audioReferences: [] as ReferenceAudio[], firstFrame: null as typeof image | null, lastFrame: null as typeof image | null };
    assert.match(teamorouterVideoIssue({ ...base, spec: issueSpec(), prompt: "超过二十个字符的提示词内容" }) || "", /提示词/);
    assert.match(teamorouterVideoIssue({ ...base, spec: issueSpec(), config: { ...config, videoSeconds: "30" } }) || "", /支持时长/);
    assert.match(teamorouterVideoIssue({ ...base, spec: issueSpec(), lastFrame: image }) || "", /尾帧/);
    assert.match(teamorouterVideoIssue({ ...base, spec: issueSpec(), videoReferences: [video] }) || "", /视频参考/);
    assert.match(teamorouterVideoIssue({ ...base, spec: issueSpec(), references: [image, image] }) || "", /参考图/);
    assert.match(teamorouterVideoIssue({ ...base, spec: issueSpec({ audio_input: true }), audioReferences: [audio] }) || "", /参考音频/);
    assert.equal(teamorouterVideoIssue({ ...base, spec: issueSpec(), firstFrame: image }), null);
});

test("智能时长只在目录声明时允许", () => {
    assert.equal(teamorouterSmartDuration(issueSpec()), "");
    assert.equal(teamorouterSmartDuration(issueSpec({ durations: ["-1", "4s"] })), "-1");
    assert.equal(teamorouterSmartDuration(issueSpec({ durations: ["auto", "4s"] })), "auto");
});
```

- [ ] **Step 2: 运行确认失败**

```bash
cd web && bun test src/lib/teamorouter-video.test.ts
```

Expected: 新函数不存在，编译失败。

- [ ] **Step 3: 实现严格规则**

在 `web/src/lib/teamorouter-video.ts` 追加：

```ts
import type { ReferenceAudio, ReferenceVideo } from "@/types/media";
import type { ReferenceImage } from "@/types/image";

export const TEAMOROUTER_REFERENCE_LIMITS = {
    images: 30,
    videos: 10,
    audios: 10,
    imageMaxBytes: 30 * 1024 * 1024,
    videoMaxBytes: 50 * 1024 * 1024,
    audioMaxBytes: 15 * 1024 * 1024,
    maxDurationMs: 15_000,
    totalDurationMs: 15_000,
};

export function teamorouterResolutionMatch(spec: TeamorouterVideoModelSpec, value: string) {
    const normalized = value.trim().toLowerCase();
    return spec.resolutions.find((item) => item.toLowerCase() === normalized || item.toLowerCase() === `${normalized}p`) || "";
}

export function teamorouterAspectRatioMatch(spec: TeamorouterVideoModelSpec, value: string) {
    const direct = value.trim();
    if (spec.aspectRatios.includes(direct)) return direct;
    const ratio = normalizeSeedanceRatio(direct);
    return spec.aspectRatios.includes(ratio) ? ratio : "";
}

export function teamorouterSmartDuration(spec: TeamorouterVideoModelSpec) {
    return spec.durations.map((value) => value.trim()).find((value) => value === "-1" || value.toLowerCase() === "auto") || "";
}

export function teamorouterVideoIssue({ config, spec, prompt, references, videoReferences, audioReferences, firstFrame, lastFrame }: {
    config: AiConfig;
    spec: TeamorouterVideoModelSpec;
    prompt: string;
    references: ReferenceImage[];
    videoReferences: ReferenceVideo[];
    audioReferences: ReferenceAudio[];
    firstFrame: ReferenceImage | null;
    lastFrame: ReferenceImage | null;
}) {
    if (spec.promptCharacterLimit && prompt.length > spec.promptCharacterLimit) return `提示词超过该模型上限（${spec.promptCharacterLimit} 字）`;
    const options = teamorouterDurationOptions(spec);
    const raw = String(config.videoSeconds ?? "").trim();
    const smart = teamorouterSmartDuration(spec);
    if (raw === "-1" || raw.toLowerCase() === "auto") {
        if (!smart) return "当前模型不支持智能时长，请选择目录中的固定时长";
    } else if (!Number.isFinite(Number(raw)) || Number(raw) <= 0) {
        return "请选择有效的视频时长";
    } else if (options.length && !options.includes(Number(raw))) {
        return `当前模型支持时长：${options.map(String).join("/")} 秒`;
    }
    if (spec.resolutions.length && !teamorouterResolutionMatch(spec, config.vquality)) return "当前模型不支持所选分辨率";
    if (spec.aspectRatios.length && !teamorouterAspectRatioMatch(spec, config.size)) return "当前模型不支持所选画幅";
    if (lastFrame && !spec.endImageInput) return "当前模型不支持尾帧";
    if (firstFrame && !spec.imageInput) return "当前模型不支持图片输入";
    if (!spec.referenceImages && references.length > (spec.imageInput ? 1 : 0)) return `当前模型参考图最多 ${spec.imageInput ? 1 : 0} 张`;
    if (spec.referenceImages && references.length > TEAMOROUTER_REFERENCE_LIMITS.images) return `参考图最多 ${TEAMOROUTER_REFERENCE_LIMITS.images} 张`;
    if (!spec.referenceImages && firstFrame && references.length) return "已有首帧时请移除普通参考图";
    if (videoReferences.length && !spec.videoInput) return "当前模型不支持视频参考";
    if (videoReferences.length > TEAMOROUTER_REFERENCE_LIMITS.videos) return `参考视频最多 ${TEAMOROUTER_REFERENCE_LIMITS.videos} 个`;
    let totalVideoMs = 0;
    for (const video of videoReferences) {
        if (video.bytes && video.bytes > TEAMOROUTER_REFERENCE_LIMITS.videoMaxBytes) return "参考视频超过 50MB";
        if (video.durationMs) {
            if (video.durationMs < 2000 || video.durationMs > TEAMOROUTER_REFERENCE_LIMITS.maxDurationMs) return "参考视频时长需要在 2-15 秒之间";
            totalVideoMs += video.durationMs;
        }
    }
    if (totalVideoMs > TEAMOROUTER_REFERENCE_LIMITS.totalDurationMs) return "参考视频总时长不能超过 15 秒";
    if (audioReferences.length && !spec.audioInput) return "当前模型不支持参考音频";
    if (audioReferences.length && !references.length && !videoReferences.length && !firstFrame && !lastFrame) return "参考音频需要同时提供参考图片或参考视频";
    if (audioReferences.length > TEAMOROUTER_REFERENCE_LIMITS.audios) return `参考音频最多 ${TEAMOROUTER_REFERENCE_LIMITS.audios} 个`;
    for (const audio of audioReferences) {
        if (audio.durationMs && (audio.durationMs < 2000 || audio.durationMs > TEAMOROUTER_REFERENCE_LIMITS.maxDurationMs)) return "参考音频时长需要在 2-15 秒之间";
    }
    return null;
}
```

- [ ] **Step 4: 运行规则测试确认通过**

```bash
cd web && bun test src/lib/teamorouter-video.test.ts
```

Expected: PASS。

- [ ] **Step 5: 汇报，等待验收（不提交）**

---

### Task 2: Teamorouter 生成 body serializer

**Files:**
- Create: `web/src/services/api/video/payload/teamorouter-payload.ts`
- Create: `web/src/services/api/video/payload/teamorouter-payload.test.ts`

**Interfaces:**
- Consumes: Task 1 的严格匹配/校验/限额；`imageToDataUrl`、`resolveMediaUrl`、`readFileAsDataUrl`、`publicHttpUrl`、`seedancePixelLabel`、`boolConfig`。
- Produces:
  - `teamorouterVideoDialect(model): "native" | "standard"`。
  - `createTeamorouterVideoBody({config, model, prompt, spec, input}): Promise<Record<string, unknown>>`，失败抛 `VideoRequestError`。

- [ ] **Step 1: 写 serializer 测试（先失败）**

Create `web/src/services/api/video/payload/teamorouter-payload.test.ts`:

```ts
import assert from "node:assert/strict";
import test from "node:test";

import type { AiConfig } from "@/stores/use-config-store";
import type { ReferenceAudio, ReferenceVideo } from "@/types/media";

import type { VideoReferenceInput } from "../types";
import { createTeamorouterVideoBody, teamorouterVideoDialect } from "./teamorouter-payload";

const spec = (patch: Record<string, unknown> = {}) => ({
    durations: ["4s", "5s", "15s"],
    resolutions: ["480p", "720p", "1080p", "4k"],
    aspectRatios: ["16:9", "9:16", "21:9"],
    promptCharacterLimit: 2500,
    imageInput: true,
    endImageInput: true,
    referenceImages: true,
    videoInput: true,
    audioInput: true,
    audio: true,
    audioConfigurable: true,
    ...patch,
});

const config = (patch: Partial<AiConfig> = {}) => ({
    videoSeconds: "5",
    vquality: "4k",
    size: "16:9",
    videoNegativePrompt: "",
    videoGenerateAudio: "false",
    ...patch,
} as AiConfig);

const input = (patch: Partial<Required<VideoReferenceInput>> = {}): Required<VideoReferenceInput> => ({
    references: [],
    videoReferences: [],
    audioReferences: [],
    firstFrame: null,
    lastFrame: null,
    ...patch,
});

test("标准方言生成 size/参考/尾帧/音频/负面提示词", async () => {
    const image = { id: "i", name: "i.png", type: "image/png", dataUrl: "data:image/png;base64,AAAA" };
    const video: ReferenceVideo = { id: "v", name: "v.mp4", type: "video/mp4", url: "https://cdn/v.mp4", durationMs: 4000 };
    const audio: ReferenceAudio = { id: "a", name: "a.mp3", type: "audio/mpeg", url: "https://cdn/a.mp3", durationMs: 4000 };
    const body = await createTeamorouterVideoBody({
        config: config({ videoNegativePrompt: "模糊" }),
        model: "seedance-2-0-text-to-video-basic",
        prompt: "镜头推近",
        spec: spec() as never,
        input: input({ references: [image, image], firstFrame: image, lastFrame: image, videoReferences: [video], audioReferences: [audio] }),
    });
    assert.equal(body.seconds, "5");
    assert.equal(body.size, "3840x2160");
    assert.deepEqual(body.input_reference, { image_url: image.dataUrl });
    assert.equal(body.end_image_url, image.dataUrl);
    assert.deepEqual(body.reference_image_urls, [image.dataUrl, image.dataUrl]);
    assert.deepEqual(body.reference_video_urls, ["https://cdn/v.mp4"]);
    assert.deepEqual(body.reference_audio_urls, ["https://cdn/a.mp3"]);
    assert.equal(body.negative_prompt, "模糊");
    assert.equal(body.audio, false);
});

test("MiniMax native 方言发 aspect_ratio 与精确 resolution，不发 size", async () => {
    assert.equal(teamorouterVideoDialect("minimax-h3-image-to-video"), "native");
    const body = await createTeamorouterVideoBody({
        config: config({ vquality: "2k", size: "9:16" }),
        model: "minimax-h3-image-to-video",
        prompt: "p",
        spec: spec({ resolutions: ["768P", "2k"], aspectRatios: ["16:9", "9:16"] }) as never,
        input: input(),
    });
    assert.equal(body.aspect_ratio, "9:16");
    assert.equal(body.resolution, "2k");
    assert.equal(body.size, undefined);
});

test("不支持的分辨率/时长/提示词长度会报错而不是降级", async () => {
    await assert.rejects(createTeamorouterVideoBody({ config: config({ vquality: "1080p" }), model: "seedance-2-0-mini-text-to-video-basic", prompt: "p", spec: spec({ resolutions: ["480p", "720p"] }) as never, input: input() }), /分辨率/);
    await assert.rejects(createTeamorouterVideoBody({ config: config({ videoSeconds: "30" }), model: "seedance-2-0-text-to-video-basic", prompt: "p", spec: spec() as never, input: input() }), /支持时长/);
    await assert.rejects(createTeamorouterVideoBody({ config: config(), model: "m", prompt: "123456", spec: spec({ promptCharacterLimit: 5 }) as never, input: input() }), /上限/);
});

test("不可配置音频时不发送 audio", async () => {
    const body = await createTeamorouterVideoBody({
        config: config({ videoGenerateAudio: "true" }),
        model: "m",
        prompt: "p",
        spec: spec({ audioConfigurable: false }) as never,
        input: input(),
    });
    assert.equal("audio" in body, false);
});
```

- [ ] **Step 2: 运行确认失败**

```bash
cd web && bun test src/services/api/video/payload/teamorouter-payload.test.ts
```

Expected: 模块不存在，失败。

- [ ] **Step 3: 实现 serializer**

Create `web/src/services/api/video/payload/teamorouter-payload.ts`:

```ts
import { readFileAsDataUrl } from "@/lib/image-utils";
import { boolConfig, seedancePixelLabel } from "@/lib/seedance-video";
import { teamorouterAspectRatioMatch, teamorouterResolutionMatch, teamorouterSmartDuration, teamorouterVideoIssue, type TeamorouterVideoModelSpec } from "@/lib/teamorouter-video";
import { resolveMediaUrl } from "@/services/file-storage";
import { imageToDataUrl } from "@/services/image-storage";
import type { AiConfig } from "@/stores/use-config-store";
import type { ReferenceImage } from "@/types/image";
import type { ReferenceAudio, ReferenceVideo } from "@/types/media";

import { VideoRequestError, type VideoReferenceInput } from "../types";
import { publicHttpUrl } from "./shared";

const PIXEL_HEIGHTS: Record<string, number> = { "480p": 480, "720p": 720, "1080p": 1080, "2k": 1440, "4k": 2160 };
const PIXEL_RATIOS = ["16:9", "4:3", "1:1", "3:4", "9:16", "21:9"];

export function teamorouterVideoDialect(model: string): "native" | "standard" {
    return model.toLowerCase().includes("minimax-h3") ? "native" : "standard";
}

function durationSeconds(config: AiConfig, spec: TeamorouterVideoModelSpec) {
    const raw = String(config.videoSeconds ?? "").trim();
    const smart = teamorouterSmartDuration(spec);
    if (raw === "-1" || raw.toLowerCase() === "auto") return smart.toLowerCase() === "auto" ? "auto" : smart;
    return String(Math.round(Number(raw)));
}

function sizeFor(config: AiConfig, spec: TeamorouterVideoModelSpec) {
    const ratio = teamorouterAspectRatioMatch(spec, config.size);
    if (!ratio || ratio === "adaptive" || ratio === "auto") return "";
    const resolution = teamorouterResolutionMatch(spec, config.vquality);
    const known = resolution.toLowerCase();
    if (PIXEL_HEIGHTS[known] && PIXEL_RATIOS.includes(ratio)) return seedancePixelLabel(known, ratio);
    const height = PIXEL_HEIGHTS[known] || Number(/^(\d+)/.exec(resolution)?.[1]) || 720;
    const [w, h] = ratio.split(":").map(Number);
    if (!w || !h) return "";
    const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);
    return w >= h ? `${even((height * w) / h)}x${even(height)}` : `${even(height)}x${even((height * h) / w)}`;
}

async function imageUrl(reference: ReferenceImage) {
    const direct = reference.dataUrl?.startsWith("data:") ? reference.dataUrl : publicHttpUrl(reference.url) || publicHttpUrl(reference.dataUrl);
    const url = direct || await imageToDataUrl(reference);
    if (!url) throw new VideoRequestError("参考图读取失败，请重新上传");
    return url;
}

async function mediaUrl(media: ReferenceVideo | ReferenceAudio, maxBytes: number, label: string) {
    const resolved = await resolveMediaUrl(media.storageKey, media.url);
    const direct = publicHttpUrl(resolved) || publicHttpUrl(media.url);
    if (direct) return direct;
    const response = await fetch(resolved);
    if (!response.ok) throw new VideoRequestError(`${label}读取失败：${response.status}`);
    const blob = await response.blob();
    if (blob.size > maxBytes) throw new VideoRequestError(`${label}超过 ${Math.floor(maxBytes / 1024 / 1024)}MB`);
    return readFileAsDataUrl(new File([blob], media.name || label, { type: media.type || blob.type || "application/octet-stream" }), `${label}读取失败`);
}

async function applyMedia(body: Record<string, unknown>, spec: TeamorouterVideoModelSpec, input: Required<VideoReferenceInput>) {
    const first = input.firstFrame || (!spec.referenceImages && spec.imageInput ? input.references[0] : null);
    if (first) body.input_reference = { image_url: await imageUrl(first) };
    if (input.lastFrame) body.end_image_url = await imageUrl(input.lastFrame);
    if (spec.referenceImages && input.references.length) {
        body.reference_image_urls = await Promise.all(input.references.map(imageUrl));
    }
    if (input.videoReferences.length) {
        body.reference_video_urls = await Promise.all(input.videoReferences.map((video) => mediaUrl(video, 50 * 1024 * 1024, "参考视频")));
    }
    if (input.audioReferences.length) {
        body.reference_audio_urls = await Promise.all(input.audioReferences.map((audio) => mediaUrl(audio, 15 * 1024 * 1024, "参考音频")));
    }
}

export async function createTeamorouterVideoBody({ config, model, prompt, spec, input }: {
    config: AiConfig;
    model: string;
    prompt: string;
    spec: TeamorouterVideoModelSpec;
    input: Required<VideoReferenceInput>;
}) {
    const issue = teamorouterVideoIssue({ config, spec, prompt, references: input.references, videoReferences: input.videoReferences, audioReferences: input.audioReferences, firstFrame: input.firstFrame, lastFrame: input.lastFrame });
    if (issue) throw new VideoRequestError(issue);
    const seconds = durationSeconds(config, spec);
    const body: Record<string, unknown> = { model, prompt };
    if (seconds === "auto" || seconds === "-1") body.duration = seconds;
    else body.seconds = seconds;
    if (teamorouterVideoDialect(model) === "native") {
        const ratio = teamorouterAspectRatioMatch(spec, config.size);
        if (ratio) body.aspect_ratio = ratio;
        const resolution = teamorouterResolutionMatch(spec, config.vquality);
        if (resolution) body.resolution = resolution;
    } else {
        const size = sizeFor(config, spec);
        if (size) body.size = size;
    }
    const negative = (config.videoNegativePrompt || "").trim();
    if (negative) body.negative_prompt = negative;
    if (spec.audioConfigurable) body.audio = boolConfig(config.videoGenerateAudio, false);
    await applyMedia(body, spec, input);
    return body;
}
```

注意 `applyMedia` 在 `teamorouterVideoIssue` 通过后才执行，不会静默忽略不支持素材；`first` 选择使用 `input.references[0]` 仅在非 referenceImages 的 imageInput 模型。

- [ ] **Step 4: 运行 serializer 测试确认通过**

```bash
cd web && bun test src/services/api/video/payload/teamorouter-payload.test.ts
```

Expected: PASS。

- [ ] **Step 5: 汇报，等待验收（不提交）**

---

### Task 3: 参考容量与首尾帧能力

**Files:**
- Modify: `web/src/lib/video-reference-limits.ts`
- Create/Modify: `web/src/lib/video-reference-limits.test.ts`

**Interfaces:**
- Consumes: `teamorouterVideoSpec`、`TEAMOROUTER_REFERENCE_LIMITS`。
- Produces: `videoReferenceCapacity`/`videoReferenceLimits`/`videoFrameReferencesEnabled` 对 Teamo spec 的容量分支。

- [ ] **Step 1: 写容量测试（先失败）**

Create `web/src/lib/video-reference-limits.test.ts`（若已存在则追加）：

```ts
import assert from "node:assert/strict";
import test from "node:test";

import type { AiConfig } from "@/stores/use-config-store";

import { videoFrameReferencesEnabled, videoReferenceCapacity } from "./video-reference-limits";

const spec = (patch: Record<string, boolean> = {}) => ({
    durations: ["4s", "15s"],
    resolutions: ["720p"],
    aspectRatios: ["16:9"],
    imageInput: true,
    endImageInput: true,
    referenceImages: true,
    videoInput: true,
    audioInput: true,
    audio: true,
    audioConfigurable: true,
    ...patch,
});

const config = (patch: Record<string, unknown> = {}) => ({
    channelMode: "local",
    model: "m",
    videoModel: "m",
    videoChannelId: "teamo",
    activeChannelId: "teamo",
    localChannels: [{ id: "teamo", protocol: "openai", name: "teamo", baseUrl: "https://api.teamorouter.com", apiKey: "k", models: ["m"], videoModelSpecs: { m: spec() } }],
    ...patch,
} as unknown as AiConfig);

test("Teamorouter 参考容量按模型能力开放", () => {
    const capacity = videoReferenceCapacity(config(), "m");
    assert.equal(capacity.imageLimit, 30);
    assert.equal(capacity.videoLimit, 10);
    assert.equal(capacity.audioLimit, 10);
    assert.equal(videoFrameReferencesEnabled(config(), "m"), true);
    const text = config({ localChannels: [{ id: "teamo", protocol: "openai", name: "teamo", baseUrl: "https://api.teamorouter.com", apiKey: "k", models: ["m"], videoModelSpecs: { m: spec({ imageInput: false, endImageInput: false, referenceImages: false, videoInput: false, audioInput: false }) } }] });
    assert.equal(videoReferenceCapacity(text, "m").imageLimit, 0);
    assert.equal(videoFrameReferencesEnabled(text, "m"), false);
});
```

- [ ] **Step 2: 运行确认失败**

```bash
cd web && bun test src/lib/video-reference-limits.test.ts
```

Expected: Teamo 分支不存在，容量仍为 Seedance 默认，断言失败。

- [ ] **Step 3: 实现容量分支**

在 `web/src/lib/video-reference-limits.ts` 导入：

```ts
import { TEAMOROUTER_REFERENCE_LIMITS, teamorouterVideoSpec } from "@/lib/teamorouter-video";
```

`videoReferenceLimits` 顶部增加：

```ts
    const teamorouterSpec = teamorouterVideoSpec(config, model);
    if (teamorouterSpec) return TEAMOROUTER_REFERENCE_LIMITS;
```

`videoReferenceCapacity` 在 `limits` 计算后增加：

```ts
    const teamorouterSpec = teamorouterVideoSpec(config, model);
    if (teamorouterSpec) {
        return {
            limits: TEAMOROUTER_REFERENCE_LIMITS,
            omni: "",
            klingWorkbench: null,
            acceptsVideoReferences: teamorouterSpec.videoInput,
            imageLimit: teamorouterSpec.referenceImages ? TEAMOROUTER_REFERENCE_LIMITS.images : teamorouterSpec.imageInput ? 1 : 0,
            videoLimit: teamorouterSpec.videoInput ? TEAMOROUTER_REFERENCE_LIMITS.videos : 0,
            audioLimit: teamorouterSpec.audioInput ? TEAMOROUTER_REFERENCE_LIMITS.audios : 0,
        };
    }
```

`videoFrameReferencesEnabled` 在 workflow/Kling 判断后增加：

```ts
    const teamorouterSpec = teamorouterVideoSpec(config, model);
    if (teamorouterSpec) return teamorouterSpec.imageInput || teamorouterSpec.endImageInput;
```

- [ ] **Step 4: 运行容量测试确认通过**

```bash
cd web && bun test src/lib/video-reference-limits.test.ts
```

Expected: PASS。

- [ ] **Step 5: 汇报，等待验收（不提交）**

---

### Task 4: 提交校验接入工作台

**Files:**
- Modify: `web/src/app/(user)/video/validation.ts:16-53`
- Modify: `web/src/app/(user)/video/page.tsx:582`
- Test: `web/src/app/(user)/video/validation.test.ts`

**Interfaces:**
- Consumes: `teamorouterVideoSpec`、`teamorouterVideoIssue`。
- Produces: `validateVideoRequest` 增加 `firstFrame`、`lastFrame`、`audioReferences` 参数；Teamorouter spec 存在时优先走统一 issue。

- [ ] **Step 1: 更新校验测试（先失败）**

在 `validation.test.ts` 的 `input` 辅助对象增加：

```ts
    firstFrame: null,
    lastFrame: null,
    audioReferences: [],
```

并在文件末尾追加：

```ts
test("teamorouter spec 拦截不支持尾帧与超长提示词", () => {
    const teamorouter = baseConfig({
        model: "m",
        videoModel: "m",
        videoSeconds: "8",
        vquality: "720p",
        size: "16:9",
        activeChannelId: "c1",
        videoChannelId: "c1",
        localChannels: [{ id: "c1", protocol: "openai", name: "teamo", baseUrl: "https://api.teamorouter.com", apiKey: "k", models: ["m"], videoModelSpecs: { m: { durations: ["4s", "8s"], resolutions: ["720p"], aspectRatios: ["16:9"], promptCharacterLimit: 5, imageInput: true, videoInput: false, audioInput: false, audio: false, audioConfigurable: false, endImageInput: false, referenceImages: false } } }],
    });
    const frame = { id: "f", name: "f.png", type: "image/png", dataUrl: "data:image/png;base64,AAAA" };
    assert.match(validateVideoRequest(input({ config: teamorouter, model: "m", lastFrame: frame }))?.message || "", /尾帧/);
    assert.match(validateVideoRequest(input({ config: teamorouter, model: "m", prompt: "123456" }))?.message || "", /上限/);
    assert.equal(validateVideoRequest(input({ config: teamorouter, model: "m", firstFrame: frame })), null);
});
```

`baseConfig` 是测试文件已有的配置工厂；如果 `localChannels` 的类型不接受 `videoModelSpecs`，先完成 P1 的渠道类型改动（已合入），无需额外转换。

- [ ] **Step 2: 运行确认失败**

```bash
cd web && bun test src/app/\(user\)/video/validation.test.ts
```

Expected: TypeScript/断言失败（Teamorouter 未校验尾帧/上限）。

- [ ] **Step 3: 扩展 validateVideoRequest**

`validation.ts` 导入：

```ts
import { teamorouterVideoIssue, teamorouterVideoSpec } from "@/lib/teamorouter-video";
import type { ReferenceAudio } from "@/types/media";
```

函数签名增加：

```ts
    firstFrame,
    lastFrame,
    audioReferences,
}: {
    ...
    firstFrame: ReferenceImage | null;
    lastFrame: ReferenceImage | null;
    audioReferences: ReferenceAudio[];
```

在 `if (!configReady)` 之后、Kling 判断之前增加：

```ts
    const teamorouterSpec = teamorouterVideoSpec(config, model);
    if (teamorouterSpec) {
        const issue = teamorouterVideoIssue({ config, spec: teamorouterSpec, prompt, references, videoReferences, audioReferences, firstFrame, lastFrame });
        if (issue) return { tone: "error", message: issue };
    }
```

- [ ] **Step 4: 页面调用传入新字段**

`page.tsx` 的 `validateVideoRequest({...})` 增加：

```ts
firstFrame: firstFrameItem,
lastFrame: lastFrameItem,
audioReferences: audioReferenceItems,
```

- [ ] **Step 5: 运行校验测试确认通过**

```bash
cd web && bun test src/app/\(user\)/video/validation.test.ts
```

Expected: PASS。

- [ ] **Step 6: 汇报，等待验收（不提交）**

---

### Task 5: 设置面板补充与 `teamo.ts` 接入

**Files:**
- Modify: `web/src/components/video-settings-panel.tsx`
- Modify: `web/src/services/api/video/payload/teamo.ts`
- Test: `web/src/services/api/video/payload/teamo.test.ts`

**Interfaces:**
- Consumes: Task 2 的 `createTeamorouterVideoBody`、P1 的 `teamorouterVideoSpec`。
- Produces: `createTeamoVideoRequestBody` 在存在 spec 时走新 serializer；无 spec 保持旧逻辑。Teamo 面板显示负面提示词与提示词上限。

- [ ] **Step 1: 让 Teamo 面板渲染负面提示词与上限**

`VideoSettingsPanel` 调用 Teamo 分支时传入 `hideNegativePrompt`：

```tsx
return <TeamorouterVideoSettingsPanel config={config} spec={teamorouterSpec} onConfigChange={onConfigChange} theme={theme} showTitle={showTitle} className={className} visualOnly={visualOnly} hideNegativePrompt={hideNegativePrompt} />;
```

`TeamorouterVideoSettingsPanel` 参数增加 `hideNegativePrompt: boolean`，在 `showTitle` 之后增加：

```tsx
                {!hideNegativePrompt && !visualOnly ? (
                    <SettingGroup title="负面提示词" color={theme.node.muted}>
                        <Input.TextArea
                            value={config.videoNegativePrompt || ""}
                            placeholder="描述不希望出现在视频中的内容"
                            autoSize={{ minRows: 3, maxRows: 6 }}
                            className="rounded-xl placeholder:!text-[var(--canvas-placeholder)] placeholder:!opacity-55"
                            style={{ background: theme.node.fill, borderColor: theme.node.stroke, color: theme.node.text, WebkitTextFillColor: theme.node.text, "--canvas-placeholder": theme.node.placeholder } as CSSProperties}
                            onMouseDown={(event) => event.stopPropagation()}
                            onChange={(event) => onConfigChange("videoNegativePrompt", event.target.value)}
                        />
                    </SettingGroup>
                ) : null}
                {spec.promptCharacterLimit ? <div className="text-[11px] leading-4 opacity-55">提示词上限 {spec.promptCharacterLimit} 字</div> : null}
```

同时在该组件内加设置回写，避免默认 `720`/像素尺寸与目录不匹配导致首次生成被校验拦截。顶部补 `import { useEffect } from "react";`，并在计算 `capabilities` 后增加：

```tsx
    useEffect(() => {
        const durations = teamorouterDurationOptions(spec);
        const smart = teamorouterSmartDuration(spec);
        const current = String(config.videoSeconds ?? "").trim();
        const nextSeconds = current === "-1" || current.toLowerCase() === "auto"
            ? (smart ? (smart.toLowerCase() === "auto" ? "auto" : smart) : String(durations[0] ?? current))
            : durations.includes(Number(current)) ? current : String(durations[0] ?? current);
        if (nextSeconds && nextSeconds !== current) onConfigChange("videoSeconds", nextSeconds);
        const resolution = teamorouterResolutionMatch(spec, config.vquality) || spec.resolutions[0] || "";
        if (resolution && resolution !== config.vquality) onConfigChange("vquality", resolution);
        const ratio = teamorouterAspectRatioMatch(spec, config.size) || spec.aspectRatios[0] || "";
        if (ratio && ratio !== config.size) onConfigChange("size", ratio);
    }, [config.size, config.videoSeconds, config.vquality, onConfigChange, spec]);
```

导入需包含 `teamorouterSmartDuration`、`teamorouterResolutionMatch`、`teamorouterAspectRatioMatch`。

- [ ] **Step 2: 接入 `teamo.ts`，保留旧逻辑**

在 `teamo.ts` 导入：

```ts
import { teamorouterVideoSpec } from "@/lib/teamorouter-video";
import { createTeamorouterVideoBody } from "./teamorouter-payload";
```

将现有 `createTeamoVideoRequestBody` 改名为 `createLegacyTeamoVideoRequestBody`（不导出），并新增：

```ts
export async function createTeamoVideoRequestBody(config: AiConfig, model: string, prompt: string, input: Required<VideoReferenceInput>) {
    const spec = teamorouterVideoSpec(config, model);
    if (spec) return createTeamorouterVideoBody({ config, model, prompt, spec, input });
    return createLegacyTeamoVideoRequestBody(config, model, prompt, input);
}
```

- [ ] **Step 3: 追加接入测试**

在 `teamo.test.ts` 末尾追加：

```ts
test("TeamoRouter 有 spec 时使用目录驱动 serializer", async () => {
    const local = config({
        baseUrl: "https://api.teamorouter.com",
        localChannels: [{ id: "teamo", protocol: "openai", name: "teamo", baseUrl: "https://api.teamorouter.com", apiKey: "k", models: [config().model], videoModelSpecs: { [config().model]: { durations: ["4s", "15s"], resolutions: ["480p", "720p", "1080p", "4k"], aspectRatios: ["16:9", "9:16"], imageInput: true, endImageInput: true, referenceImages: false, videoInput: false, audioInput: false, audio: true, audioConfigurable: true } } }],
        videoSeconds: "15",
        vquality: "4k",
        size: "16:9",
    });
    const body = await createVideoRequestBody(local, local.model, "p", emptyInput);
    assert.equal(body.seconds, "15");
    assert.equal((body as Record<string, unknown>).size, "3840x2160");
    assert.equal((body as Record<string, unknown>).audio, false);
});
```

- [ ] **Step 4: 运行接入测试确认通过**

```bash
cd web && bun test src/services/api/video/payload/teamo.test.ts src/services/api/video/payload/teamorouter-payload.test.ts
```

Expected: PASS（旧 13 条 + 新 1 条 + serializer 用例）。

- [ ] **Step 5: 汇报 UI 未实测项，等待验收（不提交）**

说明：面板负面提示词/上限显示、浅深主题、移动端未实测；本轮不运行构建。

---

### Task 6: P2 回归、文档同步与交付

**Files:**
- Modify: `docs/progress/pending-test.md`（P1 之后追加 P2 小节）
- Modify: `docs/progress/todo.md:44`
- Verify: 前端目标回归

**Interfaces:**
- Consumes: Task 1–5。
- Produces: P2 可验收记录。

- [ ] **Step 1: 运行前端目标回归**

```bash
cd web && bun test src/lib/teamorouter-video.test.ts src/lib/video-reference-limits.test.ts src/services/api/video/payload/teamorouter-payload.test.ts src/services/api/video/payload/teamo.test.ts src/app/\(user\)/video/validation.test.ts src/lib/gemini.test.ts src/services/api/image/tasks.test.ts src/app/\(admin\)/admin/settings/settings-utils.test.ts
```

Expected: 0 失败。

- [ ] **Step 2: 更新待测试文档**

在 `docs/progress/pending-test.md` 的 P1 小节之后插入：

```markdown
## Teamorouter 视频 API P2：参数与素材 serializer

- 有 `videoModelSpecs` 的 TeamoRouter 模型按目录严格选择时长/分辨率/画幅；标准模型发 `seconds + size`，MiniMax native 发 `aspect_ratio + resolution`，不再把 4K 降级、不把 `-1` 静默改成 4 秒。
- 支持首帧 `input_reference`、尾帧 `end_image_url`、`reference_image_urls`、`reference_video_urls`、`reference_audio_urls`；模型未声明能力或参考超限时提交前报错，不静默丢弃。
- 负面提示词、可配置音频、提示词上限接入 Teamo 面板与统一提交校验；elements/keyframes/camera/增强字段因官方目录暂无可声明能力标志，P2 不发送。
- 未实测：真实生成、管理员/本地渠道真实目录、设置面板交互、浅/深主题与移动端；本轮未运行构建。
```

- [ ] **Step 3: 更新 todo 剩余事项**

将 `docs/progress/todo.md:44` 更新为：

```markdown
- 【渠道】TeamoRouter 视频已适配双域名、P1 模型目录与 P2 参数/素材 serializer；**待管理员登录后重新拉取模型列表并保存**；剩余 P3–P6：报价与幂等/consent、远端任务、会话、高级字段（elements/keyframes/camera/增强，需上游目录能力标志）。
```

- [ ] **Step 4: 汇总 P2 验收清单，请求提交授权**

汇报：

- 改动文件与关键 diff。
- 前端目标测试结果；Go 无改动则不重复全量。
- 未实测项与范围决策（高级字段未发送的原因）。
- 请求用户授权后再提交；建议信息：`feat(video): Teamorouter 视频参数与素材序列化`。
```
