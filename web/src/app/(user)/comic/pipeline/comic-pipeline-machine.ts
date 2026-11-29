import type { ComicPage, ComicPipelineState, ComicProject } from "../types";
import { comicPageIssues } from "../utils/comic-project";

export type ComicPagePipelineStatus = "queued" | "generating" | "composing" | "ready" | "approved" | "changes" | "failed";
export type ComicPagePipelineIssue = { level: "error" | "warning"; message: string };

export function comicPipelinePageStatus(page: ComicPage): ComicPagePipelineStatus {
    if (page.panels.some((panel) => panel.task?.status === "failed")) return "failed";
    if (page.panels.some((panel) => panel.task?.status === "queued" || panel.task?.status === "running")) return "generating";
    if (page.panels.length && page.panels.some((panel) => !panel.image)) return "queued";
    if (!page.pageImage) return "composing";
    if (page.reviewStatus === "approved") return "approved";
    if (page.reviewStatus === "changes") return "changes";
    return "ready";
}

export function comicPipelineProgress(project: ComicProject) {
    const pages = project.chapters.flatMap((chapter) => chapter.pages);
    return {
        totalPages: pages.length,
        readyPages: pages.filter((page) => ["ready", "approved", "changes"].includes(comicPipelinePageStatus(page))).length,
        approvedPages: pages.filter((page) => page.reviewStatus === "approved" && Boolean(page.pageImage)).length,
        failedPages: pages.filter((page) => comicPipelinePageStatus(page) === "failed").length,
        totalPanels: pages.reduce((total, page) => total + page.panels.length, 0),
        donePanels: pages.reduce((total, page) => total + page.panels.filter((panel) => panel.image).length, 0),
    };
}

export function comicPipelineCanSubmitImage(state?: ComicPipelineState) {
    return Boolean(state?.phase === "producing" && state.budget && state.budget.usedImages < state.budget.maxImages);
}

export function comicPipelinePageIssues(page: ComicPage): ComicPagePipelineIssue[] {
    const issues: ComicPagePipelineIssue[] = [...comicPageIssues(page)];
    if (!page.panels.length) issues.push({ level: "error", message: "本页没有页格" });
    page.panels.forEach((panel, index) => {
        if (!panel.image) issues.push({ level: "error", message: `第 ${index + 1} 格没有图片` });
        if (panel.task?.status === "failed") issues.push({ level: "error", message: `第 ${index + 1} 格生成失败：${panel.task.error || "未知错误"}` });
    });
    if (!page.pageImage) issues.push({ level: "error", message: "成品页尚未合成" });
    return issues;
}

export function comicPipelinePageApprovable(page: ComicPage) {
    return Boolean(page.pageImage) && page.panels.length > 0 && page.panels.every((panel) => Boolean(panel.image) && panel.task?.status !== "failed");
}

export function comicPipelineOutcome(project: ComicProject): "producing" | "page_review" | "failed" {
    const pages = project.chapters.flatMap((chapter) => chapter.pages);
    if (!pages.length) return "producing";
    if (pages.some((page) => comicPipelinePageStatus(page) === "failed")) return "failed";
    return pages.every((page) => Boolean(page.pageImage)) ? "page_review" : "producing";
}
