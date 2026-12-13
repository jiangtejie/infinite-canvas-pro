import type { SeriesPromptDraft } from "./creative-workflow-types";

export type SeriesAppendScope = "unfinished" | "selected" | "all";

export function canAppendSeriesPrompt(item: SeriesPromptDraft, busy: (id: string) => boolean, scope: SeriesAppendScope, selected: string[] = []) {
    if (item.status === "running" || item.status === "unknown" || busy(item.id)) return false;
    if (scope === "selected") return selected.includes(item.id);
    return scope === "all" || item.status !== "success";
}

export function appendSeriesPrompts(drafts: SeriesPromptDraft[], text: string, busy: (id: string) => boolean, scope: SeriesAppendScope = "unfinished", selected: string[] = []): SeriesPromptDraft[] {
    return drafts.map((item) => {
        if (!canAppendSeriesPrompt(item, busy, scope, selected)) return item;
        return { ...item, prompt: `${item.prompt.trim()}\n${text.trim()}`.trim(), status: item.status === "success" ? "draft" : item.status };
    });
}
