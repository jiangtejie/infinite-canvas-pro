import assert from "node:assert/strict";
import test from "node:test";
import { historyIndex, filterHistory } from "./history-index";
import type { GenerationLog as ImageLog } from "../image/history";
import type { GenerationLog as VideoLog } from "../video/history";

const day = 86400000;
const image = { id: "same", createdAt: day, images: [{ dataUrl: "a" }, { dataUrl: "b" }] } as ImageLog;
const video = { id: "same", createdAt: day * 10, video: { url: "c" } } as VideoLog;
const snapshot = { id: "same", kind: "image" as const, projectId: "p", projectTitle: "项目", createdAt: new Date(day * 9).toISOString(), blob: new Blob(["d"]), prompt: "文案", model: "模型" };

test("三类来源同 ID 不互相覆盖，按生成时间倒序，保留同批图片", () => {
    const items = historyIndex([image, { ...image, id: "empty", images: [] }], [video], [snapshot]);
    assert.deepEqual(items.map(item => item.source), ["AI 视频", "画布", "AI 生图"]);
    assert.equal(items[2].media.length, 2);
    assert.equal(new Set(items.map(item => item.key)).size, 3);
    assert.equal(items[1].reuse, "/image?canvasHistory=same");
    assert.equal(items[0].reuse, "/video?reuse=same");
});
test("类型、来源与时间取交集，包含截止时刻", () => {
    const items = historyIndex([image], [video], [snapshot]);
    assert.deepEqual(filterHistory(items, "image", "", day * 9).map(item => item.projectId), ["p"]);
    assert.equal(filterHistory(items, "video", "画布", 0).length, 0);
});
