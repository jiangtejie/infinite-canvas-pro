import { nanoid } from "nanoid";

import type { ComicFormat, ComicLetterElement, ComicLetterKind, ComicPage, ComicPanelLayout } from "../types";
import { comicPageCompositionSize, comicPanelRect } from "../utils/comic-project";
import { defaultComicLetterTemplate, fitComicLetterWidth } from "@/app/(user)/canvas/utils/comic-lettering";

type LetteringOptions = { format: "page" | "strip"; direction: "rtl" | "ltr" };
type LetterEntry = { kind: ComicLetterKind; text: string };

const BASE_FONT_SIZE: Record<ComicFormat, number> = { page: 0.022, strip: 0.028 };
const MIN_FONT_SIZE: Record<ComicFormat, number> = { page: 0.012, strip: 0.014 };
const LINE_HEIGHT = 1.35;
const BUBBLE_WIDTH_RATIO = 0.86;
const PANEL_SAFE_RATIO = 0.84;
const PANEL_INSET_RATIO = 0.06;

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

function textUnits(value: string) {
    return [...value].reduce((total, char) => total + (char.charCodeAt(0) < 256 ? 0.56 : 1), 0);
}

/** 与 drawComicLettering 一致：字体相对页宽，气泡高度需按页高换算。 */
function letterHeight(text: string, kind: ComicLetterKind, width: number, fontSize: number, aspect: number) {
    const template = defaultComicLetterTemplate(kind);
    const oval = template === "oval" || template === "cloud";
    const paddingX = oval ? fontSize : fontSize * 0.55;
    const paddingY = kind === "sfx" ? 0 : oval ? fontSize * 0.8 : fontSize * 0.55;
    const usable = Math.max(fontSize, width - paddingX * 2);
    const lines = text
        .split("\n")
        .reduce((total, line) => total + Math.max(1, Math.ceil((textUnits(line) * fontSize) / usable - 1e-6)), 0);
    return (lines * LINE_HEIGHT * fontSize + paddingY * 2) * aspect;
}

function measurePanel(entries: LetterEntry[], rect: ComicPanelLayout, format: ComicFormat, fontSize: number) {
    const size = comicPageCompositionSize(format);
    const aspect = size.width / size.height;
    const gap = fontSize * 0.6 * aspect;
    const bubbles = entries.map((entry) => {
        const width = Math.min(rect.w * BUBBLE_WIDTH_RATIO, Math.max(0.15, fitComicLetterWidth(entry.text, fontSize)));
        return { ...entry, width, height: letterHeight(entry.text, entry.kind, width, fontSize, aspect) };
    });
    const total = bubbles.reduce((sum, bubble, index) => sum + bubble.height + (index ? gap : 0), 0);
    return { fontSize, gap, bubbles, total, safe: rect.h * PANEL_SAFE_RATIO };
}

function fitPanel(entries: LetterEntry[], rect: ComicPanelLayout, format: ComicFormat) {
    const floor = MIN_FONT_SIZE[format];
    let measured = measurePanel(entries, rect, format, BASE_FONT_SIZE[format]);
    for (let step = 0; step < 16 && measured.total > measured.safe + 1e-9 && measured.fontSize > floor; step += 1) {
        measured = measurePanel(entries, rect, format, Math.max(floor, measured.fontSize * (measured.safe / measured.total)));
    }
    if (measured.total > measured.safe + 1e-9 && measured.fontSize > floor) measured = measurePanel(entries, rect, format, floor);
    return measured;
}

function placeBubbles(measured: ReturnType<typeof measurePanel>, rect: ComicPanelLayout) {
    const top = rect.y + rect.h * PANEL_INSET_RATIO;
    const bottom = rect.y + rect.h * (1 - PANEL_INSET_RATIO);
    const minStep = Math.max(0.002, measured.gap * 0.5);
    let cursor = top;
    let previous = Number.NEGATIVE_INFINITY;
    return measured.bubbles.map((bubble) => {
        let y = Math.max(cursor, previous + minStep);
        if (y + bubble.height > bottom) y = Math.max(top, bottom - bubble.height);
        if (y <= previous) y = previous + minStep;
        y = Math.max(top, Math.min(y, rect.y + rect.h - minStep));
        if (y <= previous) y = previous + minStep;
        previous = y;
        cursor = y + bubble.height + measured.gap;
        return y;
    });
}

export function buildComicPageLetters(page: ComicPage, options: LetteringOptions): ComicLetterElement[] {
    const letters: ComicLetterElement[] = [];
    for (const panel of panelOrder(page, options.direction)) {
        const rect = comicPanelRect(page, panel, page.panels.indexOf(panel));
        const entries: LetterEntry[] = [
            ...dialogueLines(panel.dialogue).map((text) => ({ kind: "speech" as const, text })),
            ...dialogueLines(panel.caption).map((text) => ({ kind: "caption" as const, text })),
            ...dialogueLines(panel.sfx).map((text) => ({ kind: "sfx" as const, text })),
        ];
        if (!entries.length) continue;
        const measured = fitPanel(entries, rect, options.format);
        const ys = placeBubbles(measured, rect);
        measured.bubbles.forEach((bubble, index) => {
            letters.push({
                id: nanoid(),
                kind: bubble.kind,
                text: bubble.text,
                x: Math.max(0, Math.min(1 - bubble.width, rect.x + (rect.w - bubble.width) / 2)),
                y: ys[index]!,
                width: bubble.width,
                fontSize: measured.fontSize,
                align: "center",
                tail: "none",
                template: defaultComicLetterTemplate(bubble.kind),
                panelId: panel.id,
                source: "ai",
            });
        });
    }
    return letters;
}
