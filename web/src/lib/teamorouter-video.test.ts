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
        model: "m",
        videoModel: "m",
        activeChannelId: "teamo",
        videoChannelId: "teamo",
        localChannels: [{ id: "teamo", protocol: "openai", name: "teamo", baseUrl: "https://api.teamorouter.com", apiKey: "k", models: ["m"], videoModelSpecs: { m: { durations: ["4s"], resolutions: ["720p"], aspectRatios: ["16:9"], imageInput: false, videoInput: false, audioInput: false, audio: false, audioConfigurable: false, endImageInput: false, referenceImages: false } } }],
    } as unknown as AiConfig;
    assert.deepEqual(teamorouterVideoSpec(config, "m")?.resolutions, ["720p"]);
    assert.equal(teamorouterVideoSpec(config, "other"), undefined);
});
