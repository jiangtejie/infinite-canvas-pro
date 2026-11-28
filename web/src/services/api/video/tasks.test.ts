import assert from "node:assert/strict";
import test from "node:test";
import axios from "axios";

import type { AiConfig } from "@/stores/use-config-store";

import { pollVideoGenerationTaskStatus, VIDEO_POLL_TIMEOUT_MS } from "./tasks";

const config = {
    channelMode: "local",
    baseUrl: "https://example.com/v1",
    model: "test-video",
    videoModel: "test-video",
} as AiConfig;

test("pollVideoGenerationTaskStatus applies a request timeout", async () => {
    const originalAdapter = axios.defaults.adapter;
    const originalSetTimeout = globalThis.setTimeout;
    globalThis.setTimeout = ((callback: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => (
        originalSetTimeout(callback, delay === VIDEO_POLL_TIMEOUT_MS ? 10 : delay, ...args)
    )) as typeof setTimeout;
    axios.defaults.adapter = (request) => new Promise((_resolve, reject) => {
        if (!request.timeout) {
            reject(new Error("missing timeout"));
            return;
        }
        originalSetTimeout(() => reject(new Error("poll timeout")), request.timeout === VIDEO_POLL_TIMEOUT_MS ? 10 : request.timeout);
    });
    try {
        await assert.rejects(
            () => pollVideoGenerationTaskStatus(config, { id: "task-1", status: "processing" }),
            /poll timeout/,
        );
    } finally {
        axios.defaults.adapter = originalAdapter;
        globalThis.setTimeout = originalSetTimeout;
    }
});
