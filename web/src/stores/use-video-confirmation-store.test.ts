import assert from "node:assert/strict";
import test from "node:test";

import { useVideoConfirmationStore } from "./use-video-confirmation-store";

const prompt = (id: string, quote = 1) => ({
    quote: { quote, quoteId: id, estimated: false, currency: "USD", requestedAt: 0 },
    model: "m",
    duration: "4s",
    resolution: "480p",
    ratio: "16:9",
});

function reset() {
    useVideoConfirmationStore.setState({ request: null, pending: [], notice: null });
}

test("相同报价合并为一次确认并同时放行", async () => {
    reset();
    const store = useVideoConfirmationStore;
    const first = store.getState().requestQuote(prompt("q1"));
    const second = store.getState().requestQuote(prompt("q2"));
    assert.equal(store.getState().pending.length, 1);
    assert.equal(store.getState().pending[0]?.resolvers.length, 2);
    store.getState().settle(true);
    assert.deepEqual(await Promise.all([first, second]), [true, true]);
    assert.equal(store.getState().request, null);
});

test("金额不同的报价排队依次确认", async () => {
    reset();
    const store = useVideoConfirmationStore;
    const first = store.getState().requestQuote(prompt("q1", 1));
    const second = store.getState().requestQuote(prompt("q2", 2));
    assert.equal(store.getState().pending.length, 2);
    assert.equal(store.getState().request?.kind, "quote");
    store.getState().settle(true);
    assert.equal(store.getState().pending.length, 1);
    assert.equal(store.getState().pending[0]?.request.kind, "quote");
    store.getState().settle(true);
    assert.deepEqual(await Promise.all([first, second]), [true, true]);
});

test("取消当前确认会取消所有等待任务", async () => {
    reset();
    const store = useVideoConfirmationStore;
    const first = store.getState().requestQuote(prompt("q1", 1));
    const second = store.getState().requestConsent({ code: "needs_consent", message: "请确认", policyText: "", raw: null });
    store.getState().settle(false);
    assert.deepEqual(await Promise.all([first, second]), [false, false]);
    assert.equal(store.getState().request, null);
    assert.equal(store.getState().pending.length, 0);
});

test("报价与 consent 请求通过 settle 解析", async () => {
    reset();
    const quote = { quote: 1.25, quoteId: "q1", estimated: false, currency: "USD", requestedAt: Date.now() };
    const pending = useVideoConfirmationStore.getState().requestQuote({ quote, model: "m", duration: "5s", resolution: "720p", ratio: "16:9" });
    assert.equal(useVideoConfirmationStore.getState().request?.kind, "quote");
    useVideoConfirmationStore.getState().settle(true);
    assert.equal(await pending, true);
    const consent = useVideoConfirmationStore.getState().requestConsent({ code: "needs_consent", message: "确认", policyText: "", raw: {} });
    useVideoConfirmationStore.getState().settle(false);
    assert.equal(await consent, false);
});
