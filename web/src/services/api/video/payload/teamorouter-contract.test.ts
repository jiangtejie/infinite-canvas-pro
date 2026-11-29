import assert from "node:assert/strict";
import test from "node:test";

import axios from "axios";

import { defaultConfig, type AiConfig } from "@/stores/use-config-store";
import { useVideoConfirmationStore } from "@/stores/use-video-confirmation-store";

import { normalizeTeamorouterVideoModelSpec } from "@/lib/teamorouter-video";
import { createTeamorouterVideoTaskFlow } from "../teamorouter-task";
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

test("创建流程先报价确认再带 quote_id 创建", async () => {
    const original = axios.defaults.adapter;
    const calls: Array<{ url?: string; body?: Record<string, unknown>; key?: string }> = [];
    axios.defaults.adapter = async (request) => {
        const body = typeof request.data === "string" ? JSON.parse(request.data) : request.data;
        calls.push({ url: request.url, body, key: String(request.headers?.["Idempotency-Key"] || "") });
        if (String(request.url).includes("/videos/quote")) return { data: { quote: 1, quote_id: "q1", estimated: false, currency: "USD" }, status: 200, statusText: "OK", headers: {}, config: request };
        return { data: { id: "v1", object: "video", status: "queued" }, status: 200, statusText: "OK", headers: {}, config: request };
    };
    const unsubscribe = useVideoConfirmationStore.subscribe((state) => {
        if (state.request?.kind === "quote") state.settle(true);
    });
    try {
        const created = await createTeamorouterVideoTaskFlow({ config, model: "m", body: { model: "m", prompt: "p", seconds: "8", size: "3840x2160" }, input: { references: [], videoReferences: [], audioReferences: [], firstFrame: null, lastFrame: null }, options: { clientTaskId: "client-1", conversationId: "conv-1", parentQueueId: "v0" }, startedAt: Date.now() });
        assert.equal(created.task.id, "v1");
        assert.equal(calls[1]?.body?.quote_id, "q1");
        assert.equal(calls[1]?.body?.conversation_id, "conv-1");
        assert.equal(calls[1]?.body?.parent_queue_id, "v0");
        assert.equal(calls[1]?.key, "teamorouter-client-1");
    } finally {
        unsubscribe();
        axios.defaults.adapter = original;
    }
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
