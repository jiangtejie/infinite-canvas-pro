import assert from "node:assert/strict";
import test from "node:test";

import { comicLayoutTemplateForPage } from "./comic-layout-templates";

function overlaps(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

test("templates cover every panel count with in-bounds non-overlapping rects", () => {
    for (let count = 1; count <= 9; count += 1) {
        const rects = comicLayoutTemplateForPage({ format: "page", direction: "ltr", panelCount: count, pageIndex: 0 });
        assert.equal(rects.length, count);
        rects.forEach((rect) => {
            assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.w <= 1 && rect.y + rect.h <= 1, JSON.stringify(rect));
        });
        rects.forEach((rect, index) => rects.slice(index + 1).forEach((other) => assert.equal(overlaps(rect, other), false)));
    }
});

test("strip templates use full-width rows and rtl mirrors page templates", () => {
    const strip = comicLayoutTemplateForPage({ format: "strip", direction: "rtl", panelCount: 4, pageIndex: 0 });
    assert.ok(strip.every((rect) => rect.x < 0.1 && rect.w > 0.8));
    const ltr = comicLayoutTemplateForPage({ format: "page", direction: "ltr", panelCount: 2, pageIndex: 0 });
    const rtl = comicLayoutTemplateForPage({ format: "page", direction: "rtl", panelCount: 2, pageIndex: 0 });
    assert.ok(ltr[0]!.x < rtl[0]!.x);
    assert.ok(Math.abs(ltr[0]!.x - rtl[1]!.x) < 0.001);
    assert.ok(Math.abs(ltr[1]!.x - rtl[0]!.x) < 0.001);
});
