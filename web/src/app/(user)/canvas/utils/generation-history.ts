import localforage from "localforage";
import { getMediaBlob } from "@/services/file-storage";
import { getImageBlob } from "@/services/image-storage";
import type { CanvasImageTask } from "@/services/api/image";
import { canvasImageTaskURLs, canvasTaskFailed, canvasTaskUnknown } from "../[id]/lib/canvas-task-helpers";

export type CanvasHistoryItem = {
    id: string;
    kind: "image" | "video";
    createdAt: string;
    projectId: string;
    projectTitle: string;
    prompt: string;
    model: string;
    blob: Blob;
    size?: string;
    duration?: number;
};

type Context = Omit<CanvasHistoryItem, "id" | "createdAt" | "blob" | "kind"> & { kind?: CanvasHistoryItem["kind"] };
type Result = Partial<Pick<CanvasImageTask, "status" | "image_url" | "image_urls" | "imageStorage" | "url" | "storageKey" | "prompt" | "model">> & {
    id: string; task_id?: string; video_id?: string; video_url?: string; audio_url?: string; seconds?: string; size?: string; width?: number; height?: number;
};
const prefix = (owner: string) => `canvas-history:${encodeURIComponent(owner)}:`;
const writing = new Set<string>();

export async function listCanvasHistory(owner: string): Promise<CanvasHistoryItem[]> {
    const start = prefix(owner);
    const keys = (await localforage.keys()).filter(key => key.startsWith(start));
    const items = await Promise.all(keys.map(key => localforage.getItem<CanvasHistoryItem>(key)));
    return items.filter((item): item is CanvasHistoryItem => !!item).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function recordCanvasTask(owner: string, context: Context, task: Result) {
    if (task.audio_url || canvasTaskFailed(task.status) || canvasTaskUnknown(task.status)) return;
    const kind = task.video_url ? "video" : task.image_url || task.image_urls?.length ? "image" : context.kind;
    const taskId = kind === "video" ? task.task_id || task.video_id || task.id : task.id;
    if (!taskId) return;
    if (!kind) return;
    const urls = kind === "image" ? canvasImageTaskURLs(task) : [task.video_url || task.url];
    const createdAt = new Date().toISOString();
    await Promise.all(urls.map(async (url, index) => {
        if (!url) return;
        const id = [context.projectId, kind, taskId, String(index)].map(encodeURIComponent).join(":");
        const key = prefix(owner) + id;
        if (writing.has(key)) return;
        writing.add(key);
        try {
            if (await localforage.getItem(key)) return;
            const storageKey = task.imageStorage?.find(image => image?.url === url)?.storageKey || (!index && task.storageKey);
            let blob = storageKey ? await (kind === "image" ? getImageBlob : getMediaBlob)(storageKey) : null;
            if (!blob) {
                const response = await fetch(url);
                if (!response.ok) return;
                blob = await response.blob();
            }
            if (!blob.size) return;
            await localforage.setItem<CanvasHistoryItem>(key, {
                ...context, id, kind, createdAt, blob,
                prompt: context.prompt || task.prompt || "", model: task.model || context.model,
                size: task.size || context.size || (task.width && task.height ? `${task.width}x${task.height}` : undefined),
                duration: kind === "video" ? Number(task.seconds) || context.duration : undefined,
            });
        } catch {
            // 历史是独立副本，下载失败或配额不足不影响原任务。
        } finally {
            writing.delete(key);
        }
    }));
}
