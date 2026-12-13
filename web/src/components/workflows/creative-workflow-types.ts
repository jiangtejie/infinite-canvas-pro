import type { CanvasImageTask } from "@/services/api/image";
import type { AiConfig } from "@/stores/use-config-store";
import type { ReferenceImage } from "@/types/image";

export type WorkflowVariableType = "text" | "textarea" | "number" | "select" | "boolean";
export type WorkflowMode = "single_image" | "multi_image_series";

export type WorkflowVariable = {
    id: string;
    key: string;
    label: string;
    type: WorkflowVariableType;
    required: boolean;
    defaultValue: string;
    options: string[];
    placeholder?: string;
};

export type WorkflowGenerationConfig = Pick<
    AiConfig,
    "model" | "imageModel" | "imageChannelId" | "quality" | "size" | "count" | "apiMode" | "timeout" | "streamImages" | "streamPartialImages" | "responseFormatB64Json"
> & {
    systemPrompt: string;
    promptTemplate: string;
    negativePrompt: string;
};

export type WorkflowSeriesConfig = {
    targetCount: string;
    promptModel: string;
    promptChannelId: string;
    promptInstruction: string;
    reviewRequired: boolean;
    concurrency: string;
};

export type CreativeWorkflow = {
    id: string;
    ownerUserId?: string;
    scope: "private" | "public";
    editable?: boolean;
    mode: WorkflowMode;
    name: string;
    category: string;
    description: string;
    variables: WorkflowVariable[];
    config: WorkflowGenerationConfig;
    seriesConfig: WorkflowSeriesConfig;
    createdAt: number;
    updatedAt: number;
    lastRunAt?: number;
};

/** 显式采用或替换的候选媒体：记住图片历史 id、存储键和尺寸，回传时不再生成。 */
export type SeriesAdoptedMedia = {
    resultId?: string;
    storageKey?: string;
    content?: string;
    width?: number;
    height?: number;
    bytes?: number;
    mimeType?: string;
};

export type SeriesPromptDraft = {
    id: string;
    title: string;
    prompt: string;
    status: "draft" | "running" | "success" | "failed" | "unknown";
    taskId?: string;
    error?: string;
    resultIds?: string[];
    /** 锁定后批量生成、追加、重试和继续都跳过本项。 */
    locked?: boolean;
    /** 当前采用的结果；成功结算时未设置才写入。 */
    adoptedId?: string;
    /** 显式替换或深度编辑返回的采用媒体；优先于 adoptedId 展示和交付。 */
    adoptedMedia?: SeriesAdoptedMedia;
};

/** 系列运行实例冻结的模板字段：模板修改或删除不改变已开始的运行。 */
export type SeriesRunSnapshot = Pick<CreativeWorkflow, "name" | "category" | "description" | "mode" | "variables" | "config" | "seriesConfig">;

/** 定稿记录：finalKey 是当次有序制作项的内容签名，内容、顺序或采用图变化后失效。 */
export type SeriesRunFinalized = {
    at: number;
    finalKey: string;
    order: string[];
};

export type SeriesRun = {
    workflowId: string;
    snapshot: SeriesRunSnapshot;
    inputValues: Record<string, string>;
    references: ReferenceImage[];
    items: SeriesPromptDraft[];
    createdAt: number;
    updatedAt: number;
    finalized?: SeriesRunFinalized;
};

/** 系列制作项结算：taskId 必须与制作项当前任务一致，迟到或过期任务直接忽略。 */
export type SeriesItemSettle = {
    draftId: string;
    taskId: string;
    status: "success" | "failed";
    error?: string;
    resultIds?: string[];
};

export type WorkflowRunResult = {
    id: string;
    workflowId: string;
    workflowName: string;
    prompt: string;
    imageUrl: string;
    storageKey: string;
    width: number;
    height: number;
    bytes: number;
    mimeType: string;
    durationMs: number;
    createdAt: number;
};

export type WorkflowExternalTaskStart = {
    taskId: string;
    workflowId: string;
    workflowName: string;
    prompt: string;
    inputs: Record<string, string>;
    references: ReferenceImage[];
    model: string;
    apiMode: AiConfig["apiMode"];
    config: WorkflowGenerationConfig;
    count: number;
    startedAt: number;
};

export type WorkflowExternalTaskSuccess = {
    taskId: string;
    images: WorkflowRunResult[];
    durationMs: number;
    endedAt: number;
};

export type WorkflowExternalTaskFailure = {
    taskId: string;
    error: string;
    durationMs: number;
    endedAt: number;
};

export type WorkflowTask = {
    id: string;
    status: "running" | "success" | "failed";
    workflowId: string;
    workflowName: string;
    prompt: string;
    inputs: Record<string, string>;
    references: ReferenceImage[];
    model: string;
    apiMode: AiConfig["apiMode"];
    config: WorkflowGenerationConfig;
    count: number;
    startedAt: number;
    endedAt?: number;
    durationMs?: number;
    images: WorkflowRunResult[];
    error?: string;
    failedCount?: number;
    /** 核对卡：任务已提交但结果未知（或刷新后找不到任务记录），只提示核对，不允许直接重试。 */
    unknown?: boolean;
    seriesDraftId?: string;
    seriesWorkflowId?: string;
    seriesTitle?: string;
    seriesIndex?: number;
};

/** 会话内提交或刷新恢复的后端异步工作流任务：按父任务汇总各张图片日志的完成情况。 */
export type TrackedWorkflowTaskState = {
    remaining: number;
    images: WorkflowRunResult[];
    errors: string[];
    startedAt: number;
    seriesDraftId?: string;
    taskIds: string[];
};

export type ImageHistoryLog = {
    id: string;
    createdAt: number;
    title: string;
    prompt: string;
    time: string;
    model: string;
    config: WorkflowGenerationConfig & Partial<Pick<AiConfig, "channelMode" | "activeChannelId">>;
    references: ReferenceImage[];
    durationMs: number;
    successCount: number;
    failCount: number;
    imageCount: number;
    size: string;
    quality: string;
    status: "生成中" | "成功" | "失败";
    images: Array<{
        id: string;
        dataUrl: string;
        storageKey: string;
        durationMs: number;
        width: number;
        height: number;
        bytes: number;
        mimeType: string;
    }>;
    thumbnails: string[];
    errors: string[];
    categoryIds: string[];
    workflowId: string;
    workflowName: string;
    workflowInputs: Record<string, unknown>;
    task?: CanvasImageTask & { seriesDraftId?: string; seriesWorkflowId?: string };
    lastPolledAt?: number;
};

export type GenerationCategory = { id: string; name: string; createdAt: number };
