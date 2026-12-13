import assert from "node:assert/strict";
import test from "node:test";

import { workflowForRetry, serializeSeriesDraft, normalizeSeriesDraft } from "./creative-workflow-model";
import * as model from "./creative-workflow-model";

test("刷新保留已完成结果和在途父任务，不把未知请求恢复成待生成", () => {
    for (const status of ["success", "running", "unknown"] as const) {
        const draft = { id: "d", title: "封面", prompt: "夏天", taskId: "p", status, resultIds: ["image"] };
        assert.deepEqual(normalizeSeriesDraft(serializeSeriesDraft(draft)), draft);
    }
});

test("六图并发三：提交不释放，重复点击、迟到回写不生效，只有终态补位", () => {
    assert.equal(typeof model.SeriesQueue, "function");
    const queue = new model.SeriesQueue();
    const started: string[] = [];
    for (const id of ["1","2","3","4","5","6","3","4"]) {
        queue.enqueue("w", id, "t" + id, 3, () => started.push(id));
    }
    assert.deepEqual(started, ["1","2","3"]);
    assert.equal(queue.finish("3", "stale"), false);
    assert.equal(queue.finish("3", "t3"), true);
    assert.deepEqual(started, ["1","2","3","4"]);
    queue.enqueue("w", "3", "retry", 3, () => started.push("retry"));
    assert.equal(queue.finish("3", "t3"), false);
    for (const id of ["1","2","4"]) queue.finish(id, "t" + id);
    assert.deepEqual(started, ["1","2","3","4","5","6","retry"]);
});
import type { WorkflowTask } from "./creative-workflow-types";

test("恢复占用并发名额，第三、五张重试保持原草稿关联，旧回调不释放新任务", async () => {
    const queue = new model.SeriesQueue();
    queue.recover("w", "1", "pending");
    const calls: string[] = [];
    const pending: Array<() => void> = [];
    for (const id of ["3", "5", "3"]) {
        queue.enqueue("w", id, `retry-${id}`, 2, () => {
            calls.push(id);
            pending.push(() => queue.finish(id, `retry-${id}`));
        });
    }
    await Promise.resolve();
    assert.deepEqual(calls, ["3"]);
    assert.equal(queue.finish("3", "old"), false);
    pending[0]();
    assert.deepEqual(calls, ["3", "5"]);
    assert.equal(queue.busy("1"), true);
    assert.equal(queue.finish("1", "pending"), true);
    pending[1]();
    assert.equal(queue.busy("5"), false);
});

function task(patch: Partial<WorkflowTask>): WorkflowTask {
    return {
        id: "task-1",
        status: "failed",
        workflowId: "",
        workflowName: "跨设备任务",
        prompt: "提示词",
        inputs: {},
        references: [],
        model: "image-model",
        apiMode: "images",
        config: { model: "image-model", imageModel: "image-model", imageChannelId: "", quality: "high", size: "1024x1024", count: "1", apiMode: "images", timeout: "600", streamImages: "", streamPartialImages: "1", responseFormatB64Json: "", systemPrompt: "", promptTemplate: "", negativePrompt: "" },
        count: 1,
        startedAt: 1,
        images: [],
        ...patch,
    };
}

test("缺少 workflowId 的任务也能生成临时重试模板", () => {
    const workflow = workflowForRetry(task({}));
    assert.ok(workflow);
    assert.equal(workflow.id, "recovered:task-1");
    assert.equal(workflow.editable, false);
    assert.equal(workflow.name, "跨设备任务");
    assert.equal(workflow.config.model, "image-model");
});

test("已有 workflowId 时沿用原 id", () => {
    const workflow = workflowForRetry(task({ workflowId: "workflow-1" }));
    assert.equal(workflow?.id, "workflow-1");
});
