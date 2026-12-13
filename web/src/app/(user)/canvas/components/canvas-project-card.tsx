"use client";

import { useEffect, useState } from "react";
import { Check, Download, Pencil, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { App, Button, Input } from "antd";

import { ProjectArt } from "@/components/ui/state-panel";
import type { CanvasProjectSummary } from "@/services/api/canvas-tasks";
import { ensureImagePreview, previewUrlFor, resolveImageUrl } from "@/services/image-storage";
import { CanvasNodeType, type CanvasNodeData } from "../types";
import { useCanvasStore, type CanvasProject } from "../stores/use-canvas-store";
import { useCanvasUiStore } from "../stores/use-canvas-ui-store";
import { exportCanvasProjects } from "../utils/canvas-export";
import { isComicCanvasProject, isFilmCanvasProject } from "../utils/canvas-project-domain";
import { comicProjectCardSummary } from "../utils/comic-book-state";

const COMIC_STAGE_LABELS: Record<string, string> = { concept: "企划", cast: "设定", script: "剧本", layout: "页布局", review: "审稿" };
const COMIC_PIPELINE_LABELS: Record<string, string> = { planning: "生成方案", plan_review: "方案审核", producing: "制作中", page_review: "成页审核", completed: "已完成", paused: "已暂停", failed: "需处理" };

export function CanvasProjectCard({ project, basePath = "/canvas", onExport }: { project: CanvasProject; basePath?: string; onExport?: () => void }) {
    const router = useRouter();
    const { message } = App.useApp();
    const renameProject = useCanvasStore((state) => state.renameProject);
    const selectedIds = useCanvasUiStore((state) => state.selectedProjectIds);
    const editingId = useCanvasUiStore((state) => state.editingProjectId);
    const editingTitle = useCanvasUiStore((state) => state.editingProjectTitle);
    const startEditing = useCanvasUiStore((state) => state.startEditingProject);
    const setEditingTitle = useCanvasUiStore((state) => state.setEditingProjectTitle);
    const stopEditing = useCanvasUiStore((state) => state.stopEditingProject);
    const toggleSelected = useCanvasUiStore((state) => state.toggleSelectedProjectId);
    const setDeleteIds = useCanvasUiStore((state) => state.setDeleteProjectIds);
    const editing = editingId === project.id;
    const selected = selectedIds.includes(project.id);
    const loaded = project.loaded !== false;
    const summary = project.summary;
    const comicSummary = loaded && isComicCanvasProject(project) ? comicProjectCardSummary(project) : null;
    const previews = loaded
        ? (comicSummary
            ? comicSummary.previews
            : project.nodes.filter((node) => (node.type === CanvasNodeType.Image && node.metadata?.content) || (node.type === CanvasNodeType.FilmShot && (node.metadata?.filmShot?.imageUrl || node.metadata?.filmShot?.storageKey)) || (node.type === CanvasNodeType.ComicPage && Boolean(node.metadata?.comicPage?.pageImage))).slice(0, 3))
        : (summary?.previews ?? []).map(summaryPreviewNode);
    const filmStats = loaded
        ? (isFilmCanvasProject(project) ? {
            scenes: project.nodes.filter((node) => node.type === CanvasNodeType.FilmScene).length,
            shots: project.nodes.filter((node) => node.type === CanvasNodeType.FilmShot).length,
            videos: project.nodes.filter((node) => node.type === CanvasNodeType.FilmShot && (node.metadata?.filmShot?.videoUrl || node.metadata?.filmShot?.videoStorageKey)).length,
        } : null)
        : (summary?.film ?? null);
    const comicStats = loaded
        ? (comicSummary ? {
            pages: comicSummary.pageCount,
            composed: comicSummary.composedCount,
            missing: comicSummary.missingCount,
            stage: project.comic?.stage || "concept",
        } : null)
        : (summary?.comic ?? null);
    const comicPhase = loaded && isComicCanvasProject(project) ? project.comic?.pipeline?.phase : undefined;
    const nodeCount = loaded ? project.nodes.length : summary?.nodeCount ?? 0;
    const connectionCount = loaded ? project.connections.length : summary?.connectionCount ?? 0;
    const open = () => router.push(`${basePath}/${project.id}`);
    const saveTitle = () => {
        void renameProject(project.id, editingTitle);
        stopEditing();
    };

    return (
        <article
            className={`surface-card group relative flex min-h-[214px] cursor-pointer flex-col overflow-hidden rounded-xl border bg-card text-card-foreground ${selected ? "border-brand-ink! shadow-[0_0_0_1px_color-mix(in_oklch,var(--brand-ink)_55%,transparent)]!" : "border-border"}`}
            onClick={() => !editing && open()}
        >
            <div className={`relative w-full shrink-0 overflow-hidden border-b border-border/70 bg-muted/40 ${basePath === "/comic/studio" ? "aspect-[5/3]" : "aspect-[2/1]"}`}>
                {previews.length ? (
                    <div className={basePath === "/comic/studio"
                        ? "flex h-full justify-center gap-1.5 bg-[radial-gradient(ellipse_at_bottom,var(--brand-soft),transparent)] p-3 [&>img]:object-contain"
                        : "grid h-full grid-cols-1 grid-rows-1 gap-px has-[:nth-child(2)]:grid-cols-[2fr_1fr] has-[:nth-child(3)]:grid-rows-2 [&>*]:w-full [&>*]:rounded-none [&>:first-child]:row-span-full motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-[1.025]"}>
                        {previews.map((node) => (
                            <ProjectNodeThumb key={node.id} projectId={project.id} node={node} />
                        ))}
                    </div>
                ) : basePath !== "/canvas" ? (
                    <div className="grid h-full place-items-center bg-[radial-gradient(ellipse_at_bottom,var(--brand-soft),transparent_80%)]">
                        <ProjectArt kind={basePath === "/comic/studio" ? "comic" : "film"} />
                    </div>
                ) : (
                    <div className="relative h-full overflow-hidden bg-[radial-gradient(ellipse_at_50%_100%,var(--brand-soft),transparent_74%)]">
                        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(circle,var(--grid-dot)_1px,transparent_1.2px)] [background-size:14px_14px] opacity-70" />
                    </div>
                )}
                {basePath === "/film/studio" && <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-2.5 border-y-[3px] border-card bg-[repeating-linear-gradient(90deg,var(--card)_0_8px,var(--brand-soft)_8px_14px)]" />}
                {basePath !== "/comic/studio" && <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-card to-transparent" />}
            </div>

            <div className="flex flex-1 flex-col justify-between gap-6 p-5 pt-4">
                <div className="flex items-start gap-3">
                    <input
                        type="checkbox"
                        checked={selected}
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) => toggleSelected(project.id, event.target.checked)}
                        className="mt-1.5 size-4 shrink-0 cursor-pointer accent-[var(--brand)]"
                        aria-label={`选择 ${project.title}`}
                    />
                    {editing ? (
                        <Input size="small" className="min-w-0" value={editingTitle} onClick={(event) => event.stopPropagation()} onChange={(event) => setEditingTitle(event.target.value)} onKeyDown={(event) => event.key === "Enter" && saveTitle()} autoFocus />
                    ) : (
                        <button
                            type="button"
                            className="min-w-0 cursor-pointer text-left"
                            onClick={(event) => {
                                event.stopPropagation();
                                open();
                            }}
                        >
                            <h2 className="truncate text-lg font-semibold tracking-tight">{project.title}</h2>
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                {comicStats ? (
                                    <>
                                        <span className="chip">{comicStats.pages} 页</span>
                                        <span className="chip">已合成 {comicStats.composed}</span>
                                        {comicStats.missing ? <span className="chip">缺页 {comicStats.missing}</span> : null}
                                        <span className="chip">{comicPhase && comicPhase !== "idle" ? COMIC_PIPELINE_LABELS[comicPhase] || comicPhase : COMIC_STAGE_LABELS[comicStats.stage] || "企划"}</span>
                                    </>
                                ) : filmStats ? (
                                    <>
                                        <span className="chip">{filmStats.shots} 镜</span>
                                        <span className="chip">{filmStats.scenes} 场</span>
                                        {filmStats.videos ? <span className="chip">已出视频 {filmStats.videos}</span> : null}
                                    </>
                                ) : (
                                    <>
                                        <span className="chip">{nodeCount} 节点</span>
                                        <span className="chip">{connectionCount} 连线</span>
                                    </>
                                )}
                            </div>
                        </button>
                    )}
                </div>

                <div className="flex items-end justify-between gap-3">
                    <p className="font-mono text-[11px] tracking-[0.1em] text-muted-foreground/75 uppercase">
                        {new Date(project.updatedAt).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}
                    </p>
                    <div className="flex items-center gap-0.5 opacity-70 transition-opacity group-hover:opacity-100 focus-within:opacity-100" onClick={(event) => event.stopPropagation()}>
                        {editing ? (
                            <>
                                <Button type="text" size="small" shape="circle" className="!size-8 !min-w-8" icon={<Check className="size-4" />} onClick={saveTitle} aria-label="保存名称" />
                                <Button type="text" size="small" shape="circle" className="!size-8 !min-w-8" icon={<X className="size-4" />} onClick={stopEditing} aria-label="取消重命名" />
                            </>
                        ) : (
                            <>
                                <Button type="text" size="small" shape="circle" className="!size-8 !min-w-8" icon={<Download className="size-4" />} onClick={() => onExport ? onExport() : void exportCanvasProjects([project], project.title || "矩灵画布").catch(() => message.error("导出失败，请重试"))} aria-label="导出" />
                                <Button type="text" size="small" shape="circle" className="!size-8 !min-w-8" icon={<Pencil className="size-4" />} onClick={() => startEditing(project.id, project.title)} aria-label="重命名" />
                                <Button type="text" size="small" shape="circle" className="!size-8 !min-w-8" icon={<Trash2 className="size-4" />} onClick={() => setDeleteIds([project.id])} aria-label="删除" />
                            </>
                        )}
                    </div>
                </div>
            </div>
        </article>
    );
}

function summaryPreviewNode(preview: NonNullable<CanvasProjectSummary["previews"]>[number]): CanvasNodeData {
    return {
        id: preview.nodeId,
        type: preview.nodeType as CanvasNodeType,
        title: preview.title || "",
        position: { x: 0, y: 0 },
        width: 0,
        height: 0,
        metadata: { content: preview.content, storageKey: preview.storageKey },
    };
}

export function ProjectCover({ project }: { project: CanvasProject }) {
    const preview = project.summary?.previews?.[0];
    const node = project.loaded === false
        ? preview && summaryPreviewNode(preview)
        : project.nodes.find(({ type, metadata }) =>
            (type === CanvasNodeType.Image && (metadata?.content || metadata?.storageKey)) ||
            (type === CanvasNodeType.FilmShot && (metadata?.filmShot?.imageUrl || metadata?.filmShot?.storageKey)) ||
            (type === CanvasNodeType.ComicPage && metadata?.comicPage?.pageImage));
    if (node) return <ProjectNodeThumb key={node.id} projectId={project.id} node={node} />;
    return project.domain ? <ProjectArt kind={project.domain} /> : <div className="size-full bg-[radial-gradient(circle,var(--grid-dot)_1px,transparent_1.2px)] [background-size:14px_14px]" />;
}

function ProjectNodeThumb({ projectId, node }: { projectId: string; node: CanvasNodeData }) {
    const filmShot = node.metadata?.filmShot;
    const comicPage = node.metadata?.comicPage;
    const content = node.metadata?.content || filmShot?.imageUrl || comicPage?.pageImage?.url || "";
    const storageKey = node.metadata?.storageKey || filmShot?.storageKey || comicPage?.pageImage?.storageKey;
    const previewKey = `canvas-node:${projectId}:${node.id}`;
    const source = `${node.metadata?.primaryImageId || ""}:${node.metadata?.imageTaskResultId || ""}:${storageKey || content}`;
    const [src, setSrc] = useState(() => previewUrlFor(previewKey, source) || (content && !content.startsWith("blob:") ? content : ""));

    useEffect(() => {
        let alive = true;
        const cached = previewUrlFor(previewKey, source);
        if (cached) {
            setSrc(cached);
            return;
        }
        const finish = () => {
            alive = false;
        };
        if (content && !content.startsWith("blob:") && !content.startsWith("data:")) {
            setSrc(content);
            void ensureImagePreview(previewKey, content, storageKey, source).then((preview) => {
                if (alive && preview) setSrc(preview);
            });
            return finish;
        }
        setSrc(content && !content.startsWith("blob:") ? content : "");
        if (!storageKey && !content.startsWith("blob:")) return finish;
        void resolveImageUrl(storageKey, content).then((url) => {
            if (!alive || !url) return;
            setSrc(url);
            if (!url.startsWith("http")) return;
            void ensureImagePreview(previewKey, url, undefined, source).then((preview) => {
                if (alive && preview) setSrc(preview);
            });
        }).catch(() => undefined);
        return finish;
    }, [content, previewKey, source, storageKey]);

    return src ? (
        <img src={src} alt={node.title || ""} loading="lazy" decoding="async" className="h-full min-w-0 flex-1 rounded-[4px] object-cover opacity-90 transition duration-500 group-hover:opacity-100" />
    ) : (
        <div className="h-full min-w-0 flex-1 rounded-[4px] bg-muted/50" />
    );
}
