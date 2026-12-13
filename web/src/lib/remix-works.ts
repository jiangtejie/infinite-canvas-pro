import localforage from "localforage";
import { getImageBlob, getProxyUrl, resolveImageUrl } from "@/services/image-storage";

export type RemixWork = {
    id: string;
    projectId: string;
    projectTitle: string;
    title: string;
    body: string;
    tags: string[];
    createdAt: string;
    images: Blob[];
};

const works = localforage.createInstance({ name: "infinite-canvas-works", storeName: "remix" });

export async function remixWorkId(projectId: string, finalKey: string) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([projectId, finalKey])));
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function listWorks(owner: string) {
    const prefix = `${encodeURIComponent(owner)}:`;
    const items: RemixWork[] = [];
    await works.iterate<RemixWork, void>((work, key) => {
        if (key.startsWith(prefix)) items.push(work);
    });
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function readImage({ storageKey, content }: { storageKey?: string; content?: string }) {
    if (storageKey?.startsWith("image:")) {
        const local = await getImageBlob(storageKey);
        if (local?.size) return local;
    }
    const url = await resolveImageUrl(storageKey || "", content || "");
    if (!url) throw new Error("配图不可用，请重新生成后定稿");
    const response = await fetch(getProxyUrl(url));
    const blob = await response.blob();
    if (!response.ok || !blob.size || !blob.type.startsWith("image/")) throw new Error("配图读取失败，未定稿");
    return blob;
}

export async function archiveWork(owner: string, finalKey: string, work: Omit<RemixWork, "id" | "createdAt" | "images">, sources: Parameters<typeof readImage>[0][], checkCurrent: () => void) {
    const id = await remixWorkId(work.projectId, finalKey);
    const key = `${encodeURIComponent(owner)}:${id}`;
    if (await works.getItem(key)) return;
    const images = await Promise.all(sources.map(readImage));
    checkCurrent();
    await works.setItem<RemixWork>(key, { ...work, id, createdAt: new Date().toISOString(), images });
}
