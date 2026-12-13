import assert from "node:assert/strict";
import test from "node:test";

import { createLatestFrameScheduler } from "./canvas-live-drag";

test("coalesces pointer updates to the latest value in one animation frame", () => {
    const scheduledFrames: Array<() => void> = [];
    const processed: number[] = [];

    const scheduler = createLatestFrameScheduler<number>(
        (callback) => {
            scheduledFrames.push(callback);
            return scheduledFrames.length;
        },
        () => undefined,
    );
    scheduler.schedule(1, (value) => processed.push(value));
    scheduler.schedule(2, (value) => processed.push(value));
    scheduler.schedule(3, (value) => processed.push(value));

    assert.equal(scheduledFrames.length, 1);
    scheduledFrames[0]();
    assert.deepEqual(processed, [3]);
});
