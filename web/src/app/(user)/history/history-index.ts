import type { GenerationLog as ImageLog } from "../image/history";
import type { GenerationLog as VideoLog } from "../video/history";
import type { CanvasHistoryItem } from "../canvas/utils/generation-history";

export type HistoryMedia = { url?: string; blob?: Blob; storageKey?: string; width?: number; height?: number; bytes?: number; mimeType?: string };
export type HistoryItem = {
    key: string; kind: "image" | "video"; source: string; createdAt: number; prompt: string; model: string;
    projectId?: string; projectTitle?: string; media: HistoryMedia[]; reuse: string;
};

export function historyIndex(images: ImageLog[], videos: VideoLog[], snapshots: CanvasHistoryItem[]) {
    const items: HistoryItem[] = [];
    for (const log of images) {
        if (!log.images.length) continue;
        items.push({ key: `image:${log.id}`, kind: "image", source: "AI 生图", createdAt: log.createdAt, prompt: log.prompt, model: log.model,
            media: log.images.map(image => ({ ...image, url: image.dataUrl })), reuse: `/image?reuse=${encodeURIComponent(log.id)}` });
    }
    for (const log of videos) {
        if (!log.video) continue;
        items.push({ key: `video:${log.id}`, kind: "video", source: "AI 视频", createdAt: log.createdAt, prompt: log.prompt, model: log.model,
            media: [log.video], reuse: `/video?reuse=${encodeURIComponent(log.id)}` });
    }
    for (const item of snapshots) {
        items.push({ key: `canvas:${item.id}`, kind: item.kind, source: "画布", createdAt: Date.parse(item.createdAt), prompt: item.prompt, model: item.model,
            projectId: item.projectId, projectTitle: item.projectTitle, media: [{ blob: item.blob }], reuse: `/${item.kind}?canvasHistory=${encodeURIComponent(item.id)}` });
    }
    return items.sort((a, b) => b.createdAt - a.createdAt);
}

export function filterHistory(items: HistoryItem[], kind: string, source: string, since: number) {
    return items.filter(item => (!kind || item.kind === kind) && (!source || item.source === source) && item.createdAt >= since);
}
