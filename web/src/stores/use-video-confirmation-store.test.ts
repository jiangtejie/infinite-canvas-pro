import assert from "node:assert/strict";
import test from "node:test";

import { useVideoConfirmationStore } from "./use-video-confirmation-store";

test("报价与 consent 请求通过 settle 解析", async () => {
    const quote = { quote: 1.25, quoteId: "q1", estimated: false, currency: "USD", requestedAt: Date.now() };
    const pending = useVideoConfirmationStore.getState().requestQuote({ quote, model: "m", duration: "5s", resolution: "720p", ratio: "16:9" });
    assert.equal(useVideoConfirmationStore.getState().request?.kind, "quote");
    useVideoConfirmationStore.getState().settle(true);
    assert.equal(await pending, true);
    const consent = useVideoConfirmationStore.getState().requestConsent({ code: "needs_consent", message: "确认", policyText: "", raw: {} });
    useVideoConfirmationStore.getState().settle(false);
    assert.equal(await consent, false);
});
