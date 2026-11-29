import type { ComicPipelineBrief, ComicPipelineImageConfig, ComicPipelineState } from "../types";

export function estimateComicImages(targetPages: number, autoCharacterPortraits: boolean) {
    return Math.round(targetPages * 4.5) + (autoCharacterPortraits ? 6 : 0);
}

export function createComicPipelineState(brief: ComicPipelineBrief, imageConfig: ComicPipelineImageConfig): ComicPipelineState {
    const estimated = estimateComicImages(brief.targetPages, brief.autoCharacterPortraits);
    return {
        phase: "planning",
        brief,
        imageConfig,
        budget: { estimatedImages: estimated, maxImages: estimated, usedImages: 0 },
        updatedAt: new Date().toISOString(),
    };
}
