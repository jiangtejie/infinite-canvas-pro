"use client";

import { create } from "zustand";

import type { TeamorouterConsentChallenge, TeamorouterQuote } from "@/services/api/video/payload/teamorouter-contract";

type QuotePrompt = { quote: TeamorouterQuote; model: string; duration: string; resolution: string; ratio: string };
type Request =
    | { kind: "quote"; prompt: QuotePrompt; resolve: (value: boolean) => void }
    | { kind: "consent"; challenge: TeamorouterConsentChallenge; resolve: (value: boolean) => void };

type State = {
    request: Request | null;
    notice: string | null;
    requestQuote: (prompt: QuotePrompt) => Promise<boolean>;
    requestConsent: (challenge: TeamorouterConsentChallenge) => Promise<boolean>;
    settle: (value: boolean) => void;
    notify: (message: string) => void;
    clearNotice: () => void;
};

export const useVideoConfirmationStore = create<State>((set, get) => ({
    request: null,
    notice: null,
    requestQuote: (prompt) => new Promise((resolve) => {
        get().request?.resolve(false);
        set({ request: { kind: "quote", prompt, resolve } });
    }),
    requestConsent: (challenge) => new Promise((resolve) => {
        get().request?.resolve(false);
        set({ request: { kind: "consent", challenge, resolve } });
    }),
    settle: (value) => set((state) => {
        state.request?.resolve(value);
        return { request: null };
    }),
    notify: (message) => set({ notice: message }),
    clearNotice: () => set({ notice: null }),
}));
