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

test("480p 16:9 使用 TeamoRouter 的 854x480", async () => {
    const body = await createTeamorouterVideoBody({
        config: config({ vquality: "480p", size: "16:9" }),
        model: "seedance-2-0-mini-text-to-video-basic",
        prompt: "p",
        spec: spec({ resolutions: ["480p", "720p"] }) as never,
        input: input(),
    });
    assert.equal(body.size, "854x480");
});

test("MiniMax native 方言发 duration、aspect_ratio 与精确 resolution，不发 size/seconds", async () => {
    assert.equal(teamorouterVideoDialect("minimax-h3-image-to-video"), "native");
    const body = await createTeamorouterVideoBody({
        config: config({ vquality: "2k", size: "9:16" }),
        model: "minimax-h3-image-to-video",
        prompt: "p",
        spec: spec({ resolutions: ["768P", "2k"], aspectRatios: ["16:9", "9:16"] }) as never,
        input: input(),
    });
    assert.equal(body.duration, "5s");
    assert.equal(body.seconds, undefined);
    assert.equal(body.aspect_ratio, "9:16");
    assert.equal(body.resolution, "2k");
    assert.equal(body.size, undefined);
});

test("不支持的分辨率/时长/提示词长度会报错而不是降级", async () => {
    await assert.rejects(createTeamorouterVideoBody({ config: config({ vquality: "1080p" }), model: "seedance-2-0-mini-text-to-video-basic", prompt: "p", spec: spec({ resolutions: ["480p", "720p"] }) as never, input: input() }), /分辨率/);
    await assert.rejects(createTeamorouterVideoBody({ config: config({ videoSeconds: "30" }), model: "seedance-2-0-text-to-video-basic", prompt: "p", spec: spec() as never, input: input() }), /支持时长/);
    await assert.rejects(createTeamorouterVideoBody({ config: config(), model: "m", prompt: "123456", spec: spec({ promptCharacterLimit: 5 }) as never, input: input() }), /上限/);
});

test("未声明能力时不发送高级字段", async () => {
    const body = await createTeamorouterVideoBody({
        config: config({
            videoElementList: [{ name: "角色", description: "", references: [] }],
            videoMultiPrompt: [{ prompt: "a", duration: "1" }],
            videoMode: "pro",
        }),
        model: "seedance-2-0-text-to-video-basic",
        prompt: "p",
        spec: spec() as never,
        input: input({ firstFrame: { id: "i", name: "i.png", type: "image/png", dataUrl: "data:image/png;base64,AAAA" } }),
    });
    for (const key of ["elements", "scene_image_urls", "keyframes", "camera_trajectory", "video_url"]) {
        assert.equal(key in body, false, key);
    }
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
