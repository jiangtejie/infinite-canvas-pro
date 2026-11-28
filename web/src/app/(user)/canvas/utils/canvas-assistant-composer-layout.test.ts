import assert from "node:assert/strict";
import test from "node:test";

import { getComposerToolbarMode } from "./canvas-assistant-composer-layout";

test("shows generation settings by default outside the home page", () => {
    assert.equal(getComposerToolbarMode(false, false), "full");
});

test("hides generation settings by default on the home page", () => {
    assert.equal(getComposerToolbarMode(true, false), "compact");
});

test("shows generation settings when expanded on the home page", () => {
    assert.equal(getComposerToolbarMode(true, true), "expanded");
});
