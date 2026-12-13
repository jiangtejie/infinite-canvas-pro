"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, Image, Modal, Pagination } from "antd";
import { Images } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { SearchField } from "@/components/ui/search-field";
import { EmptyState, LoadingState } from "@/components/ui/state-panel";
import { listWorks, type RemixWork } from "@/lib/remix-works";
import { useUserStore } from "@/stores/use-user-store";
import { useCanvasStore } from "../canvas/stores/use-canvas-store";

const date = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short", hour12: false });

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

function WorkDetail({ work, onClose }: { work: RemixWork; onClose: () => void }) {
    const hydrated = useCanvasStore(s => s.hydrated);
    const exists = useCanvasStore(s => s.projects.some(p => p.id === work.projectId));
    return <Modal open centered width={880} onCancel={onClose} title="作品详情"
        styles={{ body: { maxHeight: "70dvh", overflowY: "auto" } }}
        footer={<div className="flex flex-wrap items-center justify-end gap-4">{!hydrated ? "正在读取项目…" : exists ? (
            <Link href={`/canvas/${encodeURIComponent(work.projectId)}`} prefetch={false} className="text-brand-ink hover:underline">返回原画布项目</Link>
        ) : <span className="text-sm text-muted-foreground">原画布项目不存在</span>}
            {useUserStore.getState().user ? <Link href={`/publish?work=${work.id}`} className="text-brand-ink hover:underline">去发布</Link> : <span className="text-sm text-muted-foreground">游客作品仅供本机预览</span>}
        </div>}>
        <article className="space-y-4 py-2 [overflow-wrap:anywhere]">
            <header>
                <h2 className="text-xl font-semibold">{work.title || "未命名作品"}</h2>
                <p className="mt-1 text-xs text-muted-foreground">{work.projectTitle || "未命名项目"} · {date.format(new Date(work.createdAt))}</p>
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
    const [works, setWorks] = useState<RemixWork[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [query, setQuery] = useState("");
    const [page, setPage] = useState(1);
    const [selected, setSelected] = useState<RemixWork | null>(null);
    useEffect(() => {
        let active = true;
        void listWorks(owner).then(items => { if (active) setWorks(items); }, () => { if (active) setFailed(true); });
        return () => { active = false; };
    }, [owner, attempt]);

    if (failed) return <div role="alert" className="flex flex-col items-center gap-3 py-10">
        <p>无法读取本机作品，请检查浏览器存储是否可用。</p>
        <Button onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>重新加载</Button>
    </div>;
    if (!works) return <LoadingState layout="wide" label="正在加载作品" />;
    if (!works.length) return <EmptyState className="py-10" title="还没有作品" description="在画布中保存的图文作品会出现在这里。" />;

    const keyword = query.trim().toLowerCase();
    const filtered = keyword ? works.filter(w => [w.title, w.body, w.projectTitle, ...w.tags].some(text => text.toLowerCase().includes(keyword))) : works;
    return <>
        <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm text-muted-foreground">共 {filtered.length} 件作品</span>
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
                        <span className="mt-1 block truncate text-xs text-muted-foreground">{work.projectTitle || "未命名项目"}</span>
                        <span className="mt-3 flex justify-between gap-2 text-xs text-muted-foreground"><span>{work.images.length} 张图片</span><time dateTime={work.createdAt}>{date.format(new Date(work.createdAt))}</time></span>
                    </span>
                </button>
            ))}
        </div> : <EmptyState className="py-10" title="没有匹配的作品" description="试试其他关键词，或清空搜索框。" />}
        {filtered.length > 12 && <Pagination responsive className="justify-center" current={page} total={filtered.length} pageSize={12} showSizeChanger={false} onChange={setPage} />}
        {selected && <WorkDetail work={selected} onClose={() => setSelected(null)} />}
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
