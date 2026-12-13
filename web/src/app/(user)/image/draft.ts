"use client";

import { accountScopedStore, currentAccountId } from "@/lib/account-storage";
import { resolveImageUrl } from "@/services/image-storage";
import type { ReferenceImage } from "@/types/image";
import type { ImageSelection } from "./workspace";

export type DraftReference = ReferenceImage & { source?: string; temporary?: boolean; assetId?: string };

export type ImageWorkbenchDraft = {
    prompt: string;
    references: DraftReference[];
    updatedAt: number;
    parentImageId?: string;
};

const draftStore = accountScopedStore("image_workbench_draft");
const IMAGE_DRAFT_KEY = "current";

/** 草稿只保留存储键和可重新访问的远程地址，不复制 base64 / blob，避免本地库随参考图膨胀。 */
export function serializeDraftReference(reference: ReferenceImage): DraftReference | null {
    const item = reference as DraftReference;
    const remoteUrl = /^https?:\/\//.test(item.dataUrl) ? item.dataUrl : /^https?:\/\//.test(item.url || "") ? item.url || "" : "";
    if (!item.storageKey && !remoteUrl) return null;
    return { id: item.id, name: item.name, type: item.type, dataUrl: remoteUrl, storageKey: item.storageKey, source: item.source, temporary: item.temporary, assetId: item.assetId };
}

async function resolveDraftReference(reference: DraftReference): Promise<DraftReference | null> {
    if (!reference.storageKey) return reference.dataUrl ? reference : null;
    const url = await resolveImageUrl(reference.storageKey, reference.dataUrl).catch(() => "");
    return url ? { ...reference, dataUrl: url } : null;
}

const draftKey = (sourceKey?: string) => sourceKey ? `${IMAGE_DRAFT_KEY}:${sourceKey}` : IMAGE_DRAFT_KEY;

export async function readWorkbenchDraft(sourceKey?: string): Promise<ImageWorkbenchDraft | null> {
    const account = currentAccountId();
    const draft = await draftStore.getItem<ImageWorkbenchDraft>(draftKey(sourceKey));
    if (!draft || account !== currentAccountId()) return null;
    const references = (await Promise.all((draft.references || []).map((reference) => resolveDraftReference(reference)))).filter((item): item is DraftReference => Boolean(item));
    return account === currentAccountId() ? { ...draft, references } : null;
}

export async function saveWorkbenchDraft(prompt: string, references: ReferenceImage[], parentImageId?: string, sourceKey?: string) {
    const items = references.map(serializeDraftReference).filter((item): item is DraftReference => Boolean(item));
    await draftStore.setItem<ImageWorkbenchDraft>(draftKey(sourceKey), { prompt, references: items, parentImageId, updatedAt: Date.now() });
}

export async function saveImageSelection(selection: ImageSelection, sourceKey?: string) {
    await draftStore.setItem(`${draftKey(sourceKey)}:selection`, selection);
}

export async function readImageSelection(sourceKey?: string): Promise<ImageSelection | undefined> {
    const account = currentAccountId();
    const selection = await draftStore.getItem<ImageSelection>(`${draftKey(sourceKey)}:selection`);
    return account === currentAccountId() ? selection ?? undefined : undefined;
}

export function clearImageSelection(sourceKey?: string) {
    return draftStore.removeItem(`${draftKey(sourceKey)}:selection`);
}
