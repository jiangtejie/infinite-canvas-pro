import axios from "axios";

import { teamorouterVideoSpec } from "@/lib/teamorouter-video";
import { useVideoConfirmationStore } from "@/stores/use-video-confirmation-store";
import type { AiConfig } from "@/stores/use-config-store";

import { unwrapVideoResponseForConfig } from "./response";
import { VideoRequestError, VideoTaskCancelledError, isVideoTaskCancelledError, type VideoReferenceInput } from "./types";
import { createLegacyTeamorouterQuoteBody, createTeamorouterQuoteBody, isTeamorouterQuoteExpired, isTeamorouterQuoteUnsupported, parseTeamorouterConsentChallenge, postTeamorouterVideoCreate, requestTeamorouterQuote, teamorouterConsentAttestations, teamorouterIdempotencyKey, type TeamorouterConsentChallenge, type TeamorouterQuote } from "./payload/teamorouter-contract";

async function requestAndConfirmQuote({ config, model, input, signal }: { config: AiConfig; model: string; input: Required<VideoReferenceInput>; signal?: AbortSignal }) {
    const spec = teamorouterVideoSpec(config, model);
    const quoteBody = spec
        ? await createTeamorouterQuoteBody({ config, model, spec, input })
        : await createLegacyTeamorouterQuoteBody({ config, model, input });
    try {
        const quote = await requestTeamorouterQuote(config, quoteBody, signal);
        const accepted = await useVideoConfirmationStore.getState().requestQuote({ quote, model, duration: String(quoteBody.duration || ""), resolution: String(quoteBody.resolution || ""), ratio: String(quoteBody.aspect_ratio || "") });
        if (!accepted) throw new VideoTaskCancelledError();
        return quote;
    } catch (error) {
        if (isVideoTaskCancelledError(error)) throw error;
        if (isTeamorouterQuoteUnsupported(error)) {
            useVideoConfirmationStore.getState().notify("该模型暂未提供报价，已直接生成");
            return null;
        }
        throw error;
    }
}

async function confirmConsent({ config, model, body, challenge, quote, input, signal }: { config: AiConfig; model: string; body: Record<string, unknown>; challenge: TeamorouterConsentChallenge; quote: TeamorouterQuote | null; input: Required<VideoReferenceInput>; signal?: AbortSignal }) {
    const accepted = await useVideoConfirmationStore.getState().requestConsent(challenge);
    if (!accepted) throw new VideoTaskCancelledError();
    let next: Record<string, unknown> = { ...body, consents: teamorouterConsentAttestations() };
    if (quote && Date.now() - quote.requestedAt > 10 * 60_000) {
        const refreshed = await requestAndConfirmQuote({ config, model, input, signal });
        if (refreshed?.quoteId) next.quote_id = refreshed.quoteId;
        else delete next.quote_id;
    }
    return next;
}

function withLineage(body: Record<string, unknown>, options: { conversationId?: string; parentQueueId?: string }) {
    return {
        ...body,
        ...(options.conversationId ? { conversation_id: options.conversationId } : {}),
        ...(options.parentQueueId ? { parent_queue_id: options.parentQueueId } : {}),
    };
}

export async function createTeamorouterVideoTaskFlow({ config, model, body, input, options }: { config: AiConfig; model: string; body: Record<string, unknown>; input: Required<VideoReferenceInput>; options: { signal?: AbortSignal; clientTaskId?: string; idempotencyKey?: string; conversationId?: string; parentQueueId?: string; retrySubmission?: { idempotencyKey: string; requestBody: Record<string, unknown>; quoteId?: string } } }) {
    if (options.retrySubmission) {
        const submitted = await submitWithConsent(config, model, options.retrySubmission.requestBody, options.retrySubmission.idempotencyKey, null, input, options.signal);
        return { task: submitted.task, requestBody: submitted.requestBody, idempotencyKey: submitted.idempotencyKey };
    }
    const idempotencyKey = options.idempotencyKey || teamorouterIdempotencyKey(options.clientTaskId);
    const baseBody = withLineage(body, options);
    const quote = await requestAndConfirmQuote({ config, model, input, signal: options.signal });
    const submitBody = quote?.quoteId ? { ...baseBody, quote_id: quote.quoteId } : baseBody;
    const submitted = await submitWithConsent(config, model, submitBody, idempotencyKey, quote, input, options.signal);
    return { task: submitted.task, requestBody: submitted.requestBody, idempotencyKey: submitted.idempotencyKey };
}

async function submitWithConsent(config: AiConfig, model: string, initialBody: Record<string, unknown>, idempotencyKey: string, quote: TeamorouterQuote | null, input: Required<VideoReferenceInput>, signal?: AbortSignal) {
    let body = initialBody;
    let key = idempotencyKey;
    let quoteRefreshed = false;
    for (let round = 0; round < 3; round += 1) {
        try {
            const payload = await postTeamorouterVideoCreate(config, body, key, signal);
            const challenge = parseTeamorouterConsentChallenge(payload);
            if (challenge) {
                body = await confirmConsent({ config, model, body, challenge, quote, input, signal });
                key = teamorouterIdempotencyKey();
                continue;
            }
            return { task: unwrapVideoResponseForConfig(config, model, payload), requestBody: body, idempotencyKey: key };
        } catch (error) {
            if (isVideoTaskCancelledError(error)) throw error;
            const challenge = parseTeamorouterConsentChallenge(axios.isAxiosError(error) ? error.response?.data : error);
            if (challenge) {
                body = await confirmConsent({ config, model, body, challenge, quote, input, signal });
                key = teamorouterIdempotencyKey();
                continue;
            }
            if (!quoteRefreshed && isTeamorouterQuoteExpired(error)) {
                quoteRefreshed = true;
                const refreshed = await requestAndConfirmQuote({ config, model, input, signal });
                if (refreshed?.quoteId) body = { ...body, quote_id: refreshed.quoteId };
                else {
                    body = { ...body };
                    delete body.quote_id;
                }
                key = teamorouterIdempotencyKey();
                continue;
            }
            throw error;
        }
    }
    throw new VideoRequestError("上游多次要求确认，已停止创建");
}
