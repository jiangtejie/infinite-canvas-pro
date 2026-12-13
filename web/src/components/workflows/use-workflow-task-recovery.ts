"use client";

import { useLayoutEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { App } from "antd";

import { accountScopedStore } from "@/lib/account-storage";
import { batchCanvasImageTaskStatus, type CanvasImageTask } from "@/services/api/image";
import { stopCanvasTask } from "@/services/api/canvas-tasks";
import { fetchImageGenerationLogs, saveImageGenerationLogs } from "@/services/api/generation-logs";
import type { AiConfig } from "@/stores/use-config-store";
import { errorMessage } from "@/lib/utils";
import { nowMs } from "@/lib/now";

import { isFailedCanvasImageTask, isFinishedCanvasImageTask, isWorkflowBackedLog, serializeHistoryLog, workflowResultsFromStoredLog, workflowTaskFromStoredLogs, workflowTaskImagesFromCanvasTask, workflowTaskParentId, workflowTaskParentIndex } from "./creative-workflow-model";
import type { ImageHistoryLog, SeriesPromptDraft, TrackedWorkflowTaskState, WorkflowExternalTaskFailure, WorkflowExternalTaskSuccess, WorkflowRunResult, WorkflowTask } from "./creative-workflow-types";

const imageLogStore = accountScopedStore("image_generation_logs");

async function readWorkflowGenerationLogs(): Promise<ImageHistoryLog[]> {
    try {
        const logs: ImageHistoryLog[] = [];
        await imageLogStore.iterate<ImageHistoryLog, void>((value) => {
            if (value?.id) logs.push(value);
        });
        return logs;
    } catch {
        return [];
    }
}

async function mergeRemoteWorkflowLogs(token: string, localLogs: ImageHistoryLog[]) {
    try {
        const remoteLogs = await fetchImageGenerationLogs<ImageHistoryLog>(token);
        const byId = new Map(localLogs.map((log) => [log.id, log]));
        remoteLogs.forEach((log) => {
            if (log?.id && !byId.has(log.id)) byId.set(log.id, log);
        });
        return Array.from(byId.values());
    } catch {
        return localLogs;
    }
}

type Options = {
    token: string;
    effectiveConfig: AiConfig;
    stoppingTaskIds: string[];
    setWorkflowTasks: Dispatch<SetStateAction<WorkflowTask[]>>;
    setRunResults: Dispatch<SetStateAction<WorkflowRunResult[]>>;
    setStoppingTaskIds: Dispatch<SetStateAction<string[]>>;
    resolveSeriesDraftId: (parentId: string) => string | undefined;
    onSeriesRecovered: (task: WorkflowTask) => void;
    onSeriesSettled: (taskId: string, draftId: string, patch: Partial<SeriesPromptDraft>) => void;
    onGenerationLogSaved?: () => void;
    onWorkflowTaskSuccess?: (task: WorkflowExternalTaskSuccess) => void;
    onWorkflowTaskFailure?: (task: WorkflowExternalTaskFailure) => void;
};

export function useWorkflowTaskRecovery({ token, effectiveConfig, stoppingTaskIds, setWorkflowTasks, setRunResults, setStoppingTaskIds, resolveSeriesDraftId, onSeriesRecovered, onSeriesSettled, onGenerationLogSaved, onWorkflowTaskSuccess, onWorkflowTaskFailure }: Options) {
    const { message } = App.useApp();
    const pendingLogsRef = useRef(new Map<string, ImageHistoryLog>());
    const recoveredPollErrorRef = useRef(false);
    const trackedTaskLogRef = useRef(new Map<string, string>());
    const trackedTasksRef = useRef(new Map<string, TrackedWorkflowTaskState>());
    const pollRecoveredWorkflowTasksRef = useRef<() => Promise<void>>(async () => undefined);

    const saveWorkflowTaskLog = async (log: ImageHistoryLog) => {
        await imageLogStore.setItem(log.id, serializeHistoryLog(log));
        if (token) await saveImageGenerationLogs(token, [serializeHistoryLog(log)]).catch(() => undefined);
    };

    const writingRef = useRef(new Set<string>());
    const applyRecoveredCanvasTask = async (log: ImageHistoryLog, task: NonNullable<ImageHistoryLog["task"]>) => {
        const finishedAt = nowMs();
        const durationMs = Math.max(0, finishedAt - log.createdAt);
        if (isFailedCanvasImageTask(task)) {
            const errorText = task.error?.message || "工作流运行失败";
            const nextLog: ImageHistoryLog = { ...log, status: "失败", durationMs, failCount: 1, errors: [errorText], task, lastPolledAt: finishedAt };
            await saveWorkflowTaskLog(nextLog);
            return { status: "failed" as const, log: nextLog };
        }
        const images = workflowTaskImagesFromCanvasTask(task, durationMs);
        if (!images.length) return;
        const nextLog: ImageHistoryLog = { ...log, status: "成功", images, thumbnails: images.map((image) => image.dataUrl), imageCount: images.length, successCount: images.length, failCount: 0, durationMs, errors: [], task, lastPolledAt: finishedAt };
        await saveWorkflowTaskLog(nextLog);
        return { status: "success" as const, log: nextLog };
    };

    const completeTrackedWorkflowTask = (parentTaskId: string, status: "success" | "failed", log: ImageHistoryLog) => {
        const state = trackedTasksRef.current.get(parentTaskId);
        if (!state) return;
        if (status === "success") state.images.push(...workflowResultsFromStoredLog(log));
        else state.errors.push(log.errors?.[0] || "工作流运行失败");
        state.remaining -= 1;
        setWorkflowTasks((value) => value.map((task) => task.id === parentTaskId ? { ...task, images: [...state.images], failedCount: state.errors.length } : task));
        if (state.remaining > 0) return;
        trackedTasksRef.current.delete(parentTaskId);
        trackedTaskLogRef.current.forEach((parentId, logId) => {
            if (parentId !== parentTaskId) return;
            trackedTaskLogRef.current.delete(logId);
            pendingLogsRef.current.delete(logId);
        });
        const endedAt = nowMs();
        const durationMs = Math.max(0, endedAt - state.startedAt);
        if (state.images.length) {
            if (state.seriesDraftId) onSeriesSettled(parentTaskId, state.seriesDraftId, { status: "success", resultIds: state.images.map((image) => image.id) });
            setWorkflowTasks((value) => value.map((task) => task.id === parentTaskId ? { ...task, status: "success", endedAt, durationMs, images: state.images, failedCount: state.errors.length, error: state.errors.length ? `${state.errors.length} 张失败：${state.errors.join("；")}` : undefined } : task));
            setRunResults((value) => [...state.images, ...value]);
            onWorkflowTaskSuccess?.({ taskId: parentTaskId, images: state.images, durationMs, endedAt });
            message.success(state.errors.length ? `工作流任务完成 ${state.images.length} 张，${state.errors.length} 张失败` : "工作流任务已完成，结果已写入生图历史");
        } else {
            const errorText = state.errors.length ? state.errors.join("；") : "工作流运行失败";
            if (state.seriesDraftId) onSeriesSettled(parentTaskId, state.seriesDraftId, { status: "failed", error: errorText });
            setWorkflowTasks((value) => value.map((task) => task.id === parentTaskId ? { ...task, status: "failed", endedAt, durationMs, error: errorText, failedCount: state.errors.length } : task));
            onWorkflowTaskFailure?.({ taskId: parentTaskId, error: errorText, durationMs, endedAt });
            message.error(errorText);
        }
        onGenerationLogSaved?.();
    };

    const pollRecoveredWorkflowTasks = async () => {
        const logs = Array.from(pendingLogsRef.current.values());
        if (!logs.length) return;
        let tasks: CanvasImageTask[];
        try {
            tasks = await batchCanvasImageTaskStatus(effectiveConfig, Array.from(new Set(logs.map((log) => log.task!.id))));
            recoveredPollErrorRef.current = false;
        } catch (error) {
            if (!recoveredPollErrorRef.current) {
                recoveredPollErrorRef.current = true;
                message.error(errorMessage(error, "读取工作流任务状态失败"));
            }
            return;
        }
        const taskById = new Map(tasks.map((task) => [task.id, task]));
        try {
            for (const log of logs) {
                const task = taskById.get(log.task!.id);
                const parentTaskId = trackedTaskLogRef.current.get(log.id);
                if (!parentTaskId || pendingLogsRef.current.get(log.id) !== log || !task) continue;
                if (!isFinishedCanvasImageTask(task) && !isFailedCanvasImageTask(task)) continue;
                if (writingRef.current.has(log.id)) continue;
                writingRef.current.add(log.id);
                try {
                    const applied = await applyRecoveredCanvasTask(log, { ...task, seriesDraftId: log.task?.seriesDraftId, seriesWorkflowId: log.task?.seriesWorkflowId });
                    if (!applied || pendingLogsRef.current.get(log.id) !== log) continue;
                    pendingLogsRef.current.delete(log.id);
                    completeTrackedWorkflowTask(parentTaskId, applied.status, applied.log);
                } finally {
                    writingRef.current.delete(log.id);
                }
            }
        } catch (error) {
            if (!recoveredPollErrorRef.current) {
                recoveredPollErrorRef.current = true;
                message.error(errorMessage(error, "回写工作流任务结果失败"));
            }
            return;
        }
    };

    useLayoutEffect(() => {
        pollRecoveredWorkflowTasksRef.current = pollRecoveredWorkflowTasks;
    });

    const trackWorkflowTaskLogs = (parentTaskId: string, logs: ImageHistoryLog[], startedAt: number, seriesDraftId?: string, initial?: { images: WorkflowRunResult[]; errors: string[] }) => {
        if (!logs.length) return;
        trackedTasksRef.current.set(parentTaskId, { remaining: logs.length, images: initial?.images ? [...initial.images] : [], errors: initial?.errors ? [...initial.errors] : [], startedAt, seriesDraftId, taskIds: logs.flatMap((log) => log.task?.id ? [log.task.id] : []) });
        logs.forEach((log) => {
            trackedTaskLogRef.current.set(log.id, parentTaskId);
            pendingLogsRef.current.set(log.id, log);
        });
        void pollRecoveredWorkflowTasks();
    };

    const untrackWorkflowTask = (parentTaskId: string) => {
        trackedTasksRef.current.delete(parentTaskId);
        trackedTaskLogRef.current.forEach((parentId, logId) => {
            if (parentId !== parentTaskId) return;
            trackedTaskLogRef.current.delete(logId);
            pendingLogsRef.current.delete(logId);
        });
    };

    const stopWorkflowTask = async (task: WorkflowTask) => {
        if (stoppingTaskIds.includes(task.id)) return;
        setStoppingTaskIds((value) => [...value, task.id]);
        try {
            const submitted = trackedTasksRef.current.get(task.id);
            const pendingLogs = Array.from(pendingLogsRef.current.values()).filter((log) => trackedTaskLogRef.current.get(log.id) === task.id);
            const serverIds = pendingLogs.map((log) => log.task!.id);
            if (!serverIds.length) {
                message.warning("没有找到可停止的后端任务，正在同步最新状态");
                await pollRecoveredWorkflowTasksRef.current();
                return;
            }
            const results = await Promise.all(serverIds.map((id) => stopCanvasTask("image", id, false, "workflow")));
            if (!results.every((item) => item.stopped)) {
                message.warning("停止失败：任务可能已经结束，正在同步最新状态");
                await pollRecoveredWorkflowTasksRef.current();
                return;
            }
            const endedAt = nowMs();
            const durationMs = Math.max(0, endedAt - task.startedAt);
            if (!submitted || trackedTasksRef.current.get(task.id) !== submitted) return;
            const seriesDraftId = submitted.seriesDraftId || task.seriesDraftId;
            const stopped = pendingLogs.filter((log) => pendingLogsRef.current.delete(log.id));
            const writes = await Promise.allSettled(stopped.map((log) => saveWorkflowTaskLog({ ...log, status: "失败", durationMs, failCount: 1, errors: ["任务已停止"], task: { ...log.task!, status: "cancelled" }, lastPolledAt: endedAt })));
            if (trackedTasksRef.current.get(task.id) !== submitted) return;
            untrackWorkflowTask(task.id);
            if (writes.some((result) => result.status === "rejected")) message.warning("任务已停止，但历史记录保存失败");
            if (seriesDraftId) onSeriesSettled(task.id, seriesDraftId, { status: "failed", error: "任务已停止" });
            setWorkflowTasks((value) => value.map((item) => item.id === task.id ? { ...item, status: "failed", endedAt, durationMs, error: "任务已停止" } : item));
            onGenerationLogSaved?.();
            message.success("工作流任务已停止");
        } catch (error) {
            message.error(errorMessage(error, "停止工作流任务失败"));
            await pollRecoveredWorkflowTasksRef.current().catch(() => undefined);
        } finally {
            setStoppingTaskIds((value) => value.filter((id) => id !== task.id));
        }
    };

    /** 从图片日志恢复未完成任务，返回本次恢复出的任务卡 id，供启动时区分存活任务与不可恢复的运行中项。 */
    const recoverWorkflowTasks = async (): Promise<string[]> => {
        if (!token) return [];
        const localLogs = await readWorkflowGenerationLogs();
        const hasLocalPending = localLogs.some((log) => isWorkflowBackedLog(log) && log.status === "生成中" && log.task?.id);
        const logs = hasLocalPending ? localLogs : await mergeRemoteWorkflowLogs(token, localLogs);
        const pending = logs.filter((log) => isWorkflowBackedLog(log) && log.status === "生成中" && log.task?.id);
        if (!pending.length) return [];
        const parentOf = (log: ImageHistoryLog) => workflowTaskParentId(log.task) || log.id;
        const allByParent = new Map<string, ImageHistoryLog[]>();
        logs.forEach((log) => {
            if (!isWorkflowBackedLog(log) || !log.task?.id) return;
            const parentTaskId = parentOf(log);
            const group = allByParent.get(parentTaskId);
            if (group) group.push(log);
            else allByParent.set(parentTaskId, [log]);
        });
        const pendingGroups = new Map<string, ImageHistoryLog[]>();
        pending.forEach((log) => {
            const parentTaskId = parentOf(log);
            const group = pendingGroups.get(parentTaskId);
            if (group) group.push(log);
            else pendingGroups.set(parentTaskId, [log]);
        });
        const sortGroup = (group: ImageHistoryLog[]) => group.sort((a, b) => workflowTaskParentIndex(a.task) - workflowTaskParentIndex(b.task));
        allByParent.forEach(sortGroup);
        pendingGroups.forEach(sortGroup);
        const restored: WorkflowTask[] = [];
        pendingGroups.forEach((group, parentTaskId) => {
            if (trackedTasksRef.current.has(parentTaskId)) return;
            const all = allByParent.get(parentTaskId) || group;
            const task = workflowTaskFromStoredLogs(parentTaskId, all);
            task.seriesDraftId = all.find((log) => log.task?.seriesDraftId)?.task?.seriesDraftId || resolveSeriesDraftId(parentTaskId);
            task.seriesWorkflowId = all.find((log) => log.task?.seriesWorkflowId)?.task?.seriesWorkflowId;
            if (task.seriesDraftId) onSeriesRecovered(task);
            restored.push(task);
            const errors = all.filter((log) => log.status === "失败").map((log) => log.errors?.[0] || "工作流运行失败");
            trackWorkflowTaskLogs(parentTaskId, group, task.startedAt, task.seriesDraftId, { images: task.images, errors });
        });
        if (restored.length) setWorkflowTasks((value) => {
            const existing = new Set(value.map((task) => task.id));
            return [...restored.filter((task) => !existing.has(task.id)), ...value];
        });
        return restored.map((task) => task.id);
    };

    return { pollRecoveredWorkflowTasks, recoverWorkflowTasks, trackWorkflowTaskLogs, untrackWorkflowTask, completeTrackedWorkflowTask, saveWorkflowTaskLog, stopWorkflowTask };
}
