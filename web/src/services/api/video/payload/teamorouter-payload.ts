import { readFileAsDataUrl } from "@/lib/image-utils";
import { boolConfig } from "@/lib/seedance-video";
import { TEAMOROUTER_REFERENCE_LIMITS, teamorouterAspectRatioMatch, teamorouterResolutionMatch, teamorouterSmartDuration, teamorouterVideoIssue, type TeamorouterVideoModelSpec } from "@/lib/teamorouter-video";
import { resolveMediaUrl } from "@/services/file-storage";
import { imageToDataUrl } from "@/services/image-storage";
import type { AiConfig } from "@/stores/use-config-store";
import type { ReferenceImage } from "@/types/image";
import type { ReferenceAudio, ReferenceVideo } from "@/types/media";

import { VideoRequestError, type VideoReferenceInput } from "../types";
import { publicHttpUrl } from "./shared";

const PIXEL_HEIGHTS: Record<string, number> = { "480p": 480, "720p": 720, "1080p": 1080, "2k": 1440, "4k": 2160 };

export function teamorouterVideoDialect(model: string): "native" | "standard" {
    return model.toLowerCase().includes("minimax-h3") ? "native" : "standard";
}

export function teamorouterDurationSeconds(config: AiConfig, spec: TeamorouterVideoModelSpec) {
    const raw = String(config.videoSeconds ?? "").trim();
    const smart = teamorouterSmartDuration(spec);
    if (raw === "-1" || raw.toLowerCase() === "auto") return smart.toLowerCase() === "auto" ? "auto" : smart;
    return String(Math.round(Number(raw)));
}

function sizeFor(config: AiConfig, spec: TeamorouterVideoModelSpec) {
    const ratio = teamorouterAspectRatioMatch(spec, config.size);
    if (!ratio || ratio === "adaptive" || ratio === "auto") return "";
    const resolution = teamorouterResolutionMatch(spec, config.vquality);
    const known = resolution.toLowerCase();
    const height = PIXEL_HEIGHTS[known] || Number(/^(\d+)/.exec(resolution)?.[1]) || 720;
    const [w, h] = ratio.split(":").map(Number);
    if (!w || !h) return "";
    const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);
    return w >= h ? `${even((height * w) / h)}x${even(height)}` : `${even(height)}x${even((height * h) / w)}`;
}

export async function teamorouterImageUrl(reference: ReferenceImage) {
    const direct = reference.dataUrl?.startsWith("data:") ? reference.dataUrl : publicHttpUrl(reference.url) || publicHttpUrl(reference.dataUrl);
    const url = direct || await imageToDataUrl(reference);
    if (!url) throw new VideoRequestError("参考图读取失败，请重新上传");
    if (url.startsWith("data:")) {
        const comma = url.indexOf(",");
        const bytes = comma >= 0 ? Math.ceil((url.length - comma - 1) * 3 / 4) : 0;
        if (bytes > TEAMOROUTER_REFERENCE_LIMITS.imageMaxBytes) throw new VideoRequestError("参考图超过 30MB");
    }
    return url;
}

export async function teamorouterMediaUrl(media: ReferenceVideo | ReferenceAudio, maxBytes: number, label: string) {
    const resolved = await resolveMediaUrl(media.storageKey, media.url);
    const direct = publicHttpUrl(resolved) || publicHttpUrl(media.url);
    if (direct) return direct;
    const response = await fetch(resolved);
    if (!response.ok) throw new VideoRequestError(`${label}读取失败：${response.status}`);
    const blob = await response.blob();
    if (blob.size > maxBytes) throw new VideoRequestError(`${label}超过 ${Math.floor(maxBytes / 1024 / 1024)}MB`);
    return readFileAsDataUrl(new File([blob], media.name || label, { type: media.type || blob.type || "application/octet-stream" }), `${label}读取失败`);
}

async function applyMedia(body: Record<string, unknown>, spec: TeamorouterVideoModelSpec, input: Required<VideoReferenceInput>) {
    const first = input.firstFrame || (!spec.referenceImages && spec.imageInput ? input.references[0] : null);
    if (first) body.input_reference = { image_url: await teamorouterImageUrl(first) };
    if (input.lastFrame) body.end_image_url = await teamorouterImageUrl(input.lastFrame);
    if (spec.referenceImages && input.references.length) {
        body.reference_image_urls = await Promise.all(input.references.map(teamorouterImageUrl));
    }
    if (input.videoReferences.length) {
        body.reference_video_urls = await Promise.all(input.videoReferences.map((video) => teamorouterMediaUrl(video, TEAMOROUTER_REFERENCE_LIMITS.videoMaxBytes, "参考视频")));
    }
    if (input.audioReferences.length) {
        body.reference_audio_urls = await Promise.all(input.audioReferences.map((audio) => teamorouterMediaUrl(audio, TEAMOROUTER_REFERENCE_LIMITS.audioMaxBytes, "参考音频")));
    }
}

export async function createTeamorouterVideoBody({ config, model, prompt, spec, input }: {
    config: AiConfig;
    model: string;
    prompt: string;
    spec: TeamorouterVideoModelSpec;
    input: Required<VideoReferenceInput>;
}) {
    const issue = teamorouterVideoIssue({ config, spec, prompt, references: input.references, videoReferences: input.videoReferences, audioReferences: input.audioReferences, firstFrame: input.firstFrame, lastFrame: input.lastFrame });
    if (issue) throw new VideoRequestError(issue);
    const seconds = teamorouterDurationSeconds(config, spec);
    const body: Record<string, unknown> = { model, prompt };
    if (teamorouterVideoDialect(model) === "native") {
        body.duration = seconds === "auto" || seconds === "-1" ? seconds : `${seconds}s`;
        const ratio = teamorouterAspectRatioMatch(spec, config.size);
        if (ratio) body.aspect_ratio = ratio;
        const resolution = teamorouterResolutionMatch(spec, config.vquality);
        if (resolution) body.resolution = resolution;
    } else {
        if (seconds === "auto" || seconds === "-1") body.duration = seconds;
        else body.seconds = seconds;
        const size = sizeFor(config, spec);
        if (size) body.size = size;
    }
    const negative = (config.videoNegativePrompt || "").trim();
    if (negative) body.negative_prompt = negative;
    if (spec.audioConfigurable) body.audio = boolConfig(config.videoGenerateAudio, false);
    await applyMedia(body, spec, input);
    return body;
}
