import assert from "node:assert/strict";
import test from "node:test";

import type { CanvasImageTask } from "@/services/api/image/types";
import { createComicProject } from "../utils/comic-project";
import type { ComicImageTaskPort } from "./comic-panel-task";
import { runComicProduction } from "./comic-pipeline-runner";

function completed(id: string): CanvasImageTask {
    return { id, status: "completed", image_url: `blob:${id}`, storageKey: `image:${id}`, width: 800, height: 600 };
}

function port(): ComicImageTaskPort {
    let index = 0;
    return { create: async () => completed(`p${++index}`), poll: async () => completed("p1"), stop: async () => {} };
}

test("production lays out, generates, letters and composes every page", async () => {
    let project = createComicProject({ title: "制作", format: "page", direction: "rtl" });
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    project = { ...project, chapters: project.chapters.map((item) => item.id === chapter.id ? { ...item, pages: item.pages.map((current) => current.id === page.id ? { ...current, panels: [...current.panels, { ...current.panels[0]!, id: `${current.panels[0]!.id}-b`, dialogue: "别动" }] } : current) } : item) };
    project = { ...project, pipeline: { phase: "producing", budget: { estimatedImages: 2, maxImages: 4, usedImages: 0 }, updatedAt: "2026-11-29T00:00:00.000Z" } };
    const result = await runComicProduction({
        project,
        update: (mutator) => project = mutator(project),
        imageConfig: { model: "test" },
        port: port(),
        composePage: async () => ({ image: { url: "blob:page" }, missing: 0 }),
        signal: new AbortController().signal,
        pollIntervalMs: 0,
    });
    assert.equal(result.status, "done");
    const updated = project.chapters[0]!.pages[0]!;
    assert.ok(updated.panels.every((panel) => panel.image));
    assert.ok((updated.letters?.length || 0) > 0);
    assert.equal(updated.pageImage?.url, "blob:page");
    assert.equal(project.pipeline?.budget?.usedImages, 2);
});

test("budget stops before submitting an image over the cap", async () => {
    let project = createComicProject({ title: "预算" });
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    project = { ...project, chapters: project.chapters.map((item) => item.id === chapter.id ? { ...item, pages: item.pages.map((current) => current.id === page.id ? { ...current, panels: [...current.panels, { ...current.panels[0]!, id: `${current.panels[0]!.id}-b` }] } : current) } : item) };
    project = { ...project, pipeline: { phase: "producing", budget: { estimatedImages: 1, maxImages: 1, usedImages: 0 }, updatedAt: "2026-11-29T00:00:00.000Z" } };
    const result = await runComicProduction({
        project,
        update: (mutator) => project = mutator(project),
        imageConfig: { model: "test" },
        port: port(),
        composePage: async () => ({ image: { url: "blob:page" }, missing: 0 }),
        signal: new AbortController().signal,
        pollIntervalMs: 0,
    });
    assert.equal(result.status, "budget");
    assert.equal(project.pipeline?.budget?.usedImages, 1);
});
