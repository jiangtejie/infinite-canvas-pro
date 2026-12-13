import type { SeriesPromptDraft, SeriesRun } from "./creative-workflow-types";

type SeriesItemRef = Pick<SeriesPromptDraft, "adoptedId" | "adoptedMedia" | "resultIds">;

/** 采用候选：显式采用优先，否则使用第一条结果；晚到结果不会改写已采用项。 */
export function seriesAdoptedCandidate(item: SeriesItemRef): string | undefined {
    return item.adoptedId || item.resultIds?.[0];
}

/** 替换列表：显式采用、采用媒体和本项全部结果，按首次出现去重。 */
export function seriesItemCandidates(item: SeriesItemRef): string[] {
    return Array.from(new Set([item.adoptedId, item.adoptedMedia?.resultId, ...(item.resultIds || [])].filter((id): id is string => Boolean(id))));
}

/** 深度编辑往返校验用的制作项身份：采用图、任务与结果集合必须与进入图片工作台时一致。 */
export function seriesItemIdentity(item: SeriesItemRef & Pick<SeriesPromptDraft, "taskId">): string {
    return JSON.stringify([seriesAdoptedCandidate(item) || null, item.taskId || null, item.resultIds || []]);
}

export type SeriesDeliveryGapReason = "pending" | "failed" | "unknown" | "missing";
export type SeriesDeliveryGap = { id: string; number: number; title: string; reason: SeriesDeliveryGapReason };

export const seriesDeliveryGapLabels: Record<SeriesDeliveryGapReason, string> = {
    pending: "未提交",
    failed: "失败",
    unknown: "待核对",
    missing: "缺少可用图片",
};

/**
 * 整组交付缺口：待生成与运行中都按未提交，失败、待核对和成功但没有可解析采用图都要逐项定位。
 * `hasMedia` 由工作台结合会话结果、采用媒体和图片历史判断；省略时按采用图存在判断。
 */
export function seriesDeliveryGaps(items: SeriesPromptDraft[], hasMedia?: (item: SeriesPromptDraft) => boolean): SeriesDeliveryGap[] {
    return items.flatMap((item, index): SeriesDeliveryGap[] => {
        const base = { id: item.id, number: index + 1, title: item.title || `第 ${index + 1} 张` };
        if (item.status === "draft" || item.status === "running") return [{ ...base, reason: "pending" as const }];
        if (item.status === "failed") return [{ ...base, reason: "failed" as const }];
        if (item.status === "unknown") return [{ ...base, reason: "unknown" as const }];
        if (!seriesAdoptedCandidate(item)) return [{ ...base, reason: "missing" as const }];
        return hasMedia && !hasMedia(item) ? [{ ...base, reason: "missing" as const }] : [];
    });
}

export function seriesDeliveryGapText(gaps: SeriesDeliveryGap[]) {
    return gaps.map((gap) => `第 ${gap.number} 张 ${gap.title}（${seriesDeliveryGapLabels[gap.reason]}）`).join("；");
}

type SeriesFinalizeState = Pick<SeriesRun, "createdAt" | "items"> & Partial<Pick<SeriesRun, "finalized">>;

/**
 * 定稿签名：运行时间 + 有序制作项的 id、标题、提示词、采用图与采用媒体。
 * 调整顺序、改标题、改提示词或换采用图都会改变签名（zip 文件名取自标题）；仅锁定不改变内容，定稿保持有效。
 */
export function seriesFinalizeKey(run: Pick<SeriesRun, "createdAt" | "items">): string {
    return JSON.stringify([
        run.createdAt,
        run.items.map((item) => [
            item.id,
            item.title,
            item.prompt,
            seriesAdoptedCandidate(item) || "",
            item.adoptedMedia ? [item.adoptedMedia.resultId || "", item.adoptedMedia.storageKey || "", item.adoptedMedia.content || ""] : [],
        ]),
    ]);
}

export function isSeriesRunFinalized(run: SeriesFinalizeState): boolean {
    if (!run.finalized) return false;
    if (run.finalized.order.length !== run.items.length) return false;
    if (!run.finalized.order.every((id, index) => run.items[index]?.id === id)) return false;
    return run.finalized.finalKey === seriesFinalizeKey(run);
}

const invalidFileName = /[\\/:*?"<>|\u0000-\u001f]/g;

export function seriesSafeFilePart(text: string) {
    return (text || "").replace(invalidFileName, "-").replace(/\s+/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, 60) || "未命名";
}

function seriesImageExtension(mimeType = "image/png") {
    const ext = mimeType.split("/")[1]?.toLowerCase() || "";
    if (ext === "jpeg" || ext === "jpg") return "jpg";
    return ["png", "webp", "gif", "avif", "bmp", "svg"].includes(ext) ? ext : "png";
}

/** 定稿下载的文件名：补零序号 + 安全标题 + 实际图片扩展名。 */
export function seriesZipName(index: number, title: string, mimeType = "image/png") {
    return `${String(index + 1).padStart(2, "0")}-${seriesSafeFilePart(title)}.${seriesImageExtension(mimeType)}`;
}

export function seriesZipFileName(title: string) {
    return `${seriesSafeFilePart(title)}-系列.zip`;
}
