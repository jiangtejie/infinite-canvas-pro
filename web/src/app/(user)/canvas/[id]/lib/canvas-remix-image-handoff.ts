import type { RemixImageMedia, RemixImageTarget } from "@/lib/remix-image-handoff";
import type { RemixRun } from "../../remix-types";
import type { CanvasConnection, CanvasNodeData } from "../../types";
import { forkRemixRevision } from "./canvas-remix-revision";
import { assertRemixRunStructure, collectRemixImageNodeIds, remixAdoptedMediaIdentity, remixApprovalKey } from "./canvas-source-remix";

type Scope = { nodes: CanvasNodeData[]; connections: CanvasConnection[]; ownerId: string; projectId: string };
const lineage = (run: RemixRun) => run.input.original ? run.lineageId || run.id : run.input.sourceNodeId;
const stale = () => new Error("来源、方案版本或配图已变化，结果仍保留在图片历史");

export function captureRemixImageTarget({ nodes, connections, ownerId, projectId, runId, nodeId }: Scope & { runId: string; nodeId: string }): RemixImageTarget {
    const run = assertRemixRunStructure(nodes, connections, runId);
    if (run.input.ownerId !== ownerId) throw stale();
    const lineageId = lineage(run);
    // Include planning/failed runs: a newer attempt must not silently fall back to an older final.
    let latest: RemixRun | undefined;
    for (const node of nodes) {
        const candidate = node.metadata?.remixRun;
        if (node.metadata?.remixRole === "plan" && candidate?.binding === "active" && candidate.input.ownerId === ownerId
            && Boolean(candidate.input.original) === Boolean(run.input.original) && lineage(candidate) === lineageId
            && (!latest || candidate.createdAt >= latest.createdAt)) latest = candidate;
    }
    if (latest?.id !== runId || run.batch?.status === "running" || run.revision?.reviewPending) throw stale();
    const images = collectRemixImageNodeIds(nodes, runId).map(id => nodes.find(node => node.id === id)!);
    if (images.some(node => ["loading", "stopping"].includes(node.metadata?.status || "") || node.metadata?.imageTaskUnknown)) throw stale();
    const node = images.find(image => image.id === nodeId);
    const media = node?.metadata;
    const mediaIdentity = media?.storageKey?.trim() || remixAdoptedMediaIdentity(node);
    if (!mediaIdentity || mediaIdentity.startsWith("blob:") || media?.status !== "success") throw stale();
    return {
        ownerId, projectId, sourceId: run.input.sourceNodeId, sourceSignature: run.input.sourceSignature,
        lineageId, runId, nodeId, mediaIdentity,
        approvalKey: JSON.stringify([remixApprovalKey(run), run.approvedKey, run.finalKey]),
        taskIdentity: JSON.stringify([media.clientTaskId, media.imageTaskId, media.imageTaskResultId, media.taskBackend, media.workflowRef]),
    };
}

export function validateRemixImageTarget(scope: Scope, target: RemixImageTarget) {
    if (scope.ownerId !== target.ownerId || scope.projectId !== target.projectId) throw stale();
    const current = captureRemixImageTarget({ ...scope, runId: target.runId, nodeId: target.nodeId });
    if ((Object.keys(current) as (keyof RemixImageTarget)[]).some(key => current[key] !== target[key])) throw stale();
}

export function validateRemixImageReturnSnapshots(
    projects: Array<Pick<Scope, "nodes" | "connections"> & { id: string; updatedAt: string }>,
    target: RemixImageTarget, loadedAt: string,
) {
    if (!projects.length) throw stale();
    for (const project of projects) {
        validateRemixImageTarget({ ...project, projectId: project.id, ownerId: target.ownerId }, target);
        if (Date.parse(project.updatedAt) > Date.parse(loadedAt)) throw new Error("原画布已在其他页面更新，请重新打开项目");
    }
}

export function forkRemixImageReturn({ target, selected, newRunId, ...scope }: Scope & {
    target: RemixImageTarget; selected: RemixImageMedia & { content: string }; newRunId: string;
}) {
    validateRemixImageTarget(scope, target);
    if (!selected.content.trim() || (selected.content.startsWith("blob:") && !selected.storageKey)) throw new Error("候选图片已不可用");
    const run = assertRemixRunStructure(scope.nodes, scope.connections, target.runId);
    return forkRemixRevision({ ...scope, runId: run.id, newRunId,
        edit: { copy: run.plan!.copy, images: run.plan!.visual.images },
        replacement: { nodeId: target.nodeId, media: selected },
    });
}
