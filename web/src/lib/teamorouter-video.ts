import { normalizeSeedanceRatio } from "@/lib/seedance-video";
import { channelIdForActiveModel, localChannelForActiveModel, type AiConfig } from "@/stores/use-config-store";
import type { ReferenceImage } from "@/types/image";
import type { ReferenceAudio, ReferenceVideo } from "@/types/media";

export type TeamorouterVideoModelSpec = {
    name?: string;
    durations: string[];
    resolutions: string[];
    aspectRatios: string[];
    promptCharacterLimit?: number;
    modelType?: string;
    imageInput: boolean;
    videoInput: boolean;
    audioInput: boolean;
    audio: boolean;
    audioConfigurable: boolean;
    endImageInput: boolean;
    referenceImages: boolean;
};

export type TeamorouterVideoModelSpecs = Record<string, TeamorouterVideoModelSpec>;

export type RawTeamorouterVideoModelSpec = {
    name?: string;
    constraints?: {
        durations?: string[];
        resolutions?: string[];
        aspect_ratios?: string[];
        prompt_character_limit?: number;
        model_type?: string;
        image_input?: boolean;
        video_input?: boolean;
        audio_input?: boolean;
        audio?: boolean;
        audio_configurable?: boolean;
        end_image_input?: boolean;
        reference_images?: boolean;
    };
};

export function normalizeTeamorouterVideoModelSpec(raw: RawTeamorouterVideoModelSpec = {}): TeamorouterVideoModelSpec {
    const constraints = raw.constraints || {};
    return {
        name: raw.name?.trim() || undefined,
        durations: Array.isArray(constraints.durations) ? constraints.durations : [],
        resolutions: Array.isArray(constraints.resolutions) ? constraints.resolutions : [],
        aspectRatios: Array.isArray(constraints.aspect_ratios) ? constraints.aspect_ratios : [],
        promptCharacterLimit: Number(constraints.prompt_character_limit) || undefined,
        modelType: constraints.model_type || undefined,
        imageInput: constraints.image_input === true,
        videoInput: constraints.video_input === true,
        audioInput: constraints.audio_input === true,
        audio: constraints.audio === true,
        audioConfigurable: constraints.audio_configurable === true,
        endImageInput: constraints.end_image_input === true,
        referenceImages: constraints.reference_images === true,
    };
}

export function normalizeTeamorouterRawVideoModelSpecs(value: unknown): TeamorouterVideoModelSpecs {
    if (!value || typeof value !== "object") return {};
    return Object.fromEntries(Object.entries(value as Record<string, RawTeamorouterVideoModelSpec>).filter(([model]) => Boolean(model)).map(([model, raw]) => [model, normalizeTeamorouterVideoModelSpec(raw)]));
}

export function teamorouterVideoSpec(config: AiConfig, model: string) {
    const channelId = channelIdForActiveModel(config);
    const channel = config.channelMode === "remote"
        ? config.publicChannels.find((item) => item.id === channelId)
        : localChannelForActiveModel(config);
    return channel?.videoModelSpecs?.[model];
}

export function teamorouterDurationOptions(spec: TeamorouterVideoModelSpec) {
    return Array.from(new Set(spec.durations.map((value) => Number(/^(\d+)s$/.exec(value.trim())?.[1])).filter((value) => Number.isFinite(value) && value > 0))).sort((a, b) => a - b);
}

export function teamorouterResolution(spec: TeamorouterVideoModelSpec, value: string) {
    const normalized = value.trim().toLowerCase();
    return spec.resolutions.find((item) => item.toLowerCase() === normalized || item.toLowerCase() === `${normalized}p`) || spec.resolutions[0] || "";
}

export function teamorouterAspectRatio(spec: TeamorouterVideoModelSpec, value: string) {
    const direct = value.trim();
    if (spec.aspectRatios.includes(direct)) return direct;
    const ratio = normalizeSeedanceRatio(direct);
    return spec.aspectRatios.includes(ratio) ? ratio : spec.aspectRatios[0] || "";
}

export function teamorouterRatioPreview(value: string) {
    const [width, height] = value.split(":").map((part) => Number(part) || 0);
    return width > 0 && height > 0 ? { width, height } : { width: 1, height: 1 };
}

export const TEAMOROUTER_REFERENCE_LIMITS = {
    images: 30,
    videos: 10,
    audios: 10,
    imageMaxBytes: 30 * 1024 * 1024,
    videoMaxBytes: 50 * 1024 * 1024,
    audioMaxBytes: 15 * 1024 * 1024,
    maxDurationMs: 15_000,
    totalDurationMs: 15_000,
};

export function teamorouterResolutionMatch(spec: TeamorouterVideoModelSpec, value: string) {
    const normalized = value.trim().toLowerCase();
    return spec.resolutions.find((item) => item.toLowerCase() === normalized || item.toLowerCase() === `${normalized}p`) || "";
}

export function teamorouterAspectRatioMatch(spec: TeamorouterVideoModelSpec, value: string) {
    const direct = value.trim();
    if (spec.aspectRatios.includes(direct)) return direct;
    const ratio = normalizeSeedanceRatio(direct);
    return spec.aspectRatios.includes(ratio) ? ratio : "";
}

export function teamorouterSmartDuration(spec: TeamorouterVideoModelSpec) {
    return spec.durations.map((value) => value.trim()).find((value) => value === "-1" || value.toLowerCase() === "auto") || "";
}

function mediaFormatIssue(type: string | undefined, name: string | undefined, allowed: RegExp) {
    const hint = `${type || ""} ${name || ""}`.toLowerCase().trim();
    return Boolean(hint) && !hint.includes("*") && !allowed.test(hint);
}

export function teamorouterVideoIssue({ config, spec, prompt, references, videoReferences, audioReferences, firstFrame, lastFrame }: {
    config: AiConfig;
    spec: TeamorouterVideoModelSpec;
    prompt: string;
    references: ReferenceImage[];
    videoReferences: ReferenceVideo[];
    audioReferences: ReferenceAudio[];
    firstFrame: ReferenceImage | null;
    lastFrame: ReferenceImage | null;
}) {
    if (spec.promptCharacterLimit && prompt.length > spec.promptCharacterLimit) return `提示词超过该模型上限（${spec.promptCharacterLimit} 字）`;
    const options = teamorouterDurationOptions(spec);
    const raw = String(config.videoSeconds ?? "").trim();
    const smart = teamorouterSmartDuration(spec);
    if (raw === "-1" || raw.toLowerCase() === "auto") {
        if (!smart) return "当前模型不支持智能时长，请选择目录中的固定时长";
    } else if (!Number.isFinite(Number(raw)) || Number(raw) <= 0) {
        return "请选择有效的视频时长";
    } else if (options.length && !options.includes(Number(raw))) {
        return `当前模型支持时长：${options.map(String).join("/")} 秒`;
    }
    if (spec.resolutions.length && !teamorouterResolutionMatch(spec, config.vquality)) return "当前模型不支持所选分辨率";
    if (spec.aspectRatios.length && !teamorouterAspectRatioMatch(spec, config.size)) return "当前模型不支持所选画幅";
    if (lastFrame && !spec.endImageInput) return "当前模型不支持尾帧";
    if (firstFrame && !spec.imageInput) return "当前模型不支持图片输入";
    if (!spec.referenceImages && references.length > (spec.imageInput ? 1 : 0)) return `当前模型参考图最多 ${spec.imageInput ? 1 : 0} 张`;
    if (spec.referenceImages && references.length > TEAMOROUTER_REFERENCE_LIMITS.images) return `参考图最多 ${TEAMOROUTER_REFERENCE_LIMITS.images} 张`;
    if (!spec.referenceImages && firstFrame && references.length) return "已有首帧时请移除普通参考图";
    if (videoReferences.length && !spec.videoInput) return "当前模型不支持视频参考";
    if (videoReferences.length > TEAMOROUTER_REFERENCE_LIMITS.videos) return `参考视频最多 ${TEAMOROUTER_REFERENCE_LIMITS.videos} 个`;
    let totalVideoMs = 0;
    for (const video of videoReferences) {
        if (mediaFormatIssue(video.type, video.name, /mp4|quicktime|mov/)) return "参考视频仅支持 MP4/MOV";
        if (video.bytes && video.bytes > TEAMOROUTER_REFERENCE_LIMITS.videoMaxBytes) return "参考视频超过 50MB";
        if (video.durationMs) {
            if (video.durationMs < 2000 || video.durationMs > TEAMOROUTER_REFERENCE_LIMITS.maxDurationMs) return "参考视频时长需要在 2-15 秒之间";
            totalVideoMs += video.durationMs;
        }
    }
    if (totalVideoMs > TEAMOROUTER_REFERENCE_LIMITS.totalDurationMs) return "参考视频总时长不能超过 15 秒";
    if (audioReferences.length && !spec.audioInput) return "当前模型不支持参考音频";
    if (audioReferences.length && !references.length && !videoReferences.length && !firstFrame && !lastFrame) return "参考音频需要同时提供参考图片或参考视频";
    if (audioReferences.length > TEAMOROUTER_REFERENCE_LIMITS.audios) return `参考音频最多 ${TEAMOROUTER_REFERENCE_LIMITS.audios} 个`;
    let totalAudioMs = 0;
    for (const audio of audioReferences) {
        if (mediaFormatIssue(audio.type, audio.name, /mpeg|mp3|wav/)) return "参考音频仅支持 MP3/WAV";
        if (audio.durationMs) {
            if (audio.durationMs < 2000 || audio.durationMs > TEAMOROUTER_REFERENCE_LIMITS.maxDurationMs) return "参考音频时长需要在 2-15 秒之间";
            totalAudioMs += audio.durationMs;
        }
    }
    if (totalAudioMs > TEAMOROUTER_REFERENCE_LIMITS.totalDurationMs) return "参考音频总时长不能超过 15 秒";
    return null;
}
