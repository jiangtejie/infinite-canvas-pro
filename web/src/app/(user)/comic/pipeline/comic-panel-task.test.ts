import assert from "node:assert/strict";
import test from "node:test";

import type { CanvasImageTask } from "@/services/api/image/types";
import type { ComicPanelTask, ComicProject } from "../types";
import { createComicProject } from "../utils/comic-project";
import { runComicPanelGeneration, runComicPromptImage, type ComicImageTaskPort } from "./comic-panel-task";

function projectWithPage() {
    return createComicProject({ title: "任务", format: "page", direction: "rtl" });
}

function projectWithPanelTask(task: ComicPanelTask): ComicProject {
    const project = projectWithPage();
    return {
        ...project,
        chapters: project.chapters.map((chapter) => ({ ...chapter, pages: chapter.pages.map((page) => ({ ...page, panels: page.panels.map((panel) => ({ ...panel, task })) })) })),
    };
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
    let reserved = 0;
    const result = await runComicPanelGeneration({ projectId: project.id, project, chapterId: chapter.id, pageId: page.id, panelId: page.panels[0]!.id, config: { model: "test" }, port, signal: new AbortController().signal, reserveImage: () => { reserved += 1; return true; }, update: (mutator) => project = mutator(project) });
    assert.equal(result.status, "completed");
    assert.equal(reserved, 1);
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
    let reserved = 0;
    const port: ComicImageTaskPort = {
        create: async (input) => {
            ids.push(input.clientTaskId);
            return ids.length === 1 ? { id: "t1", status: "failed", error: { message: "上游失败" } } : completed("blob:ok");
        },
        poll: async () => completed("blob:ok"),
        stop: async () => {},
    };
    const result = await runComicPanelGeneration({ projectId: project.id, project, chapterId: chapter.id, pageId: page.id, panelId: page.panels[0]!.id, config: { model: "test" }, port, signal: new AbortController().signal, pollIntervalMs: 0, reserveImage: () => { reserved += 1; return true; }, update: (mutator) => project = mutator(project) });
    assert.equal(result.status, "completed");
    assert.equal(ids.length, 2);
    assert.equal(reserved, 2);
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
    let reserved = 0;
    const polled: string[] = [];
    const port: ComicImageTaskPort = {
        create: async () => { created += 1; return completed("blob:duplicate"); },
        poll: async (taskId) => { polled.push(taskId); return { ...completed("blob:adopted"), id: taskId }; },
        stop: async () => {},
    };
    const result = await runComicPanelGeneration({ projectId: project.id, project, chapterId: chapter.id, pageId: page.id, panelId: panel.id, config: { model: "test" }, port, signal: new AbortController().signal, pollIntervalMs: 0, reserveImage: () => { reserved += 1; return true; }, update: (mutator) => project = mutator(project) });
    assert.equal(result.status, "completed");
    assert.equal(created, 0);
    assert.equal(reserved, 0);
    assert.deepEqual(polled, ["task-stored"]);
    assert.equal(project.chapters[0]!.pages[0]!.panels[0]!.image?.url, "blob:adopted");
});

test("budget refusal stops before creating a task", async () => {
    let project = projectWithPage();
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    let created = 0;
    let reserved = 0;
    const port: ComicImageTaskPort = {
        create: async () => { created += 1; return completed("blob:never"); },
        poll: async () => completed("blob:never"),
        stop: async () => {},
    };
    const result = await runComicPanelGeneration({ projectId: project.id, project, chapterId: chapter.id, pageId: page.id, panelId: page.panels[0]!.id, config: { model: "test" }, port, signal: new AbortController().signal, pollIntervalMs: 0, reserveImage: () => { reserved += 1; return false; }, update: (mutator) => project = mutator(project) });
    assert.equal(result.status, "budget");
    assert.equal(created, 0);
    assert.equal(reserved, 1);
    assert.equal(project.chapters[0]!.pages[0]!.panels[0]!.task, undefined);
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

test("abort before resuming a stored task stops it and returns stopped", async () => {
    let project = projectWithPanelTask({ clientTaskId: "comic:stored:2", taskId: "task-resume", status: "running", attempts: 2 });
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    const controller = new AbortController();
    controller.abort();
    const stopped: string[] = [];
    const port: ComicImageTaskPort = {
        create: async () => { throw new Error("不应创建"); },
        poll: async () => { throw new Error("不应轮询"); },
        stop: async (taskId) => { stopped.push(taskId); },
    };
    const result = await runComicPanelGeneration({ projectId: project.id, project, chapterId: chapter.id, pageId: page.id, panelId: page.panels[0]!.id, config: { model: "test" }, port, signal: controller.signal, pollIntervalMs: 0, update: (mutator) => project = mutator(project) });
    assert.equal(result.status, "stopped");
    assert.deepEqual(stopped, ["task-resume"]);
    assert.equal(project.chapters[0]!.pages[0]!.panels[0]!.task?.status, "stopped");
});

test("transient poll error retries the same task and completes", async () => {
    let project = projectWithPage();
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    let created = 0;
    let polls = 0;
    const port: ComicImageTaskPort = {
        create: async () => { created += 1; return { id: "task-poll", status: "processing" }; },
        poll: async (taskId) => { polls += 1; if (polls === 1) throw new Error("网络错误"); return { ...completed("blob:recovered"), id: taskId }; },
        stop: async () => {},
    };
    const result = await runComicPanelGeneration({ projectId: project.id, project, chapterId: chapter.id, pageId: page.id, panelId: page.panels[0]!.id, config: { model: "test" }, port, signal: new AbortController().signal, pollIntervalMs: 0, update: (mutator) => project = mutator(project) });
    assert.equal(result.status, "completed");
    assert.equal(created, 1);
    assert.equal(polls, 2);
    assert.equal(project.chapters[0]!.pages[0]!.panels[0]!.image?.url, "blob:recovered");
});

test("persistent poll errors keep task id and fail without resubmitting", async () => {
    let project = projectWithPage();
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    let created = 0;
    let polls = 0;
    const port: ComicImageTaskPort = {
        create: async () => { created += 1; return { id: "task-lost", status: "processing" }; },
        poll: async () => { polls += 1; throw new Error("网络错误"); },
        stop: async () => {},
    };
    const result = await runComicPanelGeneration({ projectId: project.id, project, chapterId: chapter.id, pageId: page.id, panelId: page.panels[0]!.id, config: { model: "test" }, port, signal: new AbortController().signal, pollIntervalMs: 0, update: (mutator) => project = mutator(project) });
    assert.equal(result.status, "failed");
    assert.equal(created, 1);
    assert.equal(polls, 3);
    assert.equal(project.chapters[0]!.pages[0]!.panels[0]!.task?.taskId, "task-lost");
    assert.equal(project.chapters[0]!.pages[0]!.panels[0]!.task?.status, "failed");
});

test("poll timeout stops the running task and persists a failed timeout", async () => {
    let project = projectWithPage();
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    const stopped: string[] = [];
    const port: ComicImageTaskPort = {
        create: async () => ({ id: "task-slow", status: "processing" }),
        poll: async () => ({ id: "task-slow", status: "processing" }),
        stop: async (taskId) => { stopped.push(taskId); },
    };
    const result = await runComicPanelGeneration({ projectId: project.id, project, chapterId: chapter.id, pageId: page.id, panelId: page.panels[0]!.id, config: { model: "test" }, port, signal: new AbortController().signal, pollIntervalMs: 0, pollTimeoutMs: 0, update: (mutator) => project = mutator(project) });
    assert.deepEqual(result, { status: "failed", error: "图片任务超时" });
    assert.deepEqual(stopped, ["task-slow"]);
    const task = project.chapters[0]!.pages[0]!.panels[0]!.task;
    assert.equal(task?.taskId, "task-slow");
    assert.equal(task?.status, "failed");
    assert.equal(task?.error, "图片任务超时");
});

test("retrying stops a retained failed task before creating a new one", async () => {
    let project = projectWithPanelTask({ clientTaskId: "comic:stored:3", taskId: "task-retained", status: "failed", attempts: 3, error: "网络错误" });
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    const events: string[] = [];
    const port: ComicImageTaskPort = {
        create: async () => { events.push("create"); return completed("blob:new"); },
        poll: async () => completed("blob:new"),
        stop: async (taskId) => { events.push(`stop:${taskId}`); },
    };
    const result = await runComicPanelGeneration({ projectId: project.id, project, chapterId: chapter.id, pageId: page.id, panelId: page.panels[0]!.id, config: { model: "test" }, port, signal: new AbortController().signal, pollIntervalMs: 0, update: (mutator) => project = mutator(project) });
    assert.equal(result.status, "completed");
    assert.deepEqual(events, ["stop:task-retained", "create"]);
});

test("prompt image poll timeout stops the task and throws a clear timeout", async () => {
    const stopped: string[] = [];
    const port: ComicImageTaskPort = {
        create: async () => ({ id: "portrait-slow", status: "processing" }),
        poll: async () => ({ id: "portrait-slow", status: "processing" }),
        stop: async (taskId) => { stopped.push(taskId); },
    };
    await assert.rejects(runComicPromptImage({ prompt: "定妆", port, clientTaskId: "comic:portrait:1", signal: new AbortController().signal, pollIntervalMs: 0, pollTimeoutMs: 0 }), /图片任务超时/);
    assert.deepEqual(stopped, ["portrait-slow"]);
});

test("prompt image abort stops the remote portrait task and returns no image", async () => {
    const controller = new AbortController();
    const stopped: string[] = [];
    const port: ComicImageTaskPort = {
        create: async () => ({ id: "portrait-task", status: "processing" }),
        poll: async () => { controller.abort(); throw new Error("aborted"); },
        stop: async (taskId) => { stopped.push(taskId); },
    };
    await assert.rejects(runComicPromptImage({ prompt: "定妆", port, clientTaskId: "comic:portrait:1", signal: controller.signal, pollIntervalMs: 0 }), /aborted/);
    assert.deepEqual(stopped, ["portrait-task"]);
});
