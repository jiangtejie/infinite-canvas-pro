import assert from "node:assert/strict";
import test from "node:test";

import axios from "axios";

import { defaultConfig, type AiConfig } from "@/stores/use-config-store";
import { useVideoConfirmationStore } from "@/stores/use-video-confirmation-store";

import { createTeamorouterVideoTaskFlow } from "./teamorouter-task";
import {
    archiveTeamorouterConversation,
    createTeamorouterConversation,
    deleteTeamorouterRemoteTask,
    getTeamorouterRemoteRequest,
    listTeamorouterConversations,
    listTeamorouterRemoteTasks,
    parseTeamorouterConversations,
    parseTeamorouterRemoteRequest,
    renameTeamorouterConversation,
} from "./remote";

const spec = { durations: ["4s", "8s"], resolutions: ["720p"], aspectRatios: ["16:9"], imageInput: true, endImageInput: false, referenceImages: false, videoInput: false, audioInput: false, audio: false, audioConfigurable: false };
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
    vquality: "720p",
    size: "16:9",
} as AiConfig;

test("TeamoRouter 远端全链路 mock", async () => {
    const original = axios.defaults.adapter;
    const calls: Array<{ method: string; url: string; key: string }> = [];
    axios.defaults.adapter = async (request) => {
        const method = request.method?.toUpperCase() || "";
        const url = String(request.url);
        calls.push({ method, url, key: String(request.headers?.["Idempotency-Key"] || "") });
        if (url.includes("/videos/quote")) return { data: { quote: 0.5, quote_id: "q1", estimated: false, currency: "USD" }, status: 200, statusText: "OK", headers: {}, config: request };
        if (url.includes("/videos/conversations")) {
            if (method === "GET") return { data: { data: [{ id: "c1", title: "会话", queue_ids: ["v1"] }], has_more: true, last_id: "c1" }, status: 200, statusText: "OK", headers: {}, config: request };
            if (method === "POST") return { data: { id: "c1", title: "会话", queue_ids: ["v1"] }, status: 200, statusText: "OK", headers: {}, config: request };
            return { data: { ok: true }, status: 200, statusText: "OK", headers: {}, config: request };
        }
        if (method === "GET" && /\/videos\?/.test(url)) return { data: { object: "list", data: [{ id: "v1", object: "video", status: "completed", model: "m", seconds: "8", size: "1280x720" }], last_id: "v1", has_more: false }, status: 200, statusText: "OK", headers: {}, config: request };
        if (url.includes("/request")) return { data: { request: { prompt: "p", model: "m", seconds: "8", aspect_ratio: "16:9", resolution: "720p" } }, status: 200, statusText: "OK", headers: {}, config: request };
        if (method === "DELETE") return { data: { id: "v1", object: "video.deleted", deleted: true }, status: 200, statusText: "OK", headers: {}, config: request };
        return { data: { id: "v1", object: "video", status: "queued" }, status: 200, statusText: "OK", headers: {}, config: request };
    };
    const unsubscribe = useVideoConfirmationStore.subscribe((state) => {
        if (state.request?.kind === "quote") state.settle(true);
    });
    try {
        const page = await listTeamorouterRemoteTasks(config, "m");
        assert.equal(page.tasks[0]?.id, "v1");
        const requestPayload = await getTeamorouterRemoteRequest(config, "m", "v1");
        assert.equal(parseTeamorouterRemoteRequest(requestPayload, page.tasks[0]!).prompt, "p");

        const conversationPage = await listTeamorouterConversations(config, "m");
        assert.equal(parseTeamorouterConversations({ data: conversationPage.items, has_more: false }).items[0]?.title, "会话");
        await createTeamorouterConversation(config, "m", { id: "c1", title: "会话", queueIds: ["v1"] });
        await renameTeamorouterConversation(config, "m", "c1", "新标题");
        await archiveTeamorouterConversation(config, "m", "c1");
        await deleteTeamorouterRemoteTask(config, "m", "v1");

        const created = await createTeamorouterVideoTaskFlow({ config, model: "m", body: { model: "m", prompt: "p", seconds: "8", size: "1280x720" }, input: { references: [], videoReferences: [], audioReferences: [], firstFrame: null, lastFrame: null }, options: { clientTaskId: "client-e2e", conversationId: "c1", parentQueueId: "v0" }, startedAt: Date.now() });
        assert.equal(created.task.id, "v1");
        assert.ok(calls.some((call) => call.url.includes("/videos/quote")));
        assert.ok(calls.some((call) => call.method === "POST" && call.url.endsWith("/videos") && call.key === "teamorouter-client-e2e"));
    } finally {
        unsubscribe();
        axios.defaults.adapter = original;
    }
});
