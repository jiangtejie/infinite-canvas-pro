import assert from "node:assert/strict";
import test from "node:test";

import { createComicProject } from "./comic-project";
import { comicPageCompositionInputSignature } from "./comic-page-composition";

test("composition signature changes when lettering changes", () => {
    const project = createComicProject({ title: "签名" });
    const page = project.chapters[0]!.pages[0]!;
    const without = comicPageCompositionInputSignature(project, page);
    const withLetters = comicPageCompositionInputSignature(project, {
        ...page,
        letters: [{ id: "l1", kind: "speech", text: "站住", x: 0.1, y: 0.1, width: 0.3, fontSize: 0.02, align: "center", tail: "none", source: "ai" }],
    });
    assert.notEqual(without, withLetters);
});
