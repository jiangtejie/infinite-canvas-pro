import assert from "node:assert/strict";
import test from "node:test";

import { mediaStore } from "@/services/file-storage";
import type { AiConfig } from "@/stores/use-config-store";

import { cacheProtectedVideo, VIDEO_CONTENT_TIMEOUT_MS } from "./media";
import { VideoRequestError, type VideoResponse } from "./types";

const config = {
    channelMode: "local",
    baseUrl: "https://example.com/v1",
    model: "test-video",
    videoModel: "test-video",
} as AiConfig;
const task = { id: "task-1", status: "completed", object: "video" } satisfies VideoResponse & { object: string };

for (const [name, response, message] of [
    ["a proxy error with HTTP 200", Response.json({ code: 1, data: null, msg: "AI 接口请求失败：上游连接中断" }), "AI 接口请求失败：上游连接中断"],
    ["an HTML gateway response", new Response("<h1>Gateway error</h1>", { headers: { "Content-Type": "text/html" } }), "视频内容接口没有返回媒体文件"],
    ["an empty response", new Response(), "视频内容接口没有返回媒体文件"],
] as const) {
    test(`cacheProtectedVideo rejects ${name} before saving media`, async () => {
        const originalSetItem = mediaStore.setItem;
        let writes = 0;
        mediaStore.setItem = async (_key, value) => {
            writes += 1;
            return value;
        };
        try {
            await assert.rejects(cacheProtectedVideo(config, config.model, task, undefined, response), { name: VideoRequestError.name, message });
            assert.equal(writes, 0);
        } finally {
            mediaStore.setItem = originalSetItem;
        }
    });
}

for (const stage of ["headers", "body"]) {
    test(`cacheProtectedVideo times out when the content download stalls at the ${stage}`, async () => {
        const originalFetch = globalThis.fetch;
        const originalSetTimeout = globalThis.setTimeout;
        let watchdog: ReturnType<typeof setTimeout> | undefined;
        globalThis.setTimeout = ((callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => (
            originalSetTimeout(callback, delay === VIDEO_CONTENT_TIMEOUT_MS ? 10 : delay, ...args)
        )) as typeof setTimeout;
        globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            const signal = init?.signal;
            assert.ok(signal);
            if (stage === "headers") {
                return new Promise<Response>((_resolve, reject) => {
                    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
                });
            }
            const body = new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(new Uint8Array([0, 0, 0, 24]));
                    signal.addEventListener("abort", () => controller.error(new DOMException("The operation was aborted", "AbortError")), { once: true });
                    watchdog = originalSetTimeout(() => controller.error(new Error("视频响应体未被取消")), 200);
                },
            });
            return new Response(body, { headers: { "Content-Type": "video/mp4" } });
        }) as typeof fetch;
        try {
            await assert.rejects(cacheProtectedVideo(config, config.model, task), { name: "TimeoutError" });
        } finally {
            globalThis.clearTimeout(watchdog);
            globalThis.fetch = originalFetch;
            globalThis.setTimeout = originalSetTimeout;
        }
    });
}
