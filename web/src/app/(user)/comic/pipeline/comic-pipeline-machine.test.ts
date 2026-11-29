import assert from "node:assert/strict";
import test from "node:test";

import { createComicPanel, createComicProject, updateComicPage, updateComicPanel } from "../utils/comic-project";
import { comicPipelineCanSubmitImage, comicPipelineOutcome, comicPipelinePageApprovable, comicPipelinePageIssues, comicPipelinePageStatus, comicPipelineProgress } from "./comic-pipeline-machine";

function onePageProject() {
    return createComicProject({ title: "状态机" });
}

test("page pipeline status follows task, image and review state", () => {
    let project = onePageProject();
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    const panel = page.panels[0]!;
    assert.equal(comicPipelinePageStatus(page), "queued");
    project = updateComicPanel(project, chapter.id, page.id, panel.id, { task: { clientTaskId: "c1", status: "running", attempts: 1 } });
    assert.equal(comicPipelinePageStatus(project.chapters[0]!.pages[0]!), "generating");
    project = updateComicPanel(project, chapter.id, page.id, panel.id, { task: undefined, image: { url: "blob:panel" } });
    assert.equal(comicPipelinePageStatus(project.chapters[0]!.pages[0]!), "composing");
    project = updateComicPage(project, chapter.id, page.id, { pageImage: { url: "blob:page" } });
    assert.equal(comicPipelinePageStatus(project.chapters[0]!.pages[0]!), "ready");
    project = updateComicPage(project, chapter.id, page.id, { reviewStatus: "approved" });
    assert.equal(comicPipelinePageStatus(project.chapters[0]!.pages[0]!), "approved");
    project = updateComicPanel(project, chapter.id, page.id, panel.id, { task: { clientTaskId: "c2", status: "failed", attempts: 3, error: "上游失败" } });
    assert.equal(comicPipelinePageStatus(project.chapters[0]!.pages[0]!), "failed");
});

test("budget guard and progress count in-flight tasks", () => {
    const project = onePageProject();
    const state = { phase: "producing" as const, budget: { estimatedImages: 2, maxImages: 2, usedImages: 1 }, updatedAt: "2026-11-29T00:00:00.000Z" };
    assert.equal(comicPipelineCanSubmitImage(state), true);
    assert.equal(comicPipelineCanSubmitImage({ ...state, budget: { ...state.budget, usedImages: 2 } }), false);
    assert.equal(comicPipelineCanSubmitImage({ ...state, phase: "paused" }), false);
    assert.deepEqual(comicPipelineProgress(project), { totalPages: 1, readyPages: 0, approvedPages: 0, failedPages: 0, totalPanels: 1, donePanels: 0 });
});

test("approval requires a composed page, all panel images and no failed task", () => {
    const project = onePageProject();
    const page = project.chapters[0]!.pages[0]!;
    assert.equal(comicPipelinePageApprovable(page), false);
    const withImage = { ...page, pageImage: { url: "blob:page" }, panels: [{ ...page.panels[0]!, image: { url: "blob:panel" } }] };
    assert.equal(comicPipelinePageApprovable(withImage), true);
    assert.ok(comicPipelinePageIssues({ ...withImage, panels: [{ ...withImage.panels[0]!, image: undefined }] }).some((issue) => issue.level === "error"));
    const failed = { ...withImage, panels: [{ ...withImage.panels[0]!, task: { clientTaskId: "c1", status: "failed" as const, attempts: 3 } }] };
    assert.equal(comicPipelinePageApprovable(failed), false);
    assert.equal(comicPipelinePageIssues({ ...page, panels: [] }).filter((issue) => issue.message === "本页没有页格").length, 1);
});

test("outcome waits for every page and surfaces failures", () => {
    let project = onePageProject();
    const chapter = project.chapters[0]!;
    const page = chapter.pages[0]!;
    assert.equal(comicPipelineOutcome(project), "producing");
    project = updateComicPage(project, chapter.id, page.id, { pageImage: { url: "blob:page" } });
    assert.equal(comicPipelineOutcome(project), "page_review");
    project = updateComicPanel(project, chapter.id, page.id, page.panels[0]!.id, { task: { clientTaskId: "c1", status: "failed", attempts: 3 } });
    assert.equal(comicPipelineOutcome(project), "failed");
});
