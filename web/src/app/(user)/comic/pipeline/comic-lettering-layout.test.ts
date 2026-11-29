import assert from "node:assert/strict";
import test from "node:test";

import { createComicProject } from "../utils/comic-project";
import { buildComicPageLetters } from "./comic-lettering-layout";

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
