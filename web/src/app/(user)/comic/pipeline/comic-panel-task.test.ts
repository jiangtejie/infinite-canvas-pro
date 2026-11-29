import assert from "node:assert/strict";
import test from "node:test";

import type { CanvasImageTask } from "@/services/api/image/types";
import { createComicProject } from "../utils/comic-project";
import { runComicPanelGeneration, type ComicImageTaskPort } from "./comic-panel-task";

function projectWithPage() {
    return createComicProject({ title: "任务", format: "page", direction: "rtl" });
}

function completed(url: string): CanvasImageTask {
    return { id: "task-1", status: "completed", image_url: url, storageKey: `image:${url}`, width: 800, height: 600 };
}

test("completed task writes image, clears task and invalidates page image", async () => {
    let project = projectWithPage();
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    project = { ...project, chapters: project.chapters.map((item) => item.id === chapter.id ? { ...item, pages: item.pages.map((current) => current.id === page.id ? { ...current, pageImage: { url: "blob:old" } } : current) } : item) };
    const port: ComicImageTaskPort = {
        create: async () => completed("blob:new"),
        poll: async () => completed("blob:new"),
        stop: async () => {},
    };
    const result = await runComicPanelGeneration({ projectId: project.id, project, chapterId: chapter.id, pageId: page.id, panelId: page.panels[0]!.id, config: { model: "test" }, port, signal: new AbortController().signal, update: (mutator) => project = mutator(project) });
    assert.equal(result.status, "completed");
    const updated = project.chapters[0]!.pages[0]!;
    assert.equal(updated.pageImage, undefined);
    assert.ok(updated.panels[0]!.image?.url);
    assert.equal(updated.panels[0]!.task, undefined);
});

test("failed attempt retries with a new clientTaskId", async () => {
    let project = projectWithPage();
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    const ids: string[] = [];
    const port: ComicImageTaskPort = {
        create: async (input) => {
            ids.push(input.clientTaskId);
            return ids.length === 1 ? { id: "t1", status: "failed", error: { message: "上游失败" } } : completed("blob:ok");
        },
        poll: async () => completed("blob:ok"),
        stop: async () => {},
    };
    const result = await runComicPanelGeneration({ projectId: project.id, project, chapterId: chapter.id, pageId: page.id, panelId: page.panels[0]!.id, config: { model: "test" }, port, signal: new AbortController().signal, pollIntervalMs: 0, update: (mutator) => project = mutator(project) });
    assert.equal(result.status, "completed");
    assert.equal(ids.length, 2);
    assert.notEqual(ids[0], ids[1]);
    assert.equal(project.chapters[0]!.pages[0]!.panels[0]!.task, undefined);
});

test("stored running task is adopted instead of submitting a duplicate", async () => {
    let project = projectWithPage();
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    const panel = page.panels[0]!;
    project = { ...project, chapters: project.chapters.map((item) => item.id === chapter.id ? { ...item, pages: item.pages.map((current) => current.id === page.id ? { ...current, panels: current.panels.map((entry) => entry.id === panel.id ? { ...entry, task: { clientTaskId: "comic:stored:1", taskId: "task-stored", status: "running", attempts: 1 } } : entry) } : current) } : item) };
    let created = 0;
    const polled: string[] = [];
    const port: ComicImageTaskPort = {
        create: async () => { created += 1; return completed("blob:duplicate"); },
        poll: async (taskId) => { polled.push(taskId); return { ...completed("blob:adopted"), id: taskId }; },
        stop: async () => {},
    };
    const result = await runComicPanelGeneration({ projectId: project.id, project, chapterId: chapter.id, pageId: page.id, panelId: panel.id, config: { model: "test" }, port, signal: new AbortController().signal, pollIntervalMs: 0, update: (mutator) => project = mutator(project) });
    assert.equal(result.status, "completed");
    assert.equal(created, 0);
    assert.deepEqual(polled, ["task-stored"]);
    assert.equal(project.chapters[0]!.pages[0]!.panels[0]!.image?.url, "blob:adopted");
});

test("abort while polling stops the known task and returns stopped", async () => {
    let project = projectWithPage();
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    const controller = new AbortController();
    const stopped: string[] = [];
    const port: ComicImageTaskPort = {
        create: async () => {
            controller.abort();
            return { id: "task-running", status: "processing" };
        },
        poll: async () => completed("blob:never"),
        stop: async (taskId) => { stopped.push(taskId); },
    };
    const result = await runComicPanelGeneration({ projectId: project.id, project, chapterId: chapter.id, pageId: page.id, panelId: page.panels[0]!.id, config: { model: "test" }, port, signal: controller.signal, pollIntervalMs: 0, update: (mutator) => project = mutator(project) });
    assert.equal(result.status, "stopped");
    assert.deepEqual(stopped, ["task-running"]);
    assert.equal(project.chapters[0]!.pages[0]!.panels[0]!.task?.status, "stopped");
});
