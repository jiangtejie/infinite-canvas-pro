import type { ComicPanelLayout } from "../types";

type TemplateInput = {
    format: "page" | "strip";
    direction: "rtl" | "ltr";
    panelCount: number;
    pageIndex: number;
};

function rowsOf(...counts: number[]) {
    return counts.map((count) => Array.from({ length: count }, () => 1));
}

const ROWS: Record<number, number[][][]> = {
    1: [rowsOf(1)],
    2: [rowsOf(2), rowsOf(1, 1)],
    3: [rowsOf(1, 2), rowsOf(2, 1)],
    4: [rowsOf(2, 2), rowsOf(1, 2, 1)],
    5: [rowsOf(1, 2, 2), rowsOf(2, 1, 2)],
    6: [rowsOf(2, 2, 2), rowsOf(1, 2, 1, 2)],
    7: [rowsOf(1, 2, 2, 2)],
    8: [rowsOf(2, 2, 2, 2)],
    9: [rowsOf(2, 2, 2, 3)],
};

function fallbackRows(count: number) {
    const columns = count <= 4 ? 2 : 3;
    return Array.from({ length: Math.ceil(count / columns) }, (_, index) => {
        const remaining = count - index * columns;
        return Array.from({ length: Math.min(columns, remaining) }, () => 1);
    });
}

function rowLayout(rows: number[][], direction: "rtl" | "ltr"): ComicPanelLayout[] {
    const margin = 0.035;
    const gap = 0.02;
    const rowHeight = (1 - margin * 2 - gap * (rows.length - 1)) / rows.length;
    return rows.flatMap((columns, rowIndex) => {
        const cellWidth = (1 - margin * 2 - gap * (columns.length - 1)) / columns.length;
        return columns.map((_, columnIndex) => {
            const leftIndex = direction === "rtl" ? columns.length - 1 - columnIndex : columnIndex;
            return {
                x: margin + leftIndex * (cellWidth + gap),
                y: margin + rowIndex * (rowHeight + gap),
                w: cellWidth,
                h: rowHeight,
            };
        });
    });
}

export function comicLayoutTemplateForPage({ format, direction, panelCount, pageIndex }: TemplateInput): ComicPanelLayout[] {
    if (!panelCount) return [];
    if (format === "strip") return rowLayout(Array.from({ length: panelCount }, () => [1]), "ltr");
    const variants = ROWS[panelCount] || [fallbackRows(panelCount)];
    return rowLayout(variants[pageIndex % variants.length] || variants[0]!, direction);
}
