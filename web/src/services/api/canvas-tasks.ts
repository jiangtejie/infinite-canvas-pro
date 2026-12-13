import type { CanvasProject } from "@/app/(user)/canvas/stores/use-canvas-store";
import type { CanvasProjectDomain } from "@/app/(user)/canvas/types";
import { apiGet, apiPost, API_LONG_REQUEST_TIMEOUT_MS } from "@/services/api/request";
import { useUserStore } from "@/stores/use-user-store";

export type CanvasProjectSummary = {
    id: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    domain?: CanvasProjectDomain;
    nodeCount: number;
    connectionCount: number;
    previews?: Array<{ nodeId: string; nodeType: string; title?: string; content?: string; storageKey?: string }>;
    film?: { scenes: number; shots: number; videos: number };
    comic?: { pages: number; composed: number; missing: number; stage: string };
    storageKeys?: string[];
};

export async function listCanvasProjects(token: string) {
    return apiGet<CanvasProjectSummary[]>("/api/v1/canvas/projects", undefined, token);
}

export async function getCanvasProject(token: string, id: string) {
    return apiGet<CanvasProject>(`/api/v1/canvas/projects/${encodeURIComponent(id)}`, undefined, token);
}

export async function saveCanvasProject(
    token: string,
    project: CanvasProject,
) {
    // 保存只回存盘结果，不再把整份项目回显一遍。
    return apiPost<{ id: string; updatedAt: string }>(
        "/api/v1/canvas/projects",
        { data: project },
        token,
        API_LONG_REQUEST_TIMEOUT_MS,
    );
}

export async function syncCanvasProjects(
    token: string,
    projects: CanvasProject[],
) {
    return apiPost<{ ids: string[] }>(
        "/api/v1/canvas/projects/sync",
        { projects },
        token,
        API_LONG_REQUEST_TIMEOUT_MS,
    );
}

export async function stopCanvasTask(kind: "image" | "video" | "audio", id: string, workflow: boolean, source: "canvas" | "video-workbench" | "image-workbench" | "workflow" = "canvas") {
    const token = useUserStore.getState().token;
    if (!token) throw new Error("请先登录后再停止云端任务");
    return apiPost<{ stopped: boolean }>("/api/v1/canvas/tasks/stop", { kind, id, workflow, source }, token);
}

export async function deleteCanvasProjects(ids: string[]) {
    const token = useUserStore.getState().token;
    const projectIds = Array.from(
        new Set(ids.map((id) => id.trim()).filter(Boolean)),
    );
    if (!token || !projectIds.length) return;
    return apiPost<{ deleted: boolean }>(
        "/api/v1/canvas/projects/delete",
        { ids: projectIds },
        token,
    );
}
