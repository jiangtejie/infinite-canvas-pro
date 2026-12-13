import { nanoid } from "nanoid";
import { currentAccountId, waitForUserStoreHydration } from "@/lib/account-storage";
import { localForageStorage } from "@/lib/localforage-storage";
import { getImageBlob, resolveImageUrl, setImageBlob } from "@/services/image-storage";
import { useUserStore } from "@/stores/use-user-store";

export type RemixImageMedia = {
    content?: string;
    storageKey?: string;
    width?: number;
    height?: number;
    bytes?: number;
    mimeType?: string;
};

export type RemixImageTarget = {
    ownerId: string;
    projectId: string;
    sourceId: string;
    sourceSignature: string;
    lineageId: string;
    runId: string;
    approvalKey: string;
    nodeId: string;
    mediaIdentity: string;
    taskIdentity: string;
};

export type RemixImageHandoff = {
    id: string;
    target: RemixImageTarget;
    media: RemixImageMedia;
    selected?: RemixImageMedia;
};

const keyFor = (ownerId: string, id: string) => `remix-image-handoff:v1:${encodeURIComponent(ownerId)}:${id}`;
const validId = (id: string) => /^[\w-]{21}$/.test(id);
const durableUrl = (url?: string) => Boolean(url && /^(?:https?:\/\/|\/(?!\/)|data:image\/)/i.test(url));
export const remixImageWorkspaceHref = (id: string) => `/image?remixHandoff=${encodeURIComponent(id)}`;

function requireOwner(ownerId: string) {
    if (currentAccountId() !== ownerId) throw new Error("账号已切换，无法读取或回写配图");
}

export async function resolveRemixImageMedia(media: RemixImageMedia, ownerId: string): Promise<RemixImageMedia & { content: string }> {
    requireOwner(ownerId);
    const fallback = durableUrl(media.content) ? media.content : "";
    const content = await resolveImageUrl(media.storageKey, fallback);
    requireOwner(ownerId);
    if (!content) throw new Error("图片已不可用，请从历史重新选择");
    return { ...media, content };
}

async function persistMedia(media: RemixImageMedia, ownerId: string): Promise<RemixImageMedia> {
    requireOwner(ownerId);
    const { content, storageKey, width, height, bytes, mimeType } = media;
    const ref = { storageKey, width, height, bytes, mimeType };
    const inline = content && /^(blob:|data:image\/)/i.test(content);
    if (storageKey) {
        const restored = storageKey.startsWith("server:")
            ? await resolveImageUrl(storageKey, !inline && durableUrl(content) ? content : "").catch(() => "")
            : await getImageBlob(storageKey).catch(() => null);
        requireOwner(ownerId);
        if (restored) return { ...ref, content: !inline && durableUrl(content) ? content : undefined };
    }
    if (!inline && durableUrl(content)) return { width, height, bytes, mimeType, content };
    if (inline) {
        const response = await fetch(content);
        if (response.ok) {
            const blob = await response.blob();
            if (blob.type.startsWith("image/")) {
                const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
                const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
                const key = `image:remix:${blob.type}:${hash}`;
                requireOwner(ownerId);
                if (!await getImageBlob(key).catch(() => null)) {
                    requireOwner(ownerId);
                    await setImageBlob(key, blob);
                }
                requireOwner(ownerId);
                return { width, height, bytes: blob.size, mimeType: blob.type, storageKey: key };
            }
        }
    }
    throw new Error("图片无法保存到继续修改工作台");
}

async function save(handoff: RemixImageHandoff) {
    requireOwner(handoff.target.ownerId);
    await localForageStorage.setItem(keyFor(handoff.target.ownerId, handoff.id), JSON.stringify(handoff));
    requireOwner(handoff.target.ownerId);
}

export async function createRemixImageHandoff({ target, media }: Pick<RemixImageHandoff, "target" | "media">): Promise<RemixImageHandoff> {
    await waitForUserStoreHydration();
    const handoff = { id: nanoid(), target, media: await persistMedia(media, target.ownerId) };
    await save(handoff);
    return handoff;
}

/** Account namespace is checked before fetching the record; a token alone does not locate its payload. */
export async function readRemixImageHandoff(id: string): Promise<RemixImageHandoff | null> {
    if (!validId(id)) return null;
    await waitForUserStoreHydration();
    const ownerId = currentAccountId();
    const raw = await localForageStorage.getItem(keyFor(ownerId, id));
    if (!raw || currentAccountId() !== ownerId) return null;
    const handoff = JSON.parse(raw) as RemixImageHandoff;
    return handoff.id === id && handoff.target?.ownerId === ownerId ? handoff : null;
}

const selecting = new Set<string>();
/** Call only for an explicitly picked existing candidate. Returns a canvas href; never generates. */
export async function selectRemixImageReturn(id: string, selected: RemixImageMedia): Promise<string> {
    if (selecting.has(id)) throw new Error("正在保存回传结果");
    selecting.add(id);
    try {
        const handoff = await readRemixImageHandoff(id);
        if (!handoff || handoff.selected) throw new Error("回传请求不存在或已经选择，图片仍保留在图片历史");
        const media = await persistMedia(selected, handoff.target.ownerId);
        await save({ ...handoff, selected: media });
        return `/canvas/${encodeURIComponent(handoff.target.projectId)}?imageReturn=${id}`;
    } finally {
        selecting.delete(id);
    }
}
