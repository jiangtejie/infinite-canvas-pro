import type { RemixRun, SourceRemixPlan } from "../../remix-types";
import type { CanvasConnection, CanvasNodeData } from "../../types";
import { fitNodeSize } from "../../utils/canvas-node-size";
import {
    applySourceRemixPlan, assertRemixRunStructure, collectPendingRemixRevisionNodeIds, collectRemixImageNodeIds,
    planSourceRemix, remixAdoptedMediaIdentity, validateSourceRemixPlan, type RemixRevisionState,
} from "./canvas-source-remix";

export type RemixRevisionEdit = {
    copy: SourceRemixPlan["copy"];
    images: SourceRemixPlan["visual"]["images"];
    reviewAcknowledged?: boolean;
    adoptImageNumber?: number;
};

const compact = (value: string) => value.normalize("NFKC").replace(/\s/g, "").toLowerCase();
const prices = (value: string) => Array.from(compact(value).matchAll(/¥(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)(?:元|块)/g), match => match[1] || match[2]);
const clauses = (value: string) => value.split(/[。！？；!?;\n]+/).map(compact).filter(Boolean);
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
const copyFields = ["title", "body", "tags"] as const;

export function previewRemixRevision(run: RemixRun & { revision?: RemixRevisionState }, edit: RemixRevisionEdit) {
    if (!run.plan) throw new Error("整组策划未完成，请先完成复刻策划");
    const before = validateSourceRemixPlan(run.plan, run.input);
    const plan = validateSourceRemixPlan({ ...before, copy: edit.copy, visual: { ...before.visual, images: edit.images } }, run.input);
    const affectedCopyFields = copyFields.filter(field => !same(before.copy[field], plan.copy[field]));
    const copyText = (value: string | string[]) => Array.isArray(value) ? value.join("\n") : value;
    const changes = affectedCopyFields.map(field => {
        const previous = clauses(copyText(before.copy[field]));
        const next = clauses(copyText(plan.copy[field]));
        return { field, removed: previous.filter(part => !next.includes(part)), added: next.filter(part => !previous.includes(part)) };
    });
    const dirtyImageNumbers = plan.visual.images.flatMap((image, index) => same(image, before.visual.images[index]) ? [] : [index + 1]);
    const reviewImages = new Set<number>();
    const affectedFactIds: string[] = [];
    const visualTexts = before.visual.images.map((image, index) => compact([image.prompt, plan.visual.images[index].prompt, ...plan.visual.sharedAnchors].join("\n")));
    for (const { removed, added } of changes) {
        const changedPhrases = [...removed, ...added];
        visualTexts.forEach((visual, index) => {
            if (changedPhrases.some(phrase => phrase.length >= 2 && visual.includes(phrase))) reviewImages.add(index + 1);
        });
    }
    for (const fact of run.input.marketing?.facts ?? []) {
        const value = compact(fact.value);
        const factPrices = prices(value);
        const matches = (text: string) => Boolean(value && (text.includes(value) || prices(text).some(price => factPrices.includes(price))));
        const references = before.factsUsed.find(item => item.factId === fact.id)?.usedIn ?? [];
        if (!changes.some(({ field, removed, added }) => {
            const previous = removed.some(matches);
            const next = added.some(matches);
            return previous !== next || (!previous && !next && references.includes(`copy.${field}`) && removed.length > 0
                && !clauses(copyText(before.copy[field])).some(matches));
        })) continue;
        affectedFactIds.push(fact.id);
        visualTexts.forEach((visual, index) => {
            if (references.includes(`images[${index}]`) || matches(visual)) reviewImages.add(index + 1);
        });
    }
    const changedPrices = new Set(changes.flatMap(({ removed, added }) => {
        const previous = removed.flatMap(prices);
        const next = added.flatMap(prices);
        return [...previous.filter(price => !next.includes(price)), ...next.filter(price => !previous.includes(price))];
    }));
    visualTexts.forEach((visual, index) => {
        if (prices(visual).some(price => changedPrices.has(price))) reviewImages.add(index + 1);
    });
    const reviewImageNumbers = [...reviewImages].sort((a, b) => a - b);
    const reviewRequired = Boolean(run.revision?.reviewPending || affectedFactIds.length || changedPrices.size || reviewImageNumbers.length);
    return { plan, affectedCopyFields, affectedFactIds, dirtyImageNumbers, reviewImageNumbers, reviewRequired, reviewPending: reviewRequired && edit.reviewAcknowledged !== true };
}

export function forkRemixRevision({ nodes, connections, runId, newRunId, edit, replacement }: {
    nodes: CanvasNodeData[]; connections: CanvasConnection[]; runId: string; newRunId: string; edit: RemixRevisionEdit;
    replacement?: { nodeId: string; media: import("@/lib/remix-image-handoff").RemixImageMedia & { content: string } };
}) {
    if (!newRunId.trim() || newRunId === runId || nodes.some(node => node.metadata?.remixRunId === newRunId || node.metadata?.remixRun?.id === newRunId)) throw new Error("新方案编号无效或已存在");
    const run = assertRemixRunStructure(nodes, connections, runId);
    const preview = previewRemixRevision(run, edit);
    const source = run.input.original ? undefined : nodes.find(node => node.id === run.input.sourceNodeId);
    const nextRun: RemixRun & { revision: RemixRevisionState } = {
        id: newRunId, createdAt: new Date().toISOString(), input: run.input, binding: "active",
        lineageId: run.input.original ? run.lineageId || run.id : undefined,
        revision: { dirtyNodeIds: [], baselineByNodeId: {}, reviewPending: preview.reviewPending },
    };
    const scaffold = planSourceRemix({ source, nodes, connections, run: nextRun });
    const oldById = new Map(nodes.map(node => [node.id, node]));
    if (scaffold.nodes.slice(nodes.length).some(node => oldById.has(node.id))) throw new Error("新方案节点已存在");
    const oldImageIds = collectRemixImageNodeIds(nodes, runId);
    const pending = new Set(collectPendingRemixRevisionNodeIds(run, nodes));
    if (replacement) {
        if (!oldImageIds.includes(replacement.nodeId)) throw new Error("原配图槽位已变化");
        pending.delete(replacement.nodeId);
    }
    if (edit.adoptImageNumber !== undefined) {
        const id = oldImageIds[edit.adoptImageNumber - 1];
        const node = oldById.get(id);
        if (!pending.has(id) || !remixAdoptedMediaIdentity(node) || node?.metadata?.imageTaskUnknown
            || !["success", "error", "stopped"].includes(node?.metadata?.status || "") || preview.reviewPending
            || preview.dirtyImageNumbers.length || preview.affectedCopyFields.length) throw new Error("请先核对当前版本和待采用的旧图");
        pending.delete(id);
    }
    const dirtyNumbers = new Set(preview.dirtyImageNumbers);
    const baselineByNodeId: Record<string, string | null> = {};
    const adopted = new Map(scaffold.imageNodeIds.map((id, index) => {
        const oldNode = oldById.get(oldImageIds[index]);
        const identity = remixAdoptedMediaIdentity(oldNode);
        if (dirtyNumbers.has(index + 1) || pending.has(oldImageIds[index])) {
            nextRun.revision.dirtyNodeIds.push(id);
            baselineByNodeId[id] = identity;
        }
        if (replacement && replacement.nodeId === oldNode?.id) {
            const { content, storageKey, width, height, bytes, mimeType } = replacement.media;
            return [id, { content, storageKey, naturalWidth: width, naturalHeight: height, bytes, mimeType, status: "success" as const }] as const;
        }
        const output = identity ? oldNode?.metadata : undefined;
        if (!output) return [id, undefined] as const;
        const { content, storageKey, naturalWidth, naturalHeight, bytes, mimeType } = output;
        return [id, { content, storageKey, naturalWidth, naturalHeight, bytes, mimeType, status: "success" as const }] as const;
    }));
    nextRun.revision.baselineByNodeId = baselineByNodeId;
    const applied = applySourceRemixPlan(scaffold.nodes, scaffold.connections, newRunId, preview.plan);
    const nextNodes = applied.nodes.map(node => {
        const output = adopted.get(node.id);
        if (!output) return node;
        const frame = replacement && node.id === scaffold.imageNodeIds[oldImageIds.indexOf(replacement.nodeId)]
            && output.naturalWidth && output.naturalHeight ? fitNodeSize(output.naturalWidth, output.naturalHeight, node.width, node.height) : {};
        return { ...node, ...frame, metadata: { ...node.metadata, ...output } };
    });
    assertRemixRunStructure(nextNodes, applied.connections, newRunId);
    return { nodes: nextNodes, connections: applied.connections, runId: newRunId, planNodeId: scaffold.planNodeId };
}
