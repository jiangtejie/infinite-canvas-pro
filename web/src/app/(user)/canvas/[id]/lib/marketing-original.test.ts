import test from "node:test";
import assert from "node:assert/strict";
import { readOriginalSetup, originalSource } from "./marketing-original";

import { REMIX_CORE_VERSION } from "../../remix-policy";
import type { RemixRun } from "../../remix-types";
import { applySourceRemixPlan, assertRemixRunStructure, planSourceRemix, remixApprovalKey, remixFinalKey } from "./canvas-source-remix";
import { remixBatchGenerationNodeIds } from "./canvas-remix-batch";
import { publishRemixReviewKey, reconcileSourcePublishNodes } from "./canvas-publish";

const original = { goal: "推广两款新品", count: 6 };
test("游客原创六图：试一张只补五张，重载定稿后仍按整组内容发布", () => {
    const run: RemixRun = { id: "original-six", binding: "active", createdAt: new Date().toISOString(), input: {
        ownerId: "guest", ...originalSource(original), coreVersion: REMIX_CORE_VERSION, skills: [],
        settings: { goal: original.goal, mode: "content", placement: "natural", instruction: "", skills: [] },
    } };
    const group = planSourceRemix({ nodes: [], connections: [], run });
    assert.equal(group.imageNodeIds.length, 6);
    const { nodes, connections } = applySourceRemixPlan(group.nodes, group.connections, run.id, {
        schemaVersion: 1, sourcePattern: { type: "原创", preserve: ["新品介绍"] },
        copy: { title: "夏日新品", body: "两款新品，选出你喜欢的口味。", tags: ["新品"] },
        marketingPlacement: { mode: "content", reason: "介绍两款新品", cta: "" }, factsUsed: [],
        visual: { sharedAnchors: ["清爽夏日"], images: group.imageNodeIds.map((_, i) => ({ sourceImageId: "", role: `介绍${i}`, prompt: `清爽饮料${i}`, referenceAssetIds: [] })) },
    });
    const checked = assertRemixRunStructure(nodes, connections, run.id);
    checked.approvedKey = remixApprovalKey(checked);
    const complete = (id: string) => Object.assign(nodes.find(n => n.id === id)!.metadata!, { status: "success", content: `blob:${id}`, storageKey: id });
    complete(group.imageNodeIds[0]);
    assert.equal(remixFinalKey(checked, nodes), undefined);
    const remaining = remixBatchGenerationNodeIds(checked, nodes);
    assert.deepEqual(remaining, group.imageNodeIds.slice(1));
    remaining.forEach(complete);
    checked.finalKey = remixFinalKey(checked, nodes);
    assert.ok(checked.finalKey);
    const restored = reconcileSourcePublishNodes(JSON.parse(JSON.stringify(nodes)), connections);
    const publish = restored.nodes.find(n => n.metadata?.remixRole === "publish");
    assert.ok(publish);
    assert.equal(publishRemixReviewKey(publish, restored.nodes, restored.connections), checked.finalKey);
});

const setup = (patch = {}) => JSON.stringify({ ownerId: "guest", result: { original, settings: { mode: "content", skills: [] }, ...patch } });

test("原创目标独立于素材源，账号与数量必须有效", () => {
    const result = readOriginalSetup(setup(), "guest");
    assert.deepEqual(result.original, original);
    assert.throws(() => readOriginalSetup(setup(), "another"));
    assert.throws(() => readOriginalSetup(setup({ settings: { mode: "marketing", skills: [] } }), "guest"));
    for (const count of [0, 1.5, 10]) assert.throws(() => readOriginalSetup(setup({ original: { ...original, count } }), "guest"));
    assert.throws(() => readOriginalSetup(setup({ original: { ...original, goal: " " } }), "guest"));
});

test("原创审批输入不伪造原图，需求变化使签名失效", () => {
    const source = originalSource(original);
    assert.equal(source.sourceNodeId, "");
    assert.deepEqual(source.sourceImages, []);
    assert.notEqual(source.sourceSignature, originalSource({ ...original, count: 5 }).sourceSignature);
    assert.notEqual(source.sourceSignature, originalSource({ ...original, goal: "新店" }).sourceSignature);
});
