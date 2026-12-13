import { currentAccountId } from "@/lib/account-storage";
import { readRemixImageHandoff, resolveRemixImageMedia } from "@/lib/remix-image-handoff";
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

export function sameImageWorkspaceSource(left?: ImageWorkspaceSource, right?: ImageWorkspaceSource) {
    if (!left || !right) return left === right;
    return left.accountId === right.accountId && left.scene === right.scene && left.projectId === right.projectId && left.planVersion === right.planVersion && left.itemId === right.itemId && left.image.id === right.image.id;
}

export async function readImageWorkspaceSource(key: string) {
    const handoff = await readRemixImageHandoff(key);
    if (!handoff) return null;
    const { target, media } = handoff;
    const resolved = await resolveRemixImageMedia(media, target.ownerId);
    const image = { id: key, storageKey: media.storageKey, mimeType: media.mimeType };
    const source: ImageWorkspaceSource = { accountId: target.ownerId, scene: target.sourceId ? "remix" : "marketing", projectId: target.projectId, planVersion: target.runId, itemId: target.nodeId, image };
    return { source, image: { ...image, dataUrl: resolved.content, width: media.width || 0, height: media.height || 0, bytes: media.bytes || 0, durationMs: 0 }, returned: Boolean(handoff.selected) };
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
export function getSelectedImageResult(selection: ImageSelection | undefined, logs: GenerationLog[], results?: GenerationResult[], source?: ImageWorkspaceSource) {
    if (!selection || (source && source.accountId !== currentAccountId())) return null;
    const candidate = findWorkspaceImage(selection.imageId, logs, results);
    if (!candidate || (candidate.revision?.rootImageId || candidate.image.id) !== selection.rootImageId || (source && !sameImageWorkspaceSource(candidate.revision?.source, source))) return null;
    const candidateSource = candidate.revision?.source;
    if (candidateSource && candidateSource.accountId !== currentAccountId()) return null;
    return { ...candidate, source: candidateSource };
}

