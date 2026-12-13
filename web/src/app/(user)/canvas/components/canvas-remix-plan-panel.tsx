"use client";

import { useState } from "react";
import { App, Button, Modal, Tag } from "antd";
import { useDownloadFile } from "@/hooks/use-download-file";
import { createZip } from "@/lib/zip";
import { canvasImageBlob } from "../[id]/lib/canvas-publish";
import { remixCopyText } from "../[id]/lib/canvas-source-remix";
import { CircleAlert, ClipboardCheck, Eye, ImageIcon, LoaderCircle, LocateFixed, RefreshCw, Send, Sparkles } from "lucide-react";
import { canvasThemes, type CanvasColorTheme } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import { getRemixRunAction, remixImageReady, remixPlanApproved } from "../[id]/lib/canvas-remix-actions";
import { collectRemixRunIssues, remixBatchGenerationNodeIds, remixBatchResumeBlockReason } from "../[id]/lib/canvas-remix-batch";
import { collectPendingRemixRevisionNodeIds, collectSourceRemixHistory, findRemixRunNode, isRemixFinalized, remixFinalKey } from "../[id]/lib/canvas-source-remix";
import type { RemixRevisionEdit } from "../[id]/lib/canvas-remix-revision";
import { CanvasRemixRevisionEditor } from "./canvas-remix-revision-editor";
import { canvasStatusColors } from "../lib/canvas-palette";
import { REMIX_PLACEMENTS, type RemixRun } from "../remix-types";
import type { CanvasNodeData } from "../types";
import { CANVAS_DIALOG_SIZE } from "../utils/canvas-dialog-size";

const SCOPE_LABELS = { workspace: "企业", brand: "品牌", location: "门店", offering: "商品", listing: "门店商品" } as const;

function methodLabel({ input }: RemixRun) {
    return input.original ? "原创营销" : input.settings.inspiration ? "创意借鉴" : "严格复刻";
}

export function RemixPlanSummary({ run }: { run: RemixRun }) {
    const plan = run.plan;
    if (!plan) return <p>{run.error || "尚未完成整组策划"}</p>;
    return <div className="space-y-5 text-left text-sm leading-6">
        <div>
            <div className="text-base font-semibold leading-6">{plan.copy.title}</div>
            <div className="mt-2 whitespace-pre-wrap">{plan.copy.body}</div>
            <div className="mt-2 text-xs opacity-60">{plan.copy.tags.map((tag) => `#${tag}`).join(" ")}</div>
        </div>
        <div className="space-y-1.5 border-t border-current/15 pt-4">
            <div className="text-[13px] font-semibold">结构与植入</div>
            <p>{plan.sourcePattern.type} · {plan.sourcePattern.preserve.join("；")}</p>
            <p>{plan.marketingPlacement.reason}</p>
            {plan.marketingPlacement.cta ? <p>行动引导：{plan.marketingPlacement.cta}</p> : null}
        </div>
        {run.input.marketing ? <div className="space-y-1.5 border-t border-current/15 pt-4">
            <div className="text-[13px] font-semibold">本次经营资料</div>
            <p>{SCOPE_LABELS[run.input.marketing.scope]} · {[run.input.marketing.workspace.name, run.input.marketing.brand?.name, run.input.marketing.location?.name, ...run.input.marketing.offerings.map((item) => item.name)].filter(Boolean).join(" / ")}</p>
            {run.input.marketing.location ? <p className="text-xs opacity-60">当地特点：{run.input.marketing.location.localContext || "未提供，不推测"}</p> : null}
        </div> : null}
        <details className="rounded-lg border border-current/15 px-3 py-2.5">
            <summary className="cursor-pointer text-[13px] font-semibold">逐张配图（{plan.visual.images.length} 张）</summary>
            <div className="mt-3 space-y-4">{plan.visual.images.map((image, index) => <div key={index}><div className="font-medium">{index + 1}. {image.role}</div><p className="mt-1 whitespace-pre-wrap">{image.prompt}</p><p className="mt-1 text-xs opacity-60">营销参考：{image.referenceAssetIds.map((id) => run.input.marketing?.assets.find((asset) => asset.assetId === id)?.title || id).join("、") || "无"}</p></div>)}</div>
        </details>
        {run.input.marketing ? <details className="rounded-lg border border-current/15 px-3 py-2.5">
            <summary className="cursor-pointer text-[13px] font-semibold">已使用的营销事实（{plan.factsUsed.length} 项）</summary>
            <div className="mt-3 space-y-2">{plan.factsUsed.map((use) => {
                const fact = run.input.marketing!.facts.find((item) => item.id === use.factId)!;
                return <div key={use.factId}><strong>{fact.label}</strong>：{fact.value}<div className="text-xs opacity-60">来源：{fact.subject} · {SCOPE_LABELS[fact.scope]} · 依据：{fact.source} · {use.usedIn.join("、")}</div></div>;
            })}<p className="text-xs opacity-60">引用校验不能代替语义审核，请核对主张与图中文字是否准确。</p></div>
        </details> : null}
    </div>;
}

export function RemixGenerationSummary({ scopes, count, model, credits }: { scopes: Array<{ run: RemixRun; images: CanvasNodeData[] }>; count: number; model: string; credits: number }) {
    const single = scopes.length === 1 && scopes[0].images.length === 1;
    return <div className="space-y-3 text-left">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-border/70 bg-muted/20 px-3 py-2 text-xs">
            <span>模型：{model}</span>
            <span>{credits > 0 ? `预计 ${credits.toLocaleString()} 算力点` : "暂无报价，费用以实际渠道为准"}</span>
            <span className="text-muted-foreground sm:ml-auto">已完成的结果会保留</span>
        </div>
        {scopes.map(({ run, images }) => {
            const image = images[0];
            const index = image?.metadata?.remixIndex || 0;
            const role = run.plan?.visual.images[index - 1]?.role;
            return <div key={run.id} className="rounded-xl border border-border/70 px-3 py-2.5">
                <div className="flex items-center justify-between gap-3 text-[13px] font-medium"><span>{single ? `本次${image?.metadata?.status === "idle" ? "生成" : "重做"} · 第 ${index} 张${role ? ` ${role}` : ""}` : run.plan?.copy.title || "方案配图"}</span><span className="shrink-0 text-xs font-normal text-muted-foreground">{images.length} 张</span></div>
                {single && image ? <p className="mt-1.5 line-clamp-3 text-xs leading-5 text-muted-foreground">{image.metadata?.prompt}</p> : null}
            </div>;
        })}
        <p className="text-xs leading-5 text-muted-foreground">完整方案请在策划节点查看。本次确认只提交上述 {count} 张图片，不重复成功、状态未知或仍可恢复中的任务。</p>
    </div>;
}

type CanvasTheme = (typeof canvasThemes)[CanvasColorTheme];
type RemixWorkbenchContentProps = {
    theme: CanvasTheme;
    openedRunId?: string;
    selectedRunId: string;
    onSelectRun: (runId: string) => void;
    nodes: CanvasNodeData[];
    onGenerate: (runId: string) => void;
    onFinalize: (runId: string) => void;
    onRevise?: (runId: string, edit: RemixRevisionEdit) => void;
    onContinueImage?: (runId: string, nodeId: string) => Promise<void>;
    onRedo: (nodeId: string) => void;
    onReplan: (sourceId: string) => void;
    onPublish: (runId: string) => void;
    onFocusNode: (nodeId: string) => void;
};

export function CanvasRemixWorkbench({ node, nodes, onGenerate, onFinalize, onRevise, onContinueImage, onRedo, onReplan, onPublish, onFocusNode, onClose }: Omit<RemixWorkbenchContentProps, "theme" | "openedRunId" | "selectedRunId" | "onSelectRun"> & { node: CanvasNodeData; onClose: () => void }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const opened = node.metadata!.remixRun!;
    const [selection, setSelection] = useState({ openedId: opened.id, runId: opened.id });
    const selectedRunId = selection.openedId === opened.id ? selection.runId : opened.id;
    return (
        <Modal
            open
            title={node.metadata?.remixRun?.input.original ? "原创方案审阅" : "复刻版本工作台"}
            width={CANVAS_DIALOG_SIZE.lg}
            centered
            mask={{ closable: true }}
            onCancel={onClose}
            footer={null}
            destroyOnHidden
            styles={{ root: { background: theme.node.panel, border: `1px solid ${theme.toolbar.border}`, overflow: "hidden" }, body: { padding: 0, background: theme.node.panel } }}
        >
            <RemixWorkbenchContent
                theme={theme}
                selectedRunId={selectedRunId}
                key={selectedRunId}
                openedRunId={opened.id}
                onSelectRun={(runId) => setSelection({ openedId: opened.id, runId })}
                nodes={nodes}
                onGenerate={onGenerate}
                onFinalize={onFinalize}
                onRevise={onRevise}
                onContinueImage={onContinueImage}
                onRedo={onRedo}
                onReplan={onReplan}
                onPublish={onPublish}
                onFocusNode={onFocusNode}
            />
        </Modal>
    );
}

export function RemixWorkbenchContent({ theme, selectedRunId, openedRunId, onSelectRun, nodes, onGenerate, onFinalize, onRevise, onContinueImage, onRedo, onReplan, onPublish, onFocusNode }: RemixWorkbenchContentProps) {
    const { message, modal } = App.useApp();
    const download = useDownloadFile();
    const [downloading, setDownloading] = useState(false);
    const [editingRunId, setEditingRunId] = useState<string>();
    const current = openedRunId !== undefined ? findRemixRunNode(nodes, openedRunId)
        : findRemixRunNode(nodes, selectedRunId) || nodes.find((item) => item.metadata?.remixRole === "plan");
    if (!current) return <div className="p-8 text-center text-sm" style={{ color: theme.node.muted }}>创作版本不存在</div>;
    const originalRun = current?.metadata?.remixRun;
    const original = originalRun?.input.original;
    const history = original && current && originalRun
        ? [{ runId: originalRun.id, planNodeId: current.id, title: originalRun.plan?.copy.title || original.goal }]
        : collectSourceRemixHistory(nodes, current?.metadata?.remixSourceId || "");
    const selected = history.find((item) => item.runId === selectedRunId) || history[0];
    if (!selected) return <div className="p-8 text-center text-sm" style={{ color: theme.node.muted }}>复刻版本不存在</div>;
    const planNode = findRemixRunNode(nodes, selected.runId)!;
    const run = planNode.metadata!.remixRun!;
    const images = nodes.filter((item) => item.metadata?.remixRunId === run.id && item.metadata.remixRole === "image").sort((a, b) => (a.metadata?.remixIndex || 0) - (b.metadata?.remixIndex || 0));
    const pendingRevisionIds = new Set(collectPendingRemixRevisionNodeIds(run, nodes));
    const completed = images.filter((image) => remixImageReady(image) && !pendingRevisionIds.has(image.id)).length;
    const approved = planNode.metadata?.status === "success" && remixPlanApproved(run);
    const running = run.batch?.status === "running" || images.some((image) => !image.metadata?.imageTaskUnknown && ["loading", "stopping"].includes(image.metadata?.status || ""));
    const status = workbenchStatus(run, planNode, nodes, running, completed);
    const issues = collectRemixRunIssues(run, nodes);
    const issueIds = new Set([...issues.failedNodeIds, ...issues.unknownNodeIds, ...issues.remainingNodeIds]);
    const failedIds = new Set(issues.failedNodeIds);
    const unknownIds = new Set(issues.unknownNodeIds);
    const remainingIds = new Set(issues.remainingNodeIds);
    const hasPublishNode = nodes.some((item) => item.metadata?.remixRunId === run.id && item.metadata.remixRole === "publish");
    const action = getRemixRunAction(run, nodes, hasPublishNode);
    const generating = action.kind === "review" || action.kind === "generate" || action.kind === "retry";
    const resumeBlockReason = remixBatchResumeBlockReason(run, nodes);
    const generationIds = remixBatchGenerationNodeIds(run, nodes);
    const replanTarget = original ? planNode.id : run.input.sourceNodeId;
    const replanDisabled = !replanTarget || running || planNode.metadata?.status === "loading";
    const actionDisabled = action.kind === "replan" ? replanDisabled : generating && (!run.plan || running || run.binding !== "active" || Boolean(resumeBlockReason) || !generationIds.length);
    const actionLabel = generating && resumeBlockReason ? resumeBlockReason : action.label;
    const issueTotal = issueIds.size;
    const canRevise = run.binding === "active" && !running && planNode.metadata?.status === "success";
    const editing = canRevise && editingRunId === run.id && Boolean(run.plan && onRevise);

    const finalized = approved && !running && isRemixFinalized(run, nodes);
    async function downloadGroup() {
        if (!finalized || !run.plan || downloading) return;
        setDownloading(true);
        try {
            const files = await Promise.all(images.map(async ({ metadata }, index) => {
                const data = await canvasImageBlob({ url: metadata?.content, storageKey: metadata?.storageKey });
                return { name: `${String(index + 1).padStart(2, "0")}.${data.type === "image/png" ? "png" : "jpg"}`, data };
            }));
            const zip = await createZip([{ name: "文案.txt", data: remixCopyText(run.plan) }, ...files]);
            download(zip, `${run.plan.copy.title.replace(/[\\/:*?"<>|]/g, "_") || "整组定稿"}.zip`);
        } catch (error) {
            message.error(error instanceof Error ? error.message : "整组下载失败");
        } finally {
            setDownloading(false);
        }
    }

    function runPrimaryAction() {
        if (actionDisabled) return;
        if (action.kind === "finalize") onFinalize(run.id);
        else if (action.kind === "publish") onPublish(run.id);
        else if (action.kind === "replan") onReplan(replanTarget);
        else if (action.kind === "view") onFocusNode(selected.planNodeId);
        else onGenerate(run.id);
    }

    return (
        <div data-canvas-no-zoom className="grid h-[min(760px,76dvh)] min-h-[520px] grid-cols-1 overflow-hidden md:grid-cols-[248px_minmax(0,1fr)]" style={{ background: theme.toolbar.panel, color: theme.node.text }}>
            <aside className="thin-scrollbar flex min-h-0 flex-col border-b md:border-b-0 md:border-r" style={{ borderColor: theme.toolbar.border }}>
                <div className="shrink-0 px-4 pb-3 pt-4">
                    <div className="text-sm font-semibold">{original ? "原创方案" : "复刻版本"}</div>
                    <p className="mt-1 text-xs" style={{ color: theme.node.muted }}>{original ? `计划生成 ${original.count} 张，另做一版会保留当前方案` : `共 ${history.length} 版，切换版本不会改动画布数据`}</p>
                </div>
                <div className="thin-scrollbar flex min-h-0 gap-2 overflow-x-auto px-3 pb-3 md:flex-col md:overflow-y-auto">
                    {history.map((entry, index) => {
                        const entryNode = findRemixRunNode(nodes, entry.runId)!;
                        const entryImages = nodes.filter((item) => item.metadata?.remixRunId === entry.runId && item.metadata.remixRole === "image");
                        const entryRun = entryNode.metadata!.remixRun!;
                        const entryPending = new Set(collectPendingRemixRevisionNodeIds(entryRun, nodes));
                        const entryCompleted = entryImages.filter((image) => remixImageReady(image) && !entryPending.has(image.id)).length;
                        const entryStatus = workbenchStatus(entryRun, entryNode, nodes, entryImages.some((item) => !item.metadata?.imageTaskUnknown && ["loading", "stopping"].includes(item.metadata?.status || "")), entryCompleted);
                        const active = entry.runId === selected.runId;
                        const mode = methodLabel(entryNode.metadata!.remixRun!);
                        return (
                            <button
                                key={entry.runId}
                                type="button"
                                aria-pressed={active}
                                onClick={() => onSelectRun(entry.runId)}
                                className="w-[220px] shrink-0 rounded-xl border px-3 py-3 text-left transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 md:w-full"
                                style={{ background: active ? theme.toolbar.activeBg : "transparent", borderColor: active ? theme.node.activeStroke : theme.toolbar.border, color: theme.node.text, outlineColor: theme.node.activeStroke }}
                            >
                                <span className="block truncate text-[13px] font-medium">版本 {history.length - index} · {entry.title}</span>
                                <span className="mt-1.5 flex items-center justify-between gap-2 text-[11px]" style={{ color: theme.node.muted }}>
                                    <span>{mode} · <span style={{ color: entryStatus.color }}>{entryStatus.label}</span></span>
                                    <span className="tabular-nums">{entryCompleted}/{entryImages.length}</span>
                                </span>
                            </button>
                        );
                    })}
                </div>
            </aside>

            <section className="flex min-h-0 min-w-0 flex-col">
                <header className="shrink-0 border-b px-5 py-4" style={{ borderColor: theme.toolbar.border }}>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ background: `color-mix(in oklch, ${status.color} 12%, transparent)`, color: status.color }}>{status.label}</span>
                        <Tag className="!m-0">{methodLabel(run)}</Tag>
                        {run.input.settings.mode === "marketing" && <Tag className="!m-0">{REMIX_PLACEMENTS[run.input.settings.placement]}</Tag>}
                        <span className="line-clamp-2 min-w-0 flex-1 text-xs" style={{ color: theme.node.muted }} title={original?.goal}>{original?.goal || run.input.settings.goal}</span>
                        <Button size="small" type="text" className="ml-auto" icon={<LocateFixed className="size-4" />} onClick={() => onFocusNode(selected.planNodeId)}>定位版本</Button>
                    </div>
                    <h2 className="mt-2 text-lg font-semibold leading-7">{run.plan?.copy.title || selected.title}</h2>
                    {run.error ? <p className="mt-1 text-xs" style={{ color: canvasStatusColors.error }}>{run.error}</p> : null}
                </header>

                <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto px-5 py-5">
                    <section>
                        <div className="mb-3 flex items-center justify-between gap-3">
                            <h3 className="text-sm font-semibold">策划审核{approved ? " · 已通过" : ""}</h3>
                            {onRevise && run.plan && !editing ? <Button size="small" disabled={!canRevise} onClick={() => setEditingRunId(run.id)}>局部修改</Button> : <span className="text-xs" style={{ color: theme.node.muted }}>文案、结构与逐张提示词</span>}
                        </div>
                        {run.input.settings.inspiration && !original && <p className="mb-3 text-sm">借鉴范围：{run.input.settings.inspiration.aspects.join("、") || "未记录"} · {run.input.settings.inspiration.count} 张</p>}
                        {run.input.settings.direction && <div className="mb-4 space-y-1 break-words text-sm">
                            <p className="font-medium">所选方向：{run.input.settings.direction.title}</p>
                            <p>受众：{run.input.settings.direction.audience}</p>
                            <p>卖点：{run.input.settings.direction.sellingPoint}</p>
                            <p>视觉：{run.input.settings.direction.visual}</p>
                        </div>}
                        <div className="rounded-xl border p-4" style={{ borderColor: theme.toolbar.border, background: theme.node.panel }}>
                            {editing && run.plan && onRevise ? <CanvasRemixRevisionEditor
                                key={run.id}
                                run={{ ...run, plan: run.plan }}
                                onRevise={onRevise}
                                onClose={() => setEditingRunId(undefined)}
                                pendingImageNumbers={images.flatMap((image) => pendingRevisionIds.has(image.id) && image.metadata?.remixIndex ? [image.metadata.remixIndex] : [])}
                            /> : <RemixPlanSummary run={run} />}
                        </div>
                    </section>

                    <section className="mt-6">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold">成品审核</h3>
                            <span className="text-xs tabular-nums" style={{ color: theme.node.muted }}>已完成 {completed}/{images.length}</span>
                        </div>
                        {issueTotal ? (
                            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border px-3 py-2.5 text-xs" style={{ borderColor: theme.toolbar.border, background: theme.node.fill }}>
                                <span className="flex items-center gap-1.5 font-medium"><CircleAlert className="size-3.5" style={{ color: canvasStatusColors.loading }} />待处理 {issueTotal} 项</span>
                                {issues.failedNodeIds.length ? <span style={{ color: canvasStatusColors.error }}>失败 {issues.failedNodeIds.length}</span> : null}
                                {issues.remainingNodeIds.length ? <span>未提交 {issues.remainingNodeIds.length}</span> : null}
                                {issues.unknownNodeIds.length ? <span style={{ color: canvasStatusColors.loading }}>状态未知 {issues.unknownNodeIds.length}</span> : null}
                                <span className="ml-auto" style={{ color: theme.node.muted }}>成功项保留，未知任务不会自动重发</span>
                            </div>
                        ) : null}
                        {images.length ? (
                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                                {images.map((image) => {
                                    const index = image.metadata?.remixIndex || 0;
                                    const role = run.plan?.visual.images[index - 1]?.role;
                                    const failed = failedIds.has(image.id);
                                    const unknown = unknownIds.has(image.id);
                                    const remaining = remainingIds.has(image.id);
                                    const pendingRevision = pendingRevisionIds.has(image.id);
                                    const done = remixImageReady(image) && !pendingRevision;
                                    const canRedo = !editing && !finalized && approved && done && role && !running && !issueIds.has(image.id);
                                    const canAdopt = onRevise && run.plan && canRevise && !editing && pendingRevision && image.metadata?.content && !unknown && !run.revision?.reviewPending;
                                    const label = failed ? "失败" : unknown ? "状态未知" : pendingRevision ? "待重做" : remaining ? "未提交" : done ? "已完成" : image.metadata?.status === "success" ? "缺少成品" : "生成中";
                                    const color = failed ? canvasStatusColors.error : done ? canvasStatusColors.success : canvasStatusColors.loading;
                                    return (
                                        <div key={image.id} className="min-w-0">
                                            <button type="button" className="block w-full text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" style={{ outlineColor: theme.node.activeStroke }} onClick={() => onFocusNode(image.id)}>
                                            <div className="relative aspect-[4/5] overflow-hidden rounded-xl border" style={{ borderColor: theme.toolbar.border, background: theme.toolbar.activeBg }}>
                                                {image.metadata?.content ? <img src={image.metadata.content} alt={`第 ${index} 张${role ? ` ${role}` : ""}`} draggable={false} className="size-full object-contain" /> : <div className="flex size-full flex-col items-center justify-center gap-2 px-3 text-center" style={{ color: theme.node.muted }}><ImageIcon className="size-6 opacity-60" /><span className="text-xs">{failed ? image.metadata?.errorDetails || "生成失败" : unknown ? "任务状态待确认" : remaining ? "等待确认生成" : "等待生成结果"}</span></div>}
                                                <span className="absolute left-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-medium" style={{ background: theme.toolbar.panel, color }}>{label}</span>
                                                {!image.metadata?.imageTaskUnknown && (image.metadata?.status === "loading" || image.metadata?.status === "stopping") ? <LoaderCircle className="absolute bottom-2 right-2 size-4 animate-spin" style={{ color }} /> : null}
                                            </div>
                                            </button>
                                            <div className="mt-1.5 flex items-center justify-between gap-1">
                                                <span className="truncate text-xs font-medium">第 {index} 张{role ? ` · ${role}` : ""}</span>
                                                {canAdopt && run.plan && onRevise ? <Button size="small" type="text" onClick={() => {
                                                    const edit = { copy: run.plan!.copy, images: run.plan!.visual.images, adoptImageNumber: index };
                                                    modal.confirm({
                                                        title: `采用第 ${index} 张的旧图？`,
                                                        content: "将创建新版本，不发起生成、不消耗生成算力。采用前请确认旧图仍符合当前文案与要求。",
                                                        okText: "采用旧图",
                                                        cancelText: "取消",
                                                        onOk: () => {
                                                            try { onRevise(run.id, edit); }
                                                            catch (error) { message.error(error instanceof Error ? error.message : "采用旧图失败"); }
                                                        },
                                                    });
                                                }}>采用旧图</Button> : null}
                                                {canRedo ? <Button size="small" type="text" aria-label={`重做第 ${index} 张`} icon={<RefreshCw className="size-3" />} onClick={() => onRedo(image.id)}>重做</Button> : null}
                                            </div>
                                            {onContinueImage && run.binding === "active" && !editing && !running && !run.revision?.reviewPending && remixImageReady(image) ? (
                                                <Button size="small" type="text" onClick={() => void onContinueImage(run.id, image.id)}>继续修改</Button>
                                            ) : null}
                                        </div>
                                    );
                                })}
                            </div>
                        ) : <div className="rounded-xl border border-dashed px-4 py-8 text-center text-sm" style={{ borderColor: theme.toolbar.border, color: theme.node.muted }}>策划完成后会在这里展示配图槽位</div>}
                    </section>
                </div>

                {!editing ? <footer className="flex shrink-0 flex-wrap items-center gap-3 border-t px-5 py-3.5" style={{ borderColor: theme.toolbar.border }}>
                    <div className="min-w-0 flex-1 text-xs" style={{ color: theme.node.muted }}>
                        <span>已完成 {completed}/{images.length}</span>
                        {run.batch ? <span> · {run.batch.status === "running" ? "批次生成中" : run.batch.status === "paused" ? "批次已暂停" : run.batch.status === "completed" ? "批次已完成" : "批次异常"}，详细进度在画布底部查看</span> : null}
                    </div>
                    <Button disabled={replanDisabled} icon={<RefreshCw className="size-4" />} onClick={() => onReplan(replanTarget)}>另做一版</Button>
                    {finalized ? <Button loading={downloading} onClick={downloadGroup}>整组下载</Button> : null}
                    {action.kind === "review" && generationIds.length > 1 ? <Button disabled={actionDisabled} onClick={() => onRedo(generationIds[0])}>试生成一张</Button> : null}
                    <Button type="primary" disabled={actionDisabled} icon={actionIcon(action.kind)} onClick={runPrimaryAction}>{actionLabel}</Button>
                </footer> : null}
            </section>
        </div>
    );
}

function workbenchStatus(run: RemixRun, planNode: CanvasNodeData, images: CanvasNodeData[], running: boolean, completed: number) {
    if (run.binding === "detached") return { label: "需重新绑定资料", color: canvasStatusColors.loading };
    if (planNode.metadata?.status === "loading") return { label: "策划中", color: canvasStatusColors.loading };
    if (run.error) return { label: "策划失败", color: canvasStatusColors.error };
    if (!run.plan) return { label: "准备中", color: canvasStatusColors.loading };
    if (running || run.batch?.status === "running") return { label: "配图生成中", color: canvasStatusColors.loading };
    if (!remixPlanApproved(run) || planNode.metadata?.status !== "success") return { label: "待策划审核", color: canvasStatusColors.loading };
    if (isRemixFinalized(run, images)) return { label: "已定稿", color: canvasStatusColors.success };
    if (remixFinalKey(run, images)) return { label: "待成品审核", color: canvasStatusColors.loading };
    return { label: completed ? "成品未齐" : "策划已通过", color: canvasStatusColors.loading };
}

function actionIcon(kind: ReturnType<typeof getRemixRunAction>["kind"]) {
    if (kind === "publish") return <Send className="size-4" />;
    if (kind === "replan") return <RefreshCw className="size-4" />;
    if (kind === "view") return <Eye className="size-4" />;
    if (kind === "generate" || kind === "retry") return <Sparkles className="size-4" />;
    return <ClipboardCheck className="size-4" />;
}
