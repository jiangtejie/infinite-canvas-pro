"use client";

import { useState } from "react";
import { Button, InputNumber, Skeleton } from "antd";
import { AlertTriangle, CheckCircle2, LoaderCircle, Pause, PencilLine, Play, RefreshCw, Sparkles } from "lucide-react";

import { useConfirm } from "@/components/ui/confirm-dialog";
import { StatusDot } from "@/components/ui/status-dot";
import { useModelConfig } from "@/hooks/use-model-config";
import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import { ComicImage } from "../../components/comic-image";
import type { ComicPipelinePhase, ComicProject } from "../../types";
import { comicPagesInBookOrder } from "../../utils/comic-project";
import { comicPipelinePageStatus, comicPipelineProgress } from "../comic-pipeline-machine";
import { useComicPipeline } from "../use-comic-pipeline";
import { ComicPlanGate } from "./comic-plan-gate";
import { COMIC_PIPELINE_STATUS_META, ComicReviewQueue } from "./comic-review-queue";

type ComicPipelineViewProps = {
    project: ComicProject;
    pipeline: ReturnType<typeof useComicPipeline>;
    onOpenAdvanced: () => void;
};

const PHASE_LABELS: Record<ComicPipelinePhase, string> = {
    idle: "未开始",
    planning: "生成方案",
    plan_review: "方案审核",
    producing: "制作中",
    page_review: "成页审核",
    completed: "已完成",
    paused: "已暂停",
    failed: "需要处理",
};

const PRODUCTION_STEPS = [
    { key: "layout", label: "排版" },
    { key: "panel", label: "出图" },
    { key: "compose", label: "贴字拼页" },
    { key: "review", label: "待审" },
] as const;

export function ComicPipelineView({ project, pipeline, onOpenAdvanced }: ComicPipelineViewProps) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const confirm = useConfirm();
    const resolveModelConfig = useModelConfig();
    const [earlyReview, setEarlyReview] = useState(false);
    const [limitDraft, setLimitDraft] = useState<number | null>(null);
    const phase = project.pipeline?.phase || "idle";
    const budget = project.pipeline?.budget;
    const brief = project.pipeline?.brief;
    const pipelineWarnings = project.pipeline?.warnings;
    const progress = comicPipelineProgress(project);
    const entries = comicPagesInBookOrder(project);
    const remaining = budget ? Math.max(0, budget.maxImages - budget.usedImages) : null;
    const composedPages = entries.filter(({ page }) => page.pageImage).length;
    const readyPages = entries.filter(({ page }) => comicPipelinePageStatus(page) === "ready").length;
    const layoutedPages = entries.filter(({ page }) => page.panels.length > 0 && page.panels.every((panel) => panel.layout)).length;
    const stage = project.pipeline?.stage;
    const activeStep = stage === "layout" ? 0 : stage === "panel" || stage === "portrait" ? 1 : stage === "lettering" || stage === "compose" ? 2 : 3;

    const start = async () => {
        if (!resolveModelConfig("text") || !resolveModelConfig("image")) return;
        const accepted = await confirm({
            title: "开始后会重新生成并替换现有方案？",
            description: "生成方案会重新写作整本漫画，现有章节与页面会被新方案替换（只作为简报参考，不会保留）；方案阶段会自动生成主角定妆图，每张都计入图片额度。",
            confirmText: "开始生成",
            tone: "warning",
        });
        if (!accepted) return;
        pipeline.startFromExisting();
    };
    const composePage = async (pageId: string) => {
        await pipeline.composeForReview(pageId);
    };
    const applyBudget = () => {
        if (limitDraft === null) return;
        pipeline.setBudgetLimit(limitDraft);
        setLimitDraft(null);
        pipeline.resume();
    };
    const reviewQueue = (
        <ComicReviewQueue project={project} onApprove={pipeline.approvePage} onReturn={pipeline.returnPage} onCompose={composePage} onBatchApprove={pipeline.batchApprove} />
    );

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-[0.16em]" style={{ color: theme.node.muted }}>Comic Pipeline</p>
                    <h1 className="mt-1 truncate text-xl font-semibold tracking-tight">{project.title || "未命名漫画"}</h1>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" style={{ color: theme.node.muted }}>
                        <span className="rounded-full border px-2 py-0.5 text-[10px]" style={{ borderColor: theme.node.stroke }}>{PHASE_LABELS[phase]}</span>
                        <span>{progress.readyPages}/{progress.totalPages} 页可审 · 格 {progress.donePanels}/{progress.totalPanels} · 已通过 {progress.approvedPages} 页</span>
                        {budget ? <span>剩余额度 {remaining} / {budget.maxImages} 张</span> : <span>尚未开始</span>}
                        {pipeline.running ? <span className="inline-flex items-center gap-1"><LoaderCircle className="size-3 animate-spin" />运行中</span> : null}
                    </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {phase === "producing" ? <Button icon={<Pause className="size-3.5" />} onClick={() => pipeline.pause()}>暂停</Button> : null}
                    {phase === "paused" && project.pipeline?.pauseReason === "user" ? <Button icon={<Play className="size-3.5" />} onClick={() => pipeline.resume()}>继续</Button> : null}
                    <Button icon={<PencilLine className="size-3.5" />} onClick={onOpenAdvanced}>高级编辑</Button>
                </div>
            </div>

            {pipelineWarnings?.length ? (
                <section className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] leading-5 text-amber-700">
                    <div className="flex items-start gap-1.5">
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                        <ul className="m-0 list-disc space-y-0.5 pl-4">
                            {pipelineWarnings.map((warning) => <li key={warning}>{warning}</li>)}
                        </ul>
                    </div>
                </section>
            ) : null}

            {phase === "idle" ? (
                <section className="rounded-xl border border-border/70 bg-card/40 p-6">
                    <p className="eyebrow">AI Pipeline</p>
                    <h2 className="mt-2 text-lg font-semibold tracking-tight">用 AI 生成整本漫画</h2>
                    <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">从现有企划出发，AI 会重新生成角色、分镜与页格，随后自动排版、逐格出图、贴字拼页；你只需要过方案和成页两道审核。</p>
                    <div className="mt-4 grid gap-2 sm:grid-cols-4">
                        {[
                            { label: "章节", value: project.chapters.length },
                            { label: "页面", value: progress.totalPages },
                            { label: "角色", value: project.characters.length },
                            { label: "目标页数", value: brief?.targetPages || project.targetPages || progress.totalPages || 12 },
                        ].map((item) => <div key={item.label} className="rounded-lg border border-border/60 bg-background/40 px-3 py-2"><div className="font-mono text-lg font-semibold tabular-nums">{item.value}</div><div className="text-[10px] text-muted-foreground">{item.label}</div></div>)}
                    </div>
                    <p className="mt-3 text-[11px] leading-5 text-muted-foreground">
                        {brief ? `简报：${brief.idea} · ${brief.format === "strip" ? "条漫" : "页漫"} · ${brief.direction === "rtl" ? "右→左" : "左→右"}${brief.style ? ` · ${brief.style}` : ""}` : `现有内容：${project.genre || "未填题材"} · ${project.logline || "未填 logline"}`}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                        <Button type="primary" icon={<Sparkles className="size-3.5" />} onClick={() => void start()}>从当前内容开始</Button>
                        <Button icon={<PencilLine className="size-3.5" />} onClick={onOpenAdvanced}>高级编辑</Button>
                    </div>
                    <p className="mt-3 text-[10px] leading-5 text-muted-foreground">开始后会重新生成整本方案，现有章节与页面会被替换，只作为简报参考；方案阶段还会自动生成主角定妆图，按张计入图片额度。</p>
                </section>
            ) : null}

            {phase === "planning" ? (
                <section className="rounded-xl border border-border/70 bg-card/40 p-6">
                    <div className="flex items-center gap-2 text-sm font-medium"><LoaderCircle className="size-4 animate-spin text-brand-ink" />{stage === "portrait" ? "正在生成主角定妆图" : "AI 正在生成完整方案"}</div>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">生成企划、角色、分镜与页格；完成后进入方案闸门，可改字段或整案重写。</p>
                    <div className="mt-4 grid gap-3 lg:grid-cols-2"><Skeleton active paragraph={{ rows: 5 }} /><Skeleton active paragraph={{ rows: 5 }} /></div>
                </section>
            ) : null}

            {phase === "plan_review" ? (
                <ComicPlanGate project={project} onPatch={pipeline.patchProject} onApprove={pipeline.approvePlan} onRewrite={pipeline.rewritePlan} onOpenAdvanced={onOpenAdvanced} onBudgetChange={pipeline.setBudgetLimit} />
            ) : null}

            {phase === "producing" ? (
                <>
                    <section className="rounded-xl border border-border/70 bg-card/40 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <p className="eyebrow">Production / 制作</p>
                                <h2 className="mt-1 text-base font-semibold tracking-tight">自动制作进度</h2>
                            </div>
                            <span className="text-[10px] text-muted-foreground">预算到上限会自动暂停，可先审已完成的页</span>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                            {PRODUCTION_STEPS.map((step, index) => {
                                const value = step.key === "layout" ? `${layoutedPages}/${entries.length}` : step.key === "panel" ? `${progress.donePanels}/${progress.totalPanels}` : step.key === "compose" ? `${composedPages}/${entries.length}` : String(readyPages);
                                return (
                                    <div key={step.key} className={`rounded-lg border px-3 py-2 ${index === activeStep ? "border-brand/50 bg-brand/10" : "border-border/60 bg-background/30"}`}>
                                        <div className="font-mono text-sm font-semibold tabular-nums">{value}</div>
                                        <div className="mt-0.5 text-[10px] text-muted-foreground">{step.label}</div>
                                    </div>
                                );
                            })}
                        </div>
                    </section>

                    <section className="rounded-xl border border-border/70 bg-card/40 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                                <p className="eyebrow">Pages / 页缩略图</p>
                                <h2 className="mt-1 text-base font-semibold tracking-tight">{entries.length} 页 · {composedPages} 页已拼合</h2>
                            </div>
                            {composedPages > 0 ? <Button size="small" onClick={() => setEarlyReview((current) => !current)}>{earlyReview ? "收起审核面板" : `先审已完成页 (${composedPages})`}</Button> : null}
                        </div>
                        <div className="mt-3 grid gap-2.5 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
                            {entries.map(({ page }) => {
                                const status = comicPipelinePageStatus(page);
                                return (
                                    <div key={page.id} className="rounded-lg border border-border/60 bg-background/30 p-2">
                                        <div className="grid h-28 place-items-center overflow-hidden rounded-md border" style={{ borderColor: theme.node.stroke, background: theme.node.panel }}>
                                            {page.pageImage ? <ComicImage image={page.pageImage} className="size-full object-cover" /> : <span className="px-1 text-center text-[10px] leading-4 text-muted-foreground">{COMIC_PIPELINE_STATUS_META[status].label}</span>}
                                        </div>
                                        <div className="mt-1.5 flex items-center gap-1"><StatusDot tone={COMIC_PIPELINE_STATUS_META[status].tone} /><span className="truncate text-[11px]">{page.title}</span></div>
                                        <div className="mt-0.5 text-[10px] text-muted-foreground">{page.panels.length} 格 · {COMIC_PIPELINE_STATUS_META[status].label}</div>
                                    </div>
                                );
                            })}
                        </div>
                    </section>

                    {earlyReview && composedPages > 0 ? reviewQueue : null}
                </>
            ) : null}

            {phase === "page_review" ? reviewQueue : null}

            {phase === "completed" ? (
                <>
                    <section className="rounded-xl border border-border/70 bg-card/40 p-5">
                        <div className="flex items-center gap-2 text-sm font-medium" style={{ color: "var(--green-ink)" }}><CheckCircle2 className="size-4" />全部页面已通过</div>
                        <p className="mt-1 text-xs leading-5 text-muted-foreground">可以直接回到画布漫画册查看成品页，或继续在高级编辑里调整企划、剧本与页布局。</p>
                        <div className="mt-3 flex flex-wrap gap-2"><Button icon={<PencilLine className="size-3.5" />} onClick={onOpenAdvanced}>高级编辑</Button></div>
                    </section>
                    {reviewQueue}
                </>
            ) : null}

            {phase === "paused" ? (
                <section className="rounded-xl border border-border/70 bg-card/40 p-5">
                    <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-brand-ink" />
                        <div className="min-w-0">
                            <h2 className="text-base font-semibold tracking-tight">{project.pipeline?.pauseReason === "budget" ? "预算已用完" : project.pipeline?.pauseReason === "error" ? "制作没有完成" : "用户暂停"}</h2>
                            <p className="mt-1 text-xs leading-5 text-muted-foreground">
                                {project.pipeline?.pauseReason === "budget"
                                    ? `已用 ${budget?.usedImages ?? 0} / 上限 ${budget?.maxImages ?? 0} 张；调高上限后可继续，已完成的页不会重做。`
                                    : project.pipeline?.pauseReason === "error"
                                        ? project.pipeline?.lastError || "存在失败项，重试后会从断点继续。"
                                        : "制作已暂停；继续后会从断点续跑，刷新页面也会保持暂停。"}
                            </p>
                        </div>
                    </div>
                    {project.pipeline?.pauseReason === "budget" ? (
                        <div className="mt-3 flex flex-wrap items-end gap-2">
                            <label className="block space-y-1 text-xs"><span className="text-muted-foreground">新的图片上限</span><InputNumber min={Math.max(1, (budget?.usedImages ?? 0) + 1)} max={500} precision={0} value={limitDraft ?? budget?.maxImages} suffix="张" onChange={(value) => setLimitDraft(typeof value === "number" ? value : null)} className="w-40" /></label>
                            <Button type="primary" icon={<Play className="size-3.5" />} disabled={limitDraft === null || limitDraft <= (budget?.usedImages ?? 0)} onClick={applyBudget}>调高上限并继续</Button>
                        </div>
                    ) : project.pipeline?.pauseReason === "error" ? (
                        <div className="mt-3 flex flex-wrap gap-2"><Button icon={<RefreshCw className="size-3.5" />} onClick={() => pipeline.retryFailed()}>重试失败项</Button></div>
                    ) : null}
                </section>
            ) : null}

            {phase === "failed" ? (
                <section className="rounded-xl border border-border/70 bg-card/40 p-5">
                    <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 size-4 shrink-0" style={{ color: "var(--red-ink)" }} />
                        <div className="min-w-0">
                            <h2 className="text-base font-semibold tracking-tight">需要处理</h2>
                            <p className="mt-1 text-xs leading-5 text-muted-foreground">{project.pipeline?.lastError || "存在失败项，可重试或重新生成方案。"}</p>
                        </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                        <Button icon={<RefreshCw className="size-3.5" />} onClick={() => pipeline.retryFailed()}>重试失败项</Button>
                        {progress.donePanels === 0 && brief ? <Button icon={<Sparkles className="size-3.5" />} onClick={() => pipeline.retryPlanning()}>重新生成方案</Button> : null}
                        <Button icon={<PencilLine className="size-3.5" />} onClick={onOpenAdvanced}>高级编辑</Button>
                    </div>
                </section>
            ) : null}
        </div>
    );
}
