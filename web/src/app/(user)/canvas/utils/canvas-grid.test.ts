import assert from "node:assert/strict";
import test from "node:test";

import { canvasGridOffset } from "./canvas-grid";

test("keeps the grid phase aligned at fractional zoom with negative canvas coordinates", () => {
    assert.deepEqual(canvasGridOffset({ x: -5, y: 11, k: 1.25 }), { x: 55, y: 11 });
});

test("wraps grid translation for negative positions and larger zoom levels", () => {
    assert.deepEqual(canvasGridOffset({ x: 144, y: -97, k: 2 }), { x: 48, y: 95 });
});
