import axios from "axios";

import { uploadMediaFile } from "@/services/file-storage";
import type { AiConfig } from "@/stores/use-config-store";
import type { ReferenceImage } from "@/types/image";
import type { ReferenceAudio, ReferenceVideo } from "@/types/media";

import { aiApiUrl, aiHeaders } from "../ai-request";
import { normalizeVideoResponse } from "./response";
import { VideoRequestError, type VideoResponse } from "./types";

export type TeamorouterRemoteTask = VideoResponse & { object?: string; expires_at?: number; completed_at?: number; prompt?: string };
export type TeamorouterRemotePage = { tasks: TeamorouterRemoteTask[]; nextCursor: string; hasMore: boolean };
export type TeamorouterRemoteRequest = {
    prompt: string;
    model: string;
    negativePrompt: string;
    seconds: string;
    size: string;
    aspectRatio: string;
    resolution: string;
    audio?: boolean;
    references: ReferenceImage[];
    videoReferences: ReferenceVideo[];
    audioReferences: ReferenceAudio[];
    firstFrame: ReferenceImage | null;
    lastFrame: ReferenceImage | null;
};

function record(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function text(...values: unknown[]) {
    return values.find((value): value is string => typeof value === "string" && Boolean(value.trim()))?.trim() || "";
}

function urls(...values: unknown[]) {
    return values.flatMap((value) => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && Boolean(item.trim())) : []);
}

function upstreamErrorText(payload: unknown) {
    const root = record(payload);
    const error = root.error;
    return text(record(error).message, typeof error === "string" ? error : "", root.msg, root.message);
}

function unwrapTeamorouterEnvelope<T>(payload: T): T {
    const root = record(payload);
    if (typeof root.code === "number") {
        if (root.code !== 0) throw new VideoRequestError(upstreamErrorText(payload) || "远端请求失败", payload);
        return (root.data ?? payload) as T;
    }
    return payload;
}

async function teamorouterRequest<T>(request: () => Promise<{ data: T }>, fallback: string): Promise<T> {
    try {
        return unwrapTeamorouterEnvelope((await request()).data);
    } catch (error) {
        if (error instanceof VideoRequestError) throw error;
        if (axios.isAxiosError(error)) throw new VideoRequestError(upstreamErrorText(error.response?.data) || error.message || fallback, error.response?.data);
        throw new VideoRequestError(error instanceof Error ? error.message : fallback, error);
    }
}

function delay(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function image(url: string, name: string): ReferenceImage {
    return { id: `${name}-${url.slice(-24)}`, name, type: url.startsWith("data:") ? "image/png" : "image/*", dataUrl: url, url: url.startsWith("http") ? url : undefined };
}

export function parseTeamorouterRemoteRequest(payload: unknown, task: TeamorouterRemoteTask): TeamorouterRemoteRequest {
    const root = record(record(payload).data ?? payload);
    const body = record(root.request ?? root.body ?? root.input ?? root.parameters ?? root);
    const prompt = text(body.prompt, body.text, task.prompt);
    const imageUrls = urls(body.reference_image_urls);
    const firstUrl = text(record(body.input_reference).image_url, body.image_url);
    const lastUrl = text(body.end_image_url);
    return {
        prompt,
        model: text(body.model, task.model),
        negativePrompt: text(body.negative_prompt),
        seconds: text(body.seconds, body.duration).replace(/s$/i, ""),
        size: text(body.size),
        aspectRatio: text(body.aspect_ratio),
        resolution: text(body.resolution),
        audio: typeof body.audio === "boolean" ? body.audio : undefined,
        references: imageUrls.map((url, index) => image(url, `参考图${index + 1}`)),
        videoReferences: urls(body.reference_video_urls).map((url, index) => ({ id: `ref-video-${index}`, name: `参考视频${index + 1}`, type: "video/mp4", url })),
        audioReferences: urls(body.reference_audio_urls).map((url, index) => ({ id: `ref-audio-${index}`, name: `参考音频${index + 1}`, type: "audio/mpeg", url })),
        firstFrame: firstUrl ? image(firstUrl, "首帧") : null,
        lastFrame: lastUrl ? image(lastUrl, "尾帧") : null,
    };
}

export type TeamorouterConversation = { id: string; title: string; queueIds: string[]; parentIds: string[]; createdAt?: number; updatedAt?: number };
export type TeamorouterConversationPage = { items: TeamorouterConversation[]; nextCursor: string; hasMore: boolean };

function conversation(value: unknown): TeamorouterConversation {
    const item = record(value);
    return {
        id: text(item.id, item.conversation_id),
        title: text(item.title, item.name) || "未命名会话",
        queueIds: urls(item.queue_ids, item.queueIds, item.video_ids, item.videos),
        parentIds: urls(item.parent_ids, item.parentIds),
        createdAt: typeof item.created_at === "number" ? item.created_at : undefined,
        updatedAt: typeof item.updated_at === "number" ? item.updated_at : undefined,
    };
}

export function parseTeamorouterConversations(payload: unknown): TeamorouterConversationPage {
    const outer = record(payload);
    const root = Array.isArray(outer.data) ? outer : record(outer.data ?? payload);
    const list = Array.isArray(payload) ? payload : Array.isArray(root.data) ? root.data : Array.isArray(root.conversations) ? root.conversations : [];
    return { items: list.map(conversation).filter((item) => item.id), nextCursor: text(root.last_id, root.next_cursor), hasMore: root.has_more === true };
}

export async function listTeamorouterConversations(config: AiConfig, model: string, cursor = "") {
    const params = new URLSearchParams({ model, limit: "50" });
    if (cursor) params.set("cursor", cursor);
    const payload = await teamorouterRequest(() => axios.get(aiApiUrl(config, `/videos/conversations?${params.toString()}`), { headers: aiHeaders(config) }), "读取会话失败");
    return parseTeamorouterConversations(payload);
}

export async function createTeamorouterConversation(config: AiConfig, model: string, input: { id: string; title: string; queueIds?: string[] }) {
    const payload = await teamorouterRequest(() => axios.post(aiApiUrl(config, `/videos/conversations?model=${encodeURIComponent(model)}`), { id: input.id, title: input.title, queue_ids: input.queueIds || [] }, { headers: aiHeaders(config) }), "创建会话失败");
    const root = record(payload);
    const created = record(root.conversation ?? root.data ?? root);
    return conversation(created.id ? created : { id: input.id, title: input.title, queue_ids: input.queueIds || [] });
}

export async function renameTeamorouterConversation(config: AiConfig, model: string, id: string, title: string) {
    await teamorouterRequest(() => axios.patch(aiApiUrl(config, `/videos/conversations/${encodeURIComponent(id)}?model=${encodeURIComponent(model)}`), { title }, { headers: aiHeaders(config) }), "重命名会话失败");
}

export async function archiveTeamorouterConversation(config: AiConfig, model: string, id: string) {
    await teamorouterRequest(() => axios.delete(aiApiUrl(config, `/videos/conversations/${encodeURIComponent(id)}?model=${encodeURIComponent(model)}`), { headers: aiHeaders(config) }), "归档会话失败");
}

export function teamorouterRemoteContentUrl(config: AiConfig, model: string, id: string) {
    return aiApiUrl(config, `/videos/${encodeURIComponent(id)}/content?model=${encodeURIComponent(model)}&variant=video`);
}

export async function listTeamorouterRemoteTasks(config: AiConfig, model: string, after = ""): Promise<TeamorouterRemotePage> {
    const params = new URLSearchParams({ model, limit: "20", order: "desc" });
    if (after) params.set("after", after);
    const payload = await teamorouterRequest(() => axios.get(aiApiUrl(config, `/videos?${params.toString()}`), { headers: aiHeaders(config) }), "读取远端任务失败");
    const outer = record(payload);
    const root = Array.isArray(outer.data) ? outer : record(outer.data ?? payload);
    const tasks = (Array.isArray(root.data) ? root.data : []).map((item) => normalizeVideoResponse(item) as TeamorouterRemoteTask);
    return { tasks, nextCursor: text(root.last_id), hasMore: root.has_more === true };
}

export async function getTeamorouterRemoteRequest(config: AiConfig, model: string, id: string) {
    return teamorouterRequest(() => axios.get(aiApiUrl(config, `/videos/${encodeURIComponent(id)}/request?model=${encodeURIComponent(model)}`), { headers: aiHeaders(config) }), "读取远端参数失败");
}

export async function deleteTeamorouterRemoteTask(config: AiConfig, model: string, id: string) {
    await teamorouterRequest(() => axios.delete(aiApiUrl(config, `/videos/${encodeURIComponent(id)}?model=${encodeURIComponent(model)}`), { headers: aiHeaders(config) }), "删除远端任务失败");
}

async function fetchTeamorouterRemoteContent(config: AiConfig, model: string, id: string) {
    const url = teamorouterRemoteContentUrl(config, model, id);
    for (let attempt = 0; attempt < 3; attempt += 1) {
        const response = await fetch(url, { headers: aiHeaders(config) });
        if (response.status === 409 && attempt < 2) {
            await delay(1500 * (attempt + 1));
            continue;
        }
        if (response.status === 409) throw new VideoRequestError("视频仍未完成，请稍后刷新");
        if (response.status === 404) throw new VideoRequestError("视频已过期、删除或不可访问");
        if (!response.ok) throw new VideoRequestError(`视频下载失败：${response.status}`);
        const blob = await response.blob();
        if (blob.type.includes("json")) {
            const payload: unknown = await blob.text().then((text) => JSON.parse(text)).catch(() => null);
            throw new VideoRequestError(upstreamErrorText(payload) || "视频下载失败", payload);
        }
        if (!blob.size || blob.type.startsWith("text/")) throw new VideoRequestError("视频下载失败");
        return blob;
    }
    throw new VideoRequestError("视频仍未完成，请稍后刷新");
}

export async function downloadTeamorouterRemoteVideo(config: AiConfig, model: string, id: string) {
    const blob = await fetchTeamorouterRemoteContent(config, model, id);
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = `teamo-${id}.mp4`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    try {
        return await uploadMediaFile(blob, "generated-video", `teamorouter-remote:${model}:${id}`);
    } catch {
        return null;
    }
}
