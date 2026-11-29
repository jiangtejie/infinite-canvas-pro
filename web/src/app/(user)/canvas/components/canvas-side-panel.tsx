"use client";

import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { useParams } from "next/navigation";
import { Empty, Input, Pagination, Select, Spin } from "antd";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, ChevronRight, Clapperboard, Crosshair, Eye, FileText, Group, Image as ImageIcon, Link2, Music2, Plus, Search, Send, Settings2, Type, Video, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";

import { AssetFormModal } from "@/components/assets/asset-form-modal";
import { PromptDetailDialog } from "@/components/prompts/prompt-detail-dialog";
import { useLibraryAssetBrowser, useMyAssetBrowser } from "@/hooks/use-asset-browser";
import { useCopyText } from "@/hooks/use-copy-text";
import { assetInsertPayload, libraryInsertPayload, type InsertAssetPayload } from "@/lib/asset-picker";
import { canvasThemes, type CanvasTheme } from "@/lib/canvas-theme";
import { cn } from "@/lib/utils";
import { CANVAS_Z } from "../[id]/lib/canvas-layer";
import { canvasStatusColors } from "@/app/(user)/canvas/lib/canvas-palette";
import type { AssetLibraryItem } from "@/services/api/assets";
import { fetchPrompts, type Prompt } from "@/services/api/prompts";
import { getImagePreviewRevision, previewUrlFor, subscribeImagePreviews } from "@/services/image-storage";
import type { Asset } from "@/stores/use-asset-store";
import { useThemeStore } from "@/stores/use-theme-store";

import { canvasNodeDisplayStatus, publishDraftText, sourceNodeText } from "../[id]/lib/canvas-node-meta";
import { CanvasNodeType, type CanvasNodeData } from "../types";
import { isCanvasImageNodeType } from "../utils/canvas-panorama";

export const CANVAS_ASSET_DRAG_TYPE = "application/x-infinite-canvas-asset";

const PANEL_EASE = [0.22, 1, 0.36, 1] as const;
const ASSET_PAGE_SIZE = 12;
const PROMPT_CACHE_TIME = 24 * 60 * 60 * 1000;

type PanelTab = "canvas" | "assets" | "prompts";

type Props = {
    nodes: CanvasNodeData[];
    selectedNodeIds: Set<string>;
    open: boolean;
    onFocusNode: (nodeId: string) => void;
    onAssetDragStart: (payload: InsertAssetPayload) => void;
    onAssetDragEnd: () => void;
    onInsertAsset: (payload: InsertAssetPayload) => void;
    onClose: () => void;
};

const NODE_TYPE_ICON: Partial<Record<CanvasNodeType, typeof ImageIcon>> = {
    [CanvasNodeType.Image]: ImageIcon,
    [CanvasNodeType.Panorama]: ImageIcon,
    [CanvasNodeType.Video]: Video,
    [CanvasNodeType.Audio]: Music2,
    [CanvasNodeType.Text]: Type,
    [CanvasNodeType.Config]: Settings2,
    [CanvasNodeType.Director]: Clapperboard,
    [CanvasNodeType.Group]: Group,
    [CanvasNodeType.Source]: Link2,
    [CanvasNodeType.Publish]: Send,
    [CanvasNodeType.Comic]: BookOpen,
};

const NODE_TYPE_LABEL: Partial<Record<CanvasNodeType, string>> = {
    [CanvasNodeType.Image]: "图片",
    [CanvasNodeType.Panorama]: "全景图",
    [CanvasNodeType.Video]: "视频",
    [CanvasNodeType.Audio]: "音频",
    [CanvasNodeType.Text]: "文本",
    [CanvasNodeType.Config]: "生成配置",
    [CanvasNodeType.Director]: "导演台",
    [CanvasNodeType.Group]: "组",
    [CanvasNodeType.Source]: "素材源",
    [CanvasNodeType.Publish]: "发布",
    [CanvasNodeType.Comic]: "漫画册",
};

const NODE_FILTER_OPTIONS = [
    { label: "全部", value: "all" },
    { label: "图片", value: CanvasNodeType.Image },
    { label: "全景图", value: CanvasNodeType.Panorama },
    { label: "文本", value: CanvasNodeType.Text },
    { label: "配置", value: CanvasNodeType.Config },
    { label: "视频", value: CanvasNodeType.Video },
    { label: "音频", value: CanvasNodeType.Audio },
    { label: "导演台", value: CanvasNodeType.Director },
    { label: "组", value: CanvasNodeType.Group },
    { label: "素材源", value: CanvasNodeType.Source },
    { label: "发布", value: CanvasNodeType.Publish },
    { label: "漫画册", value: CanvasNodeType.Comic },
];

const ASSET_TYPE_OPTIONS = [
    { label: "全部", value: "" },
    { label: "文本", value: "text" },
    { label: "图片", value: "image" },
    { label: "视频", value: "video" },
    { label: "音频", value: "audio" },
];

const STATUS_COLOR: Record<string, string> = {
    success: canvasStatusColors.success,
    loading: canvasStatusColors.loading,
    error: canvasStatusColors.error,
};

export function CanvasSidePanel({ nodes, selectedNodeIds, open, onFocusNode, onAssetDragStart, onAssetDragEnd, onInsertAsset, onClose }: Props) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const [tab, setTab] = useState<PanelTab>("canvas");
    const panelRef = useRef<HTMLElement>(null);

    useEffect(() => {
        if (!open) return;
        const handlePointerDown = (event: PointerEvent) => {
            const target = event.target as Element | null;
            if (panelRef.current?.contains(target as Node)) return;
            if (target?.closest?.("[data-canvas-backpack], .ant-modal-root, .ant-select-dropdown, .ant-popover, .ant-tooltip, .ant-dropdown, .ant-drawer, .ant-image-preview-root")) return;
            onClose();
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose();
        };
        document.addEventListener("pointerdown", handlePointerDown, true);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("pointerdown", handlePointerDown, true);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [open, onClose]);

    return (
        <AnimatePresence>
            {open ? <motion.div key="backpack-backdrop" className="fixed inset-0 bg-black/35 md:hidden" onClick={onClose} aria-hidden initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} style={{ zIndex: CANVAS_Z.sideDrawer - 1 }} /> : null}
            {open ? (
                <motion.aside
                    key="backpack-panel"
                    ref={panelRef}
                    role="dialog"
                    aria-label="画布背包"
                    className="fixed left-4 flex w-[min(86vw,360px)] flex-col overflow-hidden rounded-2xl border backdrop-blur-xl max-md:inset-y-0 max-md:left-0 max-md:h-[100dvh] max-md:w-[min(86vw,360px)] max-md:rounded-none max-md:border-y-0 max-md:border-l-0 max-md:pb-[env(safe-area-inset-bottom)] md:absolute md:bottom-[calc(5.75rem_+_env(safe-area-inset-bottom))] md:left-5 md:h-[min(62dvh,560px)] md:w-[336px]"
                    initial={{ opacity: 0, y: 14, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10, scale: 0.97 }}
                    transition={{ duration: 0.22, ease: PANEL_EASE }}
                    style={{ transformOrigin: "bottom left", zIndex: CANVAS_Z.sideDrawer, background: theme.toolbar.panel, backgroundImage: theme.toolbar.sheen, borderColor: theme.toolbar.border, color: theme.node.text, boxShadow: theme.shadow.float, "--canvas-menu-hover": theme.toolbar.itemHover } as CSSProperties}
                    data-canvas-no-zoom
                >
                    <span className="pointer-events-none absolute inset-x-5 top-0 h-px" style={{ background: `linear-gradient(90deg, transparent, color-mix(in srgb, ${theme.node.activeStroke} 55%, transparent), transparent)` }} aria-hidden />
                    <div className="flex items-center justify-between border-b px-3 pb-2.5 pt-3" style={{ borderColor: `color-mix(in srgb, ${theme.toolbar.border} 55%, transparent)` }}>
                        <div className="inline-flex items-center gap-0.5 rounded-lg p-0.5" style={{ background: theme.toolbar.well }}>
                            <PanelTabButton label="画布" active={tab === "canvas"} theme={theme} onClick={() => setTab("canvas")} />
                            <PanelTabButton label="资产" active={tab === "assets"} theme={theme} onClick={() => setTab("assets")} />
                            <PanelTabButton label="提示词库" active={tab === "prompts"} theme={theme} onClick={() => setTab("prompts")} />
                        </div>
                        <button type="button" onClick={onClose} className="grid size-7 shrink-0 place-items-center rounded-full transition-colors hover:bg-[var(--canvas-menu-hover)]" aria-label="收起画布背包">
                            <X className="size-4" />
                        </button>
                    </div>
                    <motion.div key={tab} className="mt-2 min-h-0 flex-1 overflow-hidden" initial={{ opacity: 0.5 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }}>
                        {tab === "canvas" ? (
                            <CanvasNodesTab nodes={nodes} selectedNodeIds={selectedNodeIds} onFocusNode={onFocusNode} theme={theme} />
                        ) : tab === "assets" ? (
                            <CanvasAssetsTab theme={theme} onAssetDragStart={onAssetDragStart} onAssetDragEnd={onAssetDragEnd} onInsert={onInsertAsset} />
                        ) : (
                            <CanvasPromptsTab theme={theme} onInsert={onInsertAsset} />
                        )}
                    </motion.div>
                </motion.aside>
            ) : null}
        </AnimatePresence>
    );
}

function PanelTabButton({ label, active, theme, onClick }: { label: string; active: boolean; theme: CanvasTheme; onClick: () => void }) {
    return (
        <button type="button" onClick={onClick} className={cn("relative rounded-md px-2.5 py-1 text-xs font-semibold transition-opacity", !active && "hover:opacity-80!")} style={{ color: active ? theme.toolbar.activeText : theme.node.text, opacity: active ? 1 : 0.55 }}>
            {active ? <motion.span layoutId="sidePanelTabIndicator" className="absolute inset-0 rounded-md" style={{ background: theme.toolbar.activeBg, boxShadow: `inset 0 1px 0 rgba(255,255,255,.05), inset 0 0 0 1px color-mix(in srgb, ${theme.node.activeStroke} 14%, transparent)` }} transition={{ type: "spring", stiffness: 500, damping: 34 }} /> : null}
            <span className="relative">{label}</span>
        </button>
    );
}

function PanelSearchField({ theme, value, onChange, placeholder }: { theme: CanvasTheme; value: string; onChange: (value: string) => void; placeholder: string }) {
    return (
        <div
            className="flex h-8 items-center gap-1.5 rounded-lg border [border-color:var(--canvas-field-border)] px-2.5 transition-colors focus-within:[border-color:var(--canvas-field-focus)] focus-within:[box-shadow:var(--canvas-field-ring)]"
            style={{ background: theme.toolbar.well, "--canvas-field-border": `color-mix(in srgb, ${theme.node.stroke} 65%, transparent)`, "--canvas-field-focus": theme.node.activeStroke, "--canvas-field-ring": `0 0 0 3px color-mix(in srgb, ${theme.node.activeStroke} 16%, transparent)` } as CSSProperties}
        >
            <Search className="size-3.5 shrink-0 opacity-45" />
            <Input variant="borderless" size="small" allowClear className="min-w-0! flex-1! px-0!" placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} />
        </div>
    );
}

function CanvasNodesTab({ nodes, selectedNodeIds, onFocusNode, theme }: { nodes: CanvasNodeData[]; selectedNodeIds: Set<string>; onFocusNode: (nodeId: string) => void; theme: CanvasTheme }) {
    const projectId = useParams<{ id: string }>().id;
    const [keyword, setKeyword] = useState("");
    const [typeFilter, setTypeFilter] = useState<string>("all");
    const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
    const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});
    useSyncExternalStore(subscribeImagePreviews, getImagePreviewRevision, getImagePreviewRevision);

    const filtered = useMemo(() => {
        const query = keyword.trim().toLowerCase();
        return nodes.filter((node) => {
            if (typeFilter !== "all" && node.type !== typeFilter) return false;
            return !query || [node.title, NODE_TYPE_LABEL[node.type], node.metadata?.content, node.metadata?.prompt, sourceNodeText(node), publishDraftText(node)].filter(Boolean).join(" ").toLowerCase().includes(query);
        });
    }, [keyword, nodes, typeFilter]);
    const treeRows = useMemo(() => {
        const filteredIds = new Set(filtered.map((node) => node.id));
        const groups = new Set(nodes.filter((node) => node.type === CanvasNodeType.Group).map((node) => node.id));
        const children = new Map<string, CanvasNodeData[]>();
        filtered.forEach((node) => {
            const groupId = node.metadata?.groupId;
            if (groupId && groups.has(groupId)) children.set(groupId, [...(children.get(groupId) || []), node]);
        });
        return nodes.flatMap((node) => {
            if (node.metadata?.groupId && groups.has(node.metadata.groupId)) return [];
            if (node.type !== CanvasNodeType.Group) return filteredIds.has(node.id) ? [{ node, depth: 0, hasChildren: false }] : [];
            const groupChildren = children.get(node.id) || [];
            if (!filteredIds.has(node.id) && !groupChildren.length) return [];
            return [{ node, depth: 0, hasChildren: groupChildren.length > 0 }, ...(collapsedGroups.has(node.id) ? [] : groupChildren.map((child) => ({ node: child, depth: 1, hasChildren: false })))];
        });
    }, [collapsedGroups, filtered, nodes]);

    useEffect(() => {
        const selectedId = Array.from(selectedNodeIds)[0];
        if (selectedId) rowRefs.current[selectedId]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, [selectedNodeIds]);

    return (
        <div className="flex h-full flex-col">
            <div className="flex items-center gap-2 px-3 pb-2.5 pt-1">
                <span className="text-[11px] font-medium tracking-wide opacity-55">画布元素</span>
                <span className="grid h-5 min-w-5 place-items-center rounded-md px-1 text-[11px] tabular-nums opacity-75" style={{ boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${theme.node.stroke} 75%, transparent)` }}>{nodes.length}</span>
                <Select size="small" variant="borderless" className="ml-auto w-auto [&_.ant-select-selection-item]:text-xs" popupMatchSelectWidth={false} value={typeFilter} onChange={setTypeFilter} options={NODE_FILTER_OPTIONS} />
            </div>
            <div className="px-3 pb-2.5">
                <PanelSearchField theme={theme} value={keyword} onChange={setKeyword} placeholder="搜索节点" />
            </div>
            <div className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-2 pb-3">
                {treeRows.length ? (
                    <div className="space-y-0.5">
                        {treeRows.map(({ node, depth, hasChildren }, index) => {
                            const Icon = NODE_TYPE_ICON[node.type] || FileText;
                            const hasImage = isCanvasImageNodeType(node.type) && node.metadata?.content;
                            const nodeStatus = canvasNodeDisplayStatus(node);
                            const statusChip = nodeStatus === "loading" ? { label: "生成中", color: STATUS_COLOR.loading, pulse: true } : nodeStatus === "error" ? { label: "失败", color: STATUS_COLOR.error, pulse: false } : null;
                            const active = selectedNodeIds.has(node.id);
                            return (
                                <motion.div
                                    key={node.id}
                                    className={cn("group relative flex items-center rounded-[10px] transition-colors", depth && "ml-5", !active && "hover:bg-[var(--canvas-menu-hover)] hover:[box-shadow:inset_0_0_0_1px_var(--canvas-row-ring)]")}
                                    style={{ background: active ? theme.toolbar.activeBg : undefined, "--canvas-row-ring": `color-mix(in srgb, ${theme.node.stroke} 70%, transparent)` } as CSSProperties}
                                    initial={{ opacity: 0, y: 4 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ duration: 0.18, delay: Math.min(index, 10) * 0.018, ease: PANEL_EASE }}
                                    whileTap={{ scale: 0.995 }}
                                >
                                    {active ? <span className="absolute inset-y-1.5 left-0.5 w-0.5 rounded-full" style={{ background: theme.node.activeStroke }} /> : null}
                                    {depth ? <span className="pointer-events-none absolute -left-3 top-[calc(-50%-0.4rem)] h-[calc(100%+0.4rem)] w-3 rounded-bl-md border-b border-l opacity-30" style={{ borderColor: theme.node.stroke }} /> : null}
                                    {node.type === CanvasNodeType.Group && hasChildren ? (
                                        <button type="button" onClick={() => setCollapsedGroups((current) => (current.has(node.id) ? new Set([...current].filter((id) => id !== node.id)) : new Set(current).add(node.id)))} className="ml-1 grid size-6 shrink-0 place-items-center rounded opacity-55 transition hover:bg-[var(--canvas-menu-hover)] hover:opacity-100" aria-label={node.title}>
                                            <ChevronRight className={cn("size-3.5 transition-transform", !collapsedGroups.has(node.id) && "rotate-90")} />
                                        </button>
                                    ) : null}
                                    <button
                                        ref={(element) => {
                                            rowRefs.current[node.id] = element;
                                        }}
                                        type="button"
                                        onClick={() => onFocusNode(node.id)}
                                        className={cn("flex min-w-0 flex-1 items-center gap-2.5 py-1.5 pr-2 text-left", node.type === CanvasNodeType.Group && hasChildren ? "pl-0" : "pl-2")}
                                    >
                                        <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-[9px] border" style={{ borderColor: hasImage ? `color-mix(in srgb, ${theme.node.stroke} 75%, transparent)` : "transparent", background: hasImage ? undefined : `color-mix(in srgb, ${theme.node.stroke} 20%, transparent)` }}>
                                            {hasImage ? (
                                                <img
                                                    src={
                                                        previewUrlFor(
                                                            `canvas-node:${projectId}:${node.id}`,
                                                            `${node.metadata?.primaryImageId || ""}:${node.metadata?.imageTaskResultId || ""}:${node.metadata?.storageKey || node.metadata?.content}`,
                                                        ) || node.metadata?.content
                                                    }
                                                    alt={node.title}
                                                    className="size-full object-cover"
                                                />
                                            ) : (
                                                <Icon className="size-5 opacity-55" />
                                            )}
                                        </span>
                                        <span className="min-w-0 flex-1 space-y-0.5">
                                            <span className="block truncate text-[13px] font-medium leading-snug">{node.title || NODE_TYPE_LABEL[node.type] || "未命名节点"}</span>
                                            <span className="block truncate text-[11px] leading-snug opacity-45">{node.type === CanvasNodeType.Text ? node.metadata?.content || node.metadata?.prompt || "" : NODE_TYPE_LABEL[node.type] || node.type}</span>
                                        </span>
                                        {statusChip ? (
                                            <span className="flex shrink-0 items-center gap-1 text-[11px]" style={{ color: statusChip.color }}>
                                                <span className={cn("size-1.5 rounded-full", statusChip.pulse && "animate-pulse")} style={{ background: statusChip.color, boxShadow: `0 0 8px ${statusChip.color}` }} />
                                                {statusChip.label}
                                            </span>
                                        ) : (
                                            <Crosshair className="size-3.5 shrink-0 -translate-x-1 opacity-0 transition group-hover:translate-x-0 group-hover:opacity-40" aria-hidden />
                                        )}
                                    </button>
                                </motion.div>
                            );
                        })}
                    </div>
                ) : (
                    <div className="pt-16 text-center text-xs opacity-40">{nodes.length ? "无匹配节点" : "画布暂无节点"}</div>
                )}
            </div>
        </div>
    );
}

const CanvasAssetsTab = memo(function CanvasAssetsTab({ theme, onAssetDragStart, onAssetDragEnd, onInsert }: { theme: CanvasTheme; onAssetDragStart: (payload: InsertAssetPayload) => void; onAssetDragEnd: () => void; onInsert: (payload: InsertAssetPayload) => void }) {
    const [source, setSource] = useState<"mine" | "library">("mine");
    const [formOpen, setFormOpen] = useState(false);

    return (
        <div className="flex h-full flex-col">
            <div className="flex items-center gap-1.5 px-3 pb-2 pt-1">
                <AssetSourceTab label="我的素材" active={source === "mine"} theme={theme} onClick={() => setSource("mine")} />
                <AssetSourceTab label="素材库" active={source === "library"} theme={theme} onClick={() => setSource("library")} />
            </div>
            {source === "mine" ? (
                <MyAssetsTab theme={theme} onAdd={() => setFormOpen(true)} onAssetDragStart={onAssetDragStart} onAssetDragEnd={onAssetDragEnd} onInsert={onInsert} />
            ) : (
                <LibraryAssetsTab theme={theme} onAssetDragStart={onAssetDragStart} onAssetDragEnd={onAssetDragEnd} onInsert={onInsert} />
            )}
            <AssetFormModal open={formOpen} onClose={() => setFormOpen(false)} />
        </div>
    );
});

function AssetSourceTab({ label, active, theme, onClick }: { label: string; active: boolean; theme: CanvasTheme; onClick: () => void }) {
    return (
        <button type="button" onClick={onClick} className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold transition-colors", !active && "hover:opacity-80!")} style={{ color: active ? theme.toolbar.activeText : theme.node.text, opacity: active ? 1 : 0.5, background: active ? theme.toolbar.activeBg : undefined, boxShadow: active ? `inset 0 0 0 1px color-mix(in srgb, ${theme.node.activeStroke} 18%, transparent)` : undefined }}>
            {label}
        </button>
    );
}

function MyAssetsTab({ theme, onAdd, onAssetDragStart, onAssetDragEnd, onInsert }: { theme: CanvasTheme; onAdd: () => void; onAssetDragStart: (payload: InsertAssetPayload) => void; onAssetDragEnd: () => void; onInsert: (payload: InsertAssetPayload) => void }) {
    const { keyword, setKeyword, kind, setKind, category, setCategory, tags, setTags, page, setPage, categories, availableTags, items, total } = useMyAssetBrowser(ASSET_PAGE_SIZE);

    return (
        <>
            <div className="flex flex-wrap items-center gap-1.5 px-3 pb-2">
                {ASSET_TYPE_OPTIONS.map((option) => <AssetSourceTab key={option.value || "all"} label={option.label} active={kind === option.value} theme={theme} onClick={() => setKind(option.value)} />)}
            </div>
            <div className="grid grid-cols-2 gap-2 px-3 pb-2">
                <div className="min-w-0">
                    <div className="mb-1 text-xs opacity-50" style={{ color: theme.node.text }}>分类</div>
                    <Select size="small" className="w-full" value={category} onChange={setCategory} options={[{ label: "全部", value: "" }, ...categories.map((item) => ({ label: item, value: item }))]} />
                </div>
                <div className="min-w-0">
                    <div className="mb-1 text-xs opacity-50" style={{ color: theme.node.text }}>标签</div>
                    <Select mode="multiple" size="small" className="w-full" value={tags} placeholder="全部" allowClear maxTagCount={1} onChange={(values) => setTags(values.includes("") ? [] : values)} options={[{ label: "全部", value: "" }, ...availableTags.map((tag) => ({ label: tag, value: tag }))]} />
                </div>
            </div>
            <div className="flex items-center gap-2 px-3 pb-2">
                <div className="min-w-0 flex-1"><PanelSearchField theme={theme} value={keyword} onChange={setKeyword} placeholder="搜索素材" /></div>
                <button type="button" onClick={onAdd} className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold transition hover:bg-[var(--canvas-menu-hover)]" style={{ color: theme.node.text }}>
                    <Plus className="size-3.5" />
                    添加
                </button>
            </div>
            <div className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-2 pb-3">
                {total ? <div className="grid grid-cols-2 gap-2 px-1 pt-1">{items.map((asset) => <AssetDragCard key={asset.id} asset={asset} theme={theme} onAssetDragStart={onAssetDragStart} onAssetDragEnd={onAssetDragEnd} onInsert={onInsert} />)}</div> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无素材" className="pt-16" />}
                {total > ASSET_PAGE_SIZE ? <Pagination className="!mt-3 flex justify-center" size="small" current={page} pageSize={ASSET_PAGE_SIZE} total={total} showSizeChanger={false} onChange={setPage} /> : null}
            </div>
        </>
    );
}

function LibraryAssetsTab({ theme, onAssetDragStart, onAssetDragEnd, onInsert }: { theme: CanvasTheme; onAssetDragStart: (payload: InsertAssetPayload) => void; onAssetDragEnd: () => void; onInsert: (payload: InsertAssetPayload) => void }) {
    const { keyword, setKeyword, kind, setKind, category, setCategory, tags, setTags, page, setPage, query, items, categories, availableTags, total } = useLibraryAssetBrowser(ASSET_PAGE_SIZE, "canvas-side-library-assets");

    return (
        <>
            <div className="grid grid-cols-2 gap-2 px-3 pb-2">
                <div className="min-w-0">
                    <div className="mb-1 text-xs opacity-50" style={{ color: theme.node.text }}>分类</div>
                    <Select size="small" className="w-full" value={category} onChange={setCategory} options={[{ label: "全部", value: "" }, ...categories.map((item) => ({ label: item, value: item }))]} />
                </div>
                <div className="min-w-0">
                    <div className="mb-1 text-xs opacity-50" style={{ color: theme.node.text }}>标签</div>
                    <Select mode="multiple" size="small" className="w-full" value={tags} placeholder="全部" allowClear maxTagCount={1} onChange={(values) => setTags(values.includes("") ? [] : values)} options={[{ label: "全部", value: "" }, ...availableTags.map((tag) => ({ label: tag, value: tag }))]} />
                </div>
            </div>
            <div className="flex items-center gap-2 px-3 pb-2">
                <div className="min-w-0 flex-1"><PanelSearchField theme={theme} value={keyword} onChange={setKeyword} placeholder="搜索素材" /></div>
                <Select size="small" variant="borderless" className="w-16 [&_.ant-select-selection-item]:text-xs" value={kind} onChange={setKind} options={ASSET_TYPE_OPTIONS} />
            </div>
            <div className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-2 pb-3">
                {query.isLoading ? <div className="flex justify-center pt-16"><Spin size="small" /></div> : query.isError ? <button type="button" onClick={() => void query.refetch()} className="block w-full py-16 text-center text-xs" style={{ color: canvasStatusColors.error }}>加载失败，点击重试</button> : items.length ? <div className="grid grid-cols-2 gap-2 px-1 pt-1">{items.map((asset) => <LibraryAssetDragCard key={asset.id} asset={asset} theme={theme} onAssetDragStart={onAssetDragStart} onAssetDragEnd={onAssetDragEnd} onInsert={onInsert} />)}</div> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无素材" className="pt-16" />}
                {total > ASSET_PAGE_SIZE ? <Pagination className="!mt-3 flex justify-center" size="small" current={page} pageSize={ASSET_PAGE_SIZE} total={total} showSizeChanger={false} onChange={setPage} /> : null}
            </div>
        </>
    );
}

function AssetDragCard({ asset, theme, onAssetDragStart, onAssetDragEnd, onInsert }: { asset: Asset; theme: CanvasTheme; onAssetDragStart: (payload: InsertAssetPayload) => void; onAssetDragEnd: () => void; onInsert: (payload: InsertAssetPayload) => void }) {
    return <DraggableAssetCard theme={theme} title={asset.title} payload={assetInsertPayload(asset)} kind={asset.kind} imageUrl={asset.kind === "text" ? asset.coverUrl : asset.kind === "image" ? asset.coverUrl || asset.data.dataUrl : asset.kind === "video" ? asset.coverUrl || asset.data.url : ""} text={asset.kind === "text" ? asset.data.content : ""} onAssetDragStart={onAssetDragStart} onAssetDragEnd={onAssetDragEnd} onInsert={onInsert} />;
}

function LibraryAssetDragCard({ asset, theme, onAssetDragStart, onAssetDragEnd, onInsert }: { asset: AssetLibraryItem; theme: CanvasTheme; onAssetDragStart: (payload: InsertAssetPayload) => void; onAssetDragEnd: () => void; onInsert: (payload: InsertAssetPayload) => void }) {
    return <DraggableAssetCard theme={theme} title={asset.title} payload={libraryInsertPayload(asset)} kind={asset.type} imageUrl={asset.coverUrl || asset.url} text={asset.content || asset.description} onAssetDragStart={onAssetDragStart} onAssetDragEnd={onAssetDragEnd} onInsert={onInsert} />;
}

function DraggableAssetCard({ theme, title, payload, kind, imageUrl, text, onAssetDragStart, onAssetDragEnd, onInsert }: { theme: CanvasTheme; title: string; payload: InsertAssetPayload; kind: "text" | "image" | "video" | "audio"; imageUrl: string; text: string; onAssetDragStart: (payload: InsertAssetPayload) => void; onAssetDragEnd: () => void; onInsert: (payload: InsertAssetPayload) => void }) {
    const draggingRef = useRef(false);
    return (
        <div
            draggable
            role="button"
            tabIndex={0}
            aria-label={`插入素材 ${title}`}
            title={`${title}（点击插入画布，或拖拽到画布）`}
            onClick={() => {
                if (draggingRef.current) return;
                onInsert(payload);
            }}
            onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                onInsert(payload);
            }}
            onDragStart={(event) => {
                draggingRef.current = true;
                event.dataTransfer.setData(CANVAS_ASSET_DRAG_TYPE, "asset");
                event.dataTransfer.effectAllowed = "copy";
                onAssetDragStart(payload);
            }}
            onDragEnd={() => {
                onAssetDragEnd();
                window.setTimeout(() => {
                    draggingRef.current = false;
                }, 0);
            }}
            className="group relative aspect-square cursor-grab overflow-hidden rounded-xl border [border-color:var(--asset-card-border)] transition duration-200 hover:-translate-y-0.5 hover:[border-color:var(--asset-card-border-hover)] hover:shadow-lg active:cursor-grabbing"
            style={{ background: theme.node.panel, "--asset-card-border": theme.node.stroke, "--asset-card-border-hover": `color-mix(in srgb, ${theme.node.activeStroke} 45%, ${theme.node.stroke})` } as CSSProperties}
        >
            {kind === "text" ? imageUrl ? <div className="flex size-full flex-col"><img src={imageUrl} alt={title} loading="lazy" decoding="async" className="h-1/2 w-full object-cover" /><div className="h-1/2 overflow-hidden whitespace-pre-wrap break-words p-2.5 text-[11px] leading-snug opacity-80">{text}</div></div> : <div className="size-full overflow-hidden whitespace-pre-wrap break-words p-2.5 text-[11px] leading-snug opacity-80">{text}</div> : kind === "audio" ? <span className="grid size-full place-items-center"><Music2 className="size-8 opacity-45" /></span> : imageUrl ? kind === "video" ? <video src={imageUrl + "#t=0.1"} muted playsInline preload="metadata" className="size-full object-cover transition duration-300 group-hover:scale-[1.04]" /> : <img src={imageUrl} alt={title} className="size-full object-cover transition duration-300 group-hover:scale-[1.04]" /> : <span className="grid size-full place-items-center"><FileText className="size-8 opacity-45" /></span>}
        </div>
    );
}

const CanvasPromptsTab = memo(function CanvasPromptsTab({ theme, onInsert }: { theme: CanvasTheme; onInsert: (payload: InsertAssetPayload) => void }) {
    const copyText = useCopyText();
    const [keyword, setKeyword] = useState("");
    const [expanded, setExpanded] = useState<Record<string, boolean>>({ system: true });
    const [detail, setDetail] = useState<Prompt | null>(null);
    const categoryQuery = useQuery({
        queryKey: ["canvas-side-prompt-categories"],
        queryFn: () => fetchPrompts({ page: 1, pageSize: 1 }),
        retry: false,
    });
    const categories = useMemo(() => ["system", ...(categoryQuery.data?.categories.filter((category) => category !== "system") || [])], [categoryQuery.data?.categories]);

    return (
        <div className="flex h-full flex-col">
            <div className="px-3 pb-2.5 pt-1">
                <PanelSearchField theme={theme} value={keyword} onChange={setKeyword} placeholder="搜索提示词" />
            </div>
            <div className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain px-2 pb-3">
                {categoryQuery.isLoading ? <div className="flex justify-center pt-16"><Spin size="small" /></div> : (
                    <div className="space-y-2">
                        {categories.map((category) => {
                            const opened = Boolean(expanded[category]) || Boolean(keyword.trim());
                            return <PromptGroup key={category} category={category} keyword={keyword} open={opened} theme={theme} onToggle={() => setExpanded((current) => ({ ...current, [category]: !current[category] }))} onView={setDetail} onInsert={onInsert} />;
                        })}
                    </div>
                )}
            </div>
            <PromptDetailDialog prompt={detail} onClose={() => setDetail(null)} onCopy={(prompt) => copyText(prompt, "已复制提示词")} />
        </div>
    );
});

async function fetchPromptCategory(category: string) {
    const first = await fetchPrompts({ category, page: 1, pageSize: 500 });
    if (first.total <= first.items.length) return first.items;

    const pages = await Promise.all(
        Array.from(
            { length: Math.ceil(first.total / 500) - 1 },
            (_, index) => fetchPrompts({ category, page: index + 2, pageSize: 500 }),
        ),
    );

    return [...first.items, ...pages.flatMap((page) => page.items)];
}

function PromptGroup({ category, keyword, open, theme, onToggle, onView, onInsert }: { category: string; keyword: string; open: boolean; theme: CanvasTheme; onToggle: () => void; onView: (prompt: Prompt) => void; onInsert: (payload: InsertAssetPayload) => void }) {
    const label = category === "system" ? "系统提示词" : category;
    const query = useQuery({
        queryKey: ["canvas-side-prompt-category", category],
        queryFn: () => fetchPromptCategory(category),
        enabled: open,
        staleTime: PROMPT_CACHE_TIME,
        gcTime: PROMPT_CACHE_TIME,
        retry: false,
    });
    const items = useMemo(() => {
        const queryText = keyword.trim().toLowerCase();
        const cachedItems = query.data || [];
        return queryText ? cachedItems.filter((item) => [item.title, item.prompt].join(" ").toLowerCase().includes(queryText)) : cachedItems;
    }, [keyword, query.data]);
    return (
        <div>
            <button type="button" onClick={onToggle} className="flex w-full items-center gap-1.5 rounded-md px-1.5 py-1.5 text-left text-xs font-semibold opacity-75 transition hover:bg-[var(--canvas-menu-hover)] hover:opacity-100">
                <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} />
                <BookOpen className="size-3.5" />
                <span className="min-w-0 flex-1 truncate">{label}</span>
                {query.isSuccess && (category === "system" || open) ? <span className="opacity-50">{items.length}</span> : null}
            </button>
            {open ? (
                <div className="space-y-1.5 px-1 pb-2 pt-1">
                    {query.isLoading ? <div className="flex justify-center py-6"><Spin size="small" /></div> : query.isError ? (
                        <button type="button" onClick={() => void query.refetch()} className="block w-full py-4 text-center text-xs opacity-80 transition hover:opacity-100" style={{ color: canvasStatusColors.error }}>
                            加载失败，点击重试
                        </button>
                    ) : items.length ? (
                        items.map((item) => <PromptRow key={item.id} item={item} theme={theme} onView={() => onView(item)} onInsert={() => onInsert({ kind: "text", content: item.prompt, title: item.title })} />)
                    ) : (
                        <div className="py-4 text-center text-xs opacity-40">{category === "system" ? "暂无提示词" : "该分类暂无提示词"}</div>
                    )}
                </div>
            ) : null}
        </div>
    );
}

function PromptRow({ item, theme, onView, onInsert }: { item: Prompt; theme: CanvasTheme; onView: () => void; onInsert: () => void }) {
    return (
        <div className="group relative flex items-center gap-2.5 rounded-[10px] px-2 py-2 transition-colors hover:bg-[var(--canvas-menu-hover)]">
            {item.coverUrl ? <img src={item.coverUrl} alt="" className="size-10 shrink-0 rounded-[9px] border object-cover" style={{ borderColor: `color-mix(in srgb, ${theme.node.stroke} 75%, transparent)` }} loading="lazy" decoding="async" /> : <span className="grid size-10 shrink-0 place-items-center rounded-[9px]" style={{ background: `color-mix(in srgb, ${theme.node.stroke} 20%, transparent)` }}><FileText className="size-4 opacity-50" /></span>}
            <button type="button" onClick={onView} className="min-w-0 flex-1 text-left">
                <span className="block truncate text-[13px] font-medium leading-snug">{item.title}</span>
                <span className="mt-0.5 block truncate text-[11px] leading-snug opacity-45">{item.prompt}</span>
            </button>
            <div className="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                <button type="button" onClick={onView} className="grid size-7 place-items-center rounded-md transition hover:bg-[var(--canvas-menu-hover)]" aria-label="查看详情"><Eye className="size-3.5" /></button>
                <button type="button" onClick={onInsert} className="grid size-7 place-items-center rounded-md transition hover:bg-[var(--canvas-menu-hover)]" style={{ color: theme.toolbar.activeText }} aria-label="插入画布"><Plus className="size-3.5" /></button>
            </div>
        </div>
    );
}
