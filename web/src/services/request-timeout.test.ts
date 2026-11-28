import assert from "node:assert/strict";
import test from "node:test";

import { withRequestTimeout } from "./request-timeout";

test("withRequestTimeout aborts a hung request", async () => {
    let observedSignal: AbortSignal | undefined;
    await assert.rejects(
        withRequestTimeout(20, undefined, async (signal) => {
            observedSignal = signal;
            return await new Promise<never>((_resolve, reject) => {
                signal.addEventListener("abort", () => reject(signal.reason), { once: true });
            });
        }),
        (error: unknown) => error instanceof Error && error.name === "TimeoutError",
    );
    assert.equal(observedSignal?.aborted, true);
});
