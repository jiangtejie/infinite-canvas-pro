"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { App, Button, Image, Modal, Pagination, Select } from "antd";
import { saveAs } from "file-saver";
import { Download, Images } from "lucide-react";
import { accountScopedStore } from "@/lib/account-storage";
import { PageHeader } from "@/components/ui/page-header";
import { SearchField } from "@/components/ui/search-field";
import { EmptyState, LoadingState } from "@/components/ui/state-panel";
import { listVersions, listWorks, type Work } from "@/lib/remix-works";
import { createZip } from "@/lib/zip";
import { useUserStore } from "@/stores/use-user-store";
import { useCanvasStore } from "../canvas/stores/use-canvas-store";
import { canPublishWork, continueTarget, seriesOpensCurrentRun, workImageFileName, workKindFilters, workKindLabel, workLineageSummary, workMissingSourceText, workParentVersion, workSingleFileName, workSourceLabel, workVersionLabel, workZipEntries, workZipFileName, type WorkKindFilter } from "./works-delivery";

const date = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", hour12: false });
const workflowStore = accountScopedStore("creative_workflows");
const continueLabels: Record<Work["kind"], string> = { graphic: "继续编辑画布", series: "继续系列创作", image: "继续修改图片" };

// 系列运行与工作台共用存储；作品页只据此判断继续创作是否还找得到原运行。
async function seriesRunExists(owner: string, workflowId: string) {
    const run = await workflowStore.getItem<{ items?: unknown[] }>(`infinite-canvas:series-runs:${owner}:${workflowId}`);
    return Boolean(run?.items?.length);
}

function WorkImage({ blob, alt, cover = false }: { blob: Blob; alt: string; cover?: boolean }) {
    const [src, setSrc] = useState("");
    useEffect(() => {
        const url = URL.createObjectURL(blob);
        setSrc(url);
        return () => URL.revokeObjectURL(url);
    }, [blob]);
    return src ? <Image src={src} alt={alt} preview={!cover} width="100%" height={cover ? "100%" : undefined}
        style={{ objectFit: cover ? "cover" : "contain" }} /> : null;
}

function WorkDetail({ work, owner, onSelect, onClose }: { work: Work; owner: string; onSelect: (work: Work) => void; onClose: () => void }) {
    const { message } = App.useApp();
    const hydrated = useCanvasStore(s => s.hydrated);
    const projectExists = useCanvasStore(s => s.projects.some(p => p.id === work.projectId));
    const loggedIn = owner !== "guest";
    const [versions, setVersions] = useState<Work[]>([]);
    const [seriesReady, setSeriesReady] = useState<boolean | null>(null);
    const [downloading, setDownloading] = useState(false);
    useEffect(() => {
        let active = true;
        void listVersions(owner, work.lineageId).then(items => { if (active) setVersions(items); }, () => undefined);
        return () => { active = false; };
    }, [owner, work.lineageId]);
    useEffect(() => {
        setSeriesReady(null);
        if (work.kind !== "series") return;
        let active = true;
        const workflowId = work.source?.id || work.projectId;
        void seriesRunExists(owner, workflowId).then(ready => { if (active) setSeriesReady(ready); }, () => { if (active) setSeriesReady(false); });
        return () => { active = false; };
    }, [owner, work]);

    const missing = work.kind === "graphic" ? hydrated && !projectExists : work.kind === "series" && seriesReady === false;
    const parent = workParentVersion(versions, work);
    const opensCurrentRun = seriesOpensCurrentRun(work, versions);
    const download = async () => {
        if (!work.images.length) return;
        setDownloading(true);
        try {
            const single = work.images.length === 1 ? work.images[0] : null;
            saveAs(single || await createZip(workZipEntries(work)),
                single ? (work.kind === "image" ? workSingleFileName(work.title, single.type) : workImageFileName(0, work.title, single.type)) : workZipFileName(work.title));
        } catch {
            message.error("作品下载失败，请重试");
        } finally {
            setDownloading(false);
        }
    };
    return <Modal open centered width={880} onCancel={onClose} title="作品详情"
        styles={{ body: { maxHeight: "70dvh", overflowY: "auto" } }}
        footer={<div className="flex flex-wrap items-center justify-end gap-4">
            <Button icon={<Download className="size-4" />} loading={downloading} disabled={!work.images.length} onClick={() => void download()}>
                {work.images.length > 1 ? `下载整组（${work.images.length} 张）` : "下载图片"}
            </Button>
            {work.kind === "series" && seriesReady === null ? <span className="text-sm text-muted-foreground">正在核对原系列…</span>
                : missing ? <span className="text-sm text-muted-foreground">{workMissingSourceText(work)}</span>
                    : <span className="flex flex-wrap items-center gap-2 text-sm">
                        <Link href={continueTarget(work)} prefetch={false} className="text-brand-ink hover:underline">{continueLabels[work.kind]}</Link>
                        {opensCurrentRun ? <span className="text-muted-foreground">该版本不是最新，继续会打开模板当前运行，不会恢复此版本。</span> : null}
                    </span>}
            {canPublishWork(work, loggedIn) ? <Link href={`/publish?work=${work.id}`} className="text-brand-ink hover:underline">去发布</Link>
                : <span className="text-sm text-muted-foreground">{loggedIn ? "该类型暂不支持发布" : "游客作品仅供本机预览"}</span>}
        </div>}>
        <article className="space-y-4 py-2 [overflow-wrap:anywhere]">
            <header>
                <h2 className="text-xl font-semibold">{work.title || "未命名作品"}</h2>
                <p className="mt-1 text-xs text-muted-foreground">{workKindLabel(work.kind)} · {workVersionLabel(work)} · 来源：{workSourceLabel(work)} · {date.format(new Date(work.createdAt))}</p>
                {versions.length > 1 && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>{workLineageSummary(versions, work.id)}</span>
                    <Select size="small" value={work.id} onChange={id => { const next = versions.find(item => item.id === id); if (next) onSelect(next); }}
                        options={versions.map(item => ({ value: item.id, label: `${workVersionLabel(item)} · ${item.title || "未命名"}` }))} />
                    {parent && <span>父版本 {workVersionLabel(parent)}</span>}
                </div>}
            </header>
            {work.body && <p className="whitespace-pre-wrap leading-7">{work.body}</p>}
            {!!work.tags.length && <p className="text-brand-ink">{work.tags.join("　")}</p>}
            {!!work.images.length && <Image.PreviewGroup>
                <div className={`grid items-start gap-3 ${work.images.length > 1 ? "sm:grid-cols-2" : ""}`}>
                    {work.images.map((blob, i) => <WorkImage key={i} blob={blob} alt={`作品配图 ${i + 1}`} />)}
                </div>
            </Image.PreviewGroup>}
        </article>
    </Modal>;
}

function WorkLibrary({ owner }: { owner: string }) {
    const [works, setWorks] = useState<Work[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [query, setQuery] = useState("");
    const [kind, setKind] = useState<WorkKindFilter>("all");
    const [page, setPage] = useState(1);
    const [selected, setSelected] = useState<Work | null>(null);
    useEffect(() => {
        let active = true;
        void listWorks(owner).then(items => { if (active) setWorks(items); }, () => { if (active) setFailed(true); });
        return () => { active = false; };
    }, [owner, attempt]);
    const kindCounts = useMemo(() => new Map(workKindFilters.map(option => [option.value, option.value === "all" ? works?.length || 0 : works?.filter(work => work.kind === option.value).length || 0])), [works]);

    if (failed) return <div role="alert" className="flex flex-col items-center gap-3 py-10">
        <p>无法读取本机作品，请检查浏览器存储是否可用。</p>
        <Button onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>重新加载</Button>
    </div>;
    if (!works) return <LoadingState layout="wide" label="正在加载作品" />;
    if (!works.length) return <EmptyState className="py-10" title="还没有作品" description="在画布中保存的图文作品会出现在这里。" />;

    const keyword = query.trim().toLowerCase();
    const filtered = works.filter(work => (kind === "all" || work.kind === kind)
        && (!keyword || [work.title, work.body, work.projectTitle, workSourceLabel(work), ...work.tags].some(text => text.toLowerCase().includes(keyword))));
    return <>
        <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1">
                {workKindFilters.map(option => <button key={option.value} type="button" aria-pressed={kind === option.value}
                    className="rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-muted aria-pressed:bg-brand/10 aria-pressed:text-brand-ink"
                    onClick={() => { setKind(option.value); setPage(1); }}>{option.label} {kindCounts.get(option.value)}</button>)}
            </div>
            <SearchField value={query} onChange={v => { setQuery(v); setPage(1); }} placeholder="搜索标题、正文、标签或项目名" />
        </div>
        {filtered.length ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filtered.slice((page - 1) * 12, page * 12).map(work => (
                <button key={work.id} type="button" onClick={() => setSelected(work)} className="surface-card flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-xl border border-border bg-card text-left hover:border-brand/50">
                    <span className="flex aspect-[2/1] w-full items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_bottom,var(--brand-soft),transparent)]">
                        {work.images.length ? <WorkImage cover blob={work.images[0]} alt="" /> : <Images className="size-8 text-muted-foreground" />}
                    </span>
                    <span className="w-full p-4">
                        <span className="block truncate text-sm font-medium">{work.title || "未命名作品"}</span>
                        <span className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                            <span className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[11px]">{workKindLabel(work.kind)}</span>
                            <span className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[11px]">{workVersionLabel(work)}</span>
                            <span className="truncate">{workSourceLabel(work)}</span>
                        </span>
                        <span className="mt-3 flex justify-between gap-2 text-xs text-muted-foreground"><span>{work.images.length} 张图片</span><time dateTime={work.createdAt}>{date.format(new Date(work.createdAt))}</time></span>
                    </span>
                </button>
            ))}
        </div> : <EmptyState className="py-10" title="没有匹配的作品" description="试试其他类型或关键词。" />}
        {filtered.length > 12 && <Pagination responsive className="justify-center" current={page} total={filtered.length} pageSize={12} showSizeChanger={false} onChange={setPage} />}
        {selected && <WorkDetail work={selected} owner={owner} onSelect={setSelected} onClose={() => setSelected(null)} />}
    </>;
}

export default function WorksPage() {
    const ready = useUserStore(s => s.isReady);
    const owner = useUserStore(s => s.user?.id || "guest");
    return <main className="h-full overflow-auto text-foreground">
        <div className="page-shell project-list flex flex-col gap-7 py-10 sm:py-12">
            <PageHeader title="我的作品" description="作品仅保存在本机当前浏览器，不会同步到云端。清除浏览器数据可能导致作品丢失。" className="pb-0" />
            {ready ? <WorkLibrary key={owner} owner={owner} /> : <LoadingState layout="wide" label="正在确认账号" />}
        </div>
    </main>;
}
