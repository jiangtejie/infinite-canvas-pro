import assert from "node:assert/strict";
import test from "node:test";

import { inheritNodeSize, matchSizeOption } from "./canvas-node-size";

test("copies the source node size so chained nodes keep the same scale", () => {
    assert.deepEqual(inheritNodeSize({ width: 410, height: 700 }), { width: 410, height: 700 });
    assert.deepEqual(inheritNodeSize({ width: 420, height: 236 }), { width: 420, height: 236 });
});

test("nudges the size to the matched aspect ratio", () => {
    // 410×700 约 0.586，对齐 9:16 后仍以高为基准
    assert.deepEqual(inheritNodeSize({ width: 410, height: 700 }, "9:16"), { width: 394, height: 700 });
    // 方形源对上 16:9 后按宽为基准收高，尺寸量级不变
    assert.deepEqual(inheritNodeSize({ width: 420, height: 420 }, "16:9"), { width: 420, height: 236 });
});

test("shrinks oversized sources proportionally and rejects empty sizes", () => {
    assert.deepEqual(inheritNodeSize({ width: 2000, height: 3000 }), { width: 1067, height: 1600 });
    assert.equal(inheritNodeSize({ width: 0, height: 0 }), null);
});

const ASPECT_OPTIONS = [
    { value: "1024x1024", width: 1024, height: 1024 },
    { value: "1536x1024", width: 1536, height: 1024 },
    { value: "1920x1080", width: 1920, height: 1080 },
    { value: "1080x1920", width: 1080, height: 1920 },
    { value: "auto", width: 0, height: 0 },
];

test("matches the closest aspect option within tolerance", () => {
    assert.equal(matchSizeOption(16 / 9, ASPECT_OPTIONS), "1920x1080");
    assert.equal(matchSizeOption(3 / 2, ASPECT_OPTIONS), "1536x1024");
    assert.equal(matchSizeOption(9 / 16, ASPECT_OPTIONS), "1080x1920");
});

test("keeps the config size when no option is close enough", () => {
    assert.equal(matchSizeOption(1.2, ASPECT_OPTIONS), null);
    // 1792x1024 是 7:4，和 16:9 差 1.6%，超出 1.2% 容差，不能误判。
    assert.equal(matchSizeOption(1.75, ASPECT_OPTIONS), null);
    assert.equal(matchSizeOption(0, ASPECT_OPTIONS), null);
});
