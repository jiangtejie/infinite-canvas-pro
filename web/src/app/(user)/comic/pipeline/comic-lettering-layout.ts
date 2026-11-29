import { nanoid } from "nanoid";

import type { ComicLetterElement, ComicLetterKind, ComicPage } from "../types";
import { comicPanelRect } from "../utils/comic-project";
import { defaultComicLetterTemplate, fitComicLetterWidth } from "@/app/(user)/canvas/utils/comic-lettering";

type LetteringOptions = { format: "page" | "strip"; direction: "rtl" | "ltr" };

function dialogueLines(value: string) {
    return value.split(/\n+/).map((line) => line.replace(/^[^：:]{1,12}[：:]\s*/, "").trim()).filter(Boolean);
}

function panelOrder(page: ComicPage, direction: "rtl" | "ltr") {
    return [...page.panels].sort((left, right) => {
        const leftIndex = page.panels.indexOf(left);
        const rightIndex = page.panels.indexOf(right);
        const leftRect = comicPanelRect(page, left, leftIndex);
        const rightRect = comicPanelRect(page, right, rightIndex);
        if (Math.abs(leftRect.y - rightRect.y) > 0.001) return leftRect.y - rightRect.y;
        return direction === "rtl" ? rightRect.x - leftRect.x : leftRect.x - rightRect.x;
    });
}

export function buildComicPageLetters(page: ComicPage, options: LetteringOptions): ComicLetterElement[] {
    const fontSize = options.format === "strip" ? 0.028 : 0.022;
    const letters: ComicLetterElement[] = [];
    for (const panel of panelOrder(page, options.direction)) {
        const rect = comicPanelRect(page, panel, page.panels.indexOf(panel));
        const entries: Array<{ kind: ComicLetterKind; text: string }> = [
            ...dialogueLines(panel.dialogue).map((text) => ({ kind: "speech" as const, text })),
            ...dialogueLines(panel.caption).map((text) => ({ kind: "caption" as const, text })),
            ...dialogueLines(panel.sfx).map((text) => ({ kind: "sfx" as const, text })),
        ];
        let offset = rect.h * 0.08;
        for (const entry of entries) {
            const width = Math.min(rect.w * 0.86, Math.max(0.15, fitComicLetterWidth(entry.text, fontSize)));
            const height = fontSize * (1 + Math.ceil(entry.text.length / 10)) * 1.35;
            const y = Math.min(rect.y + rect.h * 0.92 - height, rect.y + offset);
            letters.push({
                id: nanoid(),
                kind: entry.kind,
                text: entry.text,
                x: Math.max(0, Math.min(1 - width, rect.x + (rect.w - width) / 2)),
                y: Math.max(0, y),
                width,
                fontSize,
                align: "center",
                tail: "none",
                template: defaultComicLetterTemplate(entry.kind),
                panelId: panel.id,
                source: "ai",
            });
            offset += height + fontSize * 0.6;
        }
    }
    return letters;
}
