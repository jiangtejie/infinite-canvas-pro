import { currentAccountId } from "@/lib/account-storage";
import { readRemixImageHandoff, resolveRemixImageMedia } from "@/lib/remix-image-handoff";
import { readSeriesImageHandoff, type SeriesImageHandoff } from "@/lib/series-image-handoff";
import { resolveImageUrl } from "@/services/image-storage";
import type { ReferenceImage } from "@/types/image";
import type { GeneratedImage, GenerationLog, GenerationResult } from "./history";

export type ImageWorkspaceSource = {
    accountId: string;
    scene: "marketing" | "remix" | "series";
    projectId: string;
    planVersion: string;
    itemId: string;
    image: Pick<GeneratedImage, "id" | "storageKey" | "mimeType"> & { dataUrl?: string };
};

export type ImageRevision = { parentImageId: string; rootImageId: string; instruction: string; source?: ImageWorkspaceSource };
export type ImageSelection = { imageId: string; rootImageId: string };
export type ImageWorkspaceHandoff = { kind: "remix" | "series"; id: string };

export function parseImageWorkspaceHandoffKey(key?: string): ImageWorkspaceHandoff | null {
    const separator = key?.indexOf(":") ?? -1;
    if (!key || separator < 1) return null;
    const kind = key.slice(0, separator);
    return kind === "remix" || kind === "series" ? { kind, id: key.slice(separator + 1) } : null;
}

export function sameImageWorkspaceSource(left?: ImageWorkspaceSource, right?: ImageWorkspaceSource) {
    if (!left || !right) return left === right;
    return left.accountId === right.accountId && left.scene === right.scene && left.projectId === right.projectId && left.planVersion === right.planVersion && left.itemId === right.itemId && left.image.id === right.image.id;
}

/** Series runs are versioned by their creation time, so a stale run cannot round-trip into a newer plan. */
export function seriesImageWorkspaceSource({ id, target, media }: Pick<SeriesImageHandoff, "id" | "target" | "media">): ImageWorkspaceSource {
    return { accountId: target.ownerId, scene: "series", projectId: target.workflowId, planVersion: String(target.runCreatedAt), itemId: target.draftId, image: { id, storageKey: media.storageKey, mimeType: media.mimeType } };
}

const workspaceImage = (image: ImageWorkspaceSource["image"], resolved: { content: string; width?: number; height?: number; bytes?: number }): GeneratedImage =>
    ({ ...image, dataUrl: resolved.content, width: resolved.width || 0, height: resolved.height || 0, bytes: resolved.bytes || 0, durationMs: 0 });

export async function readImageWorkspaceSource(key: string) {
    const handoff = parseImageWorkspaceHandoffKey(key);
    if (!handoff) return null;
    if (handoff.kind === "series") {
        const record = await readSeriesImageHandoff(handoff.id);
        if (!record) return null;
        const source = seriesImageWorkspaceSource(record);
        const resolved = await resolveRemixImageMedia(record.media, record.target.ownerId);
        return { source, image: workspaceImage(source.image, resolved), returned: Boolean(record.selected) };
    }
    const record = await readRemixImageHandoff(handoff.id);
    if (!record) return null;
    const { target, media } = record;
    const source: ImageWorkspaceSource = { accountId: target.ownerId, scene: target.sourceId ? "remix" : "marketing", projectId: target.projectId, planVersion: target.runId, itemId: target.nodeId, image: { id: handoff.id, storageKey: media.storageKey, mimeType: media.mimeType } };
    const resolved = await resolveRemixImageMedia(media, target.ownerId);
    return { source, image: workspaceImage(source.image, resolved), returned: Boolean(record.selected) };
}

export async function loadImageWorkspaceSource(source: ImageWorkspaceSource, account = currentAccountId, resolve = resolveImageUrl): Promise<GeneratedImage | null> {
    if (source.accountId !== account()) return null;
    const dataUrl = await resolve(source.image.storageKey, source.image.dataUrl);
    return dataUrl && source.accountId === account() ? { ...source.image, dataUrl, width: 0, height: 0, durationMs: 0, bytes: 0 } : null;
}

export function imageRevisionInput(image: GeneratedImage, rootImageId: string, instruction: string, references: ReferenceImage[], source?: ImageWorkspaceSource) {
    const revision: ImageRevision = { parentImageId: image.id, rootImageId, instruction: instruction.trim(), ...(source ? { source } : {}) };
    const parent = { id: `parent:${image.id}`, name: "待修改图片", type: image.mimeType || "image/png", dataUrl: image.dataUrl, storageKey: image.storageKey };
    return { revision, references: [parent, ...references.filter((reference) => reference.id !== parent.id)] };
}

export function findWorkspaceImage(imageId: string, logs: GenerationLog[], results: GenerationResult[] = []) {
    for (const log of logs) {
        const image = log.images.find((item) => item.id === imageId && Boolean(item.dataUrl || item.storageKey));
        if (image) return { image, revision: log.revision };
    }
    const result = results.find((item) => item.status === "success" && item.image?.id === imageId);
    return result?.image ? { image: result.image, revision: result.revision } : null;
}

export function adoptImageCandidate(imageId: string, logs: GenerationLog[], results?: GenerationResult[], source?: ImageWorkspaceSource): ImageSelection | undefined {
    const candidate = findWorkspaceImage(imageId, logs, results);
    if (!candidate || (source && !sameImageWorkspaceSource(candidate.revision?.source, source))) return undefined;
    return { imageId, rootImageId: candidate.revision?.rootImageId || imageId };
}

/** Never falls back to the newest result. The caller must revalidate the target before writeback. */
export function getSelectedImageResult(selection: ImageSelection | undefined, logs: GenerationLog[], results?: GenerationResult[], source?: ImageWorkspaceSource, accountId = currentAccountId()) {
    if (!selection || (source && source.accountId !== accountId)) return null;
    const candidate = findWorkspaceImage(selection.imageId, logs, results);
    if (!candidate || (candidate.revision?.rootImageId || candidate.image.id) !== selection.rootImageId || (source && !sameImageWorkspaceSource(candidate.revision?.source, source))) return null;
    const candidateSource = candidate.revision?.source;
    if (candidateSource && candidateSource.accountId !== accountId) return null;
    return { ...candidate, source: candidateSource };
}

