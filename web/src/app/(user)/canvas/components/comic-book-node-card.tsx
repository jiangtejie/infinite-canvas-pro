"use client";

import { AlertCircle, ArrowUpRight, BookOpen, Captions, Layers, MoreHorizontal, Plus } from "lucide-react";
import { Dropdown } from "antd";

import { useResolvedMediaSrc } from "@/hooks/use-resolved-media-src";
import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import type { CanvasComicMeta } from "../[id]/lib/comic-graph-types";
import type { CanvasNodeData } from "../types";
import { resolveComicPageSlots } from "../utils/comic-book-state";
import { stopCanvasZoomWheel } from "../utils/scroll-wheel-guard";

const STAGE_LABELS = { concept: "企划", cast: "设定", script: "剧本", layout: "页布局", review: "审稿" } as const;

type ComicBookNodeCardProps = {
    node: CanvasNodeData;
    nodes: CanvasNodeData[];
    comic?: CanvasComicMeta;
    selectedImageCount?: number;
    onOpenWorkbench?: () => void;
    onOpenBook: () => void;
    onEnterLettering: () => void;
    onAddSelectedPages?: () => void;
    onFocusPage?: (pageNodeId: string) => void;
    onHandleMissingPages: () => void;
};

export function ComicBookNodeCard({
    node,
    nodes,
    comic,
    selectedImageCount = 0,
    onOpenWorkbench,
    onOpenBook,
    onEnterLettering,
    onAddSelectedPages,
    onFocusPage,
    onHandleMissingPages,
}: ComicBookNodeCardProps) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const book = node.metadata?.comicBook;
    const projectMode = Boolean(comic);
    const { pageSlots, validPages, missingPageIds } = resolveComicPageSlots({ pageNodeIds: book?.pageNodeIds || [], nodes });
    const composedPages = validPages.filter((page) => page.metadata?.comicPage?.pageImage).length;
    const approvedPages = validPages.filter((page) => page.metadata?.comicPage?.reviewStatus === "approved").length;
    const cover = pageSlots.find((slot) => slot.kind === "available" && slot.page.id === book?.coverNodeId)
        || pageSlots.find((slot) => slot.kind === "available");
    const previewSlots = pageSlots.slice(0, 3);
    const bookFormat = comic?.format ?? book?.format;
    const bookDirection = comic?.direction ?? book?.direction;
    const workbenchAction = onOpenWorkbench || onOpenBook;
    const projectPrimary = comic
        ? !pageSlots.length || comic.stage === "layout" || comic.stage === "review"
            ? { label: !pageSlots.length ? "打开漫画工作台" : comic.stage === "layout" ? "继续页布局" : "继续审稿", action: workbenchAction }
            : { label: "打开漫画册", action: onOpenBook }
        : null;
    const manualPrimary = !validPages.length && selectedImageCount
        ? { label: "加入选中图片", action: onAddSelectedPages || onOpenBook }
        : { label: "打开漫画册", action: onOpenBook };
    const primary = missingPageIds.length
        ? { label: "处理缺页", action: onHandleMissingPages }
        : projectPrimary || manualPrimary;
    const menuItems = [
        ...(comic ? [
            { key: "workbench", label: "打开漫画工作台", onClick: workbenchAction },
            { key: "book", label: "打开漫画册", onClick: onOpenBook },
        ] : primary.label === "打开漫画册" ? [] : [{ key: "book", label: "打开漫画册", onClick: onOpenBook }]),
        ...(validPages.length ? [{ key: "lettering", label: "直接贴字", onClick: onEnterLettering }] : []),
        ...(!comic && selectedImageCount && onAddSelectedPages ? [{ key: "add", label: `加入选中图片 (${selectedImageCount})`, onClick: onAddSelectedPages }] : []),
    ];
    const stopPointer = (event: { stopPropagation: () => void }) => event.stopPropagation();

    return (
        <div className="flex h-full w-full flex-col overflow-hidden text-left" style={{ color: theme.node.text }}>
            <div className={`flex min-h-0 flex-1 gap-2.5 p-3 ${projectMode ? "thin-scrollbar overflow-y-auto" : ""}`} onWheel={projectMode ? stopCanvasZoomWheel : undefined}>
                <div className="relative min-h-0 w-[46%] shrink-0 overflow-hidden rounded-xl border" style={{ background: theme.toolbar.activeBg, borderColor: theme.node.stroke }}>
                    {cover?.kind === "available" ? <BookThumb page={cover.page} projectMode={projectMode} /> : <div className="flex size-full flex-col items-center justify-center gap-2" style={{ color: theme.node.muted }}><BookOpen className="size-8 opacity-60" /><span className="text-[11px]">还没有页面</span></div>}
                    <span className="absolute left-2 top-2 rounded-md px-1.5 py-0.5 text-[10px]" style={{ background: theme.toolbar.panel, color: theme.node.text }}>封面</span>
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <div className="flex min-w-0 items-start gap-2">
                        <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold">{node.title || "漫画册"}</div>
                            <div className="mt-0.5 flex items-center gap-1 text-[10px]" style={{ color: theme.node.placeholder }}><Layers className="size-3" />{bookFormat === "strip" ? "条漫" : "页漫"} · {bookDirection === "ltr" ? "左→右" : "右→左"}</div>
                        </div>
                        {menuItems.length ? <Dropdown trigger={["click"]} menu={{ items: menuItems }}><button type="button" aria-label="漫画册更多操作" className="grid size-7 shrink-0 place-items-center rounded-md border" style={{ background: theme.toolbar.itemHover, borderColor: theme.node.stroke, color: theme.node.muted }} onPointerDown={stopPointer} onMouseDown={stopPointer} onClick={(event) => event.stopPropagation()}><MoreHorizontal className="size-4" /></button></Dropdown> : null}
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px]" style={{ color: missingPageIds.length ? "var(--ant-color-warning)" : theme.node.muted }}>
                        {missingPageIds.length ? <AlertCircle className="size-3" /> : <span className="size-1.5 rounded-full" style={{ background: theme.node.activeStroke }} />}
                        <span className="truncate">{comic ? `${STAGE_LABELS[comic.stage]} · ${validPages.length} 页` : missingPageIds.length ? `缺少 ${missingPageIds.length} 页引用` : `${validPages.length} 页`}</span>
                    </div>
                    {comic ? (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px]" style={{ color: theme.node.placeholder }}>
                            <span>已合成 {composedPages}</span>
                            <span>已通过 {approvedPages}</span>
                            {missingPageIds.length ? <span>缺页 {missingPageIds.length}</span> : null}
                        </div>
                    ) : null}
                    <div className="min-h-0 flex-1">
                        <div className="grid grid-cols-3 gap-1.5">
                            {previewSlots.map((slot, index) => slot.kind === "available" ? (
                                onFocusPage ? (
                                    <button key={slot.pageNodeId} type="button" aria-label={`定位第 ${index + 1} 页：${slot.page.title}`} className="relative aspect-[3/4] overflow-hidden rounded-md border" style={{ borderColor: theme.node.stroke, background: theme.toolbar.activeBg }} onPointerDown={stopPointer} onMouseDown={stopPointer} onClick={(event) => { event.stopPropagation(); onFocusPage(slot.pageNodeId); }}>
                                        <BookThumb page={slot.page} projectMode={projectMode} />
                                        <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[9px] text-white">{String(index + 1).padStart(2, "0")}</span>
                                    </button>
                                ) : (
                                    <div key={slot.pageNodeId} className="relative aspect-[3/4] overflow-hidden rounded-md border" style={{ borderColor: theme.node.stroke, background: theme.toolbar.activeBg }}>
                                        <BookThumb page={slot.page} projectMode={projectMode} />
                                        <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[9px] text-white">{String(index + 1).padStart(2, "0")}</span>
                                    </div>
                                )
                            ) : (
                                <div key={slot.pageNodeId} className="flex aspect-[3/4] flex-col items-center justify-center gap-1 rounded-md border border-dashed text-[9px]" style={{ borderColor: theme.node.stroke, color: theme.node.placeholder }}><AlertCircle className="size-3.5" />缺页</div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
            <div className="flex shrink-0 items-center gap-2 px-3 pb-3">
                <button type="button" className="flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 truncate rounded-lg border px-2 text-[11px] font-medium" style={{ background: theme.toolbar.activeBg, borderColor: theme.node.stroke, color: theme.node.text }} onPointerDown={stopPointer} onMouseDown={stopPointer} onClick={(event) => { event.stopPropagation(); primary.action(); }}><ArrowUpRight className="size-3.5 shrink-0" />{primary.label}</button>
                {validPages.length ? <button type="button" aria-label="直接贴字" className="grid size-8 shrink-0 place-items-center rounded-lg border" style={{ background: theme.toolbar.itemHover, borderColor: theme.node.stroke, color: theme.node.text }} onPointerDown={stopPointer} onMouseDown={stopPointer} onClick={(event) => { event.stopPropagation(); onEnterLettering(); }}><Captions className="size-3.5" /></button> : null}
                {!comic && !validPages.length && selectedImageCount && onAddSelectedPages ? <button type="button" aria-label={`加入选中图片，共 ${selectedImageCount} 张`} className="grid size-8 shrink-0 place-items-center rounded-lg border" style={{ background: theme.toolbar.itemHover, borderColor: theme.node.stroke, color: theme.node.text }} onPointerDown={stopPointer} onMouseDown={stopPointer} onClick={(event) => { event.stopPropagation(); onAddSelectedPages(); }}><Plus className="size-3.5" /></button> : null}
            </div>
        </div>
    );
}

function BookThumb({ page, projectMode }: { page: CanvasNodeData; projectMode: boolean }) {
    const image = page.metadata?.comicPage?.pageImage;
    const resolved = useResolvedMediaSrc(image?.url, image?.storageKey, "image");
    const src = projectMode ? resolved : page.metadata?.content;
    return src ? <img src={src} alt={page.metadata?.comicPage?.title || page.title} draggable={false} className="size-full object-cover" /> : <div className="flex size-full items-center justify-center" style={{ color: "var(--muted-foreground)" }}><BookOpen className="size-5 opacity-50" /></div>;
}
