"use client";

import { accountScopedStore } from "@/lib/account-storage";
import type { CanvasSidePanelState } from "../stores/use-canvas-store";
import type { ViewportTransform } from "../types";
import type { CanvasAssistantLayout } from "./canvas-assistant-layout";

export type CanvasPrefs = {
    viewport?: ViewportTransform;
    sidePanel?: CanvasSidePanelState;
    agentPanel?: CanvasSidePanelState;
    assistantLayout?: CanvasAssistantLayout;
};

let prefsStore: ReturnType<typeof accountScopedStore> | null = null;
const pendingWrites = new Map<string, Promise<void>>();

function store() {
    prefsStore ||= accountScopedStore("canvas_prefs");
    return prefsStore;
}

export async function loadCanvasPrefs(projectId: string): Promise<CanvasPrefs | null> {
    if (!projectId) return null;
    return (await store().getItem<CanvasPrefs>(projectId).catch(() => null)) ?? null;
}

/** 串行写同一项目的偏好：viewport 与面板两个防抖同时触发时不能互相覆盖。 */
export function saveCanvasPrefs(projectId: string, patch: CanvasPrefs) {
    if (!projectId) return Promise.resolve();
    const previous = pendingWrites.get(projectId) ?? Promise.resolve();
    const next = previous
        .then(async () => {
            const current = (await store().getItem<CanvasPrefs>(projectId).catch(() => null)) ?? {};
            await store().setItem(projectId, { ...current, ...patch });
        })
        .catch(() => undefined)
        .finally(() => {
            if (pendingWrites.get(projectId) === next) pendingWrites.delete(projectId);
        });
    pendingWrites.set(projectId, next);
    return next;
}

export async function deleteCanvasPrefs(ids: string[]) {
    await Promise.all(ids.map((id) => store().removeItem(id).catch(() => undefined)));
}
