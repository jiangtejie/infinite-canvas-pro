"use client";

export function fitNodeSize(width: number, height: number, maxWidth = 640, maxHeight = 640) {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    const scale = Math.min(1, maxWidth / w, maxHeight / h);
    return { width: w * scale, height: h * scale };
}

const SOURCE_PREVIEW_MAX_WIDTH = 488;
const SOURCE_PREVIEW_MAX_HEIGHT = 400;
const SOURCE_NODE_MIN_WIDTH = 280;
const SOURCE_NODE_CHROME_HEIGHT = 100;

export function fitSourceNodeSize(width: number, height: number) {
    const preview = fitNodeSize(width, height, SOURCE_PREVIEW_MAX_WIDTH, SOURCE_PREVIEW_MAX_HEIGHT);
    return {
        width: Math.round(Math.max(SOURCE_NODE_MIN_WIDTH, preview.width + 32)),
        height: Math.round(preview.height + SOURCE_NODE_CHROME_HEIGHT),
    };
}

/**
 * 连线建点时沿用上游尺寸：直接取上游节点的画面尺寸（已选画幅时按该比例微调），
 * 只做过大时的等比收缩，不再缩到固定基准。
 */
export function inheritNodeSize(source: { width: number; height: number }, ratioSize?: string | null) {
    const width = Math.round(source.width);
    const height = Math.round(source.height);
    if (!width || !height) return null;
    const sized = ratioSize ? nodeSizeFromRatio(ratioSize, width, height) : null;
    const fitted = fitNodeSize(sized?.width ?? width, sized?.height ?? height, 1600, 1600);
    return { width: Math.round(fitted.width), height: Math.round(fitted.height) };
}

/** 在上游比例能对上某个画幅选项时返回该选项（相对误差内取最接近的），用于让生成比例跟上游一致。 */
export function matchSizeOption(ratio: number, options: ReadonlyArray<{ value: string; width: number; height: number }>, tolerance = 0.012) {
    if (!Number.isFinite(ratio) || ratio <= 0) return null;
    let best: { value: string; diff: number } | null = null;
    for (const option of options) {
        if (!option.width || !option.height) continue;
        const diff = Math.abs(option.width / option.height - ratio) / ratio;
        if (diff > tolerance) continue;
        if (!best || diff < best.diff) best = { value: option.value, diff };
    }
    return best?.value ?? null;
}

export function nodeSizeFromRatio(size: string, baseWidth: number, baseHeight: number) {
    const match = size?.match(/^(\d+)(?:x|:)(\d+)/);
    if (!match) return null;
    const width = Number(match[1]);
    const height = Number(match[2]);
    const ratio = width / Math.max(1, height);
    if (ratio < 0.25 || ratio > 4) return { width: baseWidth, height: baseHeight };
    return ratio >= baseWidth / baseHeight ? { width: baseWidth, height: baseWidth / ratio } : { width: baseHeight * ratio, height: baseHeight };
}
