import localforage from "localforage";
import { getImageBlob, getProxyUrl, resolveImageUrl } from "@/services/image-storage";

/** 定稿作品：用户确认时的文案、顺序、选定媒体与来源版本的独立快照。 */
export type Work = {
    id: string;
    kind: "image" | "series" | "graphic";
    scene?: "marketing" | "remix";
    lineageId: string;
    version: number;
    parentId?: string;
    source?: { type: "canvas" | "workflow" | "image"; id?: string; title?: string };
    prompt?: string;
    projectId: string;
    projectTitle: string;
    title: string;
    body: string;
    tags: string[];
    createdAt: string;
    images: Blob[];
};

export type WorkInput = Omit<Work, "id" | "createdAt" | "images" | "version">;

const works = localforage.createInstance({ name: "infinite-canvas-works", storeName: "remix" });

const ownerKey = (owner: string, id: string) => `${encodeURIComponent(owner)}:${id}`;

async function digest(value: unknown) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
    return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function digestBlob(blob: Blob) {
    const bytes = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
    return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function workId(lineageId: string, finalKey: string) {
    return digest([lineageId, finalKey]);
}

export async function listWorks(owner: string) {
    const prefix = `${encodeURIComponent(owner)}:`;
    const items: Work[] = [];
    await works.iterate<Work, void>((work, key) => {
        if (key.startsWith(prefix)) items.push(work);
    });
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function readWork(owner: string, id: string) {
    return works.getItem<Work>(ownerKey(owner, id));
}

/** 同一来源的全部版本，按版本号升序。 */
export async function listVersions(owner: string, lineageId: string) {
    return (await listWorks(owner)).filter(work => work.lineageId === lineageId).sort((a, b) => a.version - b.version);
}

async function nextVersion(owner: string, lineageId: string) {
    return (await listVersions(owner, lineageId)).reduce((max, work) => Math.max(max, work.version), 0) + 1;
}

const pendingSaves = new Map<string, Promise<unknown>>();

/** 同一作品来源的版本分配串行：有 Web Locks 时跨标签页加锁，否则仅在当前页面排队。 */
async function withLineageLock<T>(lineageId: string, run: () => Promise<T>): Promise<T> {
    const key = `infinite-canvas-works:${lineageId}`;
    if (globalThis.navigator?.locks) return navigator.locks.request(key, run);
    const task = (pendingSaves.get(key) || Promise.resolve()).catch(() => undefined).then(run);
    pendingSaves.set(key, task);
    try {
        return await task;
    } finally {
        if (pendingSaves.get(key) === task) pendingSaves.delete(key);
    }
}

async function readImage({ storageKey, content }: { storageKey?: string; content?: string }) {
    if (storageKey?.startsWith("image:")) {
        const local = await getImageBlob(storageKey);
        if (local?.size) return local;
    }
    const url = await resolveImageUrl(storageKey || "", content || "");
    if (!url) throw new Error("配图不可用，请重新生成后定稿");
    // 只剩 blob: 会话地址时直接读取，不经过图片代理，读到的仍必须是图片 Blob。
    const response = await fetch(url.startsWith("blob:") ? url : getProxyUrl(url));
    const blob = await response.blob();
    if (!response.ok || !blob.size || !blob.type.startsWith("image/")) throw new Error("配图读取失败，未定稿");
    return blob;
}

/** 定稿归档：同一来源和定稿签名的作品幂等；版本号在保存时按同来源已有最大版本加一。 */
export async function archiveWork(owner: string, finalKey: string, work: WorkInput, sources: Parameters<typeof readImage>[0][], checkCurrent: () => void) {
    const id = await workId(work.lineageId, finalKey);
    const key = ownerKey(owner, id);
    const existing = await works.getItem<Work>(key);
    if (existing) return existing;
    const images = await Promise.all(sources.map(readImage));
    checkCurrent();
    return withLineageLock(work.lineageId, async () => {
        const saved = await works.getItem<Work>(key);
        if (saved) return saved;
        const created: Work = { ...work, id, version: await nextVersion(owner, work.lineageId), createdAt: new Date().toISOString(), images };
        await works.setItem(key, created);
        return created;
    });
}

/** 从定稿另存新版本：可传入有序 sources 替换图片，不改动原作品；同一补丁与图片组合重复保存返回同一版本。 */
export async function saveWorkVariant(
    owner: string,
    originId: string,
    patch: { title: string; body: string; tags: string[] },
    sources?: Parameters<typeof readImage>[0][],
) {
    const origin = await readWork(owner, originId);
    if (!origin) throw new Error("原作品不存在，无法保存新版本");
    const images = sources ? await Promise.all(sources.map(readImage)) : [...origin.images];
    const id = await digest([origin.lineageId, [patch.title, patch.body, patch.tags, await Promise.all(images.map(digestBlob))]]);
    const key = ownerKey(owner, id);
    const existing = await works.getItem<Work>(key);
    if (existing) return existing;
    return withLineageLock(origin.lineageId, async () => {
        const saved = await works.getItem<Work>(key);
        if (saved) return saved;
        const variant: Work = {
            ...origin, id, parentId: origin.id, version: await nextVersion(owner, origin.lineageId),
            title: patch.title, body: patch.body, tags: patch.tags, createdAt: new Date().toISOString(), images,
        };
        await works.setItem(key, variant);
        return variant;
    });
}

/** 单图显式保存为作品；生成、同步和采用都不会自动调用。 */
export async function saveImageWork(owner: string, input: { title: string; prompt: string; image: { id: string; storageKey?: string; content?: string }; source?: Work["source"] }) {
    const lineageId = `image:${input.image.id}`;
    const finalKey = input.image.storageKey || `content:${await digest(input.image.content || "")}`;
    const id = await workId(lineageId, finalKey);
    const key = ownerKey(owner, id);
    const existing = await works.getItem<Work>(key);
    if (existing) return existing;
    const image = await readImage({ storageKey: input.image.storageKey, content: input.image.content });
    return withLineageLock(lineageId, async () => {
        const saved = await works.getItem<Work>(key);
        if (saved) return saved;
        const created: Work = {
            id, kind: "image", lineageId, version: await nextVersion(owner, lineageId),
            source: input.source || { type: "image", id: input.image.id },
            prompt: input.prompt,
            projectId: "", projectTitle: "", title: input.title || "生成图片", body: "", tags: [],
            createdAt: new Date().toISOString(), images: [image],
        };
        await works.setItem(key, created);
        return created;
    });
}
