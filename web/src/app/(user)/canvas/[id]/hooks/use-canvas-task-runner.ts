"use client";

import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";

import type { CanvasAudioTask } from "@/services/api/audio";
import type { CanvasImageTask } from "@/services/api/image";
import { isVideoTaskCancelledError, type VideoResponse } from "@/services/api/video";

import { currentAccountId } from "@/lib/account-storage";
import { CanvasNodeType, type CanvasNodeData } from "../../types";
import { isCanvasImageNodeType } from "../../utils/canvas-panorama";
import { recordCanvasTask } from "../../utils/generation-history";
import { useCanvasStore } from "../../stores/use-canvas-store";
import { canvasTaskFailed, canvasTaskMediaURL, canvasVideoTaskCompleted } from "../lib/canvas-task-helpers";
import type { CanvasNodeTaskRun } from "./use-canvas-tasks";
import { errorMessage } from "@/lib/utils";

type UseCanvasTaskRunnerOptions = {
    projectId: string;
    nodesRef: MutableRefObject<CanvasNodeData[]>;
    nodeTaskRunsRef: MutableRefObject<Map<string, CanvasNodeTaskRun>>;
    setNodes: Dispatch<SetStateAction<CanvasNodeData[]>>;
};

/**
 * 任务提交与运行记录：负责创建 AbortController、登记 run、回写后端类型和失败占位任务。
 * 轮询与停止仍由画布页面编排。
 */
export function useCanvasTaskRunner({ projectId, nodesRef, nodeTaskRunsRef, setNodes }: UseCanvasTaskRunnerOptions) {
    const owner = currentAccountId();
    const rememberNodeTask = useCallback(<T extends CanvasImageTask | CanvasAudioTask | VideoResponse,>(nodeId: string, id: string | undefined, task: T) => {
        const run = nodeTaskRunsRef.current.get(`${nodeId}:${id}`);
        if (run?.controller.signal.aborted || (run?.task && canvasVideoTaskCompleted(run.task) && !canvasVideoTaskCompleted(task) && !canvasTaskFailed(task.status))) return task;
        // 提交直返与刷新后轮询共用此入口；不监听节点变化，避免导入、撤销或批次镜像重复入库。
        if (canvasTaskMediaURL(task) && (run?.owner ?? owner) === currentAccountId()) {
            const node = nodesRef.current.find(item => item.id === nodeId);
            const meta = node?.metadata;
            const kind = id?.includes("_image_") || (node && isCanvasImageNodeType(node.type)) ? "image" : id?.includes("_video_") || node?.type === CanvasNodeType.Video ? "video" : meta?.filmShotTaskKind;
            void recordCanvasTask(run?.owner ?? owner, {
                projectId, projectTitle: useCanvasStore.getState().projects.find(item => item.id === projectId)?.title || "未命名画布",
                kind, prompt: meta?.filmShot?.pendingTask?.generationContext?.prompt || meta?.prompt || "",
                model: meta?.model || "", size: meta?.size, duration: Number(meta?.seconds) || undefined,
                ...run?.historyParams,
            }, task).catch(() => undefined);
        }
        if (!run) return task;
        const next = run.mediaSize && run.mediaSize.content === canvasTaskMediaURL(task) ? { ...task, mediaSize: run.mediaSize } : task;
        run.task = next;
        return next;
    }, [nodeTaskRunsRef, nodesRef, owner, projectId]);

    const submitNodeTask = useCallback(<T extends CanvasImageTask | CanvasAudioTask | VideoResponse,>(nodeId: string, id: string, request: (signal: AbortSignal, onServerTask: (backend?: "account" | "workflow") => void) => Promise<T>, generation?: symbol, historyParams?: CanvasNodeTaskRun["historyParams"]) => {
        const controller = new AbortController();
        const run: CanvasNodeTaskRun = { id, controller, generation, owner, historyParams };
        nodeTaskRunsRef.current.set(nodeId, run);
        nodeTaskRunsRef.current.set(`${nodeId}:${id}`, run);
        const submission = request(controller.signal, (backend = "account") => {
            run.backend = backend;
            setNodes((prev) => prev.map((node) => node.id === nodeId && node.metadata?.clientTaskId === id ? { ...node, metadata: { ...node.metadata, taskBackend: backend } } : node));
        }).then((task) => rememberNodeTask(nodeId, id, task), (error) => {
            if (isVideoTaskCancelledError(error)) {
                run.controller.abort();
                throw error;
            }
            if (!nodeTaskRunsRef.current.get(`${nodeId}:${id}`)?.task) rememberNodeTask(nodeId, id, { id, source: run.backend === "workflow" ? "workflow" : undefined, status: "failed", error: { message: errorMessage(error, "生成失败") } });
            throw error;
        });
        run.submission = submission;
        void submission.finally(() => { delete run.submission; }).catch(() => undefined);
        return submission;
    }, [nodeTaskRunsRef, rememberNodeTask, setNodes]);

    const isNodeTaskActive = useCallback((nodeId: string, id?: string) => {
        const run = nodeTaskRunsRef.current.get(nodeId);
        return !run || (run.id === id && !run.controller.signal.aborted);
    }, [nodeTaskRunsRef]);

    return { rememberNodeTask, submitNodeTask, isNodeTaskActive };
}
