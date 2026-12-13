import assert from "node:assert/strict";
import test from "node:test";

import type { SeriesPromptDraft } from "./creative-workflow-types";
import { isSeriesRunFinalized, seriesAdoptedCandidate, seriesDeliveryGapText, seriesDeliveryGaps, seriesFinalizeKey, seriesItemCandidates, seriesItemIdentity, seriesZipFileName, seriesZipName } from "./series-delivery";

function draft(id: string, patch: Partial<SeriesPromptDraft> = {}): SeriesPromptDraft {
    return { id, title: `标题 ${id}`, prompt: `提示词 ${id}`, status: "success", resultIds: [], ...patch };
}

function run(items: SeriesPromptDraft[], finalized?: { at: number; finalKey: string; order: string[] }) {
    return { createdAt: 100, items, ...(finalized ? { finalized } : {}) };
}

test("采用候选显式优先，替换列表按采用、媒体和结果去重", () => {
    const item = draft("a", { resultIds: ["r1", "r2"], adoptedId: "r2", adoptedMedia: { resultId: "r2", storageKey: "image:x" } });
    assert.equal(seriesAdoptedCandidate(item), "r2");
    assert.equal(seriesAdoptedCandidate(draft("b", { resultIds: ["r1", "r2"] })), "r1");
    assert.equal(seriesAdoptedCandidate(draft("c")), undefined);
    assert.deepEqual(seriesItemCandidates(item), ["r2", "r1"]);
    assert.deepEqual(seriesItemCandidates(draft("d", { resultIds: ["r1", "r2"], adoptedMedia: { resultId: "m1" } })), ["m1", "r1", "r2"]);
    assert.deepEqual(seriesItemCandidates(draft("e")), []);
});

test("制作项身份随采用图、任务或结果集合变化", () => {
    const base = draft("a", { resultIds: ["r1", "r2"], adoptedId: "r2", taskId: "t1" });
    assert.equal(seriesItemIdentity(base), JSON.stringify(["r2", "t1", ["r1", "r2"]]));
    assert.equal(seriesItemIdentity({ ...base, resultIds: ["r1"] }), JSON.stringify(["r2", "t1", ["r1"]]));
    assert.notEqual(seriesItemIdentity({ ...base, adoptedId: "r1" }), seriesItemIdentity(base));
    assert.equal(seriesItemIdentity(draft("b")), JSON.stringify([null, null, []]));
});

test("整组缺口按编号列出未提交、失败、待核对与缺少可用采用图", () => {
    const items = [
        draft("p", { status: "draft" }),
        draft("r", { status: "running" }),
        draft("f", { status: "failed" }),
        draft("u", { status: "unknown" }),
        draft("m", { adoptedId: "lost", resultIds: ["lost"] }),
        draft("ok", { adoptedId: "r9", resultIds: ["r9"] }),
    ];
    const gaps = seriesDeliveryGaps(items, (item) => item.id !== "m");
    assert.deepEqual(gaps.map((gap) => [gap.number, gap.id, gap.reason]), [[1, "p", "pending"], [2, "r", "pending"], [3, "f", "failed"], [4, "u", "unknown"], [5, "m", "missing"]]);
    assert.match(seriesDeliveryGapText(gaps), /第 5 张 标题 m（缺少可用图片）/);
    // 省略媒体检查时按采用图存在判断，成功项不再算缺口。
    assert.equal(seriesDeliveryGaps([draft("ok", { adoptedId: "r9" })]).length, 0);
    assert.deepEqual(seriesDeliveryGaps([draft("no")]).map((gap) => gap.reason), ["missing"]);
});

test("定稿签名随顺序、标题、提示词、采用图和采用媒体失效，仅锁定不失效", () => {
    const items = [draft("a", { adoptedId: "r1", resultIds: ["r1"] }), draft("b", { adoptedId: "r2", resultIds: ["r2"] })];
    const finalized = { at: 5, finalKey: seriesFinalizeKey({ createdAt: 100, items }), order: ["a", "b"] };
    assert.equal(isSeriesRunFinalized(run(items, finalized)), true);

    const locked = items.map((item) => ({ ...item, locked: true }));
    assert.equal(isSeriesRunFinalized(run(locked, finalized)), true);

    const invalid = [
        [items[1], items[0]],
        [{ ...items[0], title: "改名后的标题" }, items[1]],
        [{ ...items[0], prompt: `${items[0].prompt} 补充` }, items[1]],
        [{ ...items[0], adoptedId: "r9" }, items[1]],
        [{ ...items[0], adoptedMedia: { resultId: "r1", storageKey: "image:new" } }, items[1]],
    ];
    for (const next of invalid) assert.equal(isSeriesRunFinalized(run(next, finalized)), false);
    assert.equal(isSeriesRunFinalized(run(items, { ...finalized, finalKey: "old" })), false);
    assert.equal(isSeriesRunFinalized(run(items, { ...finalized, order: ["a"] })), false);
    assert.equal(isSeriesRunFinalized(run(items)), false);
});

test("zip 名称使用补零序号、安全标题和实际扩展名", () => {
    assert.equal(seriesZipName(0, "封面 1/主图", "image/jpeg"), "01-封面-1-主图.jpg");
    assert.equal(seriesZipName(9, "详情*图?号", "image/webp"), "10-详情-图-号.webp");
    assert.equal(seriesZipName(2, "", "image/unknown"), "03-未命名.png");
    assert.equal(seriesZipName(10, "  长标题  ", "image/png"), "11-长标题.png");
    assert.equal(seriesZipFileName("系列 一"), "系列-一-系列.zip");
});
