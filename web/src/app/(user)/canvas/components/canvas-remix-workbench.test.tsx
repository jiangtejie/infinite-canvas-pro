import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { canvasThemes } from "@/lib/canvas-theme";
import type { RemixRun, SourceRemixPlan } from "../remix-types";
import { CanvasNodeType, type CanvasNodeData } from "../types";
import { remixApprovalKey, remixCopyText, remixFinalKey } from "../[id]/lib/canvas-source-remix";
import { RemixWorkbenchContent } from "./canvas-remix-plan-panel";
import { CanvasRemixRevisionEditor } from "./canvas-remix-revision-editor";

const plan: SourceRemixPlan = {
    schemaVersion: 1,
    sourcePattern: { type: "攻略清单", preserve: ["递进顺序"] },
    copy: { title: "第一版标题", body: "第一版正文", tags: ["周末"] },
    marketingPlacement: { mode: "content", reason: "保留攻略价值", cta: "" },
    factsUsed: [],
    visual: { sharedAnchors: ["浅色卡片"], images: [] },
};

function run(id: string, title: string): RemixRun {
    return {
        id,
        createdAt: id === "run-2" ? "2026-11-25T02:00:00Z" : "2026-11-25T01:00:00Z",
        input: {
            ownerId: "owner-1",
            sourceNodeId: "source-1",
            sourceSignature: "source-signature",
            sourceText: "原始素材",
            sourceImages: [],
            settings: { mode: "content", goal: "保留清单结构", placement: "natural", instruction: "", skills: [] },
            skills: [],
            coreVersion: "remix-1",
        },
        binding: "active",
        plan: { ...plan, copy: { ...plan.copy, title, body: `${title}正文` } },
    };
}

function planNode(value: RemixRun): CanvasNodeData {
    return {
        id: `${value.id}-plan`,
        type: CanvasNodeType.Text,
        title: value.id,
        position: { x: 0, y: 0 },
        width: 420,
        height: 300,
        metadata: { remixRole: "plan", remixRunId: value.id, remixSourceId: "source-1", remixRun: value, status: "success" },
    };
}

function imageNode(runId: string, index: number, metadata: CanvasNodeData["metadata"]): CanvasNodeData {
    return {
        id: `${runId}-image-${index}`,
        type: CanvasNodeType.Image,
        title: `第 ${index} 张`,
        position: { x: 0, y: 0 },
        width: 360,
        height: 480,
        metadata: { remixRole: "image", remixRunId: runId, remixSourceId: "source-1", remixIndex: index, prompt: `提示词 ${index}`, ...metadata },
    };
}

function renderWorkbench(nodes: CanvasNodeData[], selectedRunId = "run-1", openedRunId?: string, onRevise?: Parameters<typeof RemixWorkbenchContent>[0]["onRevise"]) {
    return renderToStaticMarkup(
        <RemixWorkbenchContent
            theme={canvasThemes.light}
            selectedRunId={selectedRunId}
            openedRunId={openedRunId}
            onSelectRun={() => {}}
            nodes={nodes}
            onGenerate={() => {}}
            onFinalize={() => {}}
            onRedo={() => {}}
            onReplan={() => {}}
            onPublish={() => {}}
            onFocusNode={() => {}}
            onRevise={onRevise}
        />,
    );
}

function buttonTag(markup: string, label: string) {
    const labelIndex = markup.indexOf(label);
    assert.notEqual(labelIndex, -1, `missing button: ${label}`);
    const start = markup.lastIndexOf("<button", labelIndex);
    const end = markup.indexOf("</button>", labelIndex);
    assert.ok(start >= 0 && end > start, `missing button: ${label}`);
    return markup.slice(start, end + "</button>".length);
}

test("参考方式独立于品牌，借鉴默认六张且不改动设置记忆", async () => {
    const { buildRemixSetupResult } = await import("./canvas-remix-setup");
    const settings = run("setup", "设置").input.settings;
    for (const mode of ["content", "marketing"] as const) {
        const base = { ...settings, mode };
        assert.deepEqual(buildRemixSetupResult(base), { settings: base });
        assert.deepEqual(buildRemixSetupResult(base, "inspiration").settings.inspiration, { count: 6, aspects: [] });
        for (const count of [1, 9]) assert.equal(buildRemixSetupResult(base, "inspiration", count).settings.inspiration?.count, count);
        assert.deepEqual(buildRemixSetupResult(base, "original", 3), { settings: base, original: { goal: base.goal, count: 3 } });
        assert.equal(base.inspiration, undefined);
    }
});

const direction = { title: "早餐路线", audience: "早班族", sellingPoint: "免排队", visual: "暖调俯拍" };

test("同源同名版本按运行分别审阅，不串用借鉴范围、方向与正文", () => {
    const strict = run("run-1", "同名");
    const inspired = run("run-2", "同名");
    inspired.input.settings = { ...inspired.input.settings, mode: "marketing", inspiration: { count: 6, aspects: ["配色", "节奏"] }, direction };
    inspired.plan!.copy.body = "借鉴版正文";
    const unrelated = run("unrelated", "其他来源");
    unrelated.input.sourceNodeId = "source-2";
    const unrelatedNode = planNode(unrelated);
    unrelatedNode.metadata!.remixSourceId = "source-2";
    const nodes = [unrelatedNode, planNode(strict), planNode(inspired)];
    const first = renderWorkbench(nodes, strict.id, inspired.id);
    assert.match(buttonTag(first, "版本 1 · 同名"), /严格复刻/);
    assert.match(buttonTag(first, "版本 2 · 同名"), /创意借鉴/);
    assert.doesNotMatch(first, /配色|早餐路线|借鉴版正文|其他来源/);
    assert.doesNotMatch(renderWorkbench(nodes, unrelated.id, strict.id), /其他来源/);
    assert.doesNotMatch(renderWorkbench(nodes, unrelated.id, "removed-anchor"), /其他来源|同名/);
    const second = renderWorkbench(nodes, inspired.id);
    for (const text of ["借鉴范围", "配色、节奏", "6 张", ...Object.values(direction), "借鉴版正文"]) assert.ok(second.includes(text), text);
    assert.doesNotMatch(second, /同名正文/);
});

test("工作台按版本集中展示策划、配图和三类待处理项", () => {
    const first = run("run-1", "第一版标题");
    const second = run("run-2", "第二版标题");
    const nodes = [
        planNode(first),
        planNode(second),
        imageNode(first.id, 1, { status: "success", content: "blob:first-result" }),
        imageNode(first.id, 2, { status: "error", errorDetails: "模型请求失败" }),
        imageNode(first.id, 3, { status: "idle" }),
        imageNode(first.id, 4, { status: "loading", imageTaskUnknown: true }),
    ];
    const markup = renderWorkbench(nodes);
    assert.match(markup, /版本 2/);
    assert.match(markup, /版本 1/);
    assert.ok(markup.includes("第一版标题正文"));
    assert.ok(markup.includes("blob:first-result"));
    assert.ok(markup.includes("模型请求失败"));
    assert.match(markup, /失败 1/);
    assert.match(markup, /未提交 1/);
    assert.match(markup, /状态未知 1/);
    assert.ok(buttonTag(markup, "重试失败项（1）").includes("ant-btn-primary"));
    assert.ok(markup.includes("另做一版"));
    assert.ok(!markup.includes("审阅并生成"));
});

test("选中版本不存在时回退最新版本，不展示空工作台", () => {
    const first = run("run-1", "第一版标题");
    const second = run("run-2", "第二版标题");
    const markup = renderWorkbench([planNode(first), planNode(second)], "missing-run");
    assert.ok(markup.includes("第二版标题"));
    assert.ok(markup.includes("第二版标题正文"));
    assert.ok(buttonTag(markup, "版本 2 · 第二版标题").includes('aria-pressed="true"'));
});

test("全部配图完成且已有发布节点时只保留一个去发布主动作", () => {
    const value = run("run-1", "第一版标题");
    const publish: CanvasNodeData = {
        id: "publish-1",
        type: CanvasNodeType.Publish,
        title: "发布",
        position: { x: 0, y: 0 },
        width: 360,
        height: 360,
        metadata: { remixRole: "publish", remixRunId: value.id, remixSourceId: "source-1" },
    };
    value.plan!.visual.images = [{ sourceImageId: "source-1", role: "封面", prompt: "提示词 1", referenceAssetIds: [] }];
    const image = imageNode(value.id, 1, { status: "success", content: "blob:one" });
    const copy: CanvasNodeData = { ...planNode(value), id: "copy", metadata: { remixRole: "copy", remixRunId: value.id, content: remixCopyText(value.plan!) } };
    const render = (result = image) => renderWorkbench([planNode(value), copy, result, publish]);
    assert.doesNotMatch(render(), /确认整组定稿|去发布|重做第/);
    value.approvedKey = remixApprovalKey(value);
    const pending = render();
    assert.match(pending, /策划审核/);
    assert.match(pending, /成品审核/);
    assert.match(buttonTag(pending, "重做第 1 张"), /重做/);
    assert.match(buttonTag(pending, "确认整组定稿"), /ant-btn-primary/);
    assert.doesNotMatch(pending, /去发布/);
    value.finalKey = remixFinalKey(value, [copy, image]);
    assert.ok(value.finalKey);
    for (const status of ["loading", "stopping", "error", "success"] as const) {
        const invalid = imageNode(value.id, 1, { status, content: status === "success" ? "" : "blob:one" });
        assert.doesNotMatch(render(invalid), /确认整组定稿|去发布|重做第/);
    }
    const markup = render();
    assert.doesNotMatch(markup, /确认整组定稿/);
    assert.ok(buttonTag(markup, "去发布").includes("ant-btn-primary"));
    assert.equal(markup.split("去发布").length - 1, 1);
    assert.match(buttonTag(markup, "整组下载"), /整组下载/);
    assert.doesNotMatch(pending, /整组下载/);
    assert.doesNotMatch(render(imageNode(value.id, 1, { status: "success", content: "blob:changed" })), /整组下载/);
});

test("无素材源的原创方案独立审阅，试生成一张后只提示继续剩余", () => {
    const value = run("original", "新品首发");
    value.input = { ...value.input, sourceNodeId: "", sourceText: "", original: { goal: "介绍新品", count: 2 } };
    value.plan = { ...plan, visual: { ...plan.visual, images: ["封面", "详情"].map(role => ({ role, sourceImageId: "", prompt: role, referenceAssetIds: [] })) } };
    const current = planNode(value);
    delete current.metadata!.remixSourceId;
    const first = imageNode(value.id, 1, { status: "idle" });
    const nodes = [planNode(run("other", "无关版本")), current, first, imageNode(value.id, 2, { status: "idle" })];
    value.input.settings.direction = direction;
    const initial = renderWorkbench(nodes, value.id);
    assert.match(initial, /早餐路线/);
    assert.match(initial, /原创方案/);
    assert.match(initial, /介绍新品/);
    assert.doesNotMatch(initial, /复刻|无关版本/);
    assert.doesNotMatch(buttonTag(initial, "试生成一张"), /disabled/);
    first.metadata = { ...first.metadata, status: "success", content: "blob:one" };
    const next = renderWorkbench(nodes, value.id);
    assert.match(buttonTag(next, "继续剩余（1）"), /ant-btn-primary/);
    assert.doesNotMatch(next, /试生成一张|整组下载/);
});

test("局部修改入口仅在有方案且可修订时显示或启用", () => {
    const value = run("run-1", "第一版标题");
    const render = () => renderWorkbench([planNode(value)], value.id, undefined, () => {});
    assert.doesNotMatch(renderWorkbench([planNode(value)]), /局部修改/);
    assert.doesNotMatch(buttonTag(render(), "局部修改"), /disabled/);
    value.binding = "detached";
    assert.match(buttonTag(render(), "局部修改"), /disabled/);
    delete value.plan;
    assert.doesNotMatch(render(), /局部修改/);
});

test("修订编辑器显示文案与单图字段，仅创意借鉴允许选择原图", () => {
    const value = run("run-1", "第一版标题");
    value.input.sourceImages = [{ nodeId: "s1", title: "素材首图", url: "blob:source" }];
    const editablePlan = { ...value.plan!, visual: { ...value.plan!.visual, images: [{ sourceImageId: "s1", role: "封面", prompt: "浅色背景", referenceAssetIds: [] }] } };
    const render = () => renderToStaticMarkup(<CanvasRemixRevisionEditor run={{ ...value, plan: editablePlan }} onRevise={() => {}} onClose={() => {}} />);
    const strict = render();
    for (const text of ["第一版标题", "第一版标题正文", "周末", "浅色背景", "素材首图", "原图与顺序锁定", "查看修改影响"]) assert.ok(strict.includes(text), text);
    assert.doesNotMatch(strict, /role="combobox"|确认并保存新版本/);
    value.input.settings.inspiration = { count: 1, aspects: [] };
    assert.match(render(), /aria-label="第 1 张原图"/);
});

test("待重做配图保留上版预览，但不计入本版已完成", () => {
    const value = run("run-1", "修订版");
    const retained = imageNode(value.id, 1, { status: "success", content: "blob:retained" });
    const dirty = imageNode(value.id, 2, { status: "success", content: "blob:previous" });
    value.revision = { dirtyNodeIds: [dirty.id], baselineByNodeId: { [dirty.id]: "blob:previous" } };
    const render = () => renderWorkbench([planNode(value), retained, dirty], value.id, undefined, () => {});
    const markup = render();
    assert.match(markup, /采用旧图/);
    assert.match(markup, /blob:previous/);
    assert.match(markup, /待重做/);
    assert.match(markup, /已完成 1\/2/);
    dirty.metadata = { ...dirty.metadata, content: "blob:replacement" };
    assert.doesNotMatch(renderWorkbench([planNode(value), retained, dirty]), /待重做/);
});

test("工作台只使用画布主题色，不写入固定黑白背景", () => {
    const value = run("run-1", "第一版标题");
    const markup = renderWorkbench([planNode(value)]);
    assert.ok(markup.includes(canvasThemes.light.toolbar.panel));
    assert.ok(!markup.includes("background:#000"));
    assert.ok(!markup.includes("background:#fff"));
});
