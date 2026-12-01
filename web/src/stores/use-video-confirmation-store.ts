"use client";

import { create } from "zustand";

import type { TeamorouterConsentChallenge, TeamorouterQuote } from "@/services/api/video/payload/teamorouter-contract";

type QuotePrompt = { quote: TeamorouterQuote; model: string; duration: string; resolution: string; ratio: string };
type Request =
    | { kind: "quote"; prompt: QuotePrompt }
    | { kind: "consent"; challenge: TeamorouterConsentChallenge };
type PendingRequest = { signature: string; request: Request; resolvers: Array<(value: boolean) => void> };

type State = {
    request: Request | null;
    pending: PendingRequest[];
    notice: string | null;
    requestQuote: (prompt: QuotePrompt) => Promise<boolean>;
    requestConsent: (challenge: TeamorouterConsentChallenge) => Promise<boolean>;
    settle: (value: boolean) => void;
    notify: (message: string) => void;
    clearNotice: () => void;
};

function signatureOf(request: Request) {
    if (request.kind === "consent") return `consent:${request.challenge.code}|${request.challenge.message}|${request.challenge.policyText}`;
    const { quote, model, duration, resolution, ratio } = request.prompt;
    return `quote:${model}|${duration}|${resolution}|${ratio}|${quote.quote}|${quote.currency}|${quote.estimated}`;
}

function enqueue(state: State, request: Request, resolve: (value: boolean) => void): Partial<State> {
    const signature = signatureOf(request);
    if (!state.pending.length) return { pending: [{ signature, request, resolvers: [resolve] }], request };
    const [first, ...rest] = state.pending;
    if (first.signature === signature) return { pending: [{ ...first, resolvers: [...first.resolvers, resolve] }, ...rest] };
    return { pending: [...state.pending, { signature, request, resolvers: [resolve] }] };
}

export const useVideoConfirmationStore = create<State>((set) => ({
    request: null,
    pending: [],
    notice: null,
    requestQuote: (prompt) => new Promise((resolve) => set((state) => enqueue(state, { kind: "quote", prompt }, resolve))),
    requestConsent: (challenge) => new Promise((resolve) => set((state) => enqueue(state, { kind: "consent", challenge }, resolve))),
    settle: (value) => set((state) => {
        if (!state.pending.length) return { request: null };
        const [first, ...rest] = state.pending;
        first.resolvers.forEach((resolve) => resolve(value));
        if (!value) rest.forEach((pending) => pending.resolvers.forEach((resolve) => resolve(false)));
        return { request: value ? rest[0]?.request || null : null, pending: value ? rest : [] };
    }),
    notify: (message) => set({ notice: message }),
    clearNotice: () => set({ notice: null }),
}));
