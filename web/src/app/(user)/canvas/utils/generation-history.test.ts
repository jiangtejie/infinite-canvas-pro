import assert from "node:assert/strict";
import test from "node:test";
import localforage from "localforage";
import { listCanvasHistory, recordCanvasTask } from "./generation-history";

const context = { projectId: "p", projectTitle: "画布", model: "m", prompt: "原提示词", size: "1:1" };
const image = { id: "one", status: "completed", image_urls: ["data:image/png,a", "data:image/png,b"], image_url: "data:image/png,a" };

test("同任务多图去重，重做保留旧快照，视频和账号独立", async () => {
    const data = new Map<string, unknown>();
    const { keys, getItem, setItem } = localforage;
    try {
        Object.assign(localforage, {
            keys: async () => [...data.keys()],
            getItem: async (key: string) => data.get(key) ?? null,
            setItem: async (key: string, item: unknown) => data.set(key, structuredClone(item)),
        });
        await Promise.all([
            recordCanvasTask("guest", context, image),
            recordCanvasTask("guest", { ...context, prompt: "并发轮询" }, image),
        ]);
        await recordCanvasTask("guest", { ...context, prompt: "修改" }, image);
        await recordCanvasTask("guest", context, { ...image, id: "redo", image_urls: [] });
        await recordCanvasTask("guest", context, { ...image, id: "bad", status: "failed" });
        await recordCanvasTask("guest", context, { id: "audio", status: "completed", audio_url: "data:audio/mpeg,x" });
        await recordCanvasTask("guest:x", context, { id: "one", status: "completed", video_url: "data:video/mp4,v", seconds: "5" });
        const items = await listCanvasHistory("guest");
        assert.deepEqual((await Promise.all(items.map(item => item.blob.text()))).sort(), ["a", "a", "b"]);
        assert.ok(items.every(item => item.prompt === context.prompt && item.kind === "image"));
        const videos = await listCanvasHistory("guest:x");
        assert.equal(videos.length, 1);
        assert.equal(videos[0].duration, 5);
        assert.equal(videos[0].kind, "video");
        localforage.setItem = async () => { throw new Error("quota"); };
        await recordCanvasTask("guest", context, { ...image, id: "quota" });
        assert.equal((await listCanvasHistory("guest")).length, 3);
    } finally {
        Object.assign(localforage, { keys, getItem, setItem });
    }
});
