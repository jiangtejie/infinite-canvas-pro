import { comicPagesInBookOrder, resetComicReviewStatus, updateComicPipeline } from "../utils/comic-project";
import type { ComicImageRef, ComicPage, ComicPipelineStage, ComicProject } from "../types";
import { comicLayoutTemplateForPage } from "./comic-layout-templates";
import { buildComicPageLetters } from "./comic-lettering-layout";
import { runComicPanelGeneration, runComicPromptImage, type ComicImageTaskPort } from "./comic-panel-task";
import { composeComicPage } from "../utils/comic-page-composition";
import { comicCharacterPortraitPrompt } from "./comic-plan-ai";
import { activeComicSlotImage, applyComicReferenceSlot, createComicImageSlot } from "../utils/comic-image-slot";

export type ComicProductionResult = { status: "done" } | { status: "budget" } | { status: "stopped" } | { status: "failed"; failures: Array<{ pageId: string; panelId: string; error: string }> };

type ComposePage = (project: ComicProject, page: ComicPage) => Promise<{ image: ComicImageRef; missing: number }>;

type ProductionInput = {
    project: ComicProject;
    update: (mutator: (current: ComicProject) => ComicProject) => ComicProject;
    imageConfig: { model?: string; size?: string };
    port: ComicImageTaskPort;
    composePage?: ComposePage;
    signal: AbortSignal;
    pollIntervalMs?: number;
};

function setStage(update: ProductionInput["update"], stage: ComicPipelineStage) {
    update((current) => current.pipeline && current.pipeline.stage !== stage ? updateComicPipeline(current, { stage }) : current);
}

export async function runComicCharacterPortraits(input: { project: ComicProject; update: ProductionInput["update"]; imageConfig: ProductionInput["imageConfig"]; port: ComicImageTaskPort; signal: AbortSignal; pollIntervalMs?: number; characterIds?: string[] }) {
    let project = input.project;
    const candidates = project.characters.filter((character) => character.portraitPrompt
        && !activeComicSlotImage(character.references.primary?.slot)
        && (input.characterIds?.length ? input.characterIds.includes(character.id) : character.isMain));
    const characters = input.characterIds?.length ? candidates : candidates.slice(0, 6);
    if (!characters.length) return;
    // 手动点选视为用户主动重试，重置该角色的失败次数上限。
    if (input.characterIds?.length) {
        project = input.update((current) => {
            const attempts = current.pipeline?.portraitAttempts;
            if (!attempts) return current;
            const rest = { ...attempts };
            for (const character of characters) delete rest[character.id];
            return updateComicPipeline(current, { portraitAttempts: rest });
        });
    }
    for (const character of characters) {
        while (!input.signal.aborted) {
            const failures = project.pipeline?.portraitAttempts?.[character.id] || 0;
            if (failures >= 2) break;
            const attempt = failures + 1;
            const reserved = reserveImage(input.update);
            if (!reserved) return;
            try {
                const image = await runComicPromptImage({
                    prompt: comicCharacterPortraitPrompt(project, character),
                    port: input.port,
                    clientTaskId: `comic:${project.id}:portrait:${character.id}:${attempt}`,
                    signal: input.signal,
                    pollIntervalMs: input.pollIntervalMs,
                });
                project = input.update((current) => {
                    const withPrimary = {
                        ...current,
                        characters: current.characters.map((item) => item.id === character.id ? {
                            ...item,
                            references: { ...item.references, primary: applyComicReferenceSlot(item.references.primary, `${item.id}:primary`, createComicImageSlot(image)) },
                        } : item),
                    };
                    if (!current.pipeline) return withPrimary;
                    const attempts = current.pipeline.portraitAttempts;
                    const rest = { ...attempts };
                    delete rest[character.id];
                    const warning = `角色「${character.name}」定妆图连续失败，已使用纯文字参考`;
                    const warnings = current.pipeline.warnings?.filter((item) => item !== warning);
                    return updateComicPipeline(withPrimary, {
                        portraitAttempts: rest,
                        ...(warnings && warnings.length !== (current.pipeline.warnings?.length || 0) ? { warnings } : {}),
                    });
                });
                break;
            } catch {
                if (input.signal.aborted) return;
                project = input.update((current) => {
                    if (!current.pipeline) return current;
                    const warning = attempt >= 2 ? `角色「${character.name}」定妆图连续失败，已使用纯文字参考` : undefined;
                    const warnings = current.pipeline.warnings || [];
                    return updateComicPipeline(current, {
                        portraitAttempts: { ...current.pipeline.portraitAttempts, [character.id]: attempt },
                        ...(warning && !warnings.includes(warning) ? { warnings: [...warnings, warning] } : {}),
                    });
                });
            }
        }
    }
}

function reserveImage(update: ProductionInput["update"]) {
    let reserved = false;
    update((current) => {
        const budget = current.pipeline?.budget;
        if (!budget || budget.usedImages >= budget.maxImages) return current;
        reserved = true;
        return updateComicPipeline(current, { budget: { ...budget, usedImages: budget.usedImages + 1 } });
    });
    return reserved;
}

function layoutPage(project: ComicProject, page: ComicPage, pageIndex: number): ComicPage {
    if (page.panels.every((panel) => panel.layout)) return page;
    const rects = comicLayoutTemplateForPage({ format: project.format, direction: project.direction, panelCount: page.panels.length, pageIndex });
    return { ...page, panels: page.panels.map((panel, index) => panel.layout ? panel : { ...panel, layout: rects[index] }) };
}

function replacePage(project: ComicProject, pageId: string, patch: (page: ComicPage) => ComicPage) {
    return {
        ...project,
        chapters: project.chapters.map((chapter) => ({
            ...chapter,
            pages: chapter.pages.map((page) => page.id === pageId ? patch(page) : page),
        })),
    };
}

export async function runComicProduction(input: ProductionInput): Promise<ComicProductionResult> {
    let project = input.project;
    const update = (mutator: (current: ComicProject) => ComicProject) => {
        project = input.update(mutator);
        return project;
    };
    const compose: ComposePage = input.composePage || ((current, page) => composeComicPage(current, page, { model: input.imageConfig.model, size: input.imageConfig.size }));
    const entries = comicPagesInBookOrder(project);
    setStage(update, "layout");
    project = update((current) => ({
        ...current,
        chapters: current.chapters.map((chapter) => ({
            ...chapter,
            pages: chapter.pages.map((page) => layoutPage(current, page, entries.findIndex((entry) => entry.page.id === page.id))),
        })),
    }));
    const queue = entries.map((entry) => entry.page.id);
    const failures: Array<{ pageId: string; panelId: string; error: string }> = [];
    let budgetHit = false;
    const producePage = async (pageId: string) => {
        let page = project.chapters.flatMap((chapter) => chapter.pages).find((item) => item.id === pageId);
        if (!page || page.pageImage) return;
        if (!page.panels.length) { failures.push({ pageId, panelId: "", error: "本页没有页格" }); return; }
        const chapter = project.chapters.find((item) => item.pages.some((current) => current.id === pageId));
        if (!chapter) return;
        const anchorPanel = page.panels.find((panel) => panel.image);
        let anchor: Parameters<typeof runComicPanelGeneration>[0]["anchor"] = anchorPanel?.image ? { panelId: anchorPanel.id, inputSignature: anchorPanel.image.generationContext?.inputSignature || "", image: anchorPanel.image } : undefined;
        for (const panel of [...page.panels]) {
            if (input.signal.aborted) return;
            const latestPanel = project.chapters.flatMap((item) => item.pages).flatMap((item) => item.panels).find((item) => item.id === panel.id);
            if (!latestPanel || latestPanel.image) continue;
            const result = await runComicPanelGeneration({
                projectId: project.id, project, chapterId: chapter.id, pageId, panelId: panel.id,
                config: input.imageConfig, port: input.port, signal: input.signal, update, anchor, pollIntervalMs: input.pollIntervalMs,
                reserveImage: () => reserveImage(update),
            }).catch((error) => ({ status: "failed" as const, error: error instanceof Error ? error.message : "图片任务失败" }));
            if (result.status === "stopped") return;
            if (result.status === "budget") { budgetHit = true; return; }
            if (result.status === "failed") { failures.push({ pageId, panelId: panel.id, error: result.error }); return; }
            if (!anchor && result.image) anchor = { panelId: panel.id, inputSignature: result.image.generationContext?.inputSignature || "", image: result.image };
        }
        page = project.chapters.flatMap((item) => item.pages).find((item) => item.id === pageId);
        if (!page || page.panels.some((panel) => !panel.image)) return;
        if (!page.letters) {
            setStage(update, "lettering");
            page = update((current) => replacePage(current, pageId, (currentPage) => ({ ...currentPage, letters: buildComicPageLetters(currentPage, { format: current.format, direction: current.direction }) }))).chapters.flatMap((item) => item.pages).find((item) => item.id === pageId);
        }
        if (!page) return;
        setStage(update, "compose");
        try {
            const composed = await compose(project, page);
            if (composed.missing > 0) { failures.push({ pageId, panelId: "", error: `拼页缺少 ${composed.missing} 张页格图` }); return; }
            update((current) => replacePage(current, pageId, (currentPage) => ({ ...currentPage, pageImage: composed.image, compositionContext: undefined, reviewStatus: resetComicReviewStatus(currentPage.reviewStatus) })));
        } catch (error) {
            failures.push({ pageId, panelId: "", error: error instanceof Error ? error.message : "拼页失败" });
        }
    };
    if (queue.length) setStage(update, "panel");
    let cursor = 0;
    const worker = async () => {
        while (cursor < queue.length && !budgetHit && !input.signal.aborted) {
            const pageId = queue[cursor++];
            if (pageId) await producePage(pageId);
        }
    };
    await Promise.all([worker(), worker()]);
    if (input.signal.aborted) return { status: "stopped" };
    if (budgetHit) return { status: "budget" };
    if (failures.length) return { status: "failed", failures };
    update((current) => current.pipeline?.stage ? updateComicPipeline(current, { stage: undefined }) : current);
    return { status: "done" };
}
