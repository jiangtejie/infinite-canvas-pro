import assert from "node:assert/strict";
import test from "node:test";

import { CanvasNodeType, type CanvasConnection, type CanvasNodeData, type CanvasPublishDraft, type CanvasPublishRecord } from "../../types";
import type { RemixInput, RemixRun } from "../../remix-types";
import { REMIX_CORE_VERSION } from "../../remix-policy";
import { buildSourceMaterialPlan, sourceMaterialSignature } from "./canvas-source-plan";
import { remixApprovalKey, remixFinalKey, applySourceRemixPlan, assertRemixRunStructure, collectSourceMaterialNodes, planSourceRemix } from "./canvas-source-remix";
import { publishRemixReviewKey, buildDefaultPublishDraft, collectPublishInputs, extractPublishTags, findSourcePublishNode, getPublishNodePlacement, isPublishDraftDirty, needsPublishVersionChoice, planPublishNodeConnections, planSourcePublishNode, publishDraftSignature, publishQrExpired, reconcileSourcePublishNodes, reorderPublishImageIds, resolvePublishSource, type CanvasPublishDraftValues } from "./canvas-publish";

const node = (id: string, type: CanvasNodeType, metadata: CanvasNodeData["metadata"] = {}): CanvasNodeData => ({
    id,
    type,
    title: id,
    position: { x: 0, y: 0 },
    width: 200,
    height: 100,
    metadata,
});

const nodeAt = (id: string, type: CanvasNodeType, patch: Partial<CanvasNodeData>): CanvasNodeData => ({ ...node(id, type), ...patch });

const connection = (fromNodeId: string, toNodeId: string): CanvasConnection => ({ id: `${fromNodeId}->${toNodeId}`, fromNodeId, toNodeId });

function remixPublishFixture() {
    const source = node("source-1", CanvasNodeType.Source, { sourceStatus: "success", sourceText: "原始攻略", sourceImages: [{ url: "https://example.test/source.jpg", storageKey: "server:source.jpg", width: 1080, height: 1440, mimeType: "image/jpeg" }] });
    const expanded = buildSourceMaterialPlan(source);
    const nodes = [source, ...expanded.nodes];
    const materialImages = collectSourceMaterialNodes(nodes, source.id).materialImages;
    const input: RemixInput = {
        ownerId: "owner-1", sourceNodeId: source.id, sourceSignature: sourceMaterialSignature(source), sourceText: "原始攻略",
        sourceImages: materialImages.map((image) => ({ nodeId: image.id, title: image.title, url: image.metadata!.content!, storageKey: image.metadata!.storageKey, width: image.metadata!.naturalWidth, height: image.metadata!.naturalHeight, mimeType: image.metadata!.mimeType })),
        settings: { mode: "content", goal: "保留结构", placement: "natural", instruction: "", skills: [] }, skills: [], coreVersion: REMIX_CORE_VERSION,
    };
    const run: RemixRun = { id: "run-1", createdAt: "2026-11-24T00:00:00Z", input, binding: "active" };
    const scaffold = planSourceRemix({ source, nodes, connections: expanded.connections, run });
    const applied = applySourceRemixPlan(scaffold.nodes, scaffold.connections, run.id, {
        schemaVersion: 1, sourcePattern: { type: "攻略清单", preserve: ["第三人称"] }, copy: { title: "复刻标题", body: "复刻正文", tags: ["攻略"] },
        marketingPlacement: { mode: "content", reason: "保留原结构", cta: "" }, factsUsed: [], visual: { sharedAnchors: ["统一视觉"], images: input.sourceImages.map((image) => ({ sourceImageId: image.nodeId, role: "攻略卡片", prompt: "生成清晰攻略卡片", referenceAssetIds: [] })) },
    });
    const current = assertRemixRunStructure(applied.nodes, applied.connections, run.id);
    current.approvedKey = remixApprovalKey(current);
    return {
        run: current,
        nodes: applied.nodes.map((item) => item.metadata?.remixRole === "image" ? { ...item, metadata: { ...item.metadata, status: "success" as const, content: "blob:generated" } } : item),
        connections: applied.connections,
        imageId: scaffold.imageNodeIds[0],
        copyId: scaffold.copyNodeId,
    };
}

test("原创无需素材源，整组定稿后才创建并复用发布节点", () => {
    const { run } = remixPublishFixture();
    run.input = { ...run.input, sourceNodeId: "", sourceSignature: "original:launch", sourceText: "", sourceImages: [], original: { goal: "新品首发", count: 1 } };
    const scaffold = planSourceRemix({ run, nodes: [], connections: [] });
    run.plan!.visual.images[0].sourceImageId = "";
    const { nodes, connections } = applySourceRemixPlan(scaffold.nodes, scaffold.connections, run.id, run.plan!);
    const current = assertRemixRunStructure(nodes, connections, run.id);
    current.approvedKey = remixApprovalKey(current);
    Object.assign(nodes.find(item => item.id === scaffold.imageNodeIds[0])!.metadata!, { status: "success", content: "blob:original" });
    assert.equal(reconcileSourcePublishNodes(nodes, connections).nodes.length, nodes.length);
    current.finalKey = remixFinalKey(current, nodes);
    assert.ok(current.finalKey);
    const result = reconcileSourcePublishNodes(nodes, connections);
    const created = result.nodes.find(item => item.type === CanvasNodeType.Publish)!;
    assert.equal(created.metadata?.remixSourceId, undefined);
    assert.equal(publishRemixReviewKey(created, result.nodes, result.connections), current.finalKey);
    assert.equal(reconcileSourcePublishNodes(result.nodes, result.connections).nodes, result.nodes);
});

const publish = node("publish", CanvasNodeType.Publish);
const text = node("text", CanvasNodeType.Text, { content: "夏日海边穿搭分享\n#穿搭 #海边 #夏日" });
const imageOne = node("img1", CanvasNodeType.Image, { content: "data:image/png;base64,aaa" });
const imageTwo = node("img2", CanvasNodeType.Image, { content: "https://example.com/2.png" });
const video = node("video", CanvasNodeType.Video, { content: "https://example.com/v.mp4" });

const inputs = collectPublishInputs("publish", [publish, text, imageOne, imageTwo, video], [
    connection("text", "publish"),
    connection("img1", "publish"),
    connection("img2", "publish"),
    connection("video", "publish"),
    connection("img1", "publish"),
]);

test("collectPublishInputs only keeps upstream text and images and dedupes repeated nodes", () => {
    assert.match(inputs.text, /夏日海边穿搭分享/);
    assert.deepEqual(inputs.textNodeIds, ["text"]);
    assert.deepEqual(inputs.images.map((item) => item.nodeId), ["img1", "img2"]);
});

test("buildDefaultPublishDraft uses the first line as title and extracts tags", () => {
    const draft = buildDefaultPublishDraft(inputs);
    assert.equal(draft.title, "夏日海边穿搭分享");
    assert.deepEqual(draft.tags, ["穿搭", "海边", "夏日"]);
    assert.equal(draft.body?.includes("#"), false);
    assert.equal(draft.body, "");
    assert.deepEqual(draft.imageNodeIds, ["img1", "img2"]);
    assert.equal(buildDefaultPublishDraft({ text: "x".repeat(40), textNodeIds: [], images: [] }).title?.length, 20);
    const multiLine = buildDefaultPublishDraft({ text: "标题行\n\n正文第一段\n\n#话题", textNodeIds: [], images: [] });
    assert.equal(multiLine.title, "标题行");
    assert.equal(multiLine.body, "正文第一段");
});

test("extractPublishTags dedupes and limits to five tags", () => {
    assert.deepEqual(extractPublishTags("#a #b #a #c #d #e #f"), ["a", "b", "c", "d", "e"]);
    assert.deepEqual(extractPublishTags("没有话题"), []);
});

test("publishQrExpired compares the deadline with the current time", () => {
    const now = Date.parse("2026-01-01T00:00:00Z");
    const record = { id: "r1", qrText: "qr", expiresAt: new Date(now + 60_000).toISOString(), mock: false, status: "issued" as const };
    assert.equal(publishQrExpired(record, now), false);
    assert.equal(publishQrExpired(record, now + 120_000), true);
    assert.equal(publishQrExpired(undefined, now), false);
});
const snapshot: CanvasPublishDraft = { title: "旧标题", body: "旧正文", tags: ["旅行"], imageNodeIds: ["img1", "img2"] };
const issuedRecord: CanvasPublishRecord = { id: "r1", qrText: "qr", expiresAt: "2026-01-01T01:00:00Z", mock: false, status: "issued" };

test("publishDraftSignature ignores surrounding spaces and hashtag prefixes", () => {
    assert.equal(
        publishDraftSignature({ title: " 标题 ", body: "正文", tags: ["#旅行"], imageNodeIds: ["a"] }),
        publishDraftSignature({ title: "标题", body: "正文", tags: ["旅行"], imageNodeIds: ["a"] }),
    );
    assert.notEqual(publishDraftSignature({ ...snapshot }), publishDraftSignature({ ...snapshot, imageNodeIds: ["img2", "img1"] }));
});

test("isPublishDraftDirty compares the current draft with the generated snapshot", () => {
    assert.equal(isPublishDraftDirty(undefined, { ...snapshot, title: "新标题" }, snapshot), false);
    assert.equal(isPublishDraftDirty({ ...issuedRecord, status: "confirmed" }, { ...snapshot, title: "新标题" }, snapshot), false);
    assert.equal(isPublishDraftDirty(issuedRecord, { ...snapshot, title: "新标题" }, undefined), false);
    assert.equal(isPublishDraftDirty(issuedRecord, { ...snapshot }, snapshot), false);
    assert.equal(isPublishDraftDirty(issuedRecord, { ...snapshot, title: "新标题" }, snapshot), true);
    assert.equal(isPublishDraftDirty(issuedRecord, { ...snapshot, body: "新正文" }, snapshot), true);
    assert.equal(isPublishDraftDirty(issuedRecord, { ...snapshot, tags: ["旅行", "摄影"] }, snapshot), true);
    assert.equal(isPublishDraftDirty(issuedRecord, { ...snapshot, imageNodeIds: ["img2", "img1"] }, snapshot), true);
});

test("复刻定稿草稿改变才要求版本选择，发布来源按选择取原定稿或新版本", () => {
    const draft: CanvasPublishDraftValues = { title: "标题", body: "正文", tags: ["话题"], imageNodeIds: ["img1", "img2"] };
    assert.equal(needsPublishVersionChoice("final-1", { ...draft, body: "改过的正文" }, draft), true);
    assert.equal(needsPublishVersionChoice("final-1", { ...draft, imageNodeIds: ["img2", "img1"] }, draft), true);
    assert.equal(needsPublishVersionChoice("final-1", { ...draft }, draft), false);
    assert.equal(needsPublishVersionChoice(undefined, { ...draft, body: "改过的正文" }, draft), false);
    assert.equal(needsPublishVersionChoice(null, { ...draft, body: "改过的正文" }, draft), false);
    assert.deepEqual(resolvePublishSource("canvas-1", "final-1", "once", "work-original"), { source: "work", sourceId: "work-original" });
    assert.deepEqual(resolvePublishSource("canvas-1", "final-1", "variant", "work-original", "work-variant"), { source: "work", sourceId: "work-variant" });
    assert.deepEqual(resolvePublishSource("canvas-1", "final-1", undefined, "work-original"), { source: "work", sourceId: "work-original" });
    assert.deepEqual(resolvePublishSource("canvas-1", undefined, "variant", "", "work-variant"), { source: "canvas", sourceId: "canvas-1" });
});

const publishNode = nodeAt("publish-node", CanvasNodeType.Publish, { position: { x: 1000, y: 0 }, metadata: { publishSourceId: "source-1" } });
const otherPublishNode = nodeAt("publish-other", CanvasNodeType.Publish, { metadata: { publishSourceId: "source-2" } });
const sourceTextForPublish = nodeAt("source-1-remix-text", CanvasNodeType.Text, { metadata: { content: "复刻文案" } });
const sourceImageForPublish = nodeAt("source-1-remix-image-0", CanvasNodeType.Image, { position: { x: 400, y: 0 }, width: 200, height: 200, metadata: { content: "https://example.com/r.png" } });

test("publish image drag reorder inserts at the target position", () => {
    assert.deepEqual(reorderPublishImageIds(["a", "b", "c", "d"], "a", "c"), ["b", "c", "a", "d"]);
    assert.deepEqual(reorderPublishImageIds(["a", "b", "c", "d"], "d", "b"), ["a", "d", "b", "c"]);
    assert.deepEqual(reorderPublishImageIds(["a", "b"], "a", "a"), ["a", "b"]);
    assert.deepEqual(reorderPublishImageIds(["a", "b"], "missing", "b"), ["a", "b"]);
});

test("source publish node is reused by metadata.publishSourceId", () => {
    assert.equal(findSourcePublishNode([publishNode, otherPublishNode], "source-1")?.id, "publish-node");
    assert.equal(findSourcePublishNode([otherPublishNode], "source-1"), undefined);
    assert.equal(findSourcePublishNode([publishNode], ""), undefined);
});

test("publish node connections only add missing upstream links", () => {
    const connections = [{ id: "a->p", fromNodeId: "source-1-remix-text", toNodeId: "publish-node" }];
    assert.deepEqual(planPublishNodeConnections("publish-node", ["source-1-remix-text", "img-1", "img-1", "img-2"], connections), ["img-1", "img-2"]);
    assert.deepEqual(planPublishNodeConnections("publish-node", [], connections), []);
});

test("publish node placement sits right of the remix bounding box", () => {
    assert.deepEqual(
        getPublishNodePlacement([sourceTextForPublish, sourceImageForPublish], ["source-1-remix-text", "source-1-remix-image-0"]),
        { x: 600 + 96 + 260, y: 100 },
    );
    assert.equal(getPublishNodePlacement([], []), null);
});

test("定稿后仅当前图文可发布，换图、改文案、状态未知及断开连接均失效", () => {
    const { run, nodes, connections, imageId, copyId } = remixPublishFixture();
    run.finalKey = remixFinalKey(run, nodes);
    const next = reconcileSourcePublishNodes(nodes, connections);
    const target = next.nodes.find(n => n.type === CanvasNodeType.Publish)!;
    assert.ok(target && run.finalKey);
    assert.equal(publishRemixReviewKey(target, next.nodes, next.connections), run.finalKey);
    for (const [id, patch] of [[imageId, { content: "blob:changed" }], [copyId, { content: "修改后" }], [imageId, { imageTaskUnknown: true }]] as const) {
        const edited = next.nodes.map(n => n.id === id ? { ...n, metadata: { ...n.metadata, ...patch } } : n);
        assert.equal(publishRemixReviewKey(target, edited, next.connections), null);
    }
    assert.equal(publishRemixReviewKey(target, next.nodes, connections), null);
    assert.equal(publishRemixReviewKey(publish, nodes, connections), undefined);
});

test("配图完成未定稿不创建发布节点", () => {
    const { nodes, connections } = remixPublishFixture();
    assert.equal(reconcileSourcePublishNodes(nodes, connections).nodes, nodes);
});

test("发布节点补齐成功配图连接，保留已有二维码和草稿快照", () => {
    const fixture = remixPublishFixture();
    fixture.run.finalKey = remixFinalKey(fixture.run, fixture.nodes);
    assert.ok(fixture.run.finalKey);
    const nodes = [
        ...fixture.nodes,
        { ...publishNode, metadata: { ...publishNode.metadata, publishSourceId: "run-1", publishRecord: { id: "old" } as never, publishDraftSnapshot: { title: "old" } as never } },
    ];
    const next = reconcileSourcePublishNodes(nodes, [...fixture.connections, connection(fixture.copyId, "publish-node")]);
    assert.equal(next.nodes.length, nodes.length);
    assert.deepEqual(next.connections.filter((item) => item.toNodeId === "publish-node").map((item) => item.fromNodeId), [fixture.copyId, fixture.imageId]);
    assert.equal(next.nodes.find((item) => item.id === "publish-node")?.metadata?.publishRecord?.id, "old");
    const unchanged = reconcileSourcePublishNodes(next.nodes, next.connections);
    assert.equal(unchanged.nodes, next.nodes);
    assert.equal(unchanged.connections, next.connections);
});

test("原素材或复刻结构失效后不自动创建发布节点", () => {
    const fixture = remixPublishFixture();
    const staleSource = fixture.nodes.map((item) => item.id === "source-1" ? { ...item, metadata: { ...item.metadata, sourceText: "已更新的原素材" } } : item);
    const stale = reconcileSourcePublishNodes(staleSource, fixture.connections);
    assert.equal(stale.nodes, staleSource);
    assert.equal(stale.connections, fixture.connections);
    const editedCopy = fixture.nodes.map((item) => item.id === fixture.copyId ? { ...item, metadata: { ...item.metadata, content: "手动改过的文案" } } : item);
    const edited = reconcileSourcePublishNodes(editedCopy, fixture.connections);
    assert.equal(edited.nodes, editedCopy);
    assert.equal(edited.connections, fixture.connections);
});

test("source publish plan creates a node once and then only fills missing connections", () => {
    const nodes = [sourceTextForPublish, sourceImageForPublish];
    const created = planSourcePublishNode(nodes, [], "source-1", "source-1-remix-text", ["source-1-remix-image-0"]);
    assert.equal(created.existingPublishNodeId, null);
    assert.deepEqual(created.upstreamNodeIds, ["source-1-remix-text", "source-1-remix-image-0"]);
    assert.deepEqual(created.connectNodeIds, ["source-1-remix-text", "source-1-remix-image-0"]);
    assert.deepEqual(created.createPosition, { x: 600 + 96 + 260, y: 100 });

    const reused = planSourcePublishNode([...nodes, publishNode], [{ id: "a->p", fromNodeId: "source-1-remix-text", toNodeId: "publish-node" }], "source-1", "source-1-remix-text", ["source-1-remix-image-0"]);
    assert.equal(reused.existingPublishNodeId, "publish-node");
    assert.equal(reused.createPosition, null);
    assert.deepEqual(reused.connectNodeIds, ["source-1-remix-image-0"]);
});
