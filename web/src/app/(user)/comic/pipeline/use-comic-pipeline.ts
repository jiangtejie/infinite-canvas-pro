"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { useModelConfig } from "@/hooks/use-model-config";
import { errorMessage } from "@/lib/utils";
import { createCanvasComicImageTaskPort } from "./comic-panel-task";
import { createComicPipelineState } from "./comic-pipeline-brief";
import { comicPipelineOutcome, comicPipelinePageApprovable } from "./comic-pipeline-machine";
import { applyComicPlanDraft, requestComicPlan } from "./comic-plan-ai";
import { runComicCharacterPortraits, runComicProduction } from "./comic-pipeline-runner";
import { buildComicPageLetters } from "./comic-lettering-layout";
import { comicPageCompositionWarnings } from "../utils/comic-image-generation";
import { composeComicPage } from "../utils/comic-page-composition";
import { resetComicReviewStatus, updateComicPage, updateComicPipeline } from "../utils/comic-project";
import type { ComicPipelinePhase, ComicPipelineState, ComicProject, ComicProjectUpdater } from "../types";

type Commit = (updater: ComicProjectUpdater) => ComicProject;

function findComicPageEntry(project: ComicProject, pageId: string) {
    for (const chapter of project.chapters) {
        const page = chapter.pages.find((item) => item.id === pageId);
        if (page) return { chapter, page };
    }
    return null;
}

export function useComicPipeline({ project, commit }: { project: ComicProject; commit: Commit }) {
    const projectRef = useRef(project);
    const resolveModelConfig = useModelConfig();
    const resolveModelRef = useRef(resolveModelConfig);
    useEffect(() => {
        projectRef.current = project;
    }, [project]);
    useEffect(() => {
        resolveModelRef.current = resolveModelConfig;
    });
    const abortRef = useRef<AbortController | null>(null);
    const runningRef = useRef(false);
    const planningRef = useRef("");
    const planInstructionRef = useRef("");
    const mountedRef = useRef(false);
    const [running, setRunning] = useState(false);
    const update = useCallback((updater: ComicProjectUpdater) => {
        const next = commit(updater);
        projectRef.current = next;
        return next;
    }, [commit]);
    const setPhase = useCallback((phase: ComicPipelinePhase, patch: Partial<ComicPipelineState> = {}) => {
        return update((current) => updateComicPipeline(current, { phase, ...patch }));
    }, [update]);
    // 制作与合成要使用开始时的图片模型快照，否则生成签名与拼页签名会对不上。
    const resolveImageConfig = useCallback(() => {
        const config = resolveModelRef.current("image");
        if (!config) return null;
        const snapshot = projectRef.current.pipeline?.imageConfig;
        return snapshot?.model ? { ...config, model: snapshot.model, size: snapshot.size || config.size } : config;
    }, []);

    const runPlanning = useCallback(async () => {
        const current = projectRef.current;
        const state = current.pipeline;
        if (!state?.brief) return setPhase("failed", { lastError: "缺少创作简报" });
        const key = `${current.id}:${state.updatedAt}`;
        if (planningRef.current === key || runningRef.current) return;
        planningRef.current = key;
        const controller = new AbortController();
        abortRef.current = controller;
        runningRef.current = true;
        setRunning(true);
        try {
            const textConfig = resolveModelRef.current("text");
            if (!textConfig) throw new Error("请先配置文本模型");
            const instruction = planInstructionRef.current;
            planInstructionRef.current = "";
            const draft = await requestComicPlan(textConfig, state.brief, instruction, controller.signal);
            update((latest) => applyComicPlanDraft(latest, draft));
            update((latest) => {
                const budget = latest.pipeline?.budget;
                if (!budget) return latest;
                const panels = latest.chapters.flatMap((chapter) => chapter.pages).reduce((total, page) => total + page.panels.length, 0);
                const portraits = latest.pipeline?.brief?.autoCharacterPortraits === false ? 0 : latest.characters.filter((character) => character.isMain).slice(0, 6).length;
                return updateComicPipeline(latest, { budget: { ...budget, estimatedImages: panels + portraits } });
            });
            if (!controller.signal.aborted) setPhase("plan_review", { lastError: undefined, stage: undefined });
        } catch (error) {
            if (!controller.signal.aborted) setPhase("failed", { lastError: errorMessage(error, "方案生成失败") });
        } finally {
            if (abortRef.current === controller) {
                abortRef.current = null;
                runningRef.current = false;
                setRunning(false);
            }
        }
    }, [setPhase, update]);

    useEffect(() => {
        if (project.pipeline?.phase === "planning") void runPlanning();
    }, [project.pipeline?.phase, runPlanning]);

    const runProduction = useCallback(async () => {
        const current = projectRef.current;
        if (current.pipeline?.phase !== "producing" || runningRef.current) return;
        if (!current.chapters.some((chapter) => chapter.pages.length)) return setPhase("paused", { pauseReason: "error", lastError: "项目还没有页面" });
        const imageConfig = resolveImageConfig();
        if (!imageConfig) return setPhase("paused", { pauseReason: "error", lastError: "请先配置图片模型" });
        const controller = new AbortController();
        abortRef.current = controller;
        runningRef.current = true;
        setRunning(true);
        try {
            const port = createCanvasComicImageTaskPort({ ...imageConfig, count: "1" }, current.id, "pipeline");
            const result = await runComicProduction({
                project: current,
                update,
                imageConfig: { model: imageConfig.model, size: imageConfig.size },
                port,
                signal: controller.signal,
            });
            if (controller.signal.aborted) return;
            if (result.status === "budget") setPhase("paused", { pauseReason: "budget" });
            else if (result.status === "stopped") setPhase("paused", { pauseReason: "user" });
            else if (result.status === "failed") setPhase("failed", { lastError: `${result.failures.length} 个页格或页面失败` });
            else {
                const outcome = comicPipelineOutcome(projectRef.current);
                setPhase(outcome === "page_review" ? "page_review" : outcome === "failed" ? "failed" : "producing");
            }
        } catch (error) {
            if (!controller.signal.aborted) setPhase("failed", { lastError: errorMessage(error, "制作失败") });
        } finally {
            if (abortRef.current === controller) {
                abortRef.current = null;
                runningRef.current = false;
                setRunning(false);
            }
        }
    }, [resolveImageConfig, setPhase, update]);

    useEffect(() => {
        if (project.pipeline?.phase === "producing") void runProduction();
    }, [project.pipeline?.phase, project.pipeline?.updatedAt, runProduction]);

    const generatePortraits = useCallback(async (characterIds?: string[]) => {
        if (runningRef.current) return;
        const current = projectRef.current;
        if (current.pipeline?.phase !== "plan_review" || current.pipeline.brief?.autoCharacterPortraits === false) return;
        const imageConfig = resolveImageConfig();
        if (!imageConfig) return;
        const controller = new AbortController();
        abortRef.current = controller;
        runningRef.current = true;
        setRunning(true);
        try {
            const port = createCanvasComicImageTaskPort({ ...imageConfig, count: "1" }, current.id, "portrait");
            await runComicCharacterPortraits({
                project: current,
                update,
                imageConfig: { model: imageConfig.model, size: imageConfig.size },
                port,
                signal: controller.signal,
                characterIds,
            });
        } finally {
            if (abortRef.current === controller) {
                abortRef.current = null;
                runningRef.current = false;
                setRunning(false);
            }
        }
    }, [resolveImageConfig, update]);

    const approvePlan = () => setPhase("producing", { pauseReason: undefined, lastError: undefined });

    const rewritePlan = (instruction: string) => {
        planInstructionRef.current = instruction.trim();
        setPhase("planning", { lastError: undefined, pauseReason: undefined, stage: undefined });
    };
    const retryPlanning = () => {
        planInstructionRef.current = "";
        setPhase("planning", { lastError: undefined, pauseReason: undefined, stage: undefined });
    };

    const pause = () => {
        abortRef.current?.abort();
        return setPhase("paused", { pauseReason: "user" });
    };
    const resume = () => setPhase("producing", { pauseReason: undefined, lastError: undefined });
    const retryFailed = () => {
        update((current) => ({
            ...current,
            chapters: current.chapters.map((chapter) => ({
                ...chapter,
                pages: chapter.pages.map((page) => ({
                    ...page,
                    // 轮询错误保留 taskId 的任务要留给 runner 先停远端，避免重试后重复提交。
                    panels: page.panels.map((panel) => panel.task?.status === "failed" ? { ...panel, task: panel.task.taskId ? panel.task : undefined, imageError: undefined } : panel),
                })),
            })),
        }));
        return setPhase("producing", { pauseReason: undefined, lastError: undefined });
    };

    const composeForReview = async (pageId: string) => {
        const current = projectRef.current;
        const entry = findComicPageEntry(current, pageId);
        if (!entry) throw new Error("页面不存在");
        if (!entry.page.panels.length) throw new Error("本页没有页格");
        const imageConfig = resolveImageConfig();
        if (!imageConfig) throw new Error("请先配置图片模型");
        const options = { model: imageConfig.model, size: imageConfig.size };
        // P1 的贴字只有 AI 气泡；重算一致才能让高级编辑里的对白改动进入成品页。
        const rebuildLetters = !entry.page.letters || entry.page.letters.every((letter) => letter.source === "ai");
        const page = rebuildLetters ? { ...entry.page, letters: buildComicPageLetters(entry.page, { format: current.format, direction: current.direction }) } : entry.page;
        // 重新合成视为用户确认过期/无上下文的页格，缺参考的页格保留为警告。
        const warnings = comicPageCompositionWarnings(current, page, options);
        const result = await composeComicPage(current, page, { ...options, confirmedPanelIds: [...warnings.stalePanelIds, ...warnings.unrecordedPanelIds] });
        if (result.missing > 0) throw new Error(`拼页缺少 ${result.missing} 张页格图`);
        update((latest) => updateComicPage(latest, entry.chapter.id, pageId, {
            ...(rebuildLetters ? { letters: page.letters } : {}),
            pageImage: result.image,
            compositionContext: result.compositionContext,
            reviewStatus: resetComicReviewStatus(entry.page.reviewStatus),
        }));
        return result.image;
    };

    const approvePage = async (pageId: string) => {
        let entry = findComicPageEntry(projectRef.current, pageId);
        if (!entry) throw new Error("页面不存在");
        if (!entry.page.pageImage) {
            await composeForReview(pageId);
            entry = findComicPageEntry(projectRef.current, pageId);
        }
        if (!entry || !comicPipelinePageApprovable(entry.page)) throw new Error("该页还有缺图、失败或未合成，暂不能通过");
        const chapterId = entry.chapter.id;
        update((current) => updateComicPage(current, chapterId, pageId, { reviewStatus: "approved" }));
        const pages = projectRef.current.chapters.flatMap((chapter) => chapter.pages);
        if (pages.length && pages.every((page) => page.reviewStatus === "approved" && comicPipelinePageApprovable(page))) setPhase("completed");
    };

    const returnPage = (pageId: string, note: string) => {
        const entry = findComicPageEntry(projectRef.current, pageId);
        if (!entry) return;
        update((current) => updateComicPage(current, entry.chapter.id, pageId, { reviewStatus: "changes", reviewNotes: note }));
        if (projectRef.current.pipeline?.phase === "completed") setPhase("page_review");
    };

    const batchApprove = async () => {
        const ids = projectRef.current.chapters.flatMap((chapter) => chapter.pages)
            .filter((page) => page.pageImage && comicPipelinePageApprovable(page) && page.reviewStatus !== "approved" && page.reviewStatus !== "changes")
            .map((page) => page.id);
        for (const id of ids) await approvePage(id);
    };

    const setBudgetLimit = (maxImages: number) => update((current) => {
        const budget = current.pipeline?.budget;
        return budget ? updateComicPipeline(current, { budget: { ...budget, maxImages: Math.max(1, Math.round(maxImages)) } }) : current;
    });

    const startFromExisting = () => {
        const current = projectRef.current;
        const imageConfig = resolveImageConfig();
        if (!imageConfig) return;
        const pages = current.chapters.flatMap((chapter) => chapter.pages).length;
        const brief = {
            idea: current.logline || current.title,
            genre: current.genre,
            style: current.styleGuide,
            format: current.format,
            direction: current.direction,
            targetPages: current.targetPages || pages || 12,
            autoCharacterPortraits: true,
        };
        update((latest) => updateComicPipeline(latest, createComicPipelineState(brief, { model: imageConfig.model, size: imageConfig.size })));
    };

    const patchProject = (patch: Partial<ComicProject>) => update((current) => ({ ...current, ...patch }));

    // 开发环境 StrictMode 会模拟卸载再挂载；延迟一拍再确认确实卸载，避免误停自动规划/续跑。
    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            const controller = abortRef.current;
            queueMicrotask(() => {
                if (!mountedRef.current) controller?.abort();
            });
        };
    }, []);

    return { running, approvePlan, generatePortraits, rewritePlan, retryPlanning, pause, resume, retryFailed, approvePage, returnPage, batchApprove, composeForReview, setBudgetLimit, startFromExisting, patchProject };
}
