import assert from "node:assert/strict";
import test from "node:test";

import type { CanvasImageTask } from "@/services/api/image/types";
import { createComicCharacter, createComicProject } from "../utils/comic-project";
import type { ComicImageTaskPort } from "./comic-panel-task";
import { runComicCharacterPortraits, runComicProduction } from "./comic-pipeline-runner";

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
    project = { ...project, chapters: project.chapters.map((item) => item.id === chapter.id ? { ...item, pages: item.pages.map((current) => current.id === page.id ? { ...current, reviewStatus: "changes", panels: [...current.panels, { ...current.panels[0]!, id: `${current.panels[0]!.id}-b`, dialogue: "别动" }] } : current) } : item) };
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
    assert.equal(updated.reviewStatus, "changes");
    assert.equal(project.pipeline?.budget?.usedImages, 2);
    assert.equal(project.pipeline?.stage, undefined);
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

test("a page without panels fails instead of composing a blank page", async () => {
    let project = createComicProject({ title: "空页" });
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    project = { ...project, chapters: project.chapters.map((item) => item.id === chapter.id ? { ...item, pages: item.pages.map((current) => current.id === page.id ? { ...current, panels: [] } : current) } : item) };
    project = { ...project, pipeline: { phase: "producing", budget: { estimatedImages: 0, maxImages: 4, usedImages: 0 }, updatedAt: "2026-11-29T00:00:00.000Z" } };
    let composed = 0;
    const result = await runComicProduction({
        project,
        update: (mutator) => project = mutator(project),
        imageConfig: { model: "test" },
        port: port(),
        composePage: async () => { composed += 1; return { image: { url: "blob:page" }, missing: 0 }; },
        signal: new AbortController().signal,
        pollIntervalMs: 0,
    });
    if (result.status !== "failed") assert.fail(`expected failed, got ${result.status}`);
    assert.deepEqual(result.failures, [{ pageId: page.id, panelId: "", error: "本页没有页格" }]);
    assert.equal(composed, 0);
    assert.equal(project.chapters[0]!.pages[0]!.pageImage, undefined);
    assert.equal(project.pipeline?.budget?.usedImages, 0);
});

test("compose with unloadable panel images fails without storing a blank page", async () => {
    let project = createComicProject({ title: "缺图" });
    const page = project.chapters[0]!.pages[0]!;
    project = { ...project, pipeline: { phase: "producing", budget: { estimatedImages: 1, maxImages: 4, usedImages: 0 }, updatedAt: "2026-11-29T00:00:00.000Z" } };
    const result = await runComicProduction({
        project,
        update: (mutator) => project = mutator(project),
        imageConfig: { model: "test" },
        port: port(),
        composePage: async () => ({ image: { url: "blob:page" }, missing: 1 }),
        signal: new AbortController().signal,
        pollIntervalMs: 0,
    });
    if (result.status !== "failed") assert.fail(`expected failed, got ${result.status}`);
    assert.deepEqual(result.failures, [{ pageId: page.id, panelId: "", error: "拼页缺少 1 张页格图" }]);
    assert.equal(project.chapters[0]!.pages[0]!.pageImage, undefined);
});

test("resuming a page anchors remaining panels on an existing panel image", async () => {
    let project = createComicProject({ title: "续跑" });
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    const firstId = page.panels[0]!.id;
    const firstImage = { url: "blob:first", width: 800, height: 600, generationContext: { inputSignature: "sig-first", compilerVersion: "3", prompt: "", references: [], missingReferenceIds: [], createdAt: "2026-11-29T00:00:00.000Z" } };
    project = { ...project, chapters: project.chapters.map((item) => item.id === chapter.id ? { ...item, pages: item.pages.map((current) => current.id === page.id ? { ...current, panels: [{ ...current.panels[0]!, image: firstImage }, { ...current.panels[0]!, id: `${firstId}-b` }] } : current) } : item) };
    project = { ...project, pipeline: { phase: "producing", budget: { estimatedImages: 1, maxImages: 4, usedImages: 0 }, updatedAt: "2026-11-29T00:00:00.000Z" } };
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
    const second = project.chapters[0]!.pages[0]!.panels[1]!;
    assert.equal(JSON.parse(second.image!.generationContext!.inputSignature).anchor.panelId, firstId);
    assert.equal(project.pipeline?.budget?.usedImages, 1);
});

test("portraits are generated on demand for main characters or explicitly requested ones", async () => {
    let project = createComicProject({ title: "按需定妆" });
    const main = { ...createComicCharacter(1), id: "main", name: "沈迟", isMain: true, portraitPrompt: "黑白漫画风，风衣男半身定妆" };
    const extra = { ...createComicCharacter(2), id: "extra", name: "老周", isMain: false, portraitPrompt: "黑白漫画风，老人半身定妆" };
    project = {
        ...project,
        characters: [main, extra],
        pipeline: {
            phase: "plan_review",
            brief: { idea: "按需定妆", genre: "", style: "", format: "page", direction: "rtl", targetPages: 8, autoCharacterPortraits: true },
            budget: { estimatedImages: 2, maxImages: 10, usedImages: 0 },
            updatedAt: "2026-11-29T00:00:00.000Z",
        },
    };
    const clientTaskIds: string[] = [];
    const port: ComicImageTaskPort = {
        create: async (input) => {
            clientTaskIds.push(input.clientTaskId);
            return completed(`task-${clientTaskIds.length}`);
        },
        poll: async () => completed("task-1"),
        stop: async () => {},
    };
    await runComicCharacterPortraits({ project, update: (mutator) => project = mutator(project), imageConfig: { model: "test" }, port, signal: new AbortController().signal, pollIntervalMs: 0 });
    assert.deepEqual(clientTaskIds, [`comic:${project.id}:portrait:${main.id}:1`]);
    assert.ok(project.characters[0]!.references.primary);
    assert.equal(project.characters[1]!.references.primary, undefined);
    assert.equal(project.pipeline?.budget?.usedImages, 1);

    await runComicCharacterPortraits({ project, update: (mutator) => project = mutator(project), imageConfig: { model: "test" }, port, signal: new AbortController().signal, pollIntervalMs: 0, characterIds: [extra.id] });
    assert.deepEqual(clientTaskIds, [`comic:${project.id}:portrait:${main.id}:1`, `comic:${project.id}:portrait:${extra.id}:1`]);
    assert.ok(project.characters[1]!.references.primary);
    assert.equal(project.pipeline?.budget?.usedImages, 2);
});

test("portrait failures cap at two attempts, warn once and are not re-reserved later", async () => {
    let project = createComicProject({ title: "定妆" });
    const character = { ...createComicCharacter(1), name: "沈迟", isMain: true, portraitPrompt: "黑白漫画风，风衣男半身定妆" };
    project = {
        ...project,
        characters: [character],
        pipeline: {
            phase: "producing",
            brief: { idea: "定妆", genre: "", style: "", format: "page", direction: "rtl", targetPages: 8, autoCharacterPortraits: true },
            budget: { estimatedImages: 2, maxImages: 10, usedImages: 0 },
            updatedAt: "2026-11-29T00:00:00.000Z",
        },
    };
    const clientTaskIds: string[] = [];
    const failingPort: ComicImageTaskPort = {
        create: async (input) => { clientTaskIds.push(input.clientTaskId); return { id: `task-${clientTaskIds.length}`, status: "failed", error: { message: "上游失败" } }; },
        poll: async () => completed("never"),
        stop: async () => {},
    };
    await runComicCharacterPortraits({ project, update: (mutator) => project = mutator(project), imageConfig: { model: "test" }, port: failingPort, signal: new AbortController().signal, pollIntervalMs: 0 });
    assert.deepEqual(clientTaskIds, [`comic:${project.id}:portrait:${character.id}:1`, `comic:${project.id}:portrait:${character.id}:2`]);
    assert.equal(project.pipeline?.budget?.usedImages, 2);
    assert.equal(project.pipeline?.portraitAttempts?.[character.id], 2);
    assert.deepEqual(project.pipeline?.warnings, ["角色「沈迟」定妆图连续失败，已使用纯文字参考"]);
    assert.equal(project.characters[0]!.references.primary, undefined);

    let created = 0;
    const idlePort: ComicImageTaskPort = {
        create: async () => { created += 1; return completed("unexpected"); },
        poll: async () => completed("unexpected"),
        stop: async () => {},
    };
    await runComicCharacterPortraits({ project, update: (mutator) => project = mutator(project), imageConfig: { model: "test" }, port: idlePort, signal: new AbortController().signal, pollIntervalMs: 0 });
    assert.equal(created, 0);
    assert.equal(project.pipeline?.budget?.usedImages, 2);
    assert.equal(project.pipeline?.warnings?.length, 1);
    assert.equal(project.characters[0]!.references.primary, undefined);

    await runComicCharacterPortraits({ project, update: (mutator) => project = mutator(project), imageConfig: { model: "test" }, port: failingPort, signal: new AbortController().signal, pollIntervalMs: 0, characterIds: [character.id] });
    assert.equal(clientTaskIds.length, 4);
    assert.equal(project.pipeline?.budget?.usedImages, 4);
});

test("manual portrait retry clears the failure warning after success", async () => {
    let project = createComicProject({ title: "重试定妆" });
    const character = { ...createComicCharacter(1), id: "retry", name: "沈迟", isMain: true, portraitPrompt: "黑白漫画风，风衣男半身定妆" };
    const warning = `角色「${character.name}」定妆图连续失败，已使用纯文字参考`;
    project = {
        ...project,
        characters: [character],
        pipeline: {
            phase: "plan_review",
            brief: { idea: "重试定妆", genre: "", style: "", format: "page", direction: "rtl", targetPages: 8, autoCharacterPortraits: true },
            budget: { estimatedImages: 1, maxImages: 10, usedImages: 0 },
            portraitAttempts: { [character.id]: 2 },
            warnings: [warning],
            updatedAt: "2026-11-29T00:00:00.000Z",
        },
    };
    await runComicCharacterPortraits({ project, update: (mutator) => project = mutator(project), imageConfig: { model: "test" }, port: port(), signal: new AbortController().signal, pollIntervalMs: 0, characterIds: [character.id] });
    assert.ok(project.characters[0]!.references.primary);
    assert.equal(project.pipeline?.portraitAttempts?.[character.id], undefined);
    assert.deepEqual(project.pipeline?.warnings, []);
    assert.equal(project.pipeline?.budget?.usedImages, 1);
});
