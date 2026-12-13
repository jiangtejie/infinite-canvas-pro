import assert from "node:assert/strict";
import test from "node:test";
import type { SeriesPromptDraft } from "./creative-workflow-types";
import { appendSeriesPrompts, resolveSeriesAppendTargets } from "./series-batch-append";

function draft(id: string, status: SeriesPromptDraft["status"]): SeriesPromptDraft {
    return Object.freeze({ id, title: id, prompt: "原文", status });
}

const drafts = [draft("a", "draft"), draft("b", "failed"), draft("c", "success"), draft("d", "running"), draft("e", "unknown"), draft("f", "draft")];
const busy = (id: string) => id === "f";

test("默认只追加到未排队的草稿与失败项", () => {
    const next = appendSeriesPrompts(drafts, " 补充 ", busy);
    assert.equal(next[0].prompt, "原文\n补充");
    assert.deepEqual(next[1], { ...drafts[1], prompt: "原文\n补充" });
    for (const i of [2, 3, 4, 5]) assert.equal(next[i], drafts[i]);
});

test("选中按 ID 生效，跳过运行、未知、排队及已删除项", () => {
    const next = appendSeriesPrompts(drafts, "补充", busy, "selected", ["c", "d", "e", "f", "deleted"]);
    assert.deepEqual(next[2], { ...drafts[2], prompt: "原文\n补充", status: "draft" });
    for (const i of [0, 1, 3, 4, 5]) assert.equal(next[i], drafts[i]);
    assert.deepEqual(appendSeriesPrompts(drafts, "补充", busy, "selected", []), drafts);
    assert.deepEqual(resolveSeriesAppendTargets(drafts, busy, "selected", ["c", "d"]).ids, ["c"]);
});

test("全部也不改运行、未知或已排队项", () => {
    const next = appendSeriesPrompts(drafts, "补充", busy, "all");
    for (const i of [0, 1, 2]) assert.equal(next[i].prompt, "原文\n补充");
    for (const i of [3, 4, 5]) assert.equal(next[i], drafts[i]);
});

test("锁定项全部跳过，显式选中含锁定项时单独报告", () => {
    const locked = [draft("a", "draft"), Object.freeze({ ...draft("b", "draft"), locked: true }), draft("c", "failed")];
    const all = appendSeriesPrompts(locked, "补充", busy, "all");
    assert.equal(all[0].prompt, "原文\n补充");
    assert.equal(all[1], locked[1]);
    assert.equal(all[2].prompt, "原文\n补充");

    const targets = resolveSeriesAppendTargets(locked, busy, "selected", ["a", "b"]);
    assert.deepEqual(targets.ids, ["a"]);
    assert.deepEqual(targets.lockedIds, ["b"]);
    assert.deepEqual(resolveSeriesAppendTargets(locked, busy, "all").lockedIds, []);
    assert.equal(appendSeriesPrompts(locked, "补充", busy, "selected", ["a", "b"])[1], locked[1]);
});
