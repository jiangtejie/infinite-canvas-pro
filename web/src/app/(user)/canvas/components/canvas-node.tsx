"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { Modal, theme as antdTheme } from "antd";
import { ChevronRight, Image as ImageIcon, Maximize2, Music2, Pause, Play, Plus, RefreshCw, Star, TriangleAlert, Unplug, Video } from "lucide-react";

import { canvasThemes } from "@/lib/canvas-theme";
import { pickImageSource } from "@/lib/image-thumbnail";
import { formatBytes, formatDuration } from "@/lib/image-utils";
import { previewUrlFor, subscribeImagePreview } from "@/services/image-storage";
import { useThemeStore } from "@/stores/use-theme-store";
import { CanvasResourceMentionTextarea } from "./canvas-resource-mention-textarea";
import { ComicPageNodeCard } from "./comic-page-node-card";
import { FilmNodeCardDispatcher } from "./film-node-card";
import { CanvasNodeType, type CanvasConnection, type CanvasNodeData, type Position } from "../types";
import { isFilmNodeType, isLegacyFilmNodeType } from "../[id]/lib/film-node-registry";
import type { FilmNodeSummaryOptions } from "../[id]/lib/film-node-summary";
import type { FilmVersionKind } from "../[id]/lib/film-version-room";
import { isCanvasImageNodeType } from "../utils/canvas-panorama";
import { useCanvasThumbnail } from "../utils/canvas-thumbnails";
import { applyLiveResize, clearLiveResize, liveDragPosition, liveNodeSize, registerCanvasNodeElement } from "../utils/canvas-live-drag";
import type { CanvasResourceReference } from "../utils/canvas-resource-references";
import { stopCanvasZoomWheel } from "../utils/scroll-wheel-guard";

type ResizeCorner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
const FLOATING_PANEL_MIN_ZOOM = 0.4;
const FLOATING_PANEL_MAX_INVERSE_SCALE = 1.2;

function floatingPanelWidth(node: CanvasNodeData, scale: number) {
    const isMediaPanel = isCanvasImageNodeType(node.type) || node.type === CanvasNodeType.Video || node.type === CanvasNodeType.Audio;
    const maxWidth = node.type === CanvasNodeType.Publish ? 760 : node.type === CanvasNodeType.Source ? 620 : isMediaPanel ? 682 : 500;
    const minWidth = node.type === CanvasNodeType.Publish ? 620 : node.type === CanvasNodeType.Source ? 480 : isMediaPanel ? 640 : 500;
    const screenNodeWidth = node.width * scale;
    return screenNodeWidth >= maxWidth * 0.6 ? maxWidth : Math.max(minWidth, Math.min(maxWidth, screenNodeWidth + 220));
}

function floatingPanelScale(scale: number) {
    return Math.min(FLOATING_PANEL_MAX_INVERSE_SCALE, 1 / Math.max(scale, 0.01));
}
const CanvasPanoramaViewer = dynamic(() => import("./canvas-panorama-viewer"), { ssr: false, loading: () => null });

type CanvasNodeProps = {
    data: CanvasNodeData;
    scale: number;
    isSelected: boolean;
    isRelated: boolean;
    dimmed?: boolean;
    isFocusRelated: boolean;
    isConnectionTarget: boolean;
    isConnecting: boolean;
    referenceSelectionState?: "target" | "disabled" | "available";
    showPanel: boolean;
    showImageInfo: boolean;
    mentionReferences?: CanvasResourceReference[];
    now?: number;
    renderPanel?: (node: CanvasNodeData, compact: boolean) => ReactNode;
    renderNodeContent?: (node: CanvasNodeData) => ReactNode;
    filmNodes?: CanvasNodeData[];
    filmConnections?: CanvasConnection[];
    onGenerateFilmImage?: (shotId: string) => void;
    onGenerateFilmVideo?: (shotId: string) => void;
    onOpenFilmVersions?: (shotId: string, kind: FilmVersionKind) => void;
    onViewFilmMedia?: (node: CanvasNodeData) => void;
    onFocusFilmShot?: (shotId: string) => void;
    onOpenFilmScript?: () => void;
    onFilmScriptAction?: (nodeId: string, action: import("../[id]/lib/film-analysis-session").FilmScriptAction) => void;
    onEditFilmAsset?: (nodeId: string) => void;
    onCreateFilmShot?: (sceneId: string) => void;
    onUpdateFilmBeat?: (nodeId: string, updater: (node: CanvasNodeData) => CanvasNodeData) => void;
    onDecomposeFilmBeat?: (beatId: string) => void;
    onGenerateFilmBeatPreview?: (beatId: string) => void;
    onStopFilmBeatTask?: (beatId: string) => void;
    onLocateFilmBeatShots?: (beatId: string) => void;
    filmSummaryOptions?: FilmNodeSummaryOptions;
    batchCount?: number;
    groupChildCount?: number;
    isGroupDropTarget?: boolean;
    batchExpanded?: boolean;
    batchClosing?: boolean;
    batchOpening?: boolean;
    batchRecovering?: boolean;
    batchMotion?: { x: number; y: number; index: number };
    onDragStart: (event: React.PointerEvent, nodeId: string) => void;
    onHoverStart: (nodeId: string) => void;
    onHoverEnd: (nodeId: string) => void;
    onConnectStart: (event: React.PointerEvent, nodeId: string, handleType: "source" | "target") => void;
    onKeyboardConnect: (nodeId: string, handleType: "source" | "target") => void;
    onResize: (nodeId: string, width: number, height: number, position?: Position, loadedNode?: CanvasNodeData) => void;
    onContentChange: (nodeId: string, content: string) => void;
    onTitleChange: (nodeId: string, title: string) => void;
    onToggleBatch?: (nodeId: string) => void;
    onSetBatchPrimary?: (node: CanvasNodeData) => void;
    onRetry?: (node: CanvasNodeData) => void;
    onViewImage?: (node: CanvasNodeData) => void;
    onSelectReference?: (nodeId: string) => void;
    onContextMenu: (event: React.MouseEvent, nodeId: string) => void;
    onKeyboardSelect?: (nodeId: string) => void;
    onOpenPanel?: (node: CanvasNodeData) => void;
};

type NodeContentRendererProps = {
    node: CanvasNodeData;
    scale: number;
    theme: (typeof canvasThemes)[keyof typeof canvasThemes];
    isSelected: boolean;
    isEditingContent: boolean;
    textareaRef: React.RefObject<HTMLTextAreaElement | null>;
    isBatchRoot: boolean;
    batchCount: number;
    batchExpanded: boolean;
    batchOpening: boolean;
    batchRecovering: boolean;
    now?: number;
    renderNodeContent?: (node: CanvasNodeData) => ReactNode;
    filmNodes?: CanvasNodeData[];
    filmConnections?: CanvasConnection[];
    onTitleChange?: CanvasNodeProps["onTitleChange"];
    onGenerateFilmImage?: CanvasNodeProps["onGenerateFilmImage"];
    onGenerateFilmVideo?: CanvasNodeProps["onGenerateFilmVideo"];
    onOpenFilmVersions?: CanvasNodeProps["onOpenFilmVersions"];
    onViewFilmMedia?: CanvasNodeProps["onViewFilmMedia"];
    onFocusFilmShot?: CanvasNodeProps["onFocusFilmShot"];
    onOpenFilmScript?: CanvasNodeProps["onOpenFilmScript"];
    onFilmScriptAction?: CanvasNodeProps["onFilmScriptAction"];
    onEditFilmAsset?: CanvasNodeProps["onEditFilmAsset"];
    onCreateFilmShot?: CanvasNodeProps["onCreateFilmShot"];
    onUpdateFilmBeat?: CanvasNodeProps["onUpdateFilmBeat"];
    onDecomposeFilmBeat?: CanvasNodeProps["onDecomposeFilmBeat"];
    onGenerateFilmBeatPreview?: CanvasNodeProps["onGenerateFilmBeatPreview"];
    onStopFilmBeatTask?: CanvasNodeProps["onStopFilmBeatTask"];
    onLocateFilmBeatShots?: CanvasNodeProps["onLocateFilmBeatShots"];
    filmSummaryOptions?: CanvasNodeProps["filmSummaryOptions"];
    onResize: CanvasNodeProps["onResize"];
    onContentChange: (nodeId: string, content: string) => void;
    onStopEditing: () => void;
    mentionReferences: CanvasResourceReference[];
    onRetry?: (node: CanvasNodeData) => void;
    onViewImage?: (node: CanvasNodeData) => void;
    onToggleBatch?: () => void;
    onSetBatchPrimary?: () => void;
    onMoveStart?: (event: React.PointerEvent<HTMLButtonElement>) => void;
};

export const CanvasNode = React.memo(function CanvasNode({
    data,
    scale,
    isSelected,
    isRelated,
    dimmed = false,
    isFocusRelated,
    isConnectionTarget,
    isConnecting,
    referenceSelectionState,
    showPanel,
    showImageInfo,
    mentionReferences = [],
    now,
    renderPanel,
    renderNodeContent,
    filmNodes,
    filmConnections,
    onGenerateFilmImage,
    onGenerateFilmVideo,
    onOpenFilmVersions,
    onViewFilmMedia,
    onFocusFilmShot,
    onOpenFilmScript,
    onFilmScriptAction,
    onEditFilmAsset,
    onCreateFilmShot,
    onUpdateFilmBeat,
    onDecomposeFilmBeat,
    onGenerateFilmBeatPreview,
    onStopFilmBeatTask,
    onLocateFilmBeatShots,
    filmSummaryOptions,
    batchCount = 0,
    groupChildCount = 0,
    isGroupDropTarget = false,
    batchExpanded = false,
    batchClosing = false,
    batchOpening = false,
    batchRecovering = false,
    batchMotion,
    onDragStart,
    onHoverStart,
    onHoverEnd,
    onConnectStart,
    onKeyboardConnect,
    onResize,
    onContentChange,
    onTitleChange,
    onToggleBatch,
    onSetBatchPrimary,
    onRetry,
    onViewImage,
    onSelectReference,
    onContextMenu,
    onKeyboardSelect,
    onOpenPanel,
}: CanvasNodeProps) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const [hovered, setHovered] = useState(false);
    const [isEditingContent, setIsEditingContent] = useState(false);
    const [isEditingTitle, setIsEditingTitle] = useState(false);
    const [titleDraft, setTitleDraft] = useState(data.title || "");
    const isGroup = data.type === CanvasNodeType.Group;
    const isEmptyMedia = !data.metadata?.content && (isCanvasImageNodeType(data.type) || data.type === CanvasNodeType.Video);
    const livePosition = liveDragPosition(data.id);
    const liveSize = liveNodeSize(data.id);
    const hasImageContent = isCanvasImageNodeType(data.type) && Boolean(data.metadata?.content);
    const hasVideoContent = data.type === CanvasNodeType.Video && Boolean(data.metadata?.content);
    const hasAudioContent = data.type === CanvasNodeType.Audio && Boolean(data.metadata?.content);
    const isBatchRoot = isCanvasImageNodeType(data.type) && Boolean(data.metadata?.isBatchRoot) && batchCount > 1;
    const isBatchChild = isCanvasImageNodeType(data.type) && Boolean(data.metadata?.batchRootId);
    const isActive = isConnectionTarget || isSelected || isFocusRelated;
    const relatedStroke = `color-mix(in srgb, ${theme.canvas.selectionStroke} 58%, transparent)`;
    const imageBorderColor = isActive ? theme.canvas.selectionStroke : isRelated && !isBatchChild ? relatedStroke : "transparent";
    const rootRef = useRef<HTMLDivElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const titleInputRef = useRef<HTMLInputElement>(null);
    const resizePointerIdRef = useRef<number | null>(null);
    const resizeRef = useRef<{
        isResizing: boolean;
        corner: ResizeCorner;
        startX: number;
        startY: number;
        startLeft: number;
        startTop: number;
        startWidth: number;
        startHeight: number;
        keepRatio: boolean;
        ratio: number;
        pending: { x: number; y: number; width: number; height: number } | null;
    }>({
        isResizing: false,
        corner: "bottom-right",
        startX: 0,
        startY: 0,
        startLeft: 0,
        startTop: 0,
        startWidth: 0,
        startHeight: 0,
        keepRatio: false,
        ratio: 1,
        pending: null,
    });

    useLayoutEffect(() => {
        const naturalWidth = data.metadata?.naturalWidth;
        const naturalHeight = data.metadata?.naturalHeight;
        if ((data.type === CanvasNodeType.Image || data.type === CanvasNodeType.Video) && data.metadata?.clientTaskId && !data.metadata?.isBatchRoot && !data.metadata?.batchRootId && naturalWidth && naturalHeight) resizeRef.current.ratio = naturalWidth / naturalHeight;
    }, [data.type, data.metadata?.clientTaskId, data.metadata?.isBatchRoot, data.metadata?.batchRootId, data.metadata?.naturalWidth, data.metadata?.naturalHeight]);

    useEffect(() => {
        registerCanvasNodeElement(data.id, rootRef.current);
        return () => registerCanvasNodeElement(data.id, null);
    }, [data.id]);

    useEffect(() => {
        setTitleDraft(data.title || "");
    }, [data.title]);

    useEffect(() => {
        if (!isEditingTitle) return;
        titleInputRef.current?.focus();
        titleInputRef.current?.select();
    }, [isEditingTitle]);

    const finishTitleEditing = useCallback(() => {
        const title = titleDraft.trim() || data.title || "未命名节点";
        setTitleDraft(title);
        setIsEditingTitle(false);
        if (title !== data.title) onTitleChange(data.id, title);
    }, [data.id, data.title, onTitleChange, titleDraft]);

    useEffect(() => {
        if (!isEditingTitle) return;
        const handleOutsidePointerDown = (event: PointerEvent) => {
            const target = event.target;
            if (target instanceof Node && titleInputRef.current?.contains(target)) return;
            finishTitleEditing();
        };
        window.addEventListener("pointerdown", handleOutsidePointerDown, true);
        return () => window.removeEventListener("pointerdown", handleOutsidePointerDown, true);
    }, [finishTitleEditing, isEditingTitle]);

    useEffect(() => {
        const textarea = textareaRef.current;
        if (!textarea) return;
        const handleWheel = (event: WheelEvent) => event.stopPropagation();
        textarea.addEventListener("wheel", handleWheel, { passive: false });
        return () => textarea.removeEventListener("wheel", handleWheel);
    }, [data.type, isEditingContent]);

    useEffect(() => {
        if (!isEditingContent) return;
        const textarea = textareaRef.current;
        textarea?.focus();
        textarea?.setSelectionRange(textarea.value.length, textarea.value.length);
    }, [isEditingContent]);

    useEffect(() => {
        if (!isEditingContent) return;

        const handleOutsidePointerDown = (event: PointerEvent) => {
            const target = event.target;
            if (!(target instanceof Node)) return;
            if (isEditingContent && textareaRef.current?.contains(target)) return;

            setIsEditingContent(false);
        };

        window.addEventListener("pointerdown", handleOutsidePointerDown, true);
        return () => window.removeEventListener("pointerdown", handleOutsidePointerDown, true);
    }, [isEditingContent]);

    const handleResizeMove = useCallback(
        (event: PointerEvent) => {
            if (!resizeRef.current.isResizing || resizePointerIdRef.current !== event.pointerId) return;

            const dx = (event.clientX - resizeRef.current.startX) / scale;
            const dy = (event.clientY - resizeRef.current.startY) / scale;
            const minWidth = 220;
            const minHeight = 160;
            const startRight = resizeRef.current.startLeft + resizeRef.current.startWidth;
            const startBottom = resizeRef.current.startTop + resizeRef.current.startHeight;
            const fromLeft = resizeRef.current.corner.includes("left");
            const fromTop = resizeRef.current.corner.includes("top");
            const rawWidth = Math.max(minWidth, resizeRef.current.startWidth + (fromLeft ? -dx : dx));
            const rawHeight = Math.max(minHeight, resizeRef.current.startHeight + (fromTop ? -dy : dy));
            let width = rawWidth;
            let height = rawHeight;
            if (resizeRef.current.keepRatio) {
                const ratio = resizeRef.current.ratio;
                if (Math.abs(dx) >= Math.abs(dy)) {
                    height = width / ratio;
                } else {
                    width = height * ratio;
                }
                if (height < minHeight) {
                    height = minHeight;
                    width = height * ratio;
                }
                if (width < minWidth) {
                    width = minWidth;
                    height = width / ratio;
                }
            }

            const box = {
                x: fromLeft ? startRight - width : resizeRef.current.startLeft,
                y: fromTop ? startBottom - height : resizeRef.current.startTop,
                width,
                height,
            };
            // 拉伸期间只改 DOM，松手才提交一次 setNodes。
            resizeRef.current.pending = box;
            applyLiveResize(data.id, box);
        },
        [data.id, scale],
    );

    const handleResizeUp = useCallback(function handleResizeEnd(event?: PointerEvent) {
        if (event && resizePointerIdRef.current != null && event.pointerId !== resizePointerIdRef.current) return;
        const pending = resizeRef.current.pending;
        resizeRef.current.isResizing = false;
        resizeRef.current.pending = null;
        resizePointerIdRef.current = null;
        window.removeEventListener("pointermove", handleResizeMove);
        window.removeEventListener("pointerup", handleResizeEnd);
        window.removeEventListener("pointercancel", handleResizeEnd);
        if (!pending) return;
        // 先让 React 拿到新尺寸，再清掉直写的值，避免这一帧回弹。
        onResize(data.id, pending.width, pending.height, { x: pending.x, y: pending.y });
        clearLiveResize(data.id);
    }, [data.id, handleResizeMove, onResize]);

    const handleResizePointerDown = (event: React.PointerEvent, corner: ResizeCorner) => {
        event.stopPropagation();
        event.preventDefault();
        resizeRef.current = {
            isResizing: true,
            corner,
            startX: event.clientX,
            startY: event.clientY,
            startLeft: data.position.x,
            startTop: data.position.y,
            startWidth: data.width,
            startHeight: data.height,
            keepRatio: (isCanvasImageNodeType(data.type) && !data.metadata?.freeResize) || data.type === CanvasNodeType.Video,
            ratio: (data.metadata?.naturalWidth || data.width) / (data.metadata?.naturalHeight || data.height || 1),
            pending: null,
        };
        resizePointerIdRef.current = event.pointerId;
        window.addEventListener("pointermove", handleResizeMove);
        window.addEventListener("pointerup", handleResizeUp);
        window.addEventListener("pointercancel", handleResizeUp);
    };

    useEffect(() => {
        return () => {
            window.removeEventListener("pointermove", handleResizeMove);
            window.removeEventListener("pointerup", handleResizeUp);
            window.removeEventListener("pointercancel", handleResizeUp);
        };
    }, [handleResizeMove, handleResizeUp]);

    return (
        <div
            ref={rootRef}
            data-node-id={data.id}
            tabIndex={referenceSelectionState ? -1 : 0}
            role="group"
            aria-label={data.title || "画布节点"}
            onKeyDown={(event) => {
                if (event.target !== event.currentTarget) return;
                // Space 是画布临时平移组合键，节点持有焦点时不能吞掉。
                if (event.key !== "Enter") return;
                event.preventDefault();
                event.stopPropagation();
                onKeyboardSelect?.(data.id);
            }}
            className={`node-element canvas-selection-focus absolute flex select-none flex-col transition-shadow duration-200 ${isGroup ? "z-[5]" : isSelected ? "z-50" : "z-10"} ${referenceSelectionState === "available" ? "cursor-pointer" : referenceSelectionState ? "cursor-not-allowed" : ""}`}
            style={{
                // 拖拽期间读实时位置：万一中途重渲染，节点也不会被弹回提交前的位置。
                transform: `translate(${livePosition?.x ?? data.position.x}px, ${livePosition?.y ?? data.position.y}px)`,
                width: liveSize?.width ?? data.width,
                height: liveSize?.height ?? data.height,
                opacity: dimmed ? 0.3 : 1,
                transition: "box-shadow 200ms ease, opacity 200ms ease",
                contain: "layout style",
                "--canvas-selection": theme.canvas.selectionStroke,
            } as React.CSSProperties}
            onMouseEnter={() => {
                setHovered(true);
                onHoverStart(data.id);
            }}
            onMouseLeave={() => {
                setHovered(false);
                onHoverEnd(data.id);
            }}
            onPointerDownCapture={(event) => {
                if (!referenceSelectionState) return;
                event.preventDefault();
                event.stopPropagation();
                if (event.button === 0 && referenceSelectionState === "available") onSelectReference?.(data.id);
            }}
            onContextMenu={(event) => {
                if (referenceSelectionState) event.preventDefault();
                else onContextMenu(event, data.id);
            }}
        >
            {!referenceSelectionState && !isFilmNodeType(data.type) ? <div
                className="absolute left-3 top-[-28px] z-[65] max-w-[calc(100%-24px)]"
                onMouseDown={(event) => event.stopPropagation()}
                onPointerDown={(event) => event.stopPropagation()}
            >
                {isEditingTitle ? (
                    <input
                        ref={titleInputRef}
                        value={titleDraft}
                        maxLength={64}
                        className="h-6 max-w-full border-0 border-b border-dashed bg-transparent px-0 text-left text-xs font-medium outline-none"
                        style={{ borderColor: theme.node.muted, color: theme.node.text }}
                        onChange={(event) => setTitleDraft(event.target.value)}
                        onBlur={finishTitleEditing}
                        onKeyDown={(event) => {
                            if (event.key === "Enter") finishTitleEditing();
                            if (event.key === "Escape") {
                                setTitleDraft(data.title || "");
                                setIsEditingTitle(false);
                            }
                        }}
                    />
                ) : (
                    <button
                        type="button"
                        className="block max-w-full truncate border-b border-dashed border-transparent px-0 py-0.5 text-left text-xs font-medium opacity-75 transition hover:border-current hover:opacity-100"
                        style={{ color: theme.node.text }}
                        title="双击修改节点名称"
                        onDoubleClick={(event) => {
                            event.stopPropagation();
                            setIsEditingTitle(true);
                        }}
                    >
                        {data.title || "未命名节点"}
                    </button>
                )}
            </div> : null}
            {isGroup && !referenceSelectionState ? (
                <div className="pointer-events-none absolute right-3 top-[-28px] z-[65] text-xs opacity-75" style={{ color: theme.node.text }}>
                    {groupChildCount} 个节点
                </div>
            ) : null}

            <div
                className={`relative h-full w-full overflow-visible border ${isGroup ? "rounded-xl" : "rounded-2xl border-2"}`}
                style={{
                    background: isGroup ? theme.node.panel : hasImageContent || hasVideoContent || isEmptyMedia ? "transparent" : theme.node.fill,
                    borderColor: isGroup ? isGroupDropTarget || isActive ? theme.canvas.selectionStroke : theme.node.stroke : hasImageContent ? imageBorderColor : isActive ? theme.canvas.selectionStroke : isRelated ? relatedStroke : theme.node.stroke,
                    boxShadow: isGroupDropTarget ? `0 0 0 2px ${theme.canvas.selectionSoft}` : isGroup && isSelected ? `0 0 0 1px ${theme.canvas.selectionSoft}` : isActive ? `0 0 0 3px ${theme.canvas.selectionSoft}, 0 0 14px color-mix(in srgb, ${theme.canvas.selectionStroke} 12%, transparent)` : isRelated && !isBatchChild ? `0 0 0 1px ${theme.canvas.selectionSoft}, ${theme.shadow.nodeRelated}` : hovered && !isGroup && !isBatchChild ? theme.shadow.nodeHover : undefined,
                    transition: "box-shadow 160ms ease, border-color 160ms ease",
                }}
                onPointerDown={(event) => onDragStart(event, data.id)}
                onDoubleClick={(event) => {
                    if (referenceSelectionState) {
                        event.preventDefault();
                        event.stopPropagation();
                        return;
                    }
                    if (data.type === CanvasNodeType.Source || data.type === CanvasNodeType.Publish || data.type === CanvasNodeType.Comic || data.metadata?.remixRole === "plan") {
                        event.preventDefault();
                        event.stopPropagation();
                        onOpenPanel?.(data);
                        return;
                    }
                    if (isBatchRoot) {
                        event.stopPropagation();
                        onToggleBatch?.(data.id);
                        return;
                    }
                    if ((isCanvasImageNodeType(data.type) && hasImageContent) || (data.type === CanvasNodeType.Video && hasVideoContent)) {
                        event.preventDefault();
                        event.stopPropagation();
                        if (data.type === CanvasNodeType.Video && event.target instanceof HTMLVideoElement) event.target.pause();
                        onViewImage?.(data);
                        return;
                    }
                    if (data.type !== CanvasNodeType.Text) return;
                    event.stopPropagation();
                    setIsEditingContent(true);
                }}
            >
                <div
                    className={`relative flex h-full w-full items-center justify-center rounded-[inherit] ${isBatchRoot ? "overflow-visible" : "overflow-hidden"}`}
                    style={
                        {
                            // 空图片/视频节点：半透明玻璃 + 背景模糊，远景（缩得小）时省掉模糊。
                            background: isGroup || hasImageContent || hasVideoContent
                                ? "transparent"
                                : isEmptyMedia
                                    ? `linear-gradient(160deg, color-mix(in srgb, ${theme.node.panel} 88%, transparent), color-mix(in srgb, ${theme.canvas.background} 62%, transparent))`
                                    : theme.node.fill,
                            backdropFilter: isEmptyMedia && scale >= 0.35 ? "blur(16px) saturate(1.15)" : undefined,
                            WebkitBackdropFilter: isEmptyMedia && scale >= 0.35 ? "blur(16px) saturate(1.15)" : undefined,
                            boxShadow: isEmptyMedia ? `inset 0 0 0 1px color-mix(in srgb, ${theme.node.muted} 20%, transparent), inset 0 1px 0 color-mix(in srgb, ${theme.node.muted} 32%, transparent), inset 0 -56px 90px -66px ${theme.canvas.vignette}` : undefined,
                            "--batch-from-x": `${batchMotion?.x || 0}px`,
                            "--batch-from-y": `${batchMotion?.y || 0}px`,
                            "--batch-from-rotate": `${6 + (batchMotion?.index || 0) * 4}deg`,
                            animation: data.metadata?.batchRootId ? (batchClosing ? "canvas-batch-child-out 260ms cubic-bezier(.4,0,.2,1) both" : "canvas-batch-child-in 340ms cubic-bezier(.2,.85,.18,1) both") : undefined,
                            animationDelay: data.metadata?.batchRootId ? `${batchClosing ? 0 : 45 + (batchMotion?.index || 0) * 24}ms` : undefined,
                        } as React.CSSProperties
                    }
                >
                    {!isGroup ? (
                        <NodeContent
                            node={data}
                            scale={scale}
                            theme={theme}
                            isSelected={isSelected}
                            now={now}
                            isEditingContent={isEditingContent}
                            textareaRef={textareaRef}
                            isBatchRoot={isBatchRoot}
                            batchCount={batchCount}
                            batchExpanded={batchExpanded}
                            batchOpening={batchOpening}
                            batchRecovering={batchRecovering}
                            renderNodeContent={renderNodeContent}
                            filmNodes={filmNodes}
                            filmConnections={filmConnections}
                            onTitleChange={onTitleChange}
                            onGenerateFilmImage={onGenerateFilmImage}
                            onGenerateFilmVideo={onGenerateFilmVideo}
                            onOpenFilmVersions={onOpenFilmVersions}
                            onViewFilmMedia={onViewFilmMedia}
                            onFocusFilmShot={onFocusFilmShot}
                            onOpenFilmScript={onOpenFilmScript}
                            onFilmScriptAction={onFilmScriptAction}
                            onEditFilmAsset={onEditFilmAsset}
                            onCreateFilmShot={onCreateFilmShot}
                            onUpdateFilmBeat={onUpdateFilmBeat}
                            onDecomposeFilmBeat={onDecomposeFilmBeat}
                            onGenerateFilmBeatPreview={onGenerateFilmBeatPreview}
                            onStopFilmBeatTask={onStopFilmBeatTask}
                            onLocateFilmBeatShots={onLocateFilmBeatShots}
                            filmSummaryOptions={filmSummaryOptions}
                            mentionReferences={mentionReferences}
                            onResize={onResize}
                            onContentChange={onContentChange}
                            onStopEditing={() => setIsEditingContent(false)}
                            onRetry={onRetry}
                            onViewImage={onViewImage}
                            onToggleBatch={() => onToggleBatch?.(data.id)}
                            onSetBatchPrimary={() => onSetBatchPrimary?.(data)}
                            onMoveStart={(event) => onDragStart(event, data.id)}
                        />
                    ) : null}
                </div>

                {showImageInfo && hasImageContent ? <ImageInfoBar node={data} /> : null}

                {!isGroup && !hasImageContent && !hasVideoContent && !hasAudioContent ? <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12" style={{ background: `linear-gradient(to top, ${theme.canvas.background}66, transparent)` }} /> : null}

                {referenceSelectionState && (referenceSelectionState !== "available" || hovered) ? (
                    <div className="pointer-events-none absolute inset-0 z-[60] grid place-items-center rounded-[inherit]" style={{ background: `color-mix(in srgb, ${theme.canvas.background} ${referenceSelectionState === "target" ? 78 : referenceSelectionState === "disabled" ? 60 : 34}%, transparent)`, boxShadow: referenceSelectionState === "available" ? `inset 0 0 0 2px ${theme.canvas.selectionStroke}` : undefined }}>
                        {referenceSelectionState !== "disabled" ? <span className="rounded-lg px-3 py-2 text-sm font-medium shadow-sm" style={{ background: theme.toolbar.panel, color: theme.node.text }}>{referenceSelectionState === "target" ? "正在添加参考" : "选择"}</span> : null}
                    </div>
                ) : null}

                {!referenceSelectionState && (hovered || isSelected) ? <ResizeHandle corner="top-left" onPointerDown={handleResizePointerDown} /> : null}
                {!referenceSelectionState && (hovered || isSelected) ? <ResizeHandle corner="top-right" onPointerDown={handleResizePointerDown} /> : null}
                {!referenceSelectionState && (hovered || isSelected) ? <ResizeHandle corner="bottom-left" onPointerDown={handleResizePointerDown} /> : null}
                {!referenceSelectionState && (hovered || isSelected) ? <ResizeHandle corner="bottom-right" onPointerDown={handleResizePointerDown} /> : null}
            </div>

            {!referenceSelectionState && !isGroup ? (
                <>
                    {data.type !== CanvasNodeType.Source ? <ConnectionHandleDot side="left" visible={hovered || isSelected || isConnecting} prominent={isSelected} label="连入：拖拽到上游节点，或按 Enter 后 Tab 选择节点" onPointerDown={(event) => onConnectStart(event, data.id, "target")} onActivate={() => onKeyboardConnect(data.id, "target")} /> : null}
                    {data.type !== CanvasNodeType.Publish ? <ConnectionHandleDot side="right" visible={data.type !== CanvasNodeType.Config && (hovered || isSelected || isConnecting)} prominent={isSelected} label="连出：拖拽到目标节点，或按 Enter 后 Tab 选择目标连接点" onPointerDown={(event) => onConnectStart(event, data.id, "source")} onActivate={() => onKeyboardConnect(data.id, "source")} /> : null}
                </>
            ) : null}

            {!referenceSelectionState && showPanel && !isGroup && renderPanel ? (
                scale < FLOATING_PANEL_MIN_ZOOM ? (
                    <div className="absolute left-1/2 top-full z-[70] -translate-x-1/2 pt-3">
                        <span
                            className="inline-block whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] shadow-lg"
                            style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.muted, transform: `scale(${Math.min(2.5, 1 / Math.max(scale, 0.01))})`, transformOrigin: "top center" }}
                        >
                            放大画布后编辑
                        </span>
                    </div>
                ) : (
                    <div
                        className="absolute left-1/2 top-full z-[70] max-w-[calc(100vw-24px)] pt-4"
                        style={{
                            width: floatingPanelWidth(data, scale),
                            transform: `translateX(-50%) scale(${floatingPanelScale(scale)})`,
                            transformOrigin: "top center",
                        }}
                    >
                        {renderPanel(data, scale < 0.62)}
                    </div>
                )
            ) : null}
        </div>
    );
});

function NodeContent(props: NodeContentRendererProps) {
    if (props.node.type === CanvasNodeType.Group) return null;
    if (isLegacyFilmNodeType(props.node.type)) return <LegacyFilmNodeContent node={props.node} theme={props.theme} />;
    if (props.node.type === CanvasNodeType.ComicPage) return <ComicPageNodeCard node={props.node} theme={props.theme} />;
    if (isFilmNodeType(props.node.type)) {
        return <FilmNodeCardDispatcher node={props.node} nodes={props.filmNodes || [props.node]} connections={props.filmConnections || []} theme={props.theme} onTitleChange={props.onTitleChange} onGenerateImage={props.onGenerateFilmImage} onGenerateVideo={props.onGenerateFilmVideo} onOpenVersions={props.onOpenFilmVersions} onFocusShot={props.onFocusFilmShot} onOpenScript={props.onOpenFilmScript} onScriptAction={props.onFilmScriptAction} onEditAsset={props.onEditFilmAsset} onCreateShot={props.onCreateFilmShot} onViewMedia={props.onViewFilmMedia} onUpdateBeat={props.onUpdateFilmBeat} onDecomposeBeat={props.onDecomposeFilmBeat} onGenerateBeatPreview={props.onGenerateFilmBeatPreview} onStopBeatTask={props.onStopFilmBeatTask} onLocateBeatShots={props.onLocateFilmBeatShots} summaryOptions={props.filmSummaryOptions} />;
    }
    const isPlanNode = props.node.metadata?.remixRole === "plan";
    const isMaterialText = props.node.metadata?.sourceMaterialRole === "text" || props.node.id.endsWith("-material-text");
    if ((isPlanNode || isMaterialText || props.node.type === CanvasNodeType.Config || props.node.type === CanvasNodeType.Director || props.node.type === CanvasNodeType.Source || props.node.type === CanvasNodeType.Publish || props.node.type === CanvasNodeType.Comic) && props.renderNodeContent) return props.renderNodeContent(props.node);
    if (props.isBatchRoot) return props.node.type === CanvasNodeType.Panorama ? <PanoramaNodeContent {...props} /> : <ImageNodeContent {...props} />;
    if (props.node.metadata?.status === "stopped") return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3" style={{ color: props.theme.node.muted }}>
            <span className="text-sm">已停止</span>
            <button type="button" className="rounded-full border px-3 py-1.5 text-xs" style={{ color: props.theme.node.text, background: props.theme.toolbar.panel, borderColor: props.theme.toolbar.border }} onPointerDown={(event) => event.stopPropagation()} onMouseDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); props.onRetry?.(props.node); }}>重新生成</button>
        </div>
    );
    if ((props.node.metadata?.status === "loading" || props.node.metadata?.status === "stopping") && (props.node.type !== CanvasNodeType.Text || !props.node.metadata.content)) return <LoadingContent node={props.node} theme={props.theme} now={props.now} />;
    if (props.node.metadata?.status === "error") return <ErrorContent node={props.node} theme={props.theme} onRetry={props.onRetry} />;

    const Renderer = nodeContentRenderers[props.node.type];
    return Renderer ? <Renderer {...props} /> : <UnknownNodeContent theme={props.theme} />;
}

const nodeContentRenderers: Partial<Record<CanvasNodeType, (props: NodeContentRendererProps) => ReactNode>> = {
    [CanvasNodeType.Text]: TextContent,
    [CanvasNodeType.Image]: ImageNodeContent,
    [CanvasNodeType.Panorama]: PanoramaNodeContent,
    [CanvasNodeType.Config]: EmptyImageContent,
    [CanvasNodeType.Video]: VideoNodeContent,
    [CanvasNodeType.Audio]: AudioNodeContent,
    [CanvasNodeType.Director]: EmptyImageContent,
    [CanvasNodeType.Source]: EmptyImageContent,
    [CanvasNodeType.Publish]: EmptyImageContent,
    [CanvasNodeType.Comic]: EmptyImageContent,
};

function LoadingContent({ node, theme, now }: Pick<NodeContentRendererProps, "node" | "theme" | "now">) {
    const [startTime] = useState(() => Date.now());
    const [localNow, setLocalNow] = useState(() => Date.now());
    useEffect(() => {
        if (now !== undefined) return;
        const timer = window.setInterval(() => setLocalNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [now]);
    const currentNow = now ?? localNow;
    const startedAt = typeof node.metadata?.startedAt === "number" ? node.metadata.startedAt : startTime;
    const elapsedMs = Math.max(0, currentNow - startedAt);
    const progress = Math.max(0, Math.min(100, Math.round(node.metadata?.progress || 0)));
    const stopLabel = node.metadata?.status === "stopping" ? node.metadata.errorDetails ? "停止失败，请重试停止" : "正在停止" : "";

    if (node.type === CanvasNodeType.Video) {
        return <ProcessingContent icon={<Video className="size-7" strokeWidth={1.6} />} eyebrow="VIDEO / RENDERING" label={stopLabel || "正在生成视频"} progress={progress} elapsedMs={elapsedMs} theme={theme} />;
    }

    if (node.type === CanvasNodeType.Audio) {
        return <AudioProcessingContent label={stopLabel || "正在生成音频"} progress={progress} elapsedMs={elapsedMs} theme={theme} />;
    }

    return <ProcessingContent icon={<ImageIcon className="size-7" strokeWidth={1.6} />} eyebrow="IMAGE / RENDERING" label={stopLabel || "正在生成图片"} progress={progress} elapsedMs={elapsedMs} theme={theme} />;
}

type ProcessingTheme = Pick<(typeof canvasThemes)[keyof typeof canvasThemes], "node" | "canvas">;

function ProcessingContent({ icon, eyebrow, label, progress, elapsedMs, theme }: {
    icon: ReactNode;
    eyebrow: string;
    label: string;
    progress: number;
    elapsedMs: number;
    theme: ProcessingTheme;
}) {
    return (
        <div
            className="canvas-processing relative flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-[inherit] px-5 py-4"
            style={{ color: theme.node.text, "--processing-accent": theme.node.activeStroke, "--processing-soft": theme.canvas.selectionSoft, "--processing-panel": theme.node.panel } as React.CSSProperties}
        >
            <span aria-hidden className="canvas-processing-aurora" />
            <div className="relative z-10 grid place-items-center" style={{ width: "min(38%, 112px)", aspectRatio: "1" }}>
                <span aria-hidden className="canvas-processing-pulse" />
                <span aria-hidden className="canvas-processing-pulse" style={{ animationDelay: "1.7s" }} />
                <span aria-hidden className="canvas-processing-orbit" />
                <span aria-hidden className="canvas-processing-orbit canvas-processing-orbit-reverse" />
                <span className="canvas-processing-icon">{icon}</span>
            </div>
            <div className="relative z-10 mt-5 flex max-w-full flex-col items-center text-center" role="status" aria-live="polite">
                <span className="font-mono text-[9px] tracking-[0.24em] text-muted-foreground/60 uppercase">{eyebrow}</span>
                <span className="mt-1.5 text-sm font-semibold tracking-tight" style={{ color: theme.node.text }}>{label}</span>
            </div>
            <ProcessingProgress progress={progress} elapsedMs={elapsedMs} theme={theme} />
        </div>
    );
}

const AUDIO_WAVE_BARS = [34, 52, 76, 100, 82, 58, 38, 62, 88, 72, 46, 30, 44, 68, 92, 78, 54, 36, 56, 84, 96, 70, 48, 32, 58, 80, 64, 42];

function AudioProcessingContent({ label, progress, elapsedMs, theme }: { label: string; progress: number; elapsedMs: number; theme: ProcessingTheme }) {
    return (
        <div
            className="canvas-processing relative flex h-full w-full flex-col items-center justify-center overflow-hidden rounded-[inherit] px-5 py-4"
            style={{ color: theme.node.text, "--processing-accent": theme.node.activeStroke, "--processing-soft": theme.canvas.selectionSoft, "--processing-panel": theme.node.panel } as React.CSSProperties}
        >
            <span aria-hidden className="canvas-processing-aurora" />
            <div aria-hidden className="canvas-audio-wave relative z-10">
                {AUDIO_WAVE_BARS.map((height, index) => (
                    <span key={index} className="canvas-audio-wave-bar" style={{ height: `${height}%`, animationDelay: `${index * -0.09}s` }} />
                ))}
            </div>
            <div className="relative z-10 mt-3 max-w-full truncate text-sm font-medium tracking-wide" role="status">{label}</div>
            <ProcessingProgress progress={progress} elapsedMs={elapsedMs} theme={theme} />
        </div>
    );
}

function ProcessingProgress({ progress, elapsedMs, theme }: { progress: number; elapsedMs: number; theme: ProcessingTheme }) {
    return (
        <div className="relative z-10 mt-4 flex w-[min(240px,72%)] items-center gap-2.5">
            <span className="shrink-0 font-mono text-[10px] tabular-nums" style={{ color: theme.node.muted }}>{formatDuration(elapsedMs)}</span>
            <span className="relative h-0.5 flex-1 overflow-hidden rounded-full" style={{ background: `color-mix(in srgb, ${theme.node.stroke} 72%, transparent)` }}>
                <span
                    className={`block h-full rounded-full ${progress > 0 ? "" : "canvas-processing-flow"}`}
                    style={{ width: progress > 0 ? `${progress}%` : "34%", background: theme.node.activeStroke, boxShadow: `0 0 10px ${theme.node.activeStroke}` }}
                />
            </span>
            <span className="w-7 shrink-0 text-right font-mono text-[10px] tabular-nums" style={{ color: theme.node.muted }}>{progress > 0 ? `${progress}%` : "…"}</span>
        </div>
    );
}

function ErrorContent({ node, theme, onRetry }: Pick<NodeContentRendererProps, "node" | "theme" | "onRetry">) {
    const { token } = antdTheme.useToken();
    const [detailsOpen, setDetailsOpen] = useState(false);
    const detailsButtonRef = useRef<HTMLButtonElement>(null);
    const errorDetails = node.metadata?.errorDetails || "未提供错误详情";
    const summary = errorDetails.replace(/\s+/g, " ").trim();
    const compact = node.type === CanvasNodeType.Audio;

    return (
        <div role={compact ? "alert" : undefined} className={compact ? "flex w-full max-w-[280px] flex-col items-center gap-2.5 px-4 text-center" : "flex w-full max-w-[260px] flex-col items-center gap-3 px-5 text-center"}>
            {compact ? (
                <div className="flex items-center gap-2">
                    <span className="flex size-7 items-center justify-center rounded-full border" style={{ borderColor: `color-mix(in srgb, ${token.colorError} 32%, transparent)`, background: `color-mix(in srgb, ${token.colorError} 12%, transparent)`, color: token.colorError }}>
                        <TriangleAlert className="size-4" strokeWidth={1.8} />
                    </span>
                    <span className="text-sm font-medium" style={{ color: token.colorError }}>生成失败</span>
                </div>
            ) : (
                <>
                    <GlassBadge tone={token.colorError}>
                        <TriangleAlert className="size-7" strokeWidth={1.6} />
                    </GlassBadge>
                    <div className="text-sm font-medium" style={{ color: token.colorError }}>生成失败</div>
                </>
            )}
            <div className={compact ? "line-clamp-2 w-full text-xs leading-5 [overflow-wrap:anywhere]" : "line-clamp-2 w-full break-all text-xs leading-5"} style={{ color: theme.node.muted }}>
                {compact || summary.length <= 80 ? summary : `${summary.slice(0, 80)}…`}
            </div>
            <div className="flex items-center gap-2" onMouseDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                <button
                    ref={detailsButtonRef}
                    type="button"
                    aria-haspopup="dialog"
                    className="h-8 rounded-full px-3 text-xs underline-offset-4 hover:underline"
                    style={{ color: theme.node.text }}
                    onClick={(event) => { event.stopPropagation(); setDetailsOpen(true); }}
                >
                    查看详情
                </button>
                <button
                    type="button"
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition hover:scale-[1.02]"
                    style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                    onClick={(event) => { event.stopPropagation(); onRetry?.(node); }}
                >
                    <RefreshCw className="size-3.5" />
                    重试
                </button>
            </div>
            <div onPointerDown={(event) => event.stopPropagation()} onMouseDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()} onWheel={(event) => event.stopPropagation()} onContextMenu={(event) => event.stopPropagation()}>
                <Modal
                    title="生成失败详情"
                    open={detailsOpen}
                    centered
                    width={640}
                    footer={null}
                    destroyOnHidden
                    focusable={{ trap: true, focusTriggerAfterClose: true }}
                    afterClose={() => detailsButtonRef.current?.focus({ preventScroll: true })}
                    onCancel={() => setDetailsOpen(false)}
                    styles={{ container: { background: theme.node.panel, color: theme.node.text }, header: { background: theme.node.panel }, title: { color: theme.node.text }, close: { color: theme.node.muted } }}
                    modalRender={(content) => <div data-canvas-no-zoom>{content}</div>}
                >
                    <div tabIndex={0} role="region" aria-label="完整错误详情" className="thin-scrollbar max-h-[60vh] select-text overflow-auto overscroll-contain whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere]" style={{ color: theme.node.text }}>
                        {errorDetails}
                    </div>
                </Modal>
            </div>
        </div>
    );
}

const LEGACY_FILM_LABELS: Record<string, string> = { script: "剧本", scene: "场次", shot: "镜头", filmAsset: "影视资产" };

function LegacyFilmNodeContent({ node, theme }: Pick<NodeContentRendererProps, "node" | "theme">) {
    return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center" style={{ color: theme.node.muted }}>
            <span className="rounded-full border px-2 py-0.5 text-[10px]" style={{ borderColor: theme.node.stroke, color: theme.node.text }}>
                旧版{LEGACY_FILM_LABELS[node.type] || "影视"}节点
            </span>
            <p className="m-0 max-w-[240px] text-xs leading-5">该节点来自旧版影视项目，已不再支持。请新建导演板项目，或删除此节点。</p>
            <span className="max-w-full truncate text-[10px]" style={{ color: theme.node.placeholder }}>{node.title}</span>
        </div>
    );
}

function UnknownNodeContent({ theme }: Pick<NodeContentRendererProps, "theme">) {
    return (
        <div className="flex h-full w-full items-center justify-center text-sm" style={{ color: theme.node.placeholder }}>
            未知节点
        </div>
    );
}

function TextContent({ node, theme, isEditingContent, textareaRef, mentionReferences, onContentChange, onStopEditing }: NodeContentRendererProps) {
    const fontSize = node.metadata?.fontSize || 14;
    const textStyle = { fontSize: `${fontSize}px`, lineHeight: `${Math.round(fontSize * 1.65)}px`, color: theme.node.text, boxSizing: "border-box" } as React.CSSProperties;

    return (
        <div className="flex h-full w-full flex-col overflow-hidden">
            {isEditingContent ? (
                <CanvasResourceMentionTextarea
                    ref={textareaRef}
                    className="thin-scrollbar block h-full w-full resize-none touch-pan-y overflow-y-auto whitespace-pre-wrap break-words border-none bg-transparent p-4 m-0 font-mono outline-none select-text appearance-none"
                    style={textStyle}
                    value={node.metadata?.content || ""}
                    references={mentionReferences}
                    highlightLabels={false}
                    onChange={(value) => onContentChange(node.id, value)}
                    onBlur={onStopEditing}
                    onKeyDown={(event) => {
                        if (event.key === "Escape") onStopEditing();
                    }}
                    onMouseDown={(event) => event.stopPropagation()}
                    onPointerDown={(event) => event.stopPropagation()}
                    onWheel={(event) => event.stopPropagation()}
                />
            ) : (
                <div
                    className="thin-scrollbar block h-full w-full overflow-y-auto whitespace-pre-wrap break-words bg-transparent p-4 font-mono"
                    style={textStyle}
                    onWheelCapture={(event) => event.stopPropagation()}
                >
                    {node.metadata?.content || <span style={{ color: theme.node.placeholder }}>双击编辑文字</span>}
                </div>
            )}
        </div>
    );
}

function ImageNodeContent(props: NodeContentRendererProps) {
    if (!props.node.metadata?.content && props.isBatchRoot) {
        const content =
            props.node.metadata?.status === "loading" ? (
                <LoadingContent node={props.node} theme={props.theme} now={props.now} />
            ) : props.node.metadata?.status === "error" ? (
                <ErrorContent node={props.node} theme={props.theme} onRetry={props.onRetry} />
            ) : (
                <EmptyImageContent {...props} isBatchRoot={false} />
            );
        return (
            <BatchFrame batchCount={props.batchCount} batchExpanded={props.batchExpanded} batchOpening={props.batchOpening} batchRecovering={props.batchRecovering} onToggleBatch={props.onToggleBatch}>
                {content}
            </BatchFrame>
        );
    }
    // 有 storageKey 说明曾经存过媒体，现在内容为空即已失效，而不是从未生成。
    if (!props.node.metadata?.content && !props.isBatchRoot && props.node.metadata?.storageKey) return <InvalidMediaContent kind="image" />;
    if (!props.node.metadata?.content) return <EmptyImageContent {...props} />;

    return (
        <ImageContent
            node={props.node}
            scale={props.scale}
            isBatchRoot={props.isBatchRoot}
            batchCount={props.batchCount}
            batchExpanded={props.batchExpanded}
            batchOpening={props.batchOpening}
            batchRecovering={props.batchRecovering}
            onToggleBatch={props.onToggleBatch}
            onSetBatchPrimary={props.onSetBatchPrimary}
            onResize={props.onResize}
        />
    );
}

function PanoramaNodeContent(props: NodeContentRendererProps) {
    const src = props.node.metadata?.content;
    if (!src) return <ImageNodeContent {...props} />;
    const proxyGeneratedPanorama = Boolean(props.node.metadata?.imageTaskId || props.node.metadata?.imageTaskResultId) && !props.node.metadata?.storageKey;

    return (
        <ImageContent
            node={props.node}
            scale={props.scale}
            isBatchRoot={props.isBatchRoot}
            batchCount={props.batchCount}
            batchExpanded={props.batchExpanded}
            batchOpening={props.batchOpening}
            batchRecovering={props.batchRecovering}
            onToggleBatch={props.onToggleBatch}
            onSetBatchPrimary={props.onSetBatchPrimary}
            media={<CanvasPanoramaViewer src={src} alt={props.node.title} proxyGeneratedPanorama={proxyGeneratedPanorama} expandOnDoubleClick={!props.isBatchRoot} onMoveStart={props.onMoveStart} onOpen={props.onViewImage ? () => props.onViewImage?.(props.node) : undefined} />}
        />
    );
}

const EMPTY_MEDIA_TICKS: React.CSSProperties[] = [
    { left: 0, top: 0, borderTopWidth: 1.5, borderLeftWidth: 1.5, borderTopLeftRadius: 4 },
    { right: 0, top: 0, borderTopWidth: 1.5, borderRightWidth: 1.5, borderTopRightRadius: 4 },
    { left: 0, bottom: 0, borderBottomWidth: 1.5, borderLeftWidth: 1.5, borderBottomLeftRadius: 4 },
    { right: 0, bottom: 0, borderBottomWidth: 1.5, borderRightWidth: 1.5, borderBottomRightRadius: 4 },
];

/** 空 / 生成中 / 失败三态共用的玻璃图标牌；`ring` 时外面套一圈旋转进度弧。 */
function GlassBadge({ children, ring = false, tone }: { children: ReactNode; ring?: boolean; tone?: string }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    return (
        <span className="relative flex size-[68px] shrink-0 items-center justify-center">
            {ring ? (
                <span
                    aria-hidden
                    className="pointer-events-none absolute size-[86px] animate-spin rounded-full [animation-duration:1.4s] motion-reduce:animate-none"
                    style={{
                        background: `conic-gradient(from 90deg, transparent 0deg, ${theme.node.activeStroke} 150deg, transparent 220deg)`,
                        maskImage: "radial-gradient(closest-side, transparent 80%, #000 85%)",
                        WebkitMaskImage: "radial-gradient(closest-side, transparent 80%, #000 85%)",
                        opacity: 0.8,
                    }}
                />
            ) : null}
            <span
                className="relative flex size-full items-center justify-center rounded-[22px]"
                style={{
                    background: `linear-gradient(158deg, color-mix(in srgb, ${theme.node.panel} 98%, transparent), color-mix(in srgb, ${theme.canvas.background} 82%, transparent))`,
                    border: `1px solid color-mix(in srgb, ${theme.node.muted} 26%, transparent)`,
                    boxShadow: `inset 0 1px 0 color-mix(in srgb, ${theme.node.panel} 95%, transparent), 0 10px 24px -18px ${theme.canvas.vignette}`,
                    color: tone ?? `color-mix(in srgb, ${theme.node.text} 80%, transparent)`,
                }}
            >
                {children}
            </span>
        </span>
    );
}

/** 空媒体节点：取景角标 + 玻璃图标牌，所有层都跟着节点圆角裁切。 */
function EmptyMediaContent({ icon, label, hint }: { icon: ReactNode; label: string; hint?: string }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const tickColor = `color-mix(in srgb, ${theme.node.muted} 55%, transparent)`;
    return (
        <div className="relative flex h-full w-full flex-col items-center justify-center gap-3.5 overflow-hidden rounded-[inherit]">
            {/* 四角取景标 */}
            <span aria-hidden className="pointer-events-none absolute inset-3.5">
                {EMPTY_MEDIA_TICKS.map((corner, index) => (
                    <span key={index} className="absolute size-3" style={{ ...corner, borderStyle: "solid", borderColor: tickColor }} />
                ))}
            </span>
            {/* 图标背后的柔光 */}
            <span
                aria-hidden
                className="pointer-events-none absolute left-1/2 top-1/2 size-52 -translate-x-1/2 -translate-y-1/2 rounded-full"
                style={{ background: `radial-gradient(circle, color-mix(in srgb, ${theme.node.panel} 60%, transparent) 0%, transparent 68%)` }}
            />
            <GlassBadge>{icon}</GlassBadge>
            <div className="relative flex flex-col items-center gap-1.5">
                <span className="text-xs font-medium tracking-[0.14em]" style={{ color: `color-mix(in srgb, ${theme.node.text} 74%, transparent)` }}>{label}</span>
                {hint ? <span className="text-[11px] leading-4" style={{ color: `color-mix(in srgb, ${theme.node.text} 48%, transparent)` }}>{hint}</span> : null}
            </div>
        </div>
    );
}

/** 媒体文件失效（本地媒体被清理、远端链接过期）时的占位，和生成失败区分。 */
function InvalidMediaContent({ kind }: { kind: "image" | "video" | "audio" }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const label = kind === "image" ? "图片已失效" : kind === "video" ? "视频已失效" : "音频已失效";
    return (
        <div
            className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-[inherit]"
            style={{
                background: `linear-gradient(160deg, color-mix(in srgb, ${theme.node.panel} 88%, transparent), color-mix(in srgb, ${theme.canvas.background} 62%, transparent))`,
                boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${theme.node.muted} 20%, transparent)`,
            }}
        >
            <EmptyMediaContent icon={<Unplug className="size-7" strokeWidth={1.6} />} label={label} hint="重新上传或重新生成" />
        </div>
    );
}

function EmptyImageContent({ node, isBatchRoot, batchCount, batchExpanded, batchOpening, batchRecovering, onToggleBatch }: NodeContentRendererProps) {
    const content = <EmptyMediaContent icon={<ImageIcon className="size-7" strokeWidth={1.6} />} label={node.type === CanvasNodeType.Panorama ? "空全景图节点" : "空图片节点"} />;
    if (isBatchRoot)
        return (
            <BatchFrame batchCount={batchCount} batchExpanded={batchExpanded} batchOpening={batchOpening} batchRecovering={batchRecovering} onToggleBatch={onToggleBatch}>
                {content}
            </BatchFrame>
        );
    return content;
}

function VideoNodeContent({ node, scale, theme, isSelected, onViewImage, onResize }: NodeContentRendererProps) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [mediaDurationMs, setMediaDurationMs] = useState(0);
    const [videoTime, setVideoTime] = useState(0);
    const [loadFailed, setLoadFailed] = useState(false);
    const videoDuration = mediaDurationMs / 1000;
    const togglePlayback = () => {
        const video = videoRef.current;
        if (!video) return;
        if (video.paused) void video.play();
        else video.pause();
    };
    useEffect(() => {
        if (!isSelected) videoRef.current?.pause();
        if (isSelected) videoRef.current?.focus({ preventScroll: true });
        else if (document.activeElement === videoRef.current) videoRef.current?.blur();
    }, [isSelected, node.metadata?.content]);
    useEffect(() => { setLoadFailed(false); }, [node.metadata?.content]);
    if (!node.metadata?.content) {
        if (node.metadata?.storageKey) return <InvalidMediaContent kind="video" />;
        return <EmptyMediaContent icon={<Video className="size-7" strokeWidth={1.6} />} label="空视频节点" />;
    }
    if (loadFailed) return <InvalidMediaContent kind="video" />;
    // 远景不挂真实 <video>：解码器数量有限，屏幕上不足 96px 时只保留占位。
    if (!isSelected && Math.max(node.width, node.height) * scale < 96)
        return (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-3xl bg-black/85" style={{ color: theme.node.placeholder }}>
                <Video className="size-6 opacity-40" />
                <span className="text-xs opacity-60">视频</span>
            </div>
        );
    const controlStyle = { background: theme.toolbar.panel, color: theme.toolbar.item };
    const controlClassName = "absolute bottom-2 z-20 flex size-7 items-center justify-center rounded-md opacity-70 backdrop-blur transition-opacity hover:opacity-100";
    const keepVideoFocus = (event: React.SyntheticEvent<HTMLButtonElement>) => {
        event.preventDefault();
        event.stopPropagation();
        if (isSelected) videoRef.current?.focus({ preventScroll: true });
    };
    return (
        <div className="relative h-full w-full overflow-hidden rounded-[18px] bg-black">
            <video ref={videoRef} src={node.metadata.content} tabIndex={-1} playsInline className="h-full w-full object-contain outline-none" onError={() => setLoadFailed(true)} onLoadStart={() => { setVideoTime(0); setMediaDurationMs(0); }} onLoadedMetadata={(event) => { const video = event.currentTarget; setMediaDurationMs(Number.isFinite(video.duration) ? video.duration * 1000 : 0); if (video.currentSrc === video.src) onResize(node.id, video.videoWidth, video.videoHeight, undefined, node); }} onTimeUpdate={(event) => setVideoTime(event.currentTarget.currentTime)} onPlay={() => setIsPlaying(true)} onPause={() => setIsPlaying(false)} onKeyDown={(event) => { if (isSelected && event.code === "Space") { event.preventDefault(); event.stopPropagation(); togglePlayback(); } }} />
            {mediaDurationMs > 0 ? <span className="pointer-events-none absolute left-2 top-2 z-20 flex h-7 items-center justify-center rounded-md px-2 text-[11px] font-medium opacity-70 backdrop-blur" style={controlStyle}>{new Date(mediaDurationMs).toISOString().slice(mediaDurationMs >= 3_600_000 ? 11 : 14, 19)}</span> : null}
            <button type="button" title={isPlaying ? "暂停" : "播放"} aria-label={isPlaying ? "暂停" : "播放"} className={`${controlClassName} left-2`} style={controlStyle} onClick={(event) => { event.stopPropagation(); togglePlayback(); }} onPointerDown={keepVideoFocus} onMouseDown={keepVideoFocus} onDoubleClick={(event) => event.stopPropagation()}>
                {isPlaying ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
            </button>
            <button type="button" title="放大预览" aria-label="放大预览" className={`${controlClassName} right-2`} style={controlStyle} onClick={(event) => { event.stopPropagation(); videoRef.current?.pause(); onViewImage?.(node); }} onPointerDown={keepVideoFocus} onMouseDown={keepVideoFocus} onDoubleClick={(event) => event.stopPropagation()}>
                <Maximize2 className="size-3.5" />
            </button>
            <div className="absolute bottom-2 left-11 right-11 z-20 flex h-7 items-center" onPointerDown={(event) => event.stopPropagation()} onMouseDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
                <input
                    type="range"
                    min={0}
                    max={videoDuration}
                    step="0.01"
                    value={Math.min(videoTime, videoDuration)}
                    disabled={videoDuration <= 0}
                    aria-label="视频进度"
                    onChange={(event) => {
                        if (!videoRef.current) return;
                        const time = event.currentTarget.valueAsNumber;
                        videoRef.current.currentTime = time;
                        setVideoTime(time);
                    }}
                    onPointerUp={() => videoRef.current?.focus({ preventScroll: true })}
                    className="pointer-events-auto block h-1 w-full cursor-pointer appearance-none rounded-full focus-visible:outline-none [&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-white [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white"
                    style={{ background: `linear-gradient(to right, ${theme.node.activeStroke} ${videoDuration > 0 ? Math.min(videoTime / videoDuration, 1) * 100 : 0}%, rgba(255,255,255,0.35) 0)` }}
                />
            </div>
        </div>
    );
}

function AudioNodeContent({ node, theme }: NodeContentRendererProps) {
    const [loadFailed, setLoadFailed] = useState(false);
    useEffect(() => { setLoadFailed(false); }, [node.metadata?.content]);
    if (!node.metadata?.content) {
        if (node.metadata?.storageKey) return <InvalidMediaContent kind="audio" />;
        return <EmptyMediaContent icon={<Music2 className="size-7" strokeWidth={1.6} />} label="空音频节点" />;
    }
    if (loadFailed) return <InvalidMediaContent kind="audio" />;
    return (
        <div className="thin-scrollbar flex h-full w-full flex-col overflow-y-auto px-4" onWheel={stopCanvasZoomWheel} style={{ background: theme.node.fill, color: theme.node.text }}>
            <div className="m-auto flex w-full flex-col gap-3">
                <div className="flex min-w-0 items-center gap-2 text-sm opacity-70">
                    <Music2 className="size-4 shrink-0" />
                    <span className="truncate">{node.title || "音频"}</span>
                </div>
                <audio src={node.metadata.content} controls className="w-full" data-canvas-no-zoom onError={() => setLoadFailed(true)} onPointerDown={(event) => event.stopPropagation()} />
            </div>
        </div>
    );
}

function ImageContent({
    node,
    scale,
    isBatchRoot,
    batchCount,
    batchExpanded,
    batchOpening,
    batchRecovering,
    onToggleBatch,
    onSetBatchPrimary,
    onResize,
    media,
}: {
    node: CanvasNodeData;
    scale: number;
    isBatchRoot: boolean;
    batchCount: number;
    batchExpanded: boolean;
    batchOpening: boolean;
    batchRecovering: boolean;
    onToggleBatch?: () => void;
    onSetBatchPrimary?: () => void;
    onResize?: CanvasNodeProps["onResize"];
    media?: ReactNode;
}) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const projectId = useParams<{ id: string }>().id;
    const isBatchChild = Boolean(node.metadata?.batchRootId);
    const content = node.metadata?.content || "";
    const storageKey = node.metadata?.storageKey;
    const previewKey = `canvas-node:${projectId}:${node.id}`;
    const previewSource = `${node.metadata?.primaryImageId || ""}:${node.metadata?.imageTaskResultId || ""}:${storageKey || content}`;
    const hasNaturalSize = Boolean(node.metadata?.naturalWidth && node.metadata?.naturalHeight);

    const subscribePreview = useCallback((listener: () => void) => subscribeImagePreview(previewKey, listener), [previewKey]);
    const readPreview = useCallback(() => (hasNaturalSize ? previewUrlFor(previewKey, previewSource) : undefined), [hasNaturalSize, previewKey, previewSource]);
    const previewUrl = useSyncExternalStore(subscribePreview, readPreview, readPreview);
    const screenLongEdge = Math.max(node.width, node.height) * scale;
    // 屏幕上只需要几百像素时不碰原图：优先 768 档预览，本地图再退回会话缩略图。
    const thumbnailUrl = useCanvasThumbnail(`${previewKey}:${previewSource}`, content, previewUrl || screenLongEdge >= 768 ? 0 : 384);

    const imageSource = (previewUrl && screenLongEdge <= 768 ? previewUrl : "") || thumbnailUrl || pickImageSource({
        previewUrl,
        originalUrl: content,
        naturalWidth: node.metadata?.naturalWidth,
        naturalHeight: node.metadata?.naturalHeight,
        renderedWidth: node.width,
        renderedHeight: node.height,
        scale,
    });

    // 缩略图/预览失效时先回退原图，都加载失败才显示失效占位。
    const [imageState, setImageState] = useState<"ok" | "fallback" | "failed">("ok");
    const imageRef = useRef<HTMLImageElement>(null);
    useEffect(() => { setImageState("ok"); }, [imageSource]);
    // onError 可能因为元素已处于失败态（HMR、缓存）不再触发，按 complete 兜底补判。
    useEffect(() => {
        const image = imageRef.current;
        if (!image || imageState === "failed") return;
        if (image.complete && image.naturalWidth === 0) {
            setImageState(imageSource !== content && content ? "fallback" : "failed");
        }
    });
    const usingFallback = imageState === "fallback" && Boolean(content) && imageSource !== content;
    const resolvedSource = usingFallback ? content : imageSource;
    if (imageState === "failed") return <InvalidMediaContent kind="image" />;

    return (
        <BatchFrame batchCount={isBatchRoot ? batchCount : 0} batchExpanded={batchExpanded} batchOpening={batchOpening} batchRecovering={batchRecovering} onToggleBatch={onToggleBatch}>
            <div className="h-full w-full overflow-hidden rounded-3xl">
                {media ?? (screenLongEdge < 32 ? (
                    // 屏幕上不足 32px 时连缩略图都不解码，直接给色块。
                    <div className="h-full w-full rounded-3xl" style={{ background: theme.node.fill }} />
                ) : (
                    <img
                        ref={imageRef}
                        src={resolvedSource}
                        alt={node.title}
                        decoding="async"
                        draggable={false}
                        onLoad={(event) => {
                            const image = event.currentTarget;
                            if (resolvedSource === content && image.currentSrc === image.src) onResize?.(node.id, image.naturalWidth, image.naturalHeight, undefined, node);
                        }}
                        onError={() => setImageState(imageSource !== content && content ? "fallback" : "failed")}
                        onDragStart={(event) => event.preventDefault()}
                        className={`pointer-events-none block h-full w-full select-none ${node.metadata?.freeResize ? "object-fill" : "object-contain"}`}
                    />
                ))}
            </div>
            {isBatchRoot ? (
                <button
                    type="button"
                    className="absolute right-2.5 top-2.5 z-30 flex h-8 items-center justify-center gap-1 rounded-full border px-2.5 text-xs font-semibold shadow-[0_6px_18px_rgba(15,23,42,.10)] backdrop-blur-md transition hover:scale-[1.02]"
                    style={{ background: `color-mix(in srgb, ${theme.toolbar.panel} 85%, transparent)`, borderColor: `${theme.toolbar.border}cc`, color: theme.node.text }}
                    aria-label={batchExpanded ? "图片组已展开" : "图片组已收起"}
                    onClick={(event) => {
                        event.stopPropagation();
                        onToggleBatch?.();
                    }}
                    onMouseDown={(event) => event.stopPropagation()}
                    onPointerDown={(event) => event.stopPropagation()}
                >
                    <span className="leading-none" style={{ color: theme.canvas.selectionStroke }}>{batchCount}</span>
                    <ChevronRight className={`size-3.5 opacity-55 transition-transform ${batchExpanded ? "rotate-90" : ""}`} />
                </button>
            ) : null}
            {isBatchChild ? (
                <button
                    type="button"
                    className="absolute right-3 top-3 z-30 flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium opacity-0 shadow-[0_8px_20px_rgba(68,64,60,.13)] backdrop-blur-md transition group-hover/batch:opacity-100 hover:scale-[1.02]"
                    style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                    onClick={(event) => {
                        event.stopPropagation();
                        onSetBatchPrimary?.();
                    }}
                    onMouseDown={(event) => event.stopPropagation()}
                    onPointerDown={(event) => event.stopPropagation()}
                >
                    <Star className="size-3.5" style={{ color: theme.canvas.selectionStroke }} />
                    设为主图
                </button>
            ) : null}
        </BatchFrame>
    );
}

function ImageInfoBar({ node }: { node: CanvasNodeData }) {
    const width = Math.round(node.metadata?.naturalWidth || node.width);
    const height = Math.round(node.metadata?.naturalHeight || node.height);
    const size = formatBytes(node.metadata?.bytes || 0);
    return (
        <div className="pointer-events-none absolute bottom-3 right-3 z-40 max-w-[calc(100%-24px)]">
            <span className="max-w-full truncate rounded-md bg-black/55 px-2 py-1 text-[11px] font-medium leading-none text-white backdrop-blur-sm">
                {width} x {height}
                {size ? ` · ${size}` : ""}
            </span>
        </div>
    );
}

function BatchFrame({ batchCount, batchExpanded, batchOpening, batchRecovering, onToggleBatch, children }: { batchCount: number; batchExpanded: boolean; batchOpening: boolean; batchRecovering: boolean; onToggleBatch?: () => void; children: ReactNode }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const isBatchRoot = batchCount > 1;
    return (
        <div
            className="group/batch relative h-full w-full overflow-visible"
            onDoubleClick={
                isBatchRoot
                    ? (event) => {
                        event.stopPropagation();
                        onToggleBatch?.();
                    }
                    : undefined
            }
        >
            {isBatchRoot ? (
                <div className="pointer-events-none absolute inset-0 overflow-visible">
                    {Array.from({ length: Math.min(batchCount - 1, 5) }).map((_, index) => (
                        <div
                            key={index}
                            className="absolute rounded-[inherit] border shadow-[0_14px_34px_rgba(68,64,60,.16)] transition-[transform,box-shadow] duration-300 group-hover/batch:translate-x-2"
                            style={{
                                inset: 0,
                                background: `linear-gradient(135deg, ${theme.node.panel}, ${theme.node.fill})`,
                                borderColor: theme.node.stroke,
                                opacity: batchExpanded && !batchOpening ? 0.34 : 1,
                                transform:
                                    batchOpening || batchRecovering ? `translate(${54 + index * 22}px, ${20 + index * 12}px) rotate(${8 + index * 5}deg) scale(.98)` : `translate(${34 + index * 18}px, ${14 + index * 10}px) rotate(${6 + index * 4}deg)`,
                                zIndex: -index - 1,
                            }}
                        />
                    ))}
                </div>
            ) : null}
            {children}
        </div>
    );
}
function ResizeHandle({ corner, onPointerDown }: { corner: ResizeCorner; onPointerDown: (event: React.PointerEvent, corner: ResizeCorner) => void }) {
    const positionClass = {
        "top-left": "-left-[14px] -top-[14px] cursor-nwse-resize [@media(pointer:coarse)]:-left-[22px] [@media(pointer:coarse)]:-top-[22px]",
        "top-right": "-right-[14px] -top-[14px] cursor-nesw-resize [@media(pointer:coarse)]:-right-[22px] [@media(pointer:coarse)]:-top-[22px]",
        "bottom-left": "-bottom-[14px] -left-[14px] cursor-nesw-resize [@media(pointer:coarse)]:-bottom-[22px] [@media(pointer:coarse)]:-left-[22px]",
        "bottom-right": "-bottom-[14px] -right-[14px] cursor-nwse-resize [@media(pointer:coarse)]:-bottom-[22px] [@media(pointer:coarse)]:-right-[22px]",
    }[corner];

    return <div className={`absolute z-50 size-7 [@media(pointer:coarse)]:size-11 ${positionClass}`} style={{ touchAction: "none" }} onPointerDown={(event) => onPointerDown(event, corner)} />;
}

function ConnectionHandleDot({ side, visible, prominent = false, label, onPointerDown, onActivate }: {
    side: "left" | "right";
    visible: boolean;
    prominent?: boolean;
    label: string;
    onPointerDown: (event: React.PointerEvent) => void;
    onActivate: () => void;
}) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];

    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            tabIndex={visible ? 0 : -1}
            className={`canvas-selection-focus absolute top-1/2 z-30 flex size-12 -translate-y-1/2 cursor-crosshair items-center justify-center rounded-full transition-opacity duration-150 focus-visible:opacity-100 [@media(pointer:coarse)]:size-16 ${side === "left" ? "-left-6 [@media(pointer:coarse)]:-left-8" : "-right-6 [@media(pointer:coarse)]:-right-8"
                } ${visible ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"}`}
            style={{ touchAction: "none", "--canvas-selection": theme.canvas.selectionStroke } as React.CSSProperties}
            onPointerDown={(event) => {
                event.stopPropagation();
                onPointerDown(event);
            }}
            onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                event.stopPropagation();
                onActivate();
            }}
        >
            <span
                className={`flex items-center justify-center rounded-full border-2 transition-transform hover:scale-125 [@media(pointer:coarse)]:size-5 ${prominent ? "size-4" : "size-3"}`}
                style={{
                    background: theme.node.panel,
                    borderColor: prominent ? theme.canvas.selectionStroke : theme.node.muted,
                    color: theme.canvas.selectionStroke,
                    boxShadow: prominent ? `0 0 0 4px ${theme.canvas.selectionSoft}` : undefined,
                }}
            >
                {prominent ? <Plus className="size-2.5" /> : null}
            </span>
        </button>
    );
}
