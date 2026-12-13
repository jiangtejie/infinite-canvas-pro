import assert from "node:assert/strict";
import test from "node:test";

import type { ReferenceImage } from "@/types/image";
import { defaultConfig } from "@/stores/use-config-store";

import { createWorkflowConfig, createWorkflowSeriesConfig, normalizeWorkflow } from "./creative-workflow-model";
import type { CreativeWorkflow, SeriesPromptDraft, SeriesRun } from "./creative-workflow-types";
import { appendSeriesPrompts, resolveSeriesAppendTargets } from "./series-batch-append";
import { isSeriesRunFinalized, seriesFinalizeKey } from "./series-delivery";
import {
    canRunSeriesItem,
    createSeriesRun,
    markSeriesItemUnsubmitted,
    markUnrecoveredSeriesRunning,
    normalizeSeriesRun,
    refreshSeriesRun,
    removeUnknownSeriesTask,
    seriesContinueIds,
    seriesIncompleteSummary,
    seriesRetryIds,
    seriesRetryTarget,
    seriesRunStorageKey,
    seriesRunTasks,
    seriesRunWorkflow,
    settleSeriesRunItem,
    updateSeriesRunItems,
} from "./series-run";

const reference: ReferenceImage = { id: "ref-1", name: "参考图", type: "image/png", dataUrl: "data:image/png;base64,aa" };

function seriesWorkflow(patch: Partial<CreativeWorkflow> = {}): CreativeWorkflow {
    return normalizeWorkflow({
        id: "wf-1",
        scope: "private",
        editable: true,
        mode: "multi_image_series",
        name: "系列模板",
        category: "多图创作",
        description: "模板说明",
        variables: [],
        config: { ...createWorkflowConfig(defaultConfig) },
        seriesConfig: { ...createWorkflowSeriesConfig(defaultConfig) },
        createdAt: 1,
        updatedAt: 1,
        ...patch,
    });
}

function item(id: string, status: SeriesPromptDraft["status"], patch: Partial<SeriesPromptDraft> = {}): SeriesPromptDraft {
    return { id, title: id, prompt: `提示词 ${id}`, status, resultIds: [], ...patch };
}

const busy = () => false;

test("模板修改或删除后，运行实例仍按当次快照运行", () => {
    const workflow = seriesWorkflow({ name: "原始模板" });
    const run = createSeriesRun(workflow, { topic: "夏天" }, [reference], [item("a", "draft")]);
    assert.equal(seriesRunStorageKey(run.workflowId, "u1"), "infinite-canvas:series-runs:u1:wf-1");

    const edited = normalizeWorkflow({ ...workflow, name: "改名模板", config: { ...workflow.config, imageModel: "edited-model" } });
    edited.config.imageModel = "mutated-model";
    const restored = seriesRunWorkflow(run);
    assert.equal(restored.name, "原始模板");
    assert.equal(restored.config.imageModel, workflow.config.imageModel);
    assert.equal(restored.seriesConfig.targetCount, workflow.seriesConfig.targetCount);

    // 模板列表里已经没有这个模板，运行记录仍能独立还原可提交的模板。
    const templates: CreativeWorkflow[] = [];
    const fromRun = templates.find((template) => template.id === run.workflowId) ? null : seriesRunWorkflow(run);
    assert.equal(fromRun?.id, run.workflowId);
    assert.equal(fromRun?.name, "原始模板");
    assert.deepEqual(fromRun?.variables, workflow.variables);
});

test("重新生成整体替换草稿并刷新快照、输入和参考图，单项编辑不动快照", () => {
    const workflow = seriesWorkflow({ name: "旧模板" });
    const run = createSeriesRun(workflow, { topic: "旧输入" }, [reference], [item("a", "draft")]);
    const nextRef = { ...reference, id: "ref-2" };
    const refreshed = refreshSeriesRun(run, seriesWorkflow({ name: "新模板" }), { topic: "新输入" }, [nextRef], [item("b", "draft")]);

    assert.equal(refreshed.workflowId, run.workflowId);
    assert.equal(refreshed.createdAt, run.createdAt);
    assert.equal(refreshed.snapshot.name, "新模板");
    assert.deepEqual(refreshed.inputValues, { topic: "新输入" });
    assert.deepEqual(refreshed.references.map((ref) => ref.id), ["ref-2"]);
    assert.deepEqual(refreshed.items.map((draft) => draft.id), ["b"]);

    const edited = updateSeriesRunItems(refreshed, [item("b", "draft", { locked: true, adoptedId: "img-1" })]);
    assert.deepEqual(edited.snapshot, refreshed.snapshot);
    assert.deepEqual(edited.inputValues, refreshed.inputValues);
    assert.equal(edited.createdAt, run.createdAt);
    assert.equal(edited.items[0].locked, true);
    assert.equal(edited.items[0].adoptedId, "img-1");

    // 持久化往返保留锁定与采用结果。
    const restored = normalizeSeriesRun(JSON.parse(JSON.stringify(edited)) as SeriesRun, edited.workflowId);
    assert.deepEqual(restored.items, edited.items);
    assert.deepEqual(restored.snapshot, edited.snapshot);
});

test("重试目标来自运行快照，优先任务输入与参考图，锁定、待核对和过期任务拒绝", () => {
    const workflow = seriesWorkflow({ name: "旧模板" });
    const run = createSeriesRun(workflow, { topic: "运行输入" }, [reference], [item("a", "failed", { taskId: "t-1", error: "失败" })]);

    const target = seriesRetryTarget(run, { id: "t-1", seriesDraftId: "a", inputs: {}, references: [] });
    assert.ok(target);
    assert.equal(target.workflow.name, "旧模板");
    assert.equal(target.workflow.config.imageModel, workflow.config.imageModel);
    assert.deepEqual(target.inputs, { topic: "运行输入" });
    assert.deepEqual(target.references.map((ref) => ref.id), ["ref-1"]);
    assert.equal(target.index, 0);

    const withTaskSnapshot = seriesRetryTarget(run, { id: "t-1", seriesDraftId: "a", inputs: { topic: "任务输入" }, references: [{ ...reference, id: "ref-2" }] });
    assert.deepEqual(withTaskSnapshot?.inputs, { topic: "任务输入" });
    assert.deepEqual(withTaskSnapshot?.references.map((ref) => ref.id), ["ref-2"]);

    assert.equal(seriesRetryTarget(run, { id: "t-old", seriesDraftId: "a", inputs: {}, references: [] }), null);
    assert.equal(seriesRetryTarget(updateSeriesRunItems(run, [item("a", "unknown", { taskId: "t-1" })]), { id: "t-1", seriesDraftId: "a", inputs: {}, references: [] }), null);
    assert.equal(seriesRetryTarget(updateSeriesRunItems(run, [item("a", "failed", { taskId: "t-1", locked: true })]), { id: "t-1", seriesDraftId: "a", inputs: {}, references: [] }), null);
});

test("迟到结算被忽略，结果累加去重，采用结果只在未设置时写入", () => {
    const items = [item("a", "running", { taskId: "t-1" })];
    assert.equal(settleSeriesRunItem(items, { draftId: "a", taskId: "t-0", status: "success", resultIds: ["img-0"] }), null);

    const settled = settleSeriesRunItem(items, { draftId: "a", taskId: "t-1", status: "success", resultIds: ["img-1"] });
    assert.ok(settled);
    assert.equal(settled[0].status, "success");
    assert.deepEqual(settled[0].resultIds, ["img-1"]);
    assert.equal(settled[0].adoptedId, "img-1");

    const accumulated = settleSeriesRunItem(settled, { draftId: "a", taskId: "t-1", status: "success", resultIds: ["img-2", "img-1"] });
    assert.deepEqual(accumulated?.[0].resultIds, ["img-1", "img-2"]);
    assert.equal(accumulated?.[0].adoptedId, "img-1");

    const retried = [{ ...accumulated![0], taskId: "t-2", status: "failed" as const }];
    assert.equal(settleSeriesRunItem(retried, { draftId: "a", taskId: "t-1", status: "success", resultIds: ["img-9"] }), null);
    const failed = settleSeriesRunItem(retried, { draftId: "a", taskId: "t-2", status: "failed", error: "超时" });
    assert.equal(failed?.[0].status, "failed");
    assert.equal(failed?.[0].error, "超时");
    assert.deepEqual(failed?.[0].resultIds, ["img-1", "img-2"]);
});

test("锁定项不参与追加、继续与重试，显式选中含锁定项会被报告", () => {
    const drafts = [item("a", "draft"), item("b", "draft", { locked: true }), item("c", "failed"), item("d", "failed", { locked: true })];

    assert.deepEqual(seriesContinueIds(drafts, busy), ["a"]);
    assert.deepEqual(seriesRetryIds(drafts, busy), ["c"]);
    assert.equal(canRunSeriesItem(drafts[1], busy), false);

    const appended = appendSeriesPrompts(drafts, "补充", busy, "all");
    assert.equal(appended[0].prompt, "提示词 a\n补充");
    assert.equal(appended[1], drafts[1]);
    assert.equal(appended[2].prompt, "提示词 c\n补充");
    assert.equal(appended[3], drafts[3]);

    const selected = resolveSeriesAppendTargets(drafts, busy, "selected", ["a", "b"]);
    assert.deepEqual(selected.ids, ["a"]);
    assert.deepEqual(selected.lockedIds, ["b"]);
    const filtered = appendSeriesPrompts(drafts, "补充", busy, "selected", ["a", "b"]);
    assert.equal(filtered[0].prompt, "提示词 a\n补充");
    assert.equal(filtered[1], drafts[1]);
});

test("继续只含待生成，重试只含失败，运行、待核对、成功和排队都不进入", () => {
    const drafts = [item("draft", "draft"), item("failed", "failed"), item("unknown", "unknown"), item("running", "running"), item("success", "success"), item("queued", "draft"), item("locked", "failed", { locked: true })];
    const busyQueue = (id: string) => id === "queued";
    assert.deepEqual(seriesContinueIds(drafts, busyQueue), ["draft"]);
    assert.deepEqual(seriesRetryIds(drafts, busyQueue), ["failed"]);
});

test("排序变化不影响按 id 结算，任务卡索引跟随新顺序", () => {
    const run = createSeriesRun(seriesWorkflow(), {}, [reference], [item("a", "failed", { taskId: "t-a" }), item("b", "draft"), item("c", "failed", { taskId: "t-c" })]);
    const reordered = updateSeriesRunItems(run, [run.items[2], run.items[0], run.items[1]]);
    const settled = settleSeriesRunItem(reordered.items, { draftId: "a", taskId: "t-a", status: "failed", error: "补写" });
    assert.ok(settled);
    assert.equal(settled[1].id, "a");
    assert.equal(settled[1].error, "补写");
    assert.equal(settled[0].id, "c");

    const tasks = seriesRunTasks({ ...reordered, items: settled });
    assert.deepEqual(tasks.map((task) => [task.id, task.seriesDraftId, task.seriesIndex]), [["t-c", "c", 1], ["t-a", "a", 2]]);
});

test("刷新后从运行记录还原失败与待核对任务卡，模板删除也能重试", () => {
    const workflow = seriesWorkflow({ name: "被删模板" });
    const run = createSeriesRun(workflow, { topic: "输入" }, [reference], [
        item("ok", "success", { taskId: "t-ok", resultIds: ["img"], adoptedId: "img" }),
        item("bad", "failed", { taskId: "t-bad", error: "失败原因" }),
        item("check", "unknown", { taskId: "t-check" }),
        item("pending", "draft"),
    ]);
    const tasks = seriesRunTasks(run);
    assert.deepEqual(tasks.map((task) => task.id), ["t-bad", "t-check"]);
    assert.deepEqual(tasks.map((task) => task.status), ["failed", "failed"]);
    assert.deepEqual(tasks.map((task) => task.unknown), [undefined, true]);
    assert.equal(tasks[0].workflowId, run.workflowId);
    assert.equal(tasks[0].workflowName, "被删模板");
    assert.equal(tasks[0].model, workflow.config.imageModel || workflow.config.model);
    assert.deepEqual(tasks[0].inputs, { topic: "输入" });
    assert.deepEqual(tasks[0].references.map((ref) => ref.id), ["ref-1"]);
    assert.equal(tasks[0].config.count, "1");
    assert.equal(tasks[0].error, "失败原因");
    assert.equal(tasks[0].seriesDraftId, "bad");
    assert.equal(tasks[0].seriesWorkflowId, run.workflowId);
    assert.equal(tasks[0].seriesIndex, 2);
    assert.equal(tasks[1].seriesIndex, 3);
    assert.ok(seriesRetryTarget(run, tasks[0]));
    // 待核对卡不提供重试，必须先在草稿里标记未提交。
    assert.equal(seriesRetryTarget(run, tasks[1]), null);
});

test("刷新后没有可恢复任务的运行中项转为待核对，存活任务保持运行中且不重复出卡", () => {
    const run = createSeriesRun(seriesWorkflow({ name: "系列" }), {}, [reference], [
        item("live", "running", { taskId: "t-live", resultIds: ["img-1"] }),
        item("lost", "running", { taskId: "t-lost" }),
        item("failed", "failed", { taskId: "t-failed" }),
    ]);
    const known = new Set(["t-live", "t-failed"]);
    const marked = markUnrecoveredSeriesRunning(run, known);
    assert.deepEqual(marked.items.map((draft) => draft.status), ["running", "unknown", "failed"]);
    assert.equal(marked.items[1].taskId, "t-lost");
    assert.match(marked.items[1].error || "", /核对/);
    assert.deepEqual(marked.items[0], run.items[0]);
    assert.deepEqual(marked.items[2], run.items[2]);
    assert.deepEqual(marked.snapshot, run.snapshot);
    assert.equal(markUnrecoveredSeriesRunning(marked, known), marked);

    // 日志恢复出的任务卡与运行记录去重：存活任务不再生成待核对卡。
    const existing = new Set(["t-live"]);
    const tasks = seriesRunTasks(marked, existing);
    assert.deepEqual(tasks.map((task) => [task.id, task.unknown]), [["t-lost", true], ["t-failed", undefined]]);
    assert.equal(seriesRetryTarget(marked, tasks[0]), null);
});

test("待核对项标记未提交后清除任务与错误，回到待生成可继续", () => {
    const items = [
        item("check", "unknown", { taskId: "t-1", error: "提交结果未知" }),
        item("ok", "success", { taskId: "t-2", resultIds: ["img"] }),
    ];
    const next = markSeriesItemUnsubmitted(items, "check");
    assert.equal(next[0].status, "draft");
    assert.equal(next[0].taskId, undefined);
    assert.equal(next[0].error, undefined);
    assert.equal(next[1], items[1]);
    // 只有待核对项可以标记未提交，其他状态原样保留。
    assert.equal(markSeriesItemUnsubmitted(items, "ok")[1], items[1]);
    assert.equal(markSeriesItemUnsubmitted(items, "missing")[0], items[0]);
});

test("标记未提交只移除该草稿的待核对合成卡，其他任务卡和真实运行卡保持", () => {
    const run = createSeriesRun(seriesWorkflow(), {}, [reference], [
        item("check", "unknown", { taskId: "t-check" }),
        item("other", "unknown", { taskId: "t-other" }),
        item("failed", "failed", { taskId: "t-failed" }),
    ]);
    const tasks = seriesRunTasks(run);
    assert.deepEqual(tasks.map((card) => [card.id, card.unknown]), [["t-check", true], ["t-other", true], ["t-failed", undefined]]);
    // 同一草稿真实运行中的任务卡不能随待核对卡一起移除。
    const live = { ...tasks[2], id: "t-live", status: "running" as const, seriesDraftId: "check" };

    const next = removeUnknownSeriesTask([...tasks, live], "check");
    assert.deepEqual(next.map((card) => card.id), ["t-other", "t-failed", "t-live"]);
    assert.equal(tasks.length, 3);
    assert.deepEqual(removeUnknownSeriesTask(next, "missing").map((card) => card.id), ["t-other", "t-failed", "t-live"]);
});

test("缺口统计覆盖未提交、失败、待核对与成功但缺少结果", () => {
    const summary = seriesIncompleteSummary([item("p", "draft"), item("f", "failed"), item("u", "unknown"), item("m", "success", { taskId: "t-1" }), item("ok", "success", { taskId: "t-2", resultIds: ["img"] })]);
    assert.deepEqual(summary, { pending: 1, failed: 1, unknown: 1, missing: 1 });
});

test("定稿随媒体与内容变化失效，仅锁定保留，并随运行记录持久化", () => {
    const run = createSeriesRun(seriesWorkflow(), {}, [reference], [
        item("a", "success", { taskId: "t-a", resultIds: ["r1"], adoptedId: "r1" }),
        item("b", "success", { taskId: "t-b", resultIds: ["r2"], adoptedId: "r2" }),
    ]);
    const finalized = { at: 10, finalKey: seriesFinalizeKey(run), order: ["a", "b"] };
    const done: SeriesRun = { ...run, finalized };

    const restored = normalizeSeriesRun(JSON.parse(JSON.stringify(done)) as SeriesRun, done.workflowId);
    assert.deepEqual(restored.finalized, finalized);
    assert.equal(isSeriesRunFinalized(restored), true);

    const locked = updateSeriesRunItems(done, done.items.map((draft) => ({ ...draft, locked: true })));
    assert.deepEqual(locked.finalized, finalized);
    assert.equal(locked.items.every((draft) => draft.locked), true);

    // 定稿后改名同样失效：zip 文件名取自标题，必须重新定稿。
    const renamed = updateSeriesRunItems(locked, locked.items.map((draft, index) => (index ? draft : { ...draft, title: "定稿后改名" })));
    assert.equal(renamed.finalized, undefined);
    assert.equal(isSeriesRunFinalized(renamed), false);

    const adopted = updateSeriesRunItems(locked, locked.items.map((draft, index) => (index ? draft : { ...draft, adoptedId: "r9", adoptedMedia: { resultId: "r9" } })));
    assert.equal(adopted.finalized, undefined);
    assert.equal(isSeriesRunFinalized(adopted), false);

    const reordered = updateSeriesRunItems(done, [done.items[1], done.items[0]]);
    assert.equal(reordered.finalized, undefined);
});
