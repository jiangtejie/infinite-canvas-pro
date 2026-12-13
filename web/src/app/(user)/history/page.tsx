"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { App, Button, Modal, Pagination, Select } from "antd";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, LoadingState } from "@/components/ui/state-panel";
import { currentAccountId } from "@/lib/account-storage";
import { fetchImageGenerationLogs, fetchVideoGenerationLogs } from "@/services/api/generation-logs";
import { uploadMediaFile } from "@/services/file-storage";
import { uploadImage } from "@/services/image-storage";
import { useAssetStore } from "@/stores/use-asset-store";
import { useUserStore } from "@/stores/use-user-store";
import { listCanvasHistory } from "../canvas/utils/generation-history";
import { useCanvasStore } from "../canvas/stores/use-canvas-store";
import { projectKinds } from "../projects/project-index";
import { readStoredLogs as readImages, mergeGenerationLogs, type GenerationLog as ImageLog } from "../image/history";
import { readStoredLogs as readVideos, mergeVideoLogs, type GenerationLog as VideoLog } from "../video/history";
import { filterHistory, historyIndex, type HistoryItem, type HistoryMedia } from "./history-index";

function Preview({ media, video, detail = false }: { media: HistoryMedia; video: boolean; detail?: boolean }) {
    const [url, setUrl] = useState(media.url);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        if (!media.blob) return;
        const src = URL.createObjectURL(media.blob);
        setUrl(src);
        return () => URL.revokeObjectURL(src);
    }, [media.blob]);
    if (failed) return <span className="text-sm text-muted-foreground">预览不可用</span>;
    if (!url) return null;
    const className = detail ? "max-h-[48dvh] w-full object-contain" : "size-full object-cover";
    return video ? <video controls={detail} muted={!detail} playsInline preload="metadata" src={url} className={className} onError={() => setFailed(true)} />
        : <img src={url} alt="生成图片" className={className} onError={() => setFailed(true)} />;
}

function HistoryDetail({ item, close }: { item: HistoryItem; close: () => void }) {
    const { message } = App.useApp();
    const project = useCanvasStore(s => s.projects.find(p => p.id === item.projectId));
    const [saving, setSaving] = useState<number>();
    async function save(media: HistoryMedia, index: number) {
        const owner = currentAccountId();
        setSaving(index);
        try {
            const input = media.blob || media.url;
            if (!input) throw new Error("媒体不可用");
            const stored = media.storageKey ? { ...media, url: media.url || "" } : item.kind === "image" ? await uploadImage(input) : await uploadMediaFile(input, "video");
            if (currentAccountId() !== owner) return;
            const { storageKey, url, width = 0, height = 0, bytes = 0, mimeType = "" } = stored;
            useAssetStore.getState().addAsset({ kind: item.kind, title: item.prompt.slice(0, 16) || "生成结果", tags: [], source: item.source,
                coverUrl: item.kind === "image" ? url : "", metadata: { prompt: item.prompt, source: "history" },
                data: { storageKey, width, height, bytes, mimeType, ...(item.kind === "image" ? { dataUrl: url } : { url }) } });
            message.success("已加入我的素材");
        } catch { message.error("转存失败，请检查原始媒体是否可用"); }
        finally { setSaving(undefined); }
    }
    return <Modal open centered title="生成详情" width={760} onCancel={close} styles={{ body: { maxHeight: "68dvh", overflowY: "auto" } }}
        footer={<div className="flex flex-wrap items-center justify-end gap-4">
            {item.projectId && (project ? <Link href={`${projectKinds[project.domain ?? "canvas"].base}/${encodeURIComponent(project.id)}`}>返回原项目</Link> : <span className="text-muted-foreground">原项目不可用</span>)}
            <Button type="primary" href={item.reuse}>复用参数</Button>
        </div>}>
        <div className="space-y-4 py-2 [overflow-wrap:anywhere]">
            <p className="text-sm text-muted-foreground">{[item.source, item.projectTitle, item.model, new Date(item.createdAt).toLocaleString("zh-CN")].filter(Boolean).join(" · ")}</p>
            <p className="whitespace-pre-wrap">{item.prompt}</p>
            {item.media.map((media, i) => <div key={i} className="flex flex-col items-center gap-2">
                <Preview media={media} video={item.kind === "video"} detail />
                <Button loading={saving === i} disabled={saving !== undefined} onClick={() => void save(media, i)}>转存素材</Button>
            </div>)}
        </div>
    </Modal>;
}

function HistoryList({ owner, token }: { owner: string; token: string }) {
    const [items, setItems] = useState<HistoryItem[]>();
    const [partial, setPartial] = useState(false);
    const [kind, setKind] = useState("");
    const [source, setSource] = useState("");
    const [days, setDays] = useState(0);
    const [page, setPage] = useState(1);
    const [selected, setSelected] = useState<HistoryItem>();
    useEffect(() => {
        let active = true;
        const warn = () => { if (active) setPartial(true); };
        async function load() {
            const unavailable = (): never[] => { warn(); return []; };
            const [images, videos, canvas] = await Promise.all([readImages().catch(unavailable), readVideos().catch(unavailable), listCanvasHistory(owner).catch(unavailable)]);
            if (!active) return;
            const [mergedImages, mergedVideos] = token ? await Promise.all([
                fetchImageGenerationLogs<ImageLog>(token).then(remote => mergeGenerationLogs(remote, images)).catch(() => { warn(); return images; }),
                fetchVideoGenerationLogs<VideoLog>(token).then(remote => mergeVideoLogs(remote, videos)).catch(() => { warn(); return videos; }),
            ]) : [images, videos];
            if (active) setItems(historyIndex(mergedImages, mergedVideos, canvas));
        }
        void load();
        return () => { active = false; };
    }, [owner, token]);
    if (!items) return <LoadingState layout="wide" label="正在读取生成历史" />;
    const filtered = filterHistory(items, kind, source, days ? Date.now() - days * 86400000 : 0);
    return <>
        <div className="flex flex-wrap items-center gap-3">
            <Select aria-label="类型" value={kind} onChange={v => { setKind(v); setPage(1); }} options={[{ value: "", label: "全部类型" }, { value: "image", label: "图片" }, { value: "video", label: "视频" }]} />
            <Select aria-label="来源" value={source} onChange={v => { setSource(v); setPage(1); }} options={["", "AI 生图", "AI 视频", "画布"].map(value => ({ value, label: value || "全部来源" }))} />
            <Select aria-label="时间" value={days} onChange={v => { setDays(v); setPage(1); }} options={[0, 1, 7, 30].map(value => ({ value, label: value ? `近 ${value} 天` : "全部时间" }))} />
            <span className="text-sm text-muted-foreground">共 {filtered.length} 条</span>
        </div>
        {partial && <p role="alert">部分历史读取失败，仅展示已读取的记录。</p>}
        {!filtered.length ? <EmptyState title={items.length ? "没有匹配的记录" : "暂无生成结果"} description={items.length ? "请调整筛选条件。" : "生成图片或视频后，可在这里查看。"} /> :
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {filtered.slice((page - 1) * 12, page * 12).map(item => <button key={item.key} type="button" onClick={() => setSelected(item)} className="surface-card min-w-0 cursor-pointer overflow-hidden rounded-xl border border-border bg-card text-left hover:border-brand/50">
                    <span className="flex aspect-video items-center justify-center overflow-hidden bg-muted"><Preview media={item.media[0]} video={item.kind === "video"} /></span>
                    <span className="block space-y-2 p-4">
                        <span className="block truncate text-sm font-medium">{item.prompt || item.projectTitle || item.model || "生成结果"}</span>
                        <span className="flex justify-between gap-2 text-xs text-muted-foreground"><span>{item.source} · {item.kind === "video" ? "视频" : `${item.media.length} 张`}</span><time>{new Date(item.createdAt).toLocaleDateString("zh-CN")}</time></span>
                    </span>
                </button>)}
            </div>}
        {filtered.length > 12 && <Pagination responsive current={page} total={filtered.length} pageSize={12} showSizeChanger={false} onChange={setPage} />}
        {selected && <HistoryDetail item={selected} close={() => setSelected(undefined)} />}
    </>;
}

export default function HistoryPage() {
    const { user, isReady, token } = useUserStore();
    const owner = user?.id || "guest";
    return <main className="h-full overflow-auto text-foreground"><div className="page-shell project-list flex flex-col gap-6 py-10 sm:py-12">
        <PageHeader title="生成历史" description="查看生图、视频和画布的生成结果。画布新生成的快照仅保存在当前浏览器。" className="pb-0" />
        {isReady ? <HistoryList key={owner} owner={owner} token={token} /> : <LoadingState layout="wide" label="正在确认账号" />}
    </div></main>;
}
