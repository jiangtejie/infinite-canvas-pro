import assert from "node:assert/strict";
import test from "node:test";

import type { AiConfig } from "@/stores/use-config-store";

import { cacheProtectedVideo, VIDEO_CONTENT_TIMEOUT_MS } from "./media";
import type { VideoResponse } from "./types";

const config = {
    channelMode: "local",
    baseUrl: "https://example.com/v1",
    model: "test-video",
    videoModel: "test-video",
} as AiConfig;

test("cacheProtectedVideo times out a hung content download", async () => {
    const originalFetch = globalThis.fetch;
    const originalSetTimeout = globalThis.setTimeout;
    globalThis.setTimeout = ((callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => (
        originalSetTimeout(callback, delay === VIDEO_CONTENT_TIMEOUT_MS ? 10 : delay, ...args)
    )) as typeof setTimeout;
    globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) {
            reject(new Error("missing abort signal"));
            return;
        }
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    })) as typeof fetch;
    try {
        await assert.rejects(
            cacheProtectedVideo(config, "test-video", { id: "task-1", status: "completed", object: "video" } as VideoResponse),
            (error: unknown) => error instanceof Error && error.name === "TimeoutError",
        );
    } finally {
        globalThis.fetch = originalFetch;
        globalThis.setTimeout = originalSetTimeout;
    }
});
