import type { SeriesPromptDraft } from "./creative-workflow-types";

export type SeriesAppendScope = "unfinished" | "selected" | "all";

export function canAppendSeriesPrompt(item: SeriesPromptDraft, busy: (id: string) => boolean, scope: SeriesAppendScope, selected: string[] = []) {
    if (item.locked || item.status === "running" || item.status === "unknown" || busy(item.id)) return false;
    if (scope === "selected") return selected.includes(item.id);
    return scope === "all" || item.status !== "success";
}

export type SeriesAppendTargets = { ids: string[]; lockedIds: string[] };

/** 显式选中范围内有锁定项时整体阻断，交给调用方提示先解锁，不静默跳过。 */
export function resolveSeriesAppendTargets(drafts: SeriesPromptDraft[], busy: (id: string) => boolean, scope: SeriesAppendScope, selected: string[] = []): SeriesAppendTargets {
    return {
        ids: drafts.filter((item) => canAppendSeriesPrompt(item, busy, scope, selected)).map((item) => item.id),
        lockedIds: scope === "selected" ? drafts.filter((item) => item.locked && selected.includes(item.id)).map((item) => item.id) : [],
    };
}

export function appendSeriesPrompts(drafts: SeriesPromptDraft[], text: string, busy: (id: string) => boolean, scope: SeriesAppendScope = "unfinished", selected: string[] = []): SeriesPromptDraft[] {
    return drafts.map((item) => {
        if (!canAppendSeriesPrompt(item, busy, scope, selected)) return item;
        return { ...item, prompt: `${item.prompt.trim()}\n${text.trim()}`.trim(), status: item.status === "success" ? "draft" : item.status };
    });
}
