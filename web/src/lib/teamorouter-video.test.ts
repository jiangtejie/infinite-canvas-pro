import assert from "node:assert/strict";
import test from "node:test";

import type { AiConfig } from "@/stores/use-config-store";
import type { ReferenceAudio, ReferenceVideo } from "@/types/media";

import { normalizeTeamorouterRawVideoModelSpecs, normalizeTeamorouterVideoModelSpec, teamorouterAspectRatio, teamorouterAspectRatioMatch, teamorouterDurationOptions, teamorouterRatioPreview, teamorouterResolution, teamorouterResolutionMatch, teamorouterSmartDuration, teamorouterVideoIssue, teamorouterVideoSpec } from "./teamorouter-video";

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
        model: "m",
        videoModel: "m",
        activeChannelId: "teamo",
        videoChannelId: "teamo",
        localChannels: [{ id: "teamo", protocol: "openai", name: "teamo", baseUrl: "https://api.teamorouter.com", apiKey: "k", models: ["m"], videoModelSpecs: { m: { durations: ["4s"], resolutions: ["720p"], aspectRatios: ["16:9"], imageInput: false, videoInput: false, audioInput: false, audio: false, audioConfigurable: false, endImageInput: false, referenceImages: false } } }],
    } as unknown as AiConfig;
    assert.deepEqual(teamorouterVideoSpec(config, "m")?.resolutions, ["720p"]);
    assert.equal(teamorouterVideoSpec(config, "other"), undefined);
});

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
    assert.match(teamorouterVideoIssue({ ...base, spec: issueSpec(), prompt: "这是一个超过二十个字符限制的提示词内容用于测试" }) || "", /提示词/);
    assert.match(teamorouterVideoIssue({ ...base, spec: issueSpec(), config: { ...config, videoSeconds: "30" } }) || "", /支持时长/);
    assert.match(teamorouterVideoIssue({ ...base, spec: issueSpec(), lastFrame: image }) || "", /尾帧/);
    assert.match(teamorouterVideoIssue({ ...base, spec: issueSpec(), videoReferences: [video] }) || "", /视频参考/);
    assert.match(teamorouterVideoIssue({ ...base, spec: issueSpec(), references: [image, image] }) || "", /参考图/);
    assert.match(teamorouterVideoIssue({ ...base, spec: issueSpec({ audio_input: true }), audioReferences: [audio] }) || "", /参考音频/);
    assert.equal(teamorouterVideoIssue({ ...base, spec: issueSpec(), firstFrame: image }), null);
});

test("参考媒体格式与音频总时长校验", () => {
    const config = { videoSeconds: "8", vquality: "1080p", size: "16:9", videoGenerateAudio: "false" } as unknown as AiConfig;
    const image = { id: "i1", name: "i.png", type: "image/png", dataUrl: "data:image/png;base64,AAAA" };
    const video: ReferenceVideo = { id: "v1", name: "v.mp4", type: "video/mp4", url: "https://cdn/v.mp4", durationMs: 4000 };
    const audio: ReferenceAudio = { id: "a1", name: "a.mp3", type: "audio/mpeg", url: "https://cdn/a.mp3", durationMs: 4000 };
    const spec = issueSpec({ image_input: true, video_input: true, audio_input: true, reference_images: true });
    const base = { config, prompt: "p", references: [image], videoReferences: [] as ReferenceVideo[], audioReferences: [] as ReferenceAudio[], firstFrame: null, lastFrame: null };
    assert.match(teamorouterVideoIssue({ ...base, spec, videoReferences: [{ ...video, type: "video/webm", name: "v.webm" }] }) || "", /MP4\/MOV/);
    assert.match(teamorouterVideoIssue({ ...base, spec, audioReferences: [{ ...audio, type: "audio/webm", name: "a.webm" }] }) || "", /MP3\/WAV/);
    assert.match(teamorouterVideoIssue({ ...base, spec, audioReferences: [{ ...audio, durationMs: 10_000 }, { ...audio, durationMs: 10_000 }] }) || "", /总时长/);
});

test("智能时长只在目录声明时允许", () => {
    assert.equal(teamorouterSmartDuration(issueSpec()), "");
    assert.equal(teamorouterSmartDuration(issueSpec({ durations: ["-1", "4s"] })), "-1");
    assert.equal(teamorouterSmartDuration(issueSpec({ durations: ["auto", "4s"] })), "auto");
});
