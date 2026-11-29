import assert from "node:assert/strict";
import test from "node:test";

import { createComicPipelineState, estimateComicImages } from "./comic-pipeline-brief";

const brief = { idea: "雨夜追凶", genre: "悬疑", style: "黑白网点", format: "page" as const, direction: "rtl" as const, targetPages: 12, autoCharacterPortraits: true };

test("image estimate counts pages and portraits", () => {
    assert.equal(estimateComicImages(12, true), 60);
    assert.equal(estimateComicImages(12, false), 54);
});

test("new pipeline starts in planning with budget and image snapshot", () => {
    const state = createComicPipelineState(brief, { model: "img" });
    assert.equal(state.phase, "planning");
    assert.equal(state.budget?.estimatedImages, 60);
    assert.equal(state.budget?.maxImages, 60);
    assert.equal(state.budget?.usedImages, 0);
    assert.equal(state.imageConfig?.model, "img");
    assert.equal(state.brief?.targetPages, 12);
});
