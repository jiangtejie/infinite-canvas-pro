import assert from "node:assert/strict";
import test from "node:test";

import { isPermissionChange, normalizeChannel } from "./settings-utils";

test("permission change detection only matches permission switches", () => {
    assert.equal(isPermissionChange({ public: { modelChannel: { allowUserRemoteChannel: true } } }), true);
    assert.equal(isPermissionChange({ public: { modelChannel: { allowCustomChannel: false } } }), true);
    assert.equal(isPermissionChange({ public: { auth: { allowRegister: true } } }), true);
    assert.equal(isPermissionChange({ public: { modelChannel: {} } }), false);
    assert.equal(isPermissionChange({}), false);
});

test("normalizeChannel 保留并过滤视频模型规格", () => {
    const channel = normalizeChannel({
        models: ["a"],
        videoModelSpecs: {
            a: { durations: ["4s"], resolutions: ["720p"], aspectRatios: ["16:9"], imageInput: false, videoInput: false, audioInput: false, audio: false, audioConfigurable: false, endImageInput: false, referenceImages: false },
            b: { durations: ["5s"], resolutions: ["1080p"], aspectRatios: ["9:16"], imageInput: false, videoInput: false, audioInput: false, audio: false, audioConfigurable: false, endImageInput: false, referenceImages: false },
        },
    });
    assert.deepEqual(Object.keys(channel.videoModelSpecs || {}), ["a"]);
    assert.deepEqual(channel.videoModelSpecs?.a.resolutions, ["720p"]);
});
