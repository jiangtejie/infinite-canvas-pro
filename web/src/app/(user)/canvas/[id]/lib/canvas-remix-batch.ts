import type { RemixBatchProgress, RemixRun } from "../../remix-types";
import type { CanvasNodeData } from "../../types";
import { collectPendingRemixRevisionNodeIds, collectRemixImageNodeIds } from "./canvas-source-remix";

export function updateRemixBatch(run: RemixRun, update: Omit<RemixBatchProgress, "id" | "runId">): RemixRun {
    return { ...run, batch: { ...update, id: run.batch?.id || crypto.randomUUID(), runId: run.id } };
}

export function remixBatchTargetRunId(nodes: CanvasNodeData[], nodeIds: string[]) {
    const targets = new Set(nodeIds);
    const runIds = new Set(nodes.flatMap((node) => targets.has(node.id) && node.metadata?.remixRunId ? [node.metadata.remixRunId] : []));
    if (runIds.size > 1) throw new Error("请将不同复刻运行分开批量生成，以分别记录进度和审批");
    return runIds.values().next().value as string | undefined;
}

export function updateRemixBatchProgress(nodes: CanvasNodeData[], nodeIds: string[], update: Omit<RemixBatchProgress, "id" | "runId">) {
    const runId = remixBatchTargetRunId(nodes, nodeIds);
    if (!runId) return nodes;
    return nodes.map((node) => node.metadata?.remixRun?.id === runId
        ? { ...node, metadata: { ...node.metadata, remixRun: updateRemixBatch(node.metadata.remixRun, update) } }
        : node);
}

export function pauseRemixBatches(nodes: CanvasNodeData[]) {
    return nodes.map((node) => node.metadata?.remixRun?.batch?.status === "running"
        ? { ...node, metadata: { ...node.metadata, remixRun: { ...node.metadata.remixRun, batch: { ...node.metadata.remixRun.batch, status: "paused" as const } } } }
        : node);
}

function emptySlot(metadata: CanvasNodeData["metadata"]) {
    return !!metadata && (!metadata.status || metadata.status === "idle") && !metadata.content && !metadata.imageTaskId && !metadata.imageTaskUnknown;
}

function availableSlot(metadata: CanvasNodeData["metadata"], pending: boolean) {
    return emptySlot(metadata) || (pending && metadata?.status === "success" && !metadata.imageTaskUnknown);
}

export function remixBatchRemainingNodeIds(run: RemixRun, nodes: CanvasNodeData[]) {
    const batch = run.batch;
    const byId = new Map(nodes.map((node) => [node.id, node.metadata]));
    const pending = new Set(collectPendingRemixRevisionNodeIds(run, nodes));
    if (!batch) return collectRemixImageNodeIds(nodes, run.id).filter(id => availableSlot(byId.get(id), pending.has(id)));
    return resumeNodeIds(batch, nodes, pending).slice(batch.cursor).filter(id => availableSlot(byId.get(id), pending.has(id)));
}

function resumeNodeIds(batch: RemixBatchProgress, nodes: CanvasNodeData[], pending: Set<string>) {
    const submitted = new Set(batch.nodeIds);
    const available = nodes.filter(node => !submitted.has(node.id) && availableSlot(node.metadata, pending.has(node.id)));
    return [...batch.nodeIds, ...collectRemixImageNodeIds(available, batch.runId)];
}

export function remixBatchRetryNodeIds(run: RemixRun, nodes: CanvasNodeData[]) {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const orderedIds = run.batch?.nodeIds || collectRemixImageNodeIds(nodes, run.id);
    return orderedIds.filter((id) => {
        const node = byId.get(id);
        const metadata = node?.metadata;
        return metadata?.remixRunId === run.id
            && metadata.remixRole === "image"
            && ["error", "stopped"].includes(metadata.status || "")
            && !metadata.imageTaskUnknown
            && (!metadata.content || collectPendingRemixRevisionNodeIds(run, nodes).includes(id));
    });
}

export function remixBatchGenerationNodeIds(run: RemixRun, nodes: CanvasNodeData[]) {
    const retryIds = remixBatchRetryNodeIds(run, nodes);
    if (retryIds.length) return retryIds;
    return remixBatchRemainingNodeIds(run, nodes);
}

export function collectRemixRunIssues(run: RemixRun, nodes: CanvasNodeData[]) {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const images = collectRemixImageNodeIds(nodes, run.id);
    const failedNodeIds = remixBatchRetryNodeIds(run, nodes);
    const unknownNodeIds = images.filter((id) => byId.get(id)?.metadata?.imageTaskUnknown);
    const remainingNodeIds = remixBatchRemainingNodeIds(run, nodes);
    return { failedNodeIds, unknownNodeIds, remainingNodeIds };
}

export function remixBatchAttemptCounts(progress: Pick<RemixBatchProgress, "completed" | "failed" | "failedNodeIds">, nodeId: string, result: "success" | "failure") {
    const wasFailed = progress.failedNodeIds.includes(nodeId);
    if (result === "success") {
        return {
            completed: progress.completed + 1,
            failed: wasFailed ? progress.failed - 1 : progress.failed,
            failedNodeIds: wasFailed ? progress.failedNodeIds.filter((id) => id !== nodeId) : progress.failedNodeIds,
        };
    }
    return wasFailed ? progress : { ...progress, failed: progress.failed + 1, failedNodeIds: [...progress.failedNodeIds, nodeId] };
}

export function reconcileRemixBatchResume(batch: RemixBatchProgress, nodes: CanvasNodeData[]): RemixBatchProgress {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const run = nodes.find(node => node.metadata?.remixRun?.id === batch.runId)?.metadata?.remixRun;
    const pending = new Set(run ? collectPendingRemixRevisionNodeIds(run, nodes) : []);
    const settled = (node?: CanvasNodeData) => Boolean(node && (node.metadata?.imageTaskUnknown || ["error", "stopped"].includes(node.metadata?.status || "") || (!pending.has(node.id) && (node.metadata?.status === "success" || (!node.metadata?.status && node.metadata?.content)))));
    let cursor = Math.min(Math.max(batch.cursor, 0), batch.nodeIds.length);
    while (cursor < batch.nodeIds.length && settled(byId.get(batch.nodeIds[cursor]))) cursor += 1;
    const attempted = batch.nodeIds.slice(0, cursor);
    const completed = attempted.filter((id) => {
        const node = byId.get(id);
        return !pending.has(id) && !node?.metadata?.imageTaskUnknown && (node?.metadata?.status === "success" || (!node?.metadata?.status && Boolean(node?.metadata?.content)));
    }).length;
    const failedNodeIds = attempted.filter((id) => {
        const node = byId.get(id);
        return node?.metadata?.status === "error" || node?.metadata?.status === "stopped" || Boolean(node?.metadata?.imageTaskUnknown);
    });
    return { ...batch, nodeIds: resumeNodeIds(batch, nodes, pending), cursor, completed, failed: failedNodeIds.length, failedNodeIds, status: "paused" };
}

export function remixBatchResumeBlockReason(run: RemixRun, nodes: CanvasNodeData[]) {
    return run.batch?.status === "paused" && remixBatchGenerationNodeIds(run, nodes).length === 0
        ? "没有可继续提交的复刻配图，请先检查已提交任务或状态未知的节点"
        : "";
}
