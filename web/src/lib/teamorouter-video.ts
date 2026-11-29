import { normalizeSeedanceRatio } from "@/lib/seedance-video";
import { channelIdForActiveModel, localChannelForActiveModel, type AiConfig } from "@/stores/use-config-store";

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
