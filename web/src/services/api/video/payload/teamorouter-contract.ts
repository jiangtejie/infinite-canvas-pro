import axios from "axios";
import { nanoid } from "nanoid";

import { boolConfig } from "@/lib/seedance-video";
import { teamorouterAspectRatioMatch, teamorouterResolutionMatch, teamorouterVideoIssue, type TeamorouterVideoModelSpec } from "@/lib/teamorouter-video";
import type { AiConfig } from "@/stores/use-config-store";

import { aiApiUrl, aiHeaders } from "../../ai-request";
import { VideoRequestError, VideoSubmissionUncertainError, type VideoReferenceInput } from "../types";
import { teamorouterDurationSeconds, teamorouterImageUrl, teamorouterMediaUrl } from "./teamorouter-payload";

export type TeamorouterQuote = { quote: number; quoteId: string; estimated: boolean; currency: string; requestedAt: number };
export type TeamorouterConsentChallenge = { code: string; message: string; policyText: string; raw: unknown };
export type TeamorouterRetrySubmission = { idempotencyKey: string; requestBody: Record<string, unknown>; quoteId?: string };

function record(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function text(...values: unknown[]) {
    return values.find((value): value is string => typeof value === "string" && Boolean(value.trim()))?.trim() || "";
}

function unwrapEnvelope(value: unknown) {
    const root = record(value);
    if (typeof root.code === "number") {
        if (root.code !== 0) throw new VideoRequestError(text(root.msg, root.message, record(root.error).message) || "报价请求失败", value);
        return root.data;
    }
    return value;
}

export async function createTeamorouterQuoteBody({ config, model, spec, input }: { config: AiConfig; model: string; spec: TeamorouterVideoModelSpec; input: Required<VideoReferenceInput> }) {
    const issue = teamorouterVideoIssue({ config, spec, prompt: "", references: input.references, videoReferences: input.videoReferences, audioReferences: input.audioReferences, firstFrame: input.firstFrame, lastFrame: input.lastFrame });
    if (issue) throw new VideoRequestError(issue);
    const seconds = teamorouterDurationSeconds(config, spec);
    const body: Record<string, unknown> = { model, duration: seconds === "auto" || seconds === "-1" ? seconds : `${seconds}s` };
    const ratio = teamorouterAspectRatioMatch(spec, config.size);
    if (ratio) body.aspect_ratio = ratio;
    const resolution = teamorouterResolutionMatch(spec, config.vquality);
    if (resolution) body.resolution = resolution;
    if (spec.audioConfigurable) body.audio = boolConfig(config.videoGenerateAudio, false);
    const first = input.firstFrame || (!spec.referenceImages && spec.imageInput ? input.references[0] : null);
    if (first) body.image_url = await teamorouterImageUrl(first);
    if (input.lastFrame) body.end_image_url = await teamorouterImageUrl(input.lastFrame);
    if (spec.referenceImages && input.references.length) body.reference_image_urls = await Promise.all(input.references.map(teamorouterImageUrl));
    if (input.videoReferences.length) {
        body.reference_video_urls = await Promise.all(input.videoReferences.map((video) => teamorouterMediaUrl(video, 50 * 1024 * 1024, "参考视频")));
        const totalMs = input.videoReferences.reduce((sum, video) => sum + (video.durationMs || 0), 0);
        if (totalMs > 0) body.reference_video_total_duration = totalMs / 1000;
    }
    return body;
}

export async function requestTeamorouterQuote(config: AiConfig, body: Record<string, unknown>, signal?: AbortSignal): Promise<TeamorouterQuote> {
    const response = await axios.post(aiApiUrl(config, "/videos/quote"), body, { headers: aiHeaders(config), signal, timeout: 60_000 });
    const data = record(unwrapEnvelope(response.data));
    if (typeof data.quote !== "number" || !text(data.quote_id)) throw new VideoRequestError("报价接口没有返回有效金额");
    return { quote: data.quote, quoteId: text(data.quote_id), estimated: data.estimated === true, currency: text(data.currency) || "USD", requestedAt: Date.now() };
}

export function isTeamorouterQuoteUnsupported(error: unknown) {
    if (!axios.isAxiosError(error) || error.response?.status !== 400) return false;
    const payload = record(error.response.data);
    const errorRecord = record(payload.error);
    const message = text(errorRecord.message, payload.message, payload.msg);
    const code = text(errorRecord.code, payload.code);
    return /quote/i.test(`${code} ${message}`) && /(not supported|unsupported|unavailable|不支持)/i.test(`${code} ${message}`);
}

export function parseTeamorouterConsentChallenge(value: unknown): TeamorouterConsentChallenge | null {
    const root = record(value);
    const nested = record(root.data);
    const error = record(root.error);
    const errorNested = record(nested.error);
    const code = text(error.code, errorNested.code, root.code, nested.code);
    const status = text(root.status, nested.status);
    const needs = "needs_consent" in root || "needs_consent" in nested || code === "needs_consent" || status === "needs_consent";
    if (!needs) return null;
    const message = text(error.message, errorNested.message, root.message, nested.message) || "上游要求确认后才能继续生成";
    const policyText = text(root.policy, root.terms, nested.policy, nested.terms, record(root.needs_consent).message, record(nested.needs_consent).message);
    return { code: code || "needs_consent", message, policyText, raw: value };
}

export function teamorouterConsentAttestations() {
    return {
        seedance: {
            confirmed_terms_and_privacy: true,
            confirmed_legal_right: true,
            confirmed_screening_acknowledged: true,
        },
    };
}

export function teamorouterIdempotencyKey(clientTaskId?: string) {
    return `teamorouter-${text(clientTaskId) || nanoid()}`;
}

function wait(ms: number, signal?: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, ms);
        signal?.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(signal.reason);
        }, { once: true });
    });
}

function retryAfterMs(error: unknown) {
    if (!axios.isAxiosError(error)) return 0;
    const value = error.response?.headers?.["retry-after"];
    const seconds = Number(value);
    return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 30) * 1000 : 0;
}

export async function postTeamorouterVideoCreate(config: AiConfig, body: Record<string, unknown>, idempotencyKey: string, signal?: AbortSignal) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
            const response = await axios.post(aiApiUrl(config, "/videos"), body, { headers: { ...aiHeaders(config), "Idempotency-Key": idempotencyKey }, signal });
            return response.data;
        } catch (error) {
            const status = axios.isAxiosError(error) ? error.response?.status || 0 : 0;
            if (status === 429) {
                await wait(retryAfterMs(error) || 1500 * (attempt + 1), signal);
                continue;
            }
            if (status && status < 500) throw error;
            if (attempt < 2) {
                await wait(1000 * (attempt + 1), signal);
                continue;
            }
            throw new VideoSubmissionUncertainError("提交结果未知，请使用同一请求重试", idempotencyKey, body, typeof body.quote_id === "string" ? body.quote_id : undefined);
        }
    }
    throw new VideoSubmissionUncertainError("提交结果未知，请使用同一请求重试", idempotencyKey, body, typeof body.quote_id === "string" ? body.quote_id : undefined);
}
