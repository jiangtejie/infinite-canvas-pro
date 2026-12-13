import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { defaultConfig } from "@/stores/use-config-store";

import { createWorkflowConfig } from "./creative-workflow-model";
import type { SeriesPromptDraft, WorkflowTask } from "./creative-workflow-types";
import { SeriesDeliveryPreview, SeriesPromptDraftCard, WorkflowTaskCard, type SeriesDeliveryPreviewItem } from "./workflow-cards";

function previewItem(patch: Partial<SeriesDeliveryPreviewItem> = {}): SeriesDeliveryPreviewItem {
    return { id: "a", number: 1, title: "封面", status: "success", candidates: 0, ...patch };
}

function draft(patch: Partial<SeriesPromptDraft> = {}): SeriesPromptDraft {
    return { id: "a", title: "封面", prompt: "提示词", status: "draft", ...patch };
}

function task(patch: Partial<WorkflowTask> = {}): WorkflowTask {
    return {
        id: "t-1",
        status: "failed",
        workflowId: "wf-1",
        workflowName: "系列任务",
        prompt: "提示词",
        inputs: {},
        references: [],
        model: "model",
        apiMode: "images",
        config: { ...createWorkflowConfig(defaultConfig), count: "1" },
        count: 1,
        startedAt: 1,
        images: [],
        error: "失败原因",
        ...patch,
    };
}

function elementByLabel(markup: string, selector: "button" | "input" | "textarea", label: string) {
    const pattern = selector === "input" ? new RegExp(`<input[^>]*value="${label}"[^>]*>`) : selector === "textarea" ? /<textarea[^>]*>/ : new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`);
    const match = markup.match(pattern)?.[0];
    // 找不到目标元素直接抛错，避免「缺少 disabled」这类否定断言因为取到空串而假通过。
    if (!match) throw new Error(`未找到 ${selector}[${label}]`);
    return match;
}

function draftCardMarkup(value: SeriesPromptDraft) {
    return renderToStaticMarkup(
        <SeriesPromptDraftCard draft={value} index={0} isFirst={false} isLast={false} onChange={() => {}} onToggleLock={() => {}} onGenerate={() => {}} onCopy={() => {}} onMoveUp={() => {}} onMoveDown={() => {}} onDelete={() => {}} onMarkUnsubmitted={() => {}} />,
    );
}

test("系列整组预览按顺序展示缩略图、状态和锁定", () => {
    const markup = renderToStaticMarkup(
        <SeriesDeliveryPreview
            items={[previewItem({ mediaUrl: "https://example.test/series-a.png", candidates: 2 }), previewItem({ id: "b", number: 2, title: "内页", status: "failed", locked: true })]}
            selected={["a"]}
            onSelect={() => {}}
            onLocate={() => {}}
            onReplace={() => {}}
            onDeepEdit={() => {}}
            onMarkUnsubmitted={() => {}}
        />,
    );
    assert.ok(markup.includes("https://example.test/series-a.png"));
    assert.ok(markup.includes("1. 封面"));
    assert.ok(markup.includes("2. 内页"));
    assert.ok(markup.includes("已完成"));
    assert.ok(markup.includes("失败"));
    assert.ok(markup.includes("已锁定"));
    assert.equal((markup.match(/aria-label="选择第 /g) || []).length, 2);
    assert.ok(markup.includes('aria-label="替换采用图"'));
    assert.ok(markup.includes('aria-label="深度编辑"'));
});

test("锁定项在整组预览中仍可查看和定位，但替换与深度编辑被禁用并提示先解锁", () => {
    const markup = renderToStaticMarkup(
        <SeriesDeliveryPreview
            items={[previewItem({ mediaUrl: "https://example.test/series-a.png", candidates: 2, locked: true })]}
            selected={[]}
            onSelect={() => {}}
            onLocate={() => {}}
            onReplace={() => {}}
            onDeepEdit={() => {}}
            onMarkUnsubmitted={() => {}}
        />,
    );
    assert.ok(markup.includes('aria-label="选择第 1 张"'));
    assert.ok(!elementByLabel(markup, "button", "定位草稿").includes("disabled"));
    assert.ok(elementByLabel(markup, "button", "替换采用图").includes("disabled"));
    assert.ok(elementByLabel(markup, "button", "深度编辑").includes("disabled"));
    assert.ok(markup.includes("已锁定，请先解锁再替换"));
    assert.ok(markup.includes("已锁定，请先解锁再深度编辑"));
});

test("锁定草稿禁止改标题、提示词、移动和删除，锁定开关仍可用", () => {
    const markup = draftCardMarkup(draft({ locked: true }));
    assert.ok(elementByLabel(markup, "input", "封面").includes("disabled"));
    assert.ok(elementByLabel(markup, "textarea", "").includes("disabled"));
    assert.ok(elementByLabel(markup, "button", "上移").includes("disabled"));
    assert.ok(elementByLabel(markup, "button", "下移").includes("disabled"));
    assert.ok(elementByLabel(markup, "button", "删除草稿").includes("disabled"));
    assert.ok(elementByLabel(markup, "button", "生成本项").includes("disabled"));
    assert.ok(!elementByLabel(markup, "button", "解锁").includes("disabled"));
    assert.ok(!elementByLabel(markup, "button", "复制提示词").includes("disabled"));
    assert.ok(markup.includes("已锁定，请先解锁"));
});

test("未锁定草稿的标题、提示词、移动与删除保持可用", () => {
    const markup = draftCardMarkup(draft());
    assert.ok(!elementByLabel(markup, "input", "封面").includes("disabled"));
    assert.ok(!elementByLabel(markup, "textarea", "").includes("disabled"));
    assert.ok(!elementByLabel(markup, "button", "上移").includes("disabled"));
    assert.ok(!elementByLabel(markup, "button", "删除草稿").includes("disabled"));
    assert.ok(!markup.includes("已锁定，请先解锁"));
});

test("待核对草稿显示标记未提交动作，可清除任务后继续生成", () => {
    const markup = draftCardMarkup(draft({ status: "unknown", taskId: "t-1", error: "提交结果未知" }));
    assert.ok(markup.includes("待核对"));
    assert.ok(markup.includes("标记未提交"));
    assert.ok(markup.includes("提交结果未知"));
    const draftMarkup = draftCardMarkup(draft({ status: "draft" }));
    assert.ok(!draftMarkup.includes("标记未提交"));
});

test("整组预览仅为待核对项提供标记未提交", () => {
    const render = (status: SeriesPromptDraft["status"]) => renderToStaticMarkup(
        <SeriesDeliveryPreview items={[previewItem({ status })]} selected={[]} onSelect={() => {}} onLocate={() => {}} onReplace={() => {}} onDeepEdit={() => {}} onMarkUnsubmitted={() => {}} />,
    );
    assert.ok(render("unknown").includes("标记未提交"));
    assert.ok(!render("success").includes("标记未提交"));
});

test("待核对任务卡标注待核对并隐藏重试，失败任务卡仍可重试", () => {
    const unknownMarkup = renderToStaticMarkup(<WorkflowTaskCard task={task({ unknown: true, error: "刷新后未找到该任务记录，请先核对是否已提交" })} now={0} stopping={false} onCopyPrompt={() => {}} onDownload={() => {}} onRetry={() => {}} onStop={() => {}} />);
    assert.ok(unknownMarkup.includes("待核对"));
    assert.ok(!unknownMarkup.includes("重试"));
    assert.ok(unknownMarkup.includes("刷新后未找到该任务记录"));

    const failedMarkup = renderToStaticMarkup(<WorkflowTaskCard task={task()} now={0} stopping={false} onCopyPrompt={() => {}} onDownload={() => {}} onRetry={() => {}} onStop={() => {}} />);
    assert.ok(failedMarkup.includes("失败"));
    assert.ok(failedMarkup.includes("重试"));
});
