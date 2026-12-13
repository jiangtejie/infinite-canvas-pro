import type { ReferenceImage } from "@/types/image";

import { normalizeSeriesDraft, normalizeWorkflow } from "./creative-workflow-model";
import { isSeriesRunFinalized } from "./series-delivery";
import type { CreativeWorkflow, SeriesItemSettle, SeriesPromptDraft, SeriesRun, SeriesRunSnapshot, WorkflowTask } from "./creative-workflow-types";

/** 系列运行实例按「账号 + 模板」保存；旧 series-drafts 键不再读取，也不做迁移。 */
const SERIES_RUN_STORE_PREFIX = "infinite-canvas:series-runs:";

export function seriesRunStorageKey(workflowId: string, ownerId: string) {
    return `${SERIES_RUN_STORE_PREFIX}${ownerId}:${workflowId}`;
}

export function seriesRunOwnerPrefix(ownerId: string) {
    return `${SERIES_RUN_STORE_PREFIX}${ownerId}:`;
}

export function seriesRunSnapshot(workflow: CreativeWorkflow): SeriesRunSnapshot {
    return {
        name: workflow.name,
        category: workflow.category,
        description: workflow.description,
        mode: workflow.mode,
        variables: workflow.variables.map((variable) => ({ ...variable, options: [...variable.options] })),
        config: { ...workflow.config },
        seriesConfig: { ...workflow.seriesConfig },
    };
}

/** 生成草稿时创建运行实例，冻结当次模板、输入和参考图。 */
export function createSeriesRun(workflow: CreativeWorkflow, inputValues: Record<string, string>, references: ReferenceImage[], items: SeriesPromptDraft[]): SeriesRun {
    const now = Date.now();
    return {
        workflowId: workflow.id,
        snapshot: seriesRunSnapshot(workflow),
        inputValues: { ...inputValues },
        references: references.map((reference) => ({ ...reference })),
        items: items.map(normalizeSeriesDraft),
        createdAt: now,
        updatedAt: now,
    };
}

/** 重新生成草稿时整体替换制作项，并有意刷新快照、输入和参考图。 */
export function refreshSeriesRun(run: SeriesRun, workflow: CreativeWorkflow, inputValues: Record<string, string>, references: ReferenceImage[], items: SeriesPromptDraft[]): SeriesRun {
    return { ...createSeriesRun(workflow, inputValues, references, items), workflowId: run.workflowId, createdAt: run.createdAt };
}

/** 单项编辑只更新 items，不动快照、输入和参考图；内容、顺序或采用图变化时解除定稿，仅锁定保留。 */
export function updateSeriesRunItems(run: SeriesRun, items: SeriesPromptDraft[]): SeriesRun {
    const next: SeriesRun = { ...run, items, updatedAt: Date.now() };
    const { finalized, ...rest } = next;
    return finalized && isSeriesRunFinalized({ ...rest, finalized }) ? next : rest;
}

export function normalizeSeriesRun(run: Partial<SeriesRun>, workflowId: string): SeriesRun {
    const createdAt = run.createdAt || Date.now();
    const updatedAt = run.updatedAt || createdAt;
    const normalized = normalizeWorkflow({
        ...(run.snapshot as CreativeWorkflow),
        id: workflowId,
        scope: "private",
        editable: false,
        createdAt,
        updatedAt,
    });
    return {
        workflowId,
        snapshot: seriesRunSnapshot(normalized),
        inputValues: { ...(run.inputValues || {}) },
        references: (run.references || []).map((reference) => ({ ...reference })),
        items: (run.items || []).map(normalizeSeriesDraft),
        createdAt,
        updatedAt,
        ...(run.finalized?.finalKey && Array.isArray(run.finalized.order)
            ? { finalized: { at: run.finalized.at || 0, finalKey: run.finalized.finalKey, order: [...run.finalized.order] } }
            : {}),
    };
}

/** 从运行快照还原可提交的模板；模板被修改或删除后仍按当次配置运行。 */
export function seriesRunWorkflow(run: SeriesRun): CreativeWorkflow {
    return normalizeWorkflow({
        id: run.workflowId,
        scope: "private",
        editable: false,
        ...run.snapshot,
        createdAt: run.createdAt,
        updatedAt: run.updatedAt,
    });
}

export function mergeResultIds(current: string[] = [], next: string[] = []) {
    return Array.from(new Set([...current, ...next].filter(Boolean)));
}

/** 只结算 taskId 与制作项当前任务一致的结果；排序变化不影响按 id 回写，迟到任务被忽略。 */
export function settleSeriesRunItem(items: SeriesPromptDraft[], settle: SeriesItemSettle): SeriesPromptDraft[] | null {
    const index = items.findIndex((item) => item.id === settle.draftId);
    if (index < 0) return null;
    const item = items[index];
    if (!item.taskId || item.taskId !== settle.taskId) return null;
    const resultIds = mergeResultIds(item.resultIds, settle.status === "success" ? settle.resultIds : []);
    const adoptedId = item.adoptedId || (settle.status === "success" ? resultIds[0] : undefined);
    const next: SeriesPromptDraft = { ...item, status: settle.status, resultIds };
    if (settle.status === "failed") next.error = settle.error || item.error || "生成失败";
    else delete next.error;
    if (adoptedId) next.adoptedId = adoptedId;
    const updated = [...items];
    updated[index] = next;
    return updated;
}

/** 单项能否单独生成：只补未提交或失败项，锁定、排队和运行中都不触发。 */
export function canRunSeriesItem(item: SeriesPromptDraft, busy: (id: string) => boolean) {
    return Boolean(item.prompt.trim()) && !item.locked && !busy(item.id) && (item.status === "draft" || item.status === "failed");
}

export function seriesContinueIds(items: SeriesPromptDraft[], busy: (id: string) => boolean) {
    return items.filter((item) => item.status === "draft" && canRunSeriesItem(item, busy)).map((item) => item.id);
}

export function seriesRetryIds(items: SeriesPromptDraft[], busy: (id: string) => boolean) {
    return items.filter((item) => item.status === "failed" && canRunSeriesItem(item, busy)).map((item) => item.id);
}

export type SeriesIncompleteSummary = { pending: number; failed: number; unknown: number; missing: number };

/** 未提交 / 失败 / 待核对 / 成功但缺少结果：整组交付前必须能定位的缺口。 */
export function seriesIncompleteSummary(items: SeriesPromptDraft[]): SeriesIncompleteSummary {
    const summary: SeriesIncompleteSummary = { pending: 0, failed: 0, unknown: 0, missing: 0 };
    for (const item of items) {
        if (item.status === "draft") summary.pending++;
        else if (item.status === "failed") summary.failed++;
        else if (item.status === "unknown") summary.unknown++;
        else if (item.status === "success" && !item.resultIds?.length) summary.missing++;
    }
    return summary;
}

export type SeriesRetryTarget = {
    workflow: CreativeWorkflow;
    item: SeriesPromptDraft;
    index: number;
    inputs: Record<string, string>;
    references: ReferenceImage[];
};

/** 从运行快照构造重试目标；优先任务当时快照的输入与参考图，缺失时才回退运行记录。 */
export function seriesRetryTarget(run: SeriesRun, task: Pick<WorkflowTask, "id" | "seriesDraftId" | "inputs" | "references">): SeriesRetryTarget | null {
    const draftId = task.seriesDraftId || "";
    const index = run.items.findIndex((item) => item.id === draftId);
    if (index < 0) return null;
    const item = run.items[index];
    if (item.taskId !== task.id || item.status !== "failed" || item.locked || !item.prompt.trim()) return null;
    return {
        workflow: seriesRunWorkflow(run),
        item,
        index,
        inputs: task.inputs && Object.keys(task.inputs).length ? { ...task.inputs } : { ...run.inputValues },
        references: task.references?.length ? task.references : run.references,
    };
}

/** 刷新后从运行记录还原失败/待核对任务卡，模板已删除也能重试。
 *  运行中项只有在没有可恢复任务（knownTaskIds 未命中）时才转成待核对卡，绝不自动重提。 */
export function seriesRunTasks(run: SeriesRun, knownTaskIds: ReadonlySet<string> = new Set()): WorkflowTask[] {
    const { snapshot } = run;
    return run.items.flatMap((item, index) => {
        if (!item.taskId) return [];
        const unknown = item.status === "unknown" || (item.status === "running" && !knownTaskIds.has(item.taskId));
        if (!unknown && item.status !== "failed") return [];
        return [{
            id: item.taskId,
            status: "failed" as const,
            ...(unknown ? { unknown: true } : {}),
            workflowId: run.workflowId,
            workflowName: snapshot.name || "系列任务",
            prompt: item.prompt,
            inputs: { ...run.inputValues },
            references: run.references,
            model: snapshot.config.imageModel || snapshot.config.model,
            apiMode: snapshot.config.apiMode,
            config: { ...snapshot.config, count: "1" },
            count: 1,
            startedAt: run.updatedAt,
            images: [],
            error: item.error,
            seriesDraftId: item.id,
            seriesWorkflowId: run.workflowId,
            seriesTitle: item.title,
            seriesIndex: index + 1,
        }];
    });
}

/** 刷新后仍停留在运行中、却找不到任何可恢复任务记录的项一律转成待核对，绝不自动重提。 */
export function markUnrecoveredSeriesRunning(run: SeriesRun, knownTaskIds: ReadonlySet<string>): SeriesRun {
    let changed = false;
    const items = run.items.map((item) => {
        if (item.status !== "running" || !item.taskId || knownTaskIds.has(item.taskId)) return item;
        changed = true;
        return { ...item, status: "unknown" as const, error: "刷新后未找到该任务记录，请先核对是否已提交" };
    });
    return changed ? updateSeriesRunItems(run, items) : run;
}

/** 标记未提交后移除该草稿合成的待核对卡；真实日志任务和运行中任务卡不受影响。 */
export function removeUnknownSeriesTask(tasks: WorkflowTask[], draftId: string): WorkflowTask[] {
    return tasks.filter((task) => !(task.unknown === true && task.seriesDraftId === draftId));
}

/** 待核对项标记未提交：清除任务与错误回到待生成，之后可按当前草稿继续生成。 */
export function markSeriesItemUnsubmitted(items: SeriesPromptDraft[], draftId: string): SeriesPromptDraft[] {
    return items.map((item) => {
        if (item.id !== draftId || item.status !== "unknown") return item;
        const next: SeriesPromptDraft = { ...item, status: "draft" };
        delete next.taskId;
        delete next.error;
        return next;
    });
}
