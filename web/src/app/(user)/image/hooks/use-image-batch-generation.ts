"use client";

import { useCallback, useRef, type Dispatch, type SetStateAction } from "react";
import { nanoid } from "nanoid";

import { createCanvasImageTask, type CanvasImageTask } from "@/services/api/image";
import { submitWorkflowTask } from "@/services/api/workflow-generation";
import { imageToDataUrl } from "@/services/image-storage";
import type { AiConfig } from "@/stores/use-config-store";
import { useUserStore } from "@/stores/use-user-store";

import type { GeneratedImage, GenerationLog, GenerationResult, RequestSnapshot } from "../history";
import { buildLog, createPendingResult, errorDetail, errorMessage, imageLogTaskId, mergePendingLogResults, updateResult, updateResultByLogId } from "../history";

type BatchNotify = {
    success: (content: string) => void;
    warning: (content: string) => void;
    error: (content: string) => void;
};

type UseImageBatchGenerationOptions = {
    saveLog: (log: GenerationLog, active?: () => boolean) => Promise<void>;
    setResults: Dispatch<SetStateAction<GenerationResult[]>>;
    setPreviewLog: Dispatch<SetStateAction<GenerationLog | null>>;
    setNow: Dispatch<SetStateAction<number>>;
    activeResultCategoryId: string | null;
    runGenerationTask: (resultId: string, snapshot: RequestSnapshot, signal?: AbortSignal) => Promise<GeneratedImage>;
    usesBackendImageTasks: (config: AiConfig) => boolean;
    notify: BatchNotify;
};

/**
 * 图片批量生成：持久化任务创建、后端任务轮询入口、本地并发生成。
 */
export function useImageBatchGeneration({ saveLog, setResults, setPreviewLog, setNow, activeResultCategoryId, runGenerationTask, usesBackendImageTasks, notify }: UseImageBatchGenerationOptions) {
    // 本地直连任务的 AbortController：按结果 id 隔离，停止单个不影响其它并发任务。
    const localControllersRef = useRef(new Map<string, AbortController>());
    const createPersistentImageTask = useCallback(async (pendingLog: GenerationLog, snapshot: RequestSnapshot, index: number, taskCount: number, workflowToken: string, active: () => boolean) => {
        if (!active()) throw new Error("登录状态已变化");
        const controller = new AbortController();
        const unsubscribe = useUserStore.subscribe(() => { if (!active()) controller.abort(); });
        try {
            let task: CanvasImageTask;
            if (snapshot.workflowRef) {
                if (!workflowToken) throw new Error("工作流生成需要先登录");
                const referenceImages = await Promise.all(snapshot.references.map(imageToDataUrl));
                if (!active()) throw new Error("登录状态已变化");
                const created = await submitWorkflowTask(workflowToken, {
                    ref: snapshot.workflowRef,
                    expectedCapability: "image",
                    prompt: snapshot.text,
                    systemPrompt: snapshot.requestConfig.systemPrompt,
                    referenceImages,
                    size: snapshot.requestConfig.size,
                    quality: snapshot.requestConfig.quality,
                    count: 1,
                    source: "image-workbench",
                    sourceId: pendingLog.id,
                    clientTaskId: imageLogTaskId(pendingLog),
                }, controller.signal);
                if (!active()) throw new Error("登录状态已变化");
                task = { id: created.id, status: created.status, progress: created.progress, source: "workflow", source_id: pendingLog.id };
            } else {
                task = await createCanvasImageTask(
                    { ...snapshot.requestConfig, seedIndex: index, seedCount: taskCount, count: "1" },
                    snapshot.text,
                    snapshot.references,
                    { source: "image-workbench", sourceId: pendingLog.id, clientTaskId: imageLogTaskId(pendingLog), signal: controller.signal },
                );
            }
            const nextLog = { ...pendingLog, task, lastPolledAt: Date.now() };
            await saveLog(nextLog, active);
            if (!active()) throw new Error("登录状态已变化");
            setResults((value) => updateResultByLogId(value, pendingLog.id, { taskLogId: nextLog.id, task, progress: task.progress, lastPolledAt: nextLog.lastPolledAt }));
            return nextLog;
        } catch (error) {
            if (!active()) throw error;
            const nextLog = { ...pendingLog, status: "失败" as const, durationMs: Date.now() - pendingLog.createdAt, failCount: 1, errors: [errorMessage(error)], errorDetails: [errorDetail(error)], lastPolledAt: Date.now() };
            await saveLog(nextLog, active);
            if (!active()) throw error;
            setResults((value) => updateResultByLogId(value, pendingLog.id, { status: "failed", error: nextLog.errors[0], errorDetail: nextLog.errorDetails?.[0], durationMs: nextLog.durationMs, lastPolledAt: nextLog.lastPolledAt }));
            throw error;
        } finally {
            unsubscribe();
        }
    }, [saveLog, setResults]);

    const submitPersistentGenerationBatch = useCallback(async (snapshot: RequestSnapshot) => {
        const { token: workflowToken, user } = useUserStore.getState();
        const active = () => useUserStore.getState().token === workflowToken && useUserStore.getState().user?.id === user?.id;
        setPreviewLog(null);
        const taskCount = Math.max(1, Number(snapshot.displayConfig.count) || 1);
        const pendingLogs = Array.from({ length: taskCount }, () => {
            const id = nanoid();
            const clientTaskId = `client_image_task_${id}`;
            const task: CanvasImageTask = { id: clientTaskId, status: "queued", progress: 0, createdAt: Date.now().toString(), created_at: Date.now().toString() };
            return buildLog({
                id,
                prompt: snapshot.text,
                model: snapshot.displayConfig.imageModel || snapshot.displayConfig.model,
                config: { ...snapshot.displayConfig, count: "1" },
                references: snapshot.references,
                revision: snapshot.revision,
                durationMs: 0,
                successCount: 0,
                failCount: 0,
                status: "生成中",
                images: [],
                errors: [],
                errorDetails: [],
                categoryIds: activeResultCategoryId ? [activeResultCategoryId] : [],
                providerWorkflowRef: snapshot.workflowRef,
                task,
                lastPolledAt: Date.now(),
            });
        });
        setResults((value) => mergePendingLogResults(value, pendingLogs));
        setNow(Date.now());
        const settled = await Promise.allSettled(pendingLogs.map((log, index) => createPersistentImageTask(log, snapshot, index, taskCount, workflowToken, active)));
        if (!active()) return;
        const createdCount = settled.filter((item) => item.status === "fulfilled").length;
        if (createdCount) notify.success(`已创建 ${createdCount} 个图片任务`);
        if (createdCount < pendingLogs.length) notify.warning(`${pendingLogs.length - createdCount} 个图片任务创建失败`);
    }, [activeResultCategoryId, createPersistentImageTask, notify, setNow, setPreviewLog, setResults]);

    const submitGenerationBatch = useCallback(async (snapshot: RequestSnapshot) => {
        if (snapshot.workflowRef || usesBackendImageTasks(snapshot.requestConfig)) {
            await submitPersistentGenerationBatch(snapshot);
            return;
        }
        setPreviewLog(null);
        const taskCount = Math.max(1, Number(snapshot.displayConfig.count) || 1);
        const taskIds = Array.from({ length: taskCount }, () => nanoid());
        const { token, user } = useUserStore.getState();
        const active = () => useUserStore.getState().token === token && useUserStore.getState().user?.id === user?.id;
        const pendingTasks = taskIds.map((id) => createPendingResult(id, snapshot));
        const controllers = new Map<string, AbortController>();
        pendingTasks.forEach((result) => {
            const controller = new AbortController();
            controllers.set(result.id, controller);
            localControllersRef.current.set(result.id, controller);
        });
        setResults((value) => [...pendingTasks, ...value]);
        setNow(Date.now());

        const unsubscribe = useUserStore.subscribe(() => {
            if (!active()) controllers.forEach((controller) => controller.abort());
        });
        await Promise.allSettled(taskIds.map(async (id, index) => {
            const controller = controllers.get(id)!;
            const taskStartedAt = performance.now();
            try {
                const image = await runGenerationTask(id, {
                    ...snapshot,
                    requestConfig: { ...snapshot.requestConfig, seedIndex: index, seedCount: taskCount },
                }, controller.signal);
                if (!active()) return;
                const durableImage = { ...image, storageKey: image.storageKey || "" };
                setResults((value) => updateResult(value, id, { image: durableImage }));
                await saveLog(buildLog({
                    prompt: snapshot.text,
                    model: snapshot.displayConfig.imageModel || snapshot.displayConfig.model,
                    config: { ...snapshot.displayConfig, count: "1" },
                    references: snapshot.references,
                    revision: snapshot.revision,
                    durationMs: performance.now() - taskStartedAt,
                    successCount: 1,
                    failCount: 0,
                    status: "成功",
                    images: [durableImage],
                    errors: [],
                    errorDetails: [],
                    categoryIds: activeResultCategoryId ? [activeResultCategoryId] : [],
                }));
                if (active()) notify.success("图片已生成");
            } catch (error) {
                if (!active()) return;
                if (controller.signal.aborted) {
                    const durationMs = performance.now() - taskStartedAt;
                    await saveLog(buildLog({
                        id,
                        prompt: snapshot.text,
                        model: snapshot.displayConfig.imageModel || snapshot.displayConfig.model,
                        config: { ...snapshot.displayConfig, count: "1" },
                        references: snapshot.references,
                        revision: snapshot.revision,
                        durationMs,
                        successCount: 0,
                        failCount: 0,
                        status: "已停止",
                        images: [],
                        errors: [],
                        errorDetails: [],
                        categoryIds: activeResultCategoryId ? [activeResultCategoryId] : [],
                        createdAt: pendingTasks[index].createdAt,
                    })).catch(() => undefined);
                    setResults((value) => value.map((item) => (item.id === id ? { ...item, status: "stopped", durationMs } : item)));
                    return;
                }
                const nextError = errorMessage(error);
                await saveLog(buildLog({
                    prompt: snapshot.text,
                    model: snapshot.displayConfig.imageModel || snapshot.displayConfig.model,
                    config: { ...snapshot.displayConfig, count: "1" },
                    references: snapshot.references,
                    revision: snapshot.revision,
                    durationMs: performance.now() - taskStartedAt,
                    successCount: 0,
                    failCount: 1,
                    status: "失败",
                    images: [],
                    errors: [nextError],
                    errorDetails: [errorDetail(error)],
                    categoryIds: activeResultCategoryId ? [activeResultCategoryId] : [],
                }));
                notify.error(nextError || "生成失败");
            } finally {
                localControllersRef.current.delete(id);
                // 已停止的结果保留在结果区（可重新生成）；成功/失败仍按原逻辑移除。
                setResults((value) => value.filter((item) => item.id !== id || item.status === "stopped"));
            }
        }));
        unsubscribe();
    }, [activeResultCategoryId, notify, runGenerationTask, saveLog, setNow, setPreviewLog, setResults, submitPersistentGenerationBatch, usesBackendImageTasks]);

    const stopLocalGeneration = useCallback((resultId: string) => {
        const controller = localControllersRef.current.get(resultId);
        if (!controller || controller.signal.aborted) return;
        setResults((value) => value.map((item) => (item.id === resultId ? { ...item, status: "stopping" } : item)));
        controller.abort(new DOMException("用户停止生成", "AbortError"));
    }, [setResults]);

    /** 本地直连任务是否仍在运行（用于决定 pending 卡是否显示停止按钮）。 */
    const isLocalGenerationActive = useCallback((resultId: string) => localControllersRef.current.has(resultId), []);

    return { submitGenerationBatch, stopLocalGeneration, isLocalGenerationActive };
}
