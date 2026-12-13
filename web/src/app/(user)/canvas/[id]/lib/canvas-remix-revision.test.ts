import assert from "node:assert/strict";
import test from "node:test";

import { CanvasNodeType, type CanvasNodeData } from "../../types";
import { REMIX_CORE_VERSION } from "../../remix-policy";
import type { RemixRun, SourceRemixPlan } from "../../remix-types";
import { applySourceRemixPlan, assertRemixRunStructure, collectRemixImageNodeIds, findRemixRunNode, findSourceRemixTextNode, planSourceRemix, remixApprovalKey, remixFinalKey } from "./canvas-source-remix";
import { forkRemixRevision, previewRemixRevision } from "./canvas-remix-revision";
import { captureRemixImageTarget, forkRemixImageReturn, validateRemixImageReturnSnapshots } from "./canvas-remix-image-handoff";
import { adoptImageCandidate, getSelectedImageResult, imageRevisionInput, type ImageWorkspaceSource } from "../../../image/workspace";
import type { GenerationResult } from "../../../image/history";
import { remixBatchGenerationNodeIds } from "./canvas-remix-batch";
import { getRemixRunAction } from "./canvas-remix-actions";
import { applyCanvasImageTaskUpdate } from "./canvas-task-updates";

function fixture(marketing = false) {
    const plan: SourceRemixPlan = {
        schemaVersion: 1, sourcePattern: { type: "攻略", preserve: ["清单"] },
        copy: { title: "周末指南", body: marketing ? "招牌套餐 38 元。适合周末。" : "适合周末。", tags: [] },
        marketingPlacement: { mode: marketing ? "natural" : "content", reason: "方案说明", cta: "" },
        factsUsed: marketing ? [{ factId: "price", usedIn: ["copy.body", "images[1]"] }] : [],
        visual: { sharedAnchors: ["自然光"], images: Array.from({ length: 6 }, (_, i) => ({ sourceImageId: "", role: `画面${i + 1}`, prompt: marketing && i === 3 ? "标注￥38" : `浅色背景${i + 1}`, referenceAssetIds: [] })) },
    };
    const run: RemixRun = { id: "old", createdAt: "2026-12-13T00:00:00Z", binding: "active", input: {
        original: { goal: "周末指南", count: 6 }, ownerId: "guest", sourceNodeId: "", sourceText: "", sourceImages: [], sourceSignature: "original:test", skills: [], coreVersion: REMIX_CORE_VERSION,
        settings: { mode: marketing ? "marketing" : "content", goal: "周末指南", placement: "natural", instruction: "", skills: [] },
        marketing: marketing ? {
            selection: { workspaceId: "w", scope: "workspace" }, scope: "workspace", workspace: { id: "w", name: "店", industry: "餐饮" },
            offerings: [], profile: { description: "", audience: "", guidance: "" }, details: [], forbidden: ["绝对保证"],
            facts: [{ id: "price", label: "价格", value: "38 元", source: "菜单", approved: true, validUntil: "", scope: "workspace", entityId: "w", subject: "店" }],
            assets: [{ assetId: "menu", role: "菜单", title: "菜单素材", storageKey: "server:menu", width: 100, height: 100, mimeType: "image/png" }],
        } : undefined,
    } };
    const scaffold = planSourceRemix({ nodes: [], connections: [], run });
    const applied = applySourceRemixPlan(scaffold.nodes, scaffold.connections, run.id, plan);
    const approved = { ...findRemixRunNode(applied.nodes, run.id)!.metadata!.remixRun! };
    approved.approvedKey = remixApprovalKey(approved);
    const nodes = applied.nodes.map((node): CanvasNodeData => node.metadata?.remixRole !== "image" ? node : {
        ...node, metadata: { ...node.metadata, status: "success", content: `blob:old-${node.metadata.remixIndex}`, storageKey: `media-${node.metadata.remixIndex}`, naturalWidth: 640, naturalHeight: 480, imageTaskId: "old-task", imageTaskResultId: "old-task", progress: 100 },
    });
    approved.finalKey = remixFinalKey(approved, nodes);
    const planNode = findRemixRunNode(nodes, run.id)!;
    planNode.metadata!.remixRun = approved;
    const publish: CanvasNodeData = { id: "old-publish", type: CanvasNodeType.Text, title: "已定稿", position: { x: 0, y: 0 }, width: 200, height: 100, metadata: { remixRole: "publish", remixRunId: run.id, publishRemixKey: approved.finalKey } };
    return { run: approved, plan, nodes: [...nodes, publish], connections: applied.connections, publish };
}

function fork(base: ReturnType<typeof fixture>, edit: Parameters<typeof previewRemixRevision>[1], newRunId = "new") {
    return forkRemixRevision({ nodes: base.nodes, connections: base.connections, runId: base.run.id, newRunId, edit });
}

function getImages(nodes: CanvasNodeData[], runId: string) {
    return collectRemixImageNodeIds(nodes, runId).map(id => nodes.find(node => node.id === id)!);
}

test("E04：普通标题更新文案，无待重做图片，仍须重新确认成品", () => {
    const base = fixture();
    const edit = { copy: { ...base.plan.copy, title: "平日指南" }, images: base.plan.visual.images };
    assert.deepEqual(previewRemixRevision(base.run, edit).dirtyImageNumbers, []);
    const revision = fork(base, edit);
    const checked = assertRemixRunStructure(revision.nodes, revision.connections, revision.runId);
    assert.match(findSourceRemixTextNode(revision.nodes, revision.runId)!.metadata!.content!, /^平日指南/);
    assert.equal(checked.approvedKey, undefined);
    assert.equal(checked.finalKey, undefined);
    assert.equal(remixFinalKey(checked, revision.nodes), undefined);
    assert.ok(remixFinalKey({ ...checked, approvedKey: remixApprovalKey(checked) }, revision.nodes));
});

test("E05：第三张改背景和参考图，只标该槽位，旧图可见但不能冒充新成品", () => {
    const base = fixture(true);
    const edit = { copy: base.plan.copy, images: base.plan.visual.images.map((image, i) => i === 2 ? { ...image, prompt: "深色背景", referenceAssetIds: ["menu"] } : image) };
    assert.deepEqual(previewRemixRevision(base.run, edit).dirtyImageNumbers, [3]);
    const revision = fork(base, edit);
    const checked = assertRemixRunStructure(revision.nodes, revision.connections, revision.runId);
    const images = getImages(revision.nodes, revision.runId);
    assert.deepEqual(checked.revision?.dirtyNodeIds, [images[2].id]);
    assert.deepEqual(remixBatchGenerationNodeIds(checked, revision.nodes), [images[2].id]);
    assert.match(images[2].metadata!.prompt!, /深色背景[\s\S]+菜单素材/);
    assert.deepEqual(images.map(node => node.metadata?.storageKey), ["media-1", "media-2", "media-3", "media-4", "media-5", "media-6"]);
    const approved = { ...checked, approvedKey: remixApprovalKey(checked) };
    assert.equal(remixFinalKey(approved, revision.nodes), undefined);
    const update = (status: "success" | "error", storageKey: string) => revision.nodes.map(node => node.id === images[2].id ? { ...node, metadata: { ...node.metadata, status, storageKey, content: "blob:new" } } : node);
    assert.equal(remixFinalKey(approved, update("success", "media-3")), undefined);
    assert.equal(remixFinalKey(approved, update("error", "new-media")), undefined);
    assert.ok(remixFinalKey(approved, update("success", "new-media")));
});

test("E13：重做失败后可采用保留图，零生成目标且重新定稿", () => {
    const base = fixture();
    const images = base.plan.visual.images.map((image, i) => i === 2 ? { ...image, prompt: "深色背景" } : image);
    const revised = fork(base, { copy: base.plan.copy, images });
    const third = getImages(revised.nodes, revised.runId)[2];
    third.metadata!.status = "error";
    const run = assertRemixRunStructure(revised.nodes, revised.connections, revised.runId);
    assert.deepEqual(remixBatchGenerationNodeIds(run, revised.nodes), [third.id]);
    const adopted = forkRemixRevision({ ...revised, newRunId: "adopted", edit: { copy: base.plan.copy, images, adoptImageNumber: 3 } });
    const next = assertRemixRunStructure(adopted.nodes, adopted.connections, adopted.runId);
    assert.deepEqual(remixBatchGenerationNodeIds(next, adopted.nodes), []);
    assert.equal(next.approval, undefined);
    assert.equal(getRemixRunAction(next, adopted.nodes, false).kind, "finalize");
    assert.equal(getImages(adopted.nodes, adopted.runId)[2].metadata?.storageKey, "media-3");
});

test("E06：价格变更列明正文、事实关联图和实际画面文字，确认前不能定稿", () => {
    const base = fixture(true);
    const edit = { copy: { ...base.plan.copy, body: "招牌套餐 48 元。适合周末。" }, images: base.plan.visual.images };
    const preview = previewRemixRevision(base.run, edit);
    assert.deepEqual(preview.affectedCopyFields, ["body"]);
    assert.deepEqual(preview.affectedFactIds, ["price"]);
    assert.deepEqual(preview.reviewImageNumbers, [2, 4]);
    assert.deepEqual(preview.dirtyImageNumbers, []);
    assert.equal(preview.reviewRequired, true);
    const revision = fork(base, edit);
    const checked = assertRemixRunStructure(revision.nodes, revision.connections, revision.runId);
    assert.equal(checked.revision?.reviewPending, true);
    assert.equal(remixFinalKey({ ...checked, approvedKey: remixApprovalKey(checked) }, revision.nodes), undefined);
    const acknowledged = fork(base, { ...edit, reviewAcknowledged: true });
    const reviewed = assertRemixRunStructure(acknowledged.nodes, acknowledged.connections, acknowledged.runId);
    assert.ok(remixFinalKey({ ...reviewed, approvedKey: remixApprovalKey(reviewed) }, acknowledged.nodes));
});

test("保留原价的普通正文改写不误判为价格变更；未登记价格仍可核查实际画面文字", () => {
    const base = fixture(true);
    const edit = { copy: { ...base.plan.copy, body: "周末限定，招牌套餐 38 元。" }, images: base.plan.visual.images };
    assert.equal(previewRemixRevision(base.run, edit).reviewRequired, false);
    const run = { ...base.run, plan: { ...base.plan, factsUsed: [] }, input: { ...base.run.input, marketing: { ...base.run.input.marketing!, facts: [] } } };
    assert.deepEqual(previewRemixRevision(run, { ...edit, copy: { ...edit.copy, body: "招牌套餐 48 元。" } }).reviewImageNumbers, [4]);
});

test("改掉画面复用的普通标题时只提示核查实际引用；非法编辑过不了原校验", () => {
    const base = fixture(true);
    base.plan.visual.images[0].prompt = "大字写‘周末指南’";
    const run = { ...base.run, plan: base.plan };
    const edit = { copy: { ...base.plan.copy, title: "平日指南" }, images: base.plan.visual.images };
    assert.deepEqual(previewRemixRevision(run, edit).reviewImageNumbers, [1]);
    assert.throws(() => fork(base, { ...edit, images: edit.images.slice(1) }), /数量/);
    assert.throws(() => fork(base, { ...edit, copy: { ...edit.copy, body: "绝对保证" } }), /禁止/);
    assert.throws(() => fork(base, { ...edit, copy: { ...edit.copy, tags: ["#绝对保证"] } }), /禁止/);
    assert.throws(() => fork(base, { ...edit, images: edit.images.map(image => ({ ...image, referenceAssetIds: ["missing"] })) }), /未选中/);
});

test("E09：旧任务返回只命中旧节点，旧定稿保留且新槽位不继承执行状态", () => {
    const base = fixture();
    const oldImage = getImages(base.nodes, base.run.id)[2];
    oldImage.metadata!.status = "loading"; // 当前执行未完成，上一张采用图仍在。
    const edit = { copy: base.plan.copy, images: base.plan.visual.images.map((image, i) => i === 2 ? { ...image, prompt: "深色背景" } : image) };
    assert.throws(() => fork(base, edit, base.run.id), /已存在/);
    const revision = fork(base, edit);
    const newImage = getImages(revision.nodes, revision.runId)[2];
    assert.notEqual(newImage.id, oldImage.id);
    assert.equal(newImage.metadata?.status, "success");
    assert.equal(newImage.metadata?.imageTaskId, undefined);
    assert.equal(newImage.metadata?.imageTaskResultId, undefined);
    assert.equal(newImage.metadata?.progress, undefined);
    assert.equal(revision.nodes.find(node => node.id === base.publish.id), base.publish);
    assert.equal(findRemixRunNode(revision.nodes, base.run.id)?.metadata?.remixRun, base.run);
    const lateTask = { id: "old-task", status: "completed", image_url: "https://example.test/late.png", storageKey: "late" } as Parameters<typeof applyCanvasImageTaskUpdate>[2];
    const afterLateResult = applyCanvasImageTaskUpdate(revision.nodes, oldImage.id, lateTask, 1_000, { width: 640, height: 480 });
    assert.equal(afterLateResult.find(node => node.id === oldImage.id)?.metadata?.storageKey, "late");
    assert.equal(getImages(afterLateResult, revision.runId)[2].metadata?.content, "blob:old-3");
    const forkAgain = forkRemixRevision({ ...revision, newRunId: "newer", edit: { copy: { ...base.plan.copy, title: "新标题" }, images: edit.images } });
    const newer = findRemixRunNode(forkAgain.nodes, forkAgain.runId)?.metadata?.remixRun;
    assert.deepEqual(newer?.revision?.dirtyNodeIds, [getImages(forkAgain.nodes, forkAgain.runId)[2].id]);
});

function handoffFixture() {
    const base = fixture(true);
    const scope = { ownerId: "guest", projectId: "project" };
    const image = getImages(base.nodes, "old")[2];
    const target = captureRemixImageTarget({ ...base, ...scope, runId: "old", nodeId: image.id });
    const selected = { content: "https://example.test/selected.png", width: 800, height: 600 };
    return { base, scope, image, target, selected };
}

test("return forks one selected slot without changing the old final or copying task IDs", () => {
    const { base, scope, target, selected } = handoffFixture();
    const next = forkRemixImageReturn({ ...base, ...scope, target, selected, newRunId: "return" });
    const images = getImages(next.nodes, next.runId);
    assert.deepEqual(images.map(node => node.metadata?.content), ["blob:old-1", "blob:old-2", selected.content, "blob:old-4", "blob:old-5", "blob:old-6"]);
    assert.equal(images[2].metadata?.imageTaskId, undefined);
    assert.equal(images[2].metadata?.storageKey, undefined);
    const nextRun = findRemixRunNode(next.nodes, next.runId)!.metadata!.remixRun!;
    assert.equal(nextRun.finalKey, undefined);
    assert.equal(remixFinalKey(nextRun, next.nodes), undefined);
    assert.equal(remixFinalKey(base.run, next.nodes), base.run.finalKey);
    assert.equal(next.nodes.find(node => node.id === base.publish.id), base.publish);
    const late = { id: "old-task", status: "completed", image_url: "https://example.test/late.png", storageKey: "late" } as Parameters<typeof applyCanvasImageTaskUpdate>[2];
    const afterLate = applyCanvasImageTaskUpdate(next.nodes, target.nodeId, late, 1_000, { width: 640, height: 480 });
    assert.equal(afterLate.find(node => node.id === target.nodeId)?.metadata?.storageKey, "late");
    assert.equal(getImages(afterLate, next.runId)[2].metadata?.content, selected.content);
    assert.throws(() => forkRemixImageReturn({ ...next, ...scope, target, selected, newRunId: "replay" }), /版本/);
});

test("E12: selecting the second of three edits only replaces the source slot", () => {
    const { base, scope, target, selected } = handoffFixture();
    const source: ImageWorkspaceSource = { accountId: scope.ownerId, scene: "marketing", projectId: scope.projectId, planVersion: target.runId, itemId: target.nodeId, image: { id: "source" } };
    const outputs = ["source", "first", "second", "third"].map(id => ({ id, dataUrl: `https://example.test/${id}.png`, width: 800, height: 600, bytes: 0, durationMs: 0 }));
    const results = outputs.slice(1).map((image, index) => ({ id: image.id, status: "success", image, revision: imageRevisionInput(outputs[index], "source", `第 ${index + 1} 次修改`, [], source).revision }) as GenerationResult);
    const choice = adoptImageCandidate("second", [], results.slice(0, 2), source);
    const candidate = getSelectedImageResult(choice, [], results, source, scope.ownerId);
    assert.equal(candidate?.image.id, "second");
    const next = forkRemixImageReturn({ ...base, ...scope, target, selected: { ...selected, content: candidate!.image.dataUrl }, newRunId: "return-second" });
    assert.deepEqual(getImages(next.nodes, next.runId).map(node => node.metadata?.content), ["blob:old-1", "blob:old-2", outputs[2].dataUrl, "blob:old-4", "blob:old-5", "blob:old-6"]);
    assert.deepEqual(remixBatchGenerationNodeIds(assertRemixRunStructure(next.nodes, next.connections, next.runId), next.nodes), []);
});

test("rejects return when a newer active original version exists even though the old version remains intact", () => {
    const { base, scope, target, selected } = handoffFixture();
    const newer = fork(base, { copy: base.plan.copy, images: base.plan.visual.images });
    assert.throws(() => forkRemixImageReturn({ ...newer, ...scope, target, selected, newRunId: "return" }), /版本/);
    assert.equal(remixFinalKey(base.run, newer.nodes), base.run.finalKey);
});

test("authoritative snapshots veto a stale return even when the editor still matches", () => {
    const { base, scope, target } = handoffFixture();
    const timestamp = "2026-12-13T00:00:00.000Z";
    const original = { ...base, id: scope.projectId, updatedAt: timestamp };
    const newer = fork(base, { copy: base.plan.copy, images: base.plan.visual.images });
    assert.doesNotThrow(() => validateRemixImageReturnSnapshots([original], target, timestamp));
    assert.throws(() => validateRemixImageReturnSnapshots([original, { ...original, ...newer }], target, timestamp), /版本/);
    assert.throws(() => validateRemixImageReturnSnapshots([{ ...original, updatedAt: "2026-12-13T00:00:01.000Z" }], target, timestamp), /其他页面更新/);
});

test("rejects return after the account, project or source image task identity changes", () => {
    const { base, scope, image, target, selected } = handoffFixture();
    const nodes = base.nodes.map(node => node === image ? { ...node, metadata: { ...node.metadata, imageTaskResultId: "different" } } : node);
    for (const change of [{ ownerId: "other" }, { projectId: "other" }, { nodes }]) {
        assert.throws(() => forkRemixImageReturn({ ...base, ...scope, target, selected, newRunId: "return", ...change }));
    }
});
