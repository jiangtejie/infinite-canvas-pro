import type { CanvasImageTask } from "@/services/api/image/types";
import { createCanvasImageTask, pollCanvasImageTaskStatus } from "@/services/api/image/tasks";
import type { SeedableImageConfig } from "@/services/api/image";
import type { ReferenceImage } from "@/types/image";
import { stopCanvasTask } from "@/services/api/canvas-tasks";
import type { ComicGeneratedPanelImage, ComicImageRef, ComicPanelTask, ComicProject } from "../types";
import { createComicGeneratedPanelImage, createComicGenerationContext, createComicPanelGenerationSnapshot, loadComicPanelReferences, type ComicPanelAnchor } from "../utils/comic-image-generation";
import { resetComicReviewStatus, updateComicPage, updateComicPanel } from "../utils/comic-project";

export type ComicImageTaskPort = {
    create(input: { prompt: string; references: ReferenceImage[]; clientTaskId: string; signal?: AbortSignal }): Promise<CanvasImageTask>;
    poll(taskId: string, signal?: AbortSignal): Promise<CanvasImageTask>;
    stop(taskId: string): Promise<void>;
};

const COMPLETED = ["completed", "complete", "done", "succeeded", "success"];
const FAILED = ["failed", "error", "cancelled", "canceled", "refunded"];
const DEFAULT_POLL_TIMEOUT_MS = 10 * 60_000;

export function createCanvasComicImageTaskPort(config: SeedableImageConfig, projectId: string, pageId: string): ComicImageTaskPort {
    return {
        create: (input) => createCanvasImageTask({ ...config, count: "1" } as SeedableImageConfig, input.prompt, input.references, {
            source: "canvas",
            sourceId: projectId,
            nodeId: pageId,
            clientTaskId: input.clientTaskId,
            signal: input.signal,
        }),
        poll: (taskId, signal) => pollCanvasImageTaskStatus(taskId, signal),
        stop: async (taskId) => { await stopCanvasTask("image", taskId, false, "canvas").catch(() => undefined); },
    };
}

export function comicImageRefFromTask(task: CanvasImageTask): ComicImageRef | null {
    const stored = task.imageStorage?.find(Boolean);
    const url = stored?.url || task.image_url || task.url || task.image_urls?.[0] || "";
    return url ? {
        url,
        storageKey: stored?.storageKey || task.storageKey,
        width: stored?.width || task.width,
        height: stored?.height || task.height,
    } : null;
}

function taskStatus(task: CanvasImageTask): ComicPanelTask["status"] {
    if (COMPLETED.includes(task.status.toLowerCase())) return "completed";
    if (FAILED.includes(task.status.toLowerCase())) return "failed";
    return "running";
}

type UpdateProject = (mutator: (current: ComicProject) => ComicProject) => ComicProject;

type GenerateInput = {
    projectId: string;
    project: ComicProject;
    chapterId: string;
    pageId: string;
    panelId: string;
    config: { model?: string; size?: string };
    port: ComicImageTaskPort;
    signal: AbortSignal;
    update: UpdateProject;
    anchor?: ComicPanelAnchor;
    pollIntervalMs?: number;
    pollTimeoutMs?: number;
    maxAttempts?: number;
    reserveImage?: () => boolean;
};

async function wait(ms: number) {
    if (ms <= 0) return;
    await new Promise((resolve) => setTimeout(resolve, ms));
}

async function pollWithRecovery(port: ComicImageTaskPort, taskId: string, signal: AbortSignal, pollIntervalMs: number, maxErrors = 3): Promise<CanvasImageTask> {
    let lastError: unknown;
    for (let errors = 1; errors <= maxErrors; errors += 1) {
        try {
            return await port.poll(taskId, signal);
        } catch (error) {
            if (signal.aborted) throw error;
            lastError = error;
            if (errors < maxErrors) await wait(pollIntervalMs);
        }
    }
    throw lastError;
}

export async function runComicPanelGeneration(input: GenerateInput): Promise<{ status: "completed"; image: ComicGeneratedPanelImage } | { status: "failed"; error: string } | { status: "stopped" } | { status: "budget" }> {
    let project = input.project;
    const maxAttempts = input.maxAttempts ?? 3;
    const pollIntervalMs = input.pollIntervalMs ?? 1500;
    const pollTimeoutMs = input.pollTimeoutMs ?? DEFAULT_POLL_TIMEOUT_MS;
    // 轮询错误会保留 taskId；重试时先尽力停掉残留远端任务，避免新建任务后重复计费。
    const retainedTask = project.chapters.find((item) => item.id === input.chapterId)?.pages.find((item) => item.id === input.pageId)?.panels.find((item) => item.id === input.panelId)?.task;
    if (retainedTask?.taskId && (retainedTask.status === "failed" || retainedTask.status === "stopped")) {
        await input.port.stop(retainedTask.taskId).catch(() => undefined);
    }
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        const chapter = project.chapters.find((item) => item.id === input.chapterId);
        const page = chapter?.pages.find((item) => item.id === input.pageId);
        const panel = page?.panels.find((item) => item.id === input.panelId);
        if (!page || !panel) return { status: "failed", error: "页面或页格已删除" };
        const stored = panel.task;
        const resumeTaskId = stored && (stored.status === "running" || stored.status === "queued") ? stored.taskId : undefined;
        if (input.signal.aborted) {
            if (resumeTaskId) {
                await input.port.stop(resumeTaskId).catch(() => undefined);
                project = input.update((current) => updateComicPanel(current, input.chapterId, input.pageId, input.panelId, {
                    task: { ...stored!, status: "stopped" },
                }));
            }
            return { status: "stopped" };
        }
        const clientTaskId = resumeTaskId ? stored!.clientTaskId : `comic:${input.projectId}:${input.pageId}:${input.panelId}:${attempt}`;
        const attempts = resumeTaskId ? stored!.attempts : attempt;
        const startedAt = stored?.startedAt || new Date().toISOString();
        const snapshot = createComicPanelGenerationSnapshot(project, page, panel, { anchor: input.anchor, model: input.config.model, size: input.config.size });
        const loaded = await loadComicPanelReferences(snapshot.context.referenceDescriptors);
        // 每次真正提交新任务前才计数；adopt 已有任务不占新预算。
        if (!resumeTaskId && input.reserveImage && !input.reserveImage()) return { status: "budget" };
        project = input.update((current) => updateComicPanel(current, input.chapterId, input.pageId, input.panelId, {
            task: { clientTaskId, taskId: resumeTaskId, status: "queued", attempts, startedAt },
        }));
        let activeTaskId = resumeTaskId;
        let pollError = false;
        const pollDeadline = Date.now() + pollTimeoutMs;
        try {
            let task = resumeTaskId
                ? await pollWithRecovery(input.port, resumeTaskId, input.signal, pollIntervalMs).catch((error) => { pollError = true; throw error; })
                : await input.port.create({ prompt: snapshot.context.prompt, references: loaded.references, clientTaskId, signal: input.signal });
            activeTaskId = task.id;
            project = input.update((current) => updateComicPanel(current, input.chapterId, input.pageId, input.panelId, {
                task: { clientTaskId, taskId: task.id, status: taskStatus(task), attempts, startedAt },
            }));
            while (taskStatus(task) === "running") {
                await wait(pollIntervalMs);
                if (input.signal.aborted) {
                    await input.port.stop(task.id).catch(() => undefined);
                    project = input.update((current) => updateComicPanel(current, input.chapterId, input.pageId, input.panelId, {
                        task: { clientTaskId, taskId: task.id, status: "stopped", attempts, startedAt },
                    }));
                    return { status: "stopped" };
                }
                if (Date.now() >= pollDeadline) {
                    await input.port.stop(task.id).catch(() => undefined);
                    project = input.update((current) => updateComicPanel(current, input.chapterId, input.pageId, input.panelId, {
                        task: { clientTaskId, taskId: task.id, status: "failed", attempts, error: "图片任务超时", startedAt },
                    }));
                    return { status: "failed", error: "图片任务超时" };
                }
                task = await pollWithRecovery(input.port, task.id, input.signal, pollIntervalMs).catch((error) => { pollError = true; throw error; });
                activeTaskId = task.id;
            }
            if (taskStatus(task) === "completed") {
                const ref = comicImageRefFromTask(task);
                if (!ref) throw new Error("任务完成但没有图片");
                const context = createComicGenerationContext(snapshot.context, loaded, { model: input.config.model, size: input.config.size });
                const image = createComicGeneratedPanelImage(ref, context);
                project = input.update((current) => {
                    const currentPage = current.chapters.find((item) => item.id === input.chapterId)?.pages.find((item) => item.id === input.pageId);
                    const withImage = updateComicPanel(current, input.chapterId, input.pageId, input.panelId, { image, imageError: undefined, task: undefined });
                    return currentPage ? updateComicPage(withImage, input.chapterId, input.pageId, {
                        pageImage: undefined,
                        compositionContext: undefined,
                        reviewStatus: resetComicReviewStatus(currentPage.reviewStatus),
                    }) : withImage;
                });
                return { status: "completed", image };
            }
            const error = task.error?.message || task.error_detail || "图片任务失败";
            project = input.update((current) => updateComicPanel(current, input.chapterId, input.pageId, input.panelId, {
                task: { clientTaskId, taskId: task.id, status: "failed", attempts, error, startedAt },
            }));
            if (attempt === maxAttempts) return { status: "failed", error };
        } catch (error) {
            if (input.signal.aborted) {
                if (activeTaskId) await input.port.stop(activeTaskId).catch(() => undefined);
                project = input.update((current) => updateComicPanel(current, input.chapterId, input.pageId, input.panelId, {
                    task: { clientTaskId, taskId: activeTaskId, status: "stopped", attempts, startedAt },
                }));
                return { status: "stopped" };
            }
            const message = error instanceof Error ? error.message : "图片任务失败";
            project = input.update((current) => updateComicPanel(current, input.chapterId, input.pageId, input.panelId, {
                task: { clientTaskId, taskId: pollError ? activeTaskId : undefined, status: "failed", attempts, error: message, startedAt },
            }));
            if (pollError || attempt === maxAttempts) return { status: "failed", error: message };
        }
    }
    return { status: "failed", error: "图片任务失败" };
}

export async function runComicPromptImage(input: { prompt: string; port: ComicImageTaskPort; clientTaskId: string; signal: AbortSignal; pollIntervalMs?: number; pollTimeoutMs?: number }): Promise<ComicImageRef> {
    const pollTimeoutMs = input.pollTimeoutMs ?? DEFAULT_POLL_TIMEOUT_MS;
    let task = await input.port.create({ prompt: input.prompt, references: [], clientTaskId: input.clientTaskId, signal: input.signal });
    const pollDeadline = Date.now() + pollTimeoutMs;
    try {
        while (taskStatus(task) === "running") {
            await wait(input.pollIntervalMs ?? 1500);
            if (input.signal.aborted) throw new Error("已停止");
            if (Date.now() >= pollDeadline) {
                await input.port.stop(task.id).catch(() => undefined);
                throw new Error("图片任务超时");
            }
            task = await input.port.poll(task.id, input.signal);
        }
        const ref = comicImageRefFromTask(task);
        if (taskStatus(task) !== "completed" || !ref) throw new Error(task.error?.message || task.error_detail || "图片任务失败");
        return ref;
    } catch (error) {
        if (input.signal.aborted) await input.port.stop(task.id).catch(() => undefined);
        throw error;
    }
}
