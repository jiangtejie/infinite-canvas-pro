import assert from "node:assert/strict";
import test from "node:test";

import type { ComicLetterElement } from "../types";
import { comicPageCompositionSize, comicPanelRect, createComicProject, equalVerticalLayouts } from "../utils/comic-project";
import { buildComicPageLetters } from "./comic-lettering-layout";

function pageAspect() {
    const size = comicPageCompositionSize("page");
    return size.width / size.height;
}

/** 与 drawComicLettering 的排版公式一致，用来校验气泡盒是否越界/重叠。 */
function bubbleHeight(letter: ComicLetterElement) {
    const oval = letter.kind === "speech" || letter.kind === "thought";
    const paddingX = oval ? letter.fontSize : letter.fontSize * 0.55;
    const paddingY = letter.kind === "sfx" ? 0 : oval ? letter.fontSize * 0.8 : letter.fontSize * 0.55;
    const usable = Math.max(letter.fontSize, letter.width - paddingX * 2);
    const units = [...letter.text].reduce((total, char) => total + (char.charCodeAt(0) < 256 ? 0.56 : 1), 0) * letter.fontSize;
    const lines = Math.max(1, Math.ceil(units / usable - 1e-6));
    return (lines * letter.fontSize * 1.35 + paddingY * 2) * pageAspect();
}

function overlaps(left: ComicLetterElement, right: ComicLetterElement) {
    return left.x < right.x + right.width - 1e-6 && right.x < left.x + left.width - 1e-6 && left.y < right.y + bubbleHeight(right) - 1e-6 && right.y < left.y + bubbleHeight(left) - 1e-6;
}

test("dialogue, caption and sfx become bounded bubbles inside their panels", () => {
    const project = createComicProject({ title: "贴字", format: "page", direction: "rtl" });
    const page = project.chapters[0]!.pages[0]!;
    const panels = [
        { ...page.panels[0]!, id: "p1", dialogue: "沈迟：谁在那里？\n别动", caption: "雨夜，旧公寓", sfx: "咔" },
        { ...page.panels[0]!, id: "p2", dialogue: "", caption: "脚步声逼近", sfx: "" },
    ];
    const letters = buildComicPageLetters({ ...page, panels }, { format: "page", direction: "rtl" });
    assert.equal(letters.length, 5);
    assert.equal(letters[0]?.kind, "speech");
    assert.equal(letters[0]?.text, "谁在那里？");
    assert.equal(letters[1]?.text, "别动");
    assert.equal(letters[2]?.kind, "caption");
    assert.equal(letters[3]?.kind, "sfx");
    assert.equal(letters[0]?.panelId, "p1");
    assert.ok(letters.every((letter) => letter.source === "ai" && letter.x >= 0 && letter.y >= 0 && letter.x + letter.width <= 1));
    assert.equal(new Set(letters.map((letter) => letter.id)).size, letters.length);
});

test("empty text produces no bubbles", () => {
    const project = createComicProject({ title: "无声", format: "strip" });
    const page = project.chapters[0]!.pages[0]!;
    const letters = buildComicPageLetters({ ...page, panels: [{ ...page.panels[0]!, dialogue: "", caption: "", sfx: "" }] }, { format: "strip", direction: "ltr" });
    assert.deepEqual(letters, []);
});

test("four short entries stay inside equal-column panels and never overlap", () => {
    const project = createComicProject({ title: "分栏", format: "page", direction: "ltr" });
    const page = project.chapters[0]!.pages[0]!;
    const texts = ["甲", "乙", "丙", "丁"];
    const panels = texts.map((dialogue, index) => ({
        ...page.panels[0]!,
        id: `c${index + 1}`,
        layout: { x: 0.02 + index * 0.245, y: 0.02, w: 0.225, h: 0.96 },
        dialogue,
    }));
    const nextPage = { ...page, panels };
    const letters = buildComicPageLetters(nextPage, { format: "page", direction: "ltr" });
    assert.equal(letters.length, 4);
    const rectOf = new Map(panels.map((panel, index) => [panel.id, comicPanelRect(nextPage, panel, index)]));
    for (const letter of letters) {
        const rect = rectOf.get(letter.panelId!)!;
        assert.ok(letter.x >= rect.x - 1e-6 && letter.x + letter.width <= rect.x + rect.w + 1e-6);
        assert.ok(letter.y >= rect.y + rect.h * 0.06 - 1e-6);
        assert.ok(letter.y + bubbleHeight(letter) <= rect.y + rect.h + 1e-6);
    }
    for (let left = 0; left < letters.length; left += 1) {
        for (let right = left + 1; right < letters.length; right += 1) {
            assert.ok(!overlaps(letters[left]!, letters[right]!), `气泡 ${left} 与 ${right} 重叠`);
        }
    }
});

test("four short bubbles in one short panel keep distinct positions inside the panel", () => {
    const project = createComicProject({ title: "叠字", format: "page", direction: "ltr" });
    const page = project.chapters[0]!.pages[0]!;
    const layouts = equalVerticalLayouts(4);
    const panels = layouts.map((layout, index) => ({
        ...page.panels[0]!,
        id: `r${index + 1}`,
        layout,
        dialogue: index === 3 ? "甲\n乙\n丙\n丁" : "",
    }));
    const nextPage = { ...page, panels };
    const letters = buildComicPageLetters(nextPage, { format: "page", direction: "ltr" });
    assert.equal(letters.length, 4);
    assert.equal(new Set(letters.map((letter) => letter.y)).size, 4);
    const rect = comicPanelRect(nextPage, panels[3]!, 3);
    for (const letter of letters) {
        assert.ok(letter.y >= rect.y + rect.h * 0.06 - 1e-6);
        assert.ok(letter.y + bubbleHeight(letter) <= rect.y + rect.h + 1e-6);
    }
    for (let left = 0; left < letters.length; left += 1) {
        for (let right = left + 1; right < letters.length; right += 1) {
            assert.ok(!overlaps(letters[left]!, letters[right]!), `气泡 ${left} 与 ${right} 重叠`);
        }
    }
});

test("a long line in a short panel keeps its top inside the panel", () => {
    const project = createComicProject({ title: "长句", format: "page", direction: "rtl" });
    const page = project.chapters[0]!.pages[0]!;
    const panel = { ...page.panels[0]!, id: "long", layout: { x: 0.03, y: 0.5, w: 0.94, h: 0.16 }, dialogue: "长".repeat(240) };
    const nextPage = { ...page, panels: [panel] };
    const letters = buildComicPageLetters(nextPage, { format: "page", direction: "rtl" });
    assert.equal(letters.length, 1);
    const letter = letters[0]!;
    const rect = comicPanelRect(nextPage, panel, 0);
    assert.ok(letter.y >= rect.y && letter.y <= rect.y + rect.h);
    assert.ok(letter.y + bubbleHeight(letter) <= rect.y + rect.h);
    assert.ok(letter.x >= 0 && letter.y >= 0 && letter.width > 0 && letter.width <= 1 && letter.x + letter.width <= 1);
});
