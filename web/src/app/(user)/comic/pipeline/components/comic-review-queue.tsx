"use client";

import { useMemo, useState } from "react";
import { App, Button, Input, Modal, Segmented } from "antd";
import { CheckCircle2, FileText, MessageSquareWarning, RefreshCw } from "lucide-react";

import { StatusDot, type StatusTone } from "@/components/ui/status-dot";
import { canvasThemes } from "@/lib/canvas-theme";
import { errorMessage } from "@/lib/utils";
import { useThemeStore } from "@/stores/use-theme-store";
import { ComicImage } from "../../components/comic-image";
import type { ComicProject } from "../../types";
import { comicPagesInBookOrder } from "../../utils/comic-project";
import { comicPipelinePageApprovable, comicPipelinePageIssues, comicPipelinePageStatus, type ComicPagePipelineStatus } from "../comic-pipeline-machine";

type ComicReviewQueueProps = {
    project: ComicProject;
    onApprove: (pageId: string) => Promise<void>;
    onReturn: (pageId: string, note: string) => void;
    onCompose: (pageId: string) => Promise<void>;
    onBatchApprove: () => Promise<void>;
};

type ReviewFilter = "all" | "ready" | "changes" | "approved" | "failed";

export const COMIC_PIPELINE_STATUS_META: Record<ComicPagePipelineStatus, { label: string; tone: StatusTone }> = {
    queued: { label: "排队", tone: "muted" },
    generating: { label: "出图中", tone: "brand" },
    composing: { label: "待拼页", tone: "cyan" },
    ready: { label: "待审", tone: "brand" },
    approved: { label: "已通过", tone: "green" },
    changes: { label: "需修改", tone: "rose" },
    failed: { label: "失败", tone: "red" },
};

const FILTERS: Array<{ value: ReviewFilter; label: string }> = [
    { value: "all", label: "全部" },
    { value: "ready", label: "待审" },
    { value: "changes", label: "需修改" },
    { value: "approved", label: "已通过" },
    { value: "failed", label: "失败" },
];

export function ComicReviewQueue({ project, onApprove, onReturn, onCompose, onBatchApprove }: ComicReviewQueueProps) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const { message } = App.useApp();
    const [filter, setFilter] = useState<ReviewFilter>("all");
    const [openPageId, setOpenPageId] = useState<string | null>(null);
    const [note, setNote] = useState("");
    const [busy, setBusy] = useState<"approve" | "compose" | "batch" | null>(null);
    const entries = useMemo(() => comicPagesInBookOrder(project), [project]);
    const counts = entries.reduce((total, { page }) => {
        const status = comicPipelinePageStatus(page);
        return {
            ready: total.ready + (status === "ready" ? 1 : 0),
            changes: total.changes + (status === "changes" ? 1 : 0),
            approved: total.approved + (status === "approved" ? 1 : 0),
            failed: total.failed + (status === "failed" ? 1 : 0),
        };
    }, { ready: 0, changes: 0, approved: 0, failed: 0 });
    const filtered = entries.filter(({ page }) => filter === "all" || comicPipelinePageStatus(page) === filter);
    const allApproved = entries.length > 0 && entries.every(({ page }) => page.reviewStatus === "approved" && comicPipelinePageApprovable(page));
    const batchable = entries.filter(({ page }) => page.reviewStatus !== "approved" && page.reviewStatus !== "changes" && comicPipelinePageApprovable(page)).length;
    const selected = entries.find((entry) => entry.page.id === openPageId);
    const selectedStatus = selected ? comicPipelinePageStatus(selected.page) : undefined;
    const selectedIssues = selected ? comicPipelinePageIssues(selected.page) : [];
    const selectedApprovable = selected ? comicPipelinePageApprovable(selected.page) : false;

    const openPage = (pageId: string, pageNote: string) => {
        setNote(pageNote);
        setOpenPageId(pageId);
    };

    const runApprove = async (pageId: string) => {
        setBusy("approve");
        try {
            await onApprove(pageId);
            message.success("页面已通过");
            setOpenPageId(null);
        } catch (error) {
            message.error(errorMessage(error, "通过失败"));
        } finally {
            setBusy(null);
        }
    };

    const runCompose = async (pageId: string) => {
        setBusy("compose");
        try {
            await onCompose(pageId);
            message.success("成品页已更新");
        } catch (error) {
            message.error(errorMessage(error, "更新成品页失败"));
        } finally {
            setBusy(null);
        }
    };

    const runBatch = async () => {
        setBusy("batch");
        try {
            await onBatchApprove();
            message.success("已批量通过可审核的页面");
        } catch (error) {
            message.error(errorMessage(error, "批量通过失败"));
        } finally {
            setBusy(null);
        }
    };

    const runReturn = (pageId: string) => {
        try {
            onReturn(pageId, note.trim());
            message.success("已退回修改");
            setOpenPageId(null);
        } catch (error) {
            message.error(errorMessage(error, "退回失败"));
        }
    };

    return (
        <div className="space-y-4">
            <section className="grid gap-3 sm:grid-cols-4">
                {[
                    { label: "待审", value: counts.ready, hint: "成品页已合成，等待确认" },
                    { label: "需修改", value: counts.changes, hint: "已退回，等待重新处理" },
                    { label: "已通过", value: counts.approved, hint: entries.length ? `${Math.round(counts.approved / entries.length * 100)}% 覆盖` : "暂无页面" },
                    { label: "失败", value: counts.failed, hint: "页格或拼页失败" },
                ].map((item) => <div key={item.label} className="rounded-xl border border-border/70 bg-card/40 px-4 py-3"><div className="flex items-baseline justify-between gap-2"><span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground/60">{item.label}</span><span className="font-mono text-2xl font-semibold tabular-nums">{item.value}</span></div><p className="mt-1 text-[10px] text-muted-foreground/60">{item.hint}</p></div>)}
            </section>

            <section className="space-y-3 rounded-xl border border-border/70 bg-card/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <p className="eyebrow">Review / 成页审核</p>
                        <h3 className="mt-1 text-base font-semibold tracking-tight">只读预览成品页</h3>
                        <p className="mt-1 text-[11px] text-muted-foreground">P1 只做通过 / 退回 / 更新成品页，页内气泡编辑在后续版本提供。</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {allApproved ? <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: "var(--green-ink)" }}><CheckCircle2 className="size-3.5" />全部页面已通过</span> : null}
                        {allApproved ? null : <Button type="primary" size="small" icon={<CheckCircle2 className="size-3.5" />} disabled={!batchable} loading={busy === "batch"} onClick={() => void runBatch()}>批量通过{batchable ? ` (${batchable})` : ""}</Button>}
                    </div>
                </div>
                <Segmented size="small" block value={filter} options={FILTERS} onChange={(value) => setFilter(value)} />
                <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                    {filtered.map(({ chapter, page }) => {
                        const status = comicPipelinePageStatus(page);
                        const issueCount = comicPipelinePageIssues(page).length;
                        return (
                            <article key={page.id} className="rounded-lg border border-border/60 bg-background/30 p-2.5">
                                <button type="button" className="flex w-full items-start gap-3 text-left" onClick={() => openPage(page.id, page.reviewNotes || "")}>
                                    <span className="grid h-24 w-[72px] shrink-0 place-items-center overflow-hidden rounded-md border" style={{ borderColor: theme.node.stroke, background: theme.node.panel }}>
                                        {page.pageImage ? <ComicImage image={page.pageImage} className="size-full object-cover" /> : <span className="px-1 text-center text-[10px] leading-4 text-muted-foreground">待更新</span>}
                                    </span>
                                    <span className="min-w-0 flex-1">
                                        <span className="flex items-center gap-1.5"><StatusDot tone={COMIC_PIPELINE_STATUS_META[status].tone} /><span className="truncate text-xs font-medium">{page.title}</span></span>
                                        <span className="mt-1 block truncate text-[10px] text-muted-foreground">{chapter.title} · {page.panels.length} 格 · {issueCount} 个问题</span>
                                        <span className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-border/60 px-1.5 py-0.5 text-[9px] text-muted-foreground">{COMIC_PIPELINE_STATUS_META[status].label}</span>
                                        {!page.pageImage ? <span className="mt-1.5 block text-[10px] text-muted-foreground">还没有成品页</span> : null}
                                    </span>
                                </button>
                                {page.pageImage ? null : <div className="mt-2 flex justify-end"><Button size="small" icon={<RefreshCw className="size-3.5" />} loading={busy === "compose"} onClick={() => void runCompose(page.id)}>更新成品页</Button></div>}
                            </article>
                        );
                    })}
                    {!filtered.length ? <p className="col-span-full rounded-lg border border-dashed border-border/70 px-4 py-10 text-center text-xs text-muted-foreground">{entries.length ? "没有符合筛选的页面。" : "还没有页面，先完成方案并开始制作。"}</p> : null}
                </div>
            </section>

            <Modal open={Boolean(selected)} title={selected ? selected.page.title : "成品页预览"} width="min(960px, 96vw)" footer={null} centered destroyOnHidden onCancel={() => setOpenPageId(null)}>
                {selected && selectedStatus ? (
                    <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                            <span>{selected.chapter.title} · {selected.page.panels.length} 格 · {selectedIssues.length} 个问题</span>
                            <span className="inline-flex items-center gap-1"><StatusDot tone={COMIC_PIPELINE_STATUS_META[selectedStatus].tone} />{COMIC_PIPELINE_STATUS_META[selectedStatus].label}</span>
                        </div>
                        {selected.page.pageImage ? (
                            <div className="rounded-lg border p-2" style={{ borderColor: theme.node.stroke, background: theme.node.panel }}>
                                <ComicImage image={selected.page.pageImage} className="mx-auto max-h-[58vh] max-w-full object-contain" />
                            </div>
                        ) : (
                            <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border/70 px-4 py-12 text-center text-xs text-muted-foreground">
                                <FileText className="size-6 opacity-50" />
                                <span>还没有成品页，可先更新成品页再审核。</span>
                                <Button size="small" icon={<RefreshCw className="size-3.5" />} loading={busy === "compose"} onClick={() => void runCompose(selected.page.id)}>更新成品页</Button>
                            </div>
                        )}
                        <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-lg border border-border/60 bg-background/30 p-3 thin-scrollbar">
                            <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground/60">页面检查</div>
                            {selectedIssues.length ? selectedIssues.map((issue, index) => (
                                <div key={index} className="flex items-start gap-1.5 text-[11px] leading-5">
                                    <MessageSquareWarning className="mt-0.5 size-3 shrink-0" style={{ color: issue.level === "error" ? "var(--red-ink)" : "var(--brand-ink)" }} />
                                    <span>{issue.message}</span>
                                </div>
                            )) : <p className="m-0 flex items-center gap-1.5 text-[11px]" style={{ color: "var(--green-ink)" }}><CheckCircle2 className="size-3.5" />没有发现明显问题</p>}
                        </div>
                        <label className="block space-y-2 text-xs"><span className="text-muted-foreground">退回备注</span><Input.TextArea rows={3} maxLength={3000} value={note} placeholder="例如：第 2 格人物表情不对，需要重画；第 3 格气泡压住了脸" onChange={(event) => setNote(event.target.value)} /></label>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[10px] text-muted-foreground">P1 只读预览，暂不支持页内气泡编辑与单格重绘。</span>
                            <div className="flex flex-wrap gap-2">
                                <Button loading={busy === "compose"} onClick={() => void runCompose(selected.page.id)}>更新成品页</Button>
                                <Button onClick={() => runReturn(selected.page.id)}>退回修改</Button>
                                <Button type="primary" disabled={!selectedApprovable || selected.page.reviewStatus === "approved"} loading={busy === "approve"} onClick={() => void runApprove(selected.page.id)}>通过</Button>
                            </div>
                        </div>
                        {!selectedApprovable ? <p className="m-0 text-[10px] text-muted-foreground">还有缺图、失败页格或未合成成品页，暂时不能通过。</p> : null}
                    </div>
                ) : null}
            </Modal>
        </div>
    );
}
