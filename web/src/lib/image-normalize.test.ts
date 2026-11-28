import assert from "node:assert/strict";
import test from "node:test";

import { IMAGE_NORMALIZE_MAX_EDGE, imageNormalizeScale, normalizeImageBlob } from "./image-normalize";

test("caps the long edge at the configured maximum", () => {
    assert.equal(imageNormalizeScale(8000, 4000), IMAGE_NORMALIZE_MAX_EDGE / 8000);
    assert.equal(imageNormalizeScale(4000, 8000), IMAGE_NORMALIZE_MAX_EDGE / 8000);
    assert.equal(imageNormalizeScale(IMAGE_NORMALIZE_MAX_EDGE, 1000), 1);
    assert.equal(imageNormalizeScale(1000, 500), 1);
    assert.equal(imageNormalizeScale(0, 0), 1);
});

test("skips small images and non-image blobs", async () => {
    const small = new Blob(["x"], { type: "image/png" });
    assert.equal(await normalizeImageBlob(small), small);
    const text = new Blob(["x"], { type: "text/plain" });
    assert.equal(await normalizeImageBlob(text), text);
});
