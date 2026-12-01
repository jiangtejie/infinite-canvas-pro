import assert from "node:assert/strict";
import test from "node:test";

import axios from "axios";

import { listTeamorouterRemoteTasks, parseTeamorouterConversations, parseTeamorouterRemoteRequest, teamorouterRemoteContentUrl } from "./remote";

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

test("解析 request 的 parameters 结构", () => {
    const request = parseTeamorouterRemoteRequest({ parameters: { model: "m", prompt: "p", duration: "4s", resolution: "480p", aspect_ratio: "16:9" }, missing_media: [] }, { id: "v1", model: "m" } as never);
    assert.equal(request.prompt, "p");
    assert.equal(request.seconds, "4");
    assert.equal(request.resolution, "480p");
    assert.equal(request.aspectRatio, "16:9");
});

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

test("content URL 使用 variant=video 并保留渠道选择模型", () => {
    const config = { channelMode: "local", baseUrl: "https://api.teamorouter.com", model: "m", videoModel: "m" } as never;
    assert.equal(teamorouterRemoteContentUrl(config, "m", "v1"), "https://api.teamorouter.com/v1/videos/v1/content?model=m&variant=video");
});

const remoteConfig = () => ({
    channelMode: "local",
    baseUrl: "https://api.teamorouter.com",
    apiKey: "k",
    model: "m",
    videoModel: "m",
    activeChannelId: "teamo",
    videoChannelId: "teamo",
    localChannels: [{ id: "teamo", protocol: "openai", name: "teamo", baseUrl: "https://api.teamorouter.com", apiKey: "k", models: ["m"] }],
}) as never;

test("远端列表遇到代理 envelope 错误会报错而不是空列表", async () => {
    const original = axios.defaults.adapter;
    axios.defaults.adapter = async (request) => ({ data: { code: 1, msg: "未登录或权限不足" }, status: 200, statusText: "OK", headers: {}, config: request });
    try {
        await assert.rejects(listTeamorouterRemoteTasks(remoteConfig(), "m"), /未登录/);
    } finally {
        axios.defaults.adapter = original;
    }
});

test("远端列表保留上游 HTTP 错误消息", async () => {
    const original = axios.defaults.adapter;
    axios.defaults.adapter = async () => {
        throw Object.assign(new Error("Request failed with status code 404"), { isAxiosError: true, response: { status: 404, data: { error: { message: "resource not found" } } } });
    };
    try {
        await assert.rejects(listTeamorouterRemoteTasks(remoteConfig(), "m"), /resource not found/);
    } finally {
        axios.defaults.adapter = original;
    }
});
