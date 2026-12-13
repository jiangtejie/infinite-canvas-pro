import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as model from "./creative-workflow-model";
import type { ImageHistoryLog, WorkflowTask } from "./creative-workflow-types";
import type { useWorkflowTaskRecovery } from "./use-workflow-task-recovery";

const source = readFileSync(new URL("./use-workflow-task-recovery.ts", import.meta.url), "utf8");

// 隔离 hook 的存储、网络和 React 环境，不修改其他测试的模块缓存。
const load = new Function("exports", "require", ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText);
const id = "client_workflow_image_task_parent_0";
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
function setup(seriesDraftId?: string) {
    let log = { id: "log", workflowId: "wf", createdAt: 1, status: "生成中", images: [], references: [], task: { id, seriesDraftId, seriesWorkflowId: "wf" } } as unknown as ImageHistoryLog;
    let tasks: WorkflowTask[] = [];
    const events: unknown[] = [];
    const api = { poll: async (): Promise<unknown[]> => [], stopped: false };
    const noop = () => undefined;
    const deps: Record<string, unknown> = {
        react: { useRef: (current: unknown) => ({ current }), useLayoutEffect: (fn: () => void) => fn() },
        antd: { App: { useApp: () => ({ message: { error: noop, warning: noop, success: noop } }) } },
        "@/lib/account-storage": { accountScopedStore: () => ({ iterate: (fn: (item: ImageHistoryLog) => void) => fn(log), getItem: async () => log, setItem: async (_: string, next: ImageHistoryLog) => { log = next; } }) },
        "@/services/api/image": { batchCanvasImageTaskStatus: () => api.poll() },
        "@/services/api/canvas-tasks": { stopCanvasTask: async () => ({ stopped: api.stopped }) },
        "@/services/api/generation-logs": { saveImageGenerationLogs: async () => undefined },
        "@/lib/now": { nowMs: () => 10 }, "@/lib/utils": { errorMessage: String }, "./creative-workflow-model": model,
    };
    const hooks = {} as { useWorkflowTaskRecovery: typeof useWorkflowTaskRecovery };
    load(hooks, (name: string) => deps[name]);
    const hook = hooks.useWorkflowTaskRecovery({
        token: "token", effectiveConfig: {} as Parameters<typeof useWorkflowTaskRecovery>[0]["effectiveConfig"], stoppingTaskIds: [],
        setWorkflowTasks: (next) => { tasks = typeof next === "function" ? next(tasks) : next; }, setRunResults: noop, setStoppingTaskIds: noop,
        resolveSeriesDraftId: (parent) => `fallback-${parent}`,
        onSeriesRecovered: (task) => events.push([task.id, task.seriesDraftId, task.seriesWorkflowId]),
        onSeriesSettled: (...args) => events.push(args),
    });
    return { ...hook, events, api, task: () => tasks[0], log: () => log };
}

test("刷新按日志注册系列任务，重复恢复不覆盖跟踪", async () => {
    const h = setup("draft");
    await Promise.all([h.recoverWorkflowTasks(), h.recoverWorkflowTasks()]);
    await flush();
    assert.deepEqual(h.events, [["parent", "draft", "wf"]]);
    assert.equal(h.task().seriesDraftId, "draft");
});

test("网络异常、连续缺项及未知状态保留跟踪，明确失败才结算回查的草稿", async () => {
    const h = setup();
    h.api.poll = async () => { throw new Error("offline"); };
    await h.recoverWorkflowTasks();
    await flush();
    h.api.poll = async () => [];
    for (let i = 0; i < 4; i++) await h.pollRecoveredWorkflowTasks();
    h.api.poll = async () => [{ id, status: "unknown" }];
    await h.pollRecoveredWorkflowTasks();
    assert.equal(h.log().status, "生成中");
    assert.equal(h.events.length, 1);
    h.api.poll = async () => [{ id, status: "failed", error: { message: "失败原因" } }];
    await h.pollRecoveredWorkflowTasks();
    assert.deepEqual(h.events[1], ["parent", "fallback-parent", { status: "failed", error: "失败原因" }]);
});

test("未确认停止不释放，确认后仅结算一次且忽略迟到的成功轮询", async () => {
    const h = setup("draft");
    await h.recoverWorkflowTasks();
    await h.stopWorkflowTask(h.task());
    assert.equal(h.events.length, 1);
    let finish!: () => void;
    h.api.poll = () => new Promise((resolve) => { finish = () => resolve([{ id, image_url: "late" }]); });
    const poll = h.pollRecoveredWorkflowTasks();
    await flush();
    h.api.stopped = true;
    await h.stopWorkflowTask(h.task());
    finish();
    await poll;
    assert.equal(h.log().task?.status, "cancelled");
    assert.deepEqual(h.events.slice(1), [["parent", "draft", { status: "failed", error: "任务已停止" }]]);
});

test("并发成功轮询只结算一次，回写保留系列标识", async () => {
    const h = setup("draft");
    await h.recoverWorkflowTasks();
    await flush();
    h.api.poll = async () => [{ id, status: "success", image_url: "https://example.org/a.png" }];
    await Promise.all([h.pollRecoveredWorkflowTasks(), h.pollRecoveredWorkflowTasks()]);
    assert.equal(h.log().task?.seriesDraftId, "draft");
    assert.equal(h.log().task?.seriesWorkflowId, "wf");
    assert.equal(h.task().images.length, 1);
    assert.deepEqual(h.events.slice(1), [["parent", "draft", { status: "success", resultIds: [h.task().images[0].id] }]]);
});

test("成功状态暂缺图片时继续核对，不把空结果结算为失败", async () => {
    const h = setup("draft");
    h.api.poll = async () => [{ id, status: "success" }];
    await h.recoverWorkflowTasks();
    await flush();
    assert.equal(h.events.length, 1);
    assert.equal(h.log().status, "生成中");
});

test("workflow stop fallback polls through the latest callback", () => {
    assert.match(source, /pollRecoveredWorkflowTasksRef\.current = pollRecoveredWorkflowTasks/);
    assert.doesNotMatch(source, /await pollRecoveredWorkflowTasks\(/);
    assert.equal((source.match(/await pollRecoveredWorkflowTasksRef\.current\(\)/g) || []).length, 3);
});
