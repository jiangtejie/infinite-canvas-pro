"use client";

import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { Bot, LoaderCircle, MoveDiagonal } from "lucide-react";

import { CanvasAssistantPanel } from "../../components/canvas-assistant-panel";
import { type AssetPickerTab } from "@/components/assets/asset-picker-modal";
import { canvasThemes } from "@/lib/canvas-theme";
import { cn } from "@/lib/utils";
import { canvasStatusColors } from "../../lib/canvas-palette";
import type { CanvasAgentConfig, CanvasAssistantReference, CanvasAssistantSession, CanvasConnection, CanvasNodeData, CanvasPendingAgentRequest, Position } from "../../types";
import type { CanvasSidePanelState } from "../../stores/use-canvas-store";
import type { CanvasAgentState } from "../../types";
import type { CanvasAgentContext } from "../../agent/canvas-agent-context";
import type { CanvasAgentAction, CanvasAgentExecutionContext, CanvasAgentToolResult } from "../../agent/canvas-agent-tools";
import { CANVAS_Z } from "../lib/canvas-layer";
import { useThemeStore } from "@/stores/use-theme-store";
import type { CanvasAssistantLayout } from "../../utils/canvas-assistant-layout";


export type CanvasAssistantModel = {
    nodes: CanvasNodeData[];
    connections: CanvasConnection[];
    selectedNodeIds: Set<string>;
    focusNode: (nodeId: string) => void;
    setAssistantMounted: Dispatch<SetStateAction<boolean>>;
    setAgentPanel: Dispatch<SetStateAction<CanvasSidePanelState>>;
    handleUploadRequest: (nodeId?: string, position?: Position) => void;
    agentPanel: CanvasSidePanelState;
    setSidePanel: Dispatch<SetStateAction<CanvasSidePanelState>>;
    assetInsertPositionRef: RefObject<Position | null>;
    setAssetPickerTab: Dispatch<SetStateAction<AssetPickerTab>>;
    setAssetPickerOpen: Dispatch<SetStateAction<boolean>>;
    assistantMounted: boolean;
    agentReferenceNodeClick: { nodeId: string | null; version: number; };
    chatSessions: CanvasAssistantSession[];
    activeChatId: string | null;
    resolvedAgentConfig: CanvasAgentConfig;
    handleAssistantSessionsChange: (sessions: CanvasAssistantSession[], activeId: string | null) => void;
    handleAgentConfigChange: (patch: Partial<CanvasAgentConfig>) => void;
    pasteAssistantImage: (file: File) => void;
    getCanvasAgentContext: (agentState: CanvasAgentState) => CanvasAgentContext;
    executeCanvasAgentAction: (action: CanvasAgentAction, messageReferenceNodeIds: string[], execution?: CanvasAgentExecutionContext) => Promise<CanvasAgentToolResult>;
    handleRetryNode: (node: CanvasNodeData) => Promise<void> | void;
    beginCanvasAgentBatch: () => void;
    endCanvasAgentBatch: (summary: { rolledBack: boolean }) => void;
    initialAgentRequest: { prompt: CanvasPendingAgentRequest["prompt"]; references: CanvasAssistantReference[]; skills: CanvasPendingAgentRequest["skills"]; } | null;
    setInitialAgentRequest: Dispatch<SetStateAction<{ prompt: CanvasPendingAgentRequest["prompt"]; references: CanvasAssistantReference[]; skills: CanvasPendingAgentRequest["skills"]; } | null>>;
    layout: CanvasAssistantLayout;
    onLayoutChange: (layout: CanvasAssistantLayout) => void;
};

/**
 * 画布助手面板：会话、引用节点点击、Agent 配置与工具执行接线。
 * 默认悬浮在画布右下角，可切回停靠模式；收起时保留面板实例，避免中止正在运行的 Agent。
 */
export function CanvasAssistantPane({ model }: { model: CanvasAssistantModel }) {
    const {
        nodes,
        connections,
        selectedNodeIds,
        focusNode,
        setAssistantMounted,
        setAgentPanel,
        handleUploadRequest,
        agentPanel,
        setSidePanel,
        assetInsertPositionRef,
        setAssetPickerTab,
        setAssetPickerOpen,
        assistantMounted,
        agentReferenceNodeClick,
        chatSessions,
        activeChatId,
        resolvedAgentConfig,
        handleAssistantSessionsChange,
        handleAgentConfigChange,
        pasteAssistantImage,
        getCanvasAgentContext,
        executeCanvasAgentAction,
        handleRetryNode,
        beginCanvasAgentBatch,
        endCanvasAgentBatch,
        initialAgentRequest,
        setInitialAgentRequest,
        layout,
        onLayoutChange,
    } = model;
    const colorTheme = useThemeStore((state) => state.theme);
    const theme = canvasThemes[colorTheme];
    const [mobile, setMobile] = useState(false);
    const [running, setRunning] = useState(false);
    const [frameResizing, setFrameResizing] = useState(false);
    const frameRef = useRef<HTMLDivElement>(null);
    const dragCleanupRef = useRef<(() => void) | null>(null);

    useEffect(() => {
        const media = window.matchMedia("(max-width: 767px)");
        const sync = () => setMobile(media.matches);
        sync();
        media.addEventListener("change", sync);
        return () => media.removeEventListener("change", sync);
    }, []);

    useEffect(() => () => {
        dragCleanupRef.current?.();
        dragCleanupRef.current = null;
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
    }, []);

    const floatingDesktop = layout.mode === "floating" && !mobile;
    const openAssistant = () => {
        if (typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches) {
            setSidePanel((current) => ({ ...current, open: false }));
        }
        setAssistantMounted(true);
        setAgentPanel((current) => ({ ...current, open: true }));
    };
    const closeAssistant = () => {
        setAgentPanel((current) => ({ ...current, open: false }));
    };
    const toggleLayout = () => {
        onLayoutChange({ ...layout, mode: layout.mode === "floating" ? "docked" : "floating" });
    };

    const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
        if (!floatingDesktop || event.button !== 0) return;
        const target = event.target as Element;
        if (target.closest("button, a, input, textarea, select, [data-no-drag]")) return;
        if (!target.closest("[data-canvas-assistant-drag]")) return;
        event.preventDefault();
        event.stopPropagation();
        const startX = event.clientX;
        const startY = event.clientY;
        const startRight = layout.right;
        const startBottom = layout.bottom;
        const maxRight = Math.max(16, window.innerWidth - layout.width - 16);
        const maxBottom = Math.max(16, window.innerHeight - layout.height - 72);
        const move = (moveEvent: PointerEvent) => {
            const right = Math.min(maxRight, Math.max(16, startRight - (moveEvent.clientX - startX)));
            const bottom = Math.min(maxBottom, Math.max(16, startBottom - (moveEvent.clientY - startY)));
            onLayoutChange({ ...layout, right, bottom });
        };
        const stop = () => {
            dragCleanupRef.current?.();
            dragCleanupRef.current = null;
            document.body.style.cursor = "";
            document.body.style.userSelect = "";
        };
        dragCleanupRef.current = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", stop);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", stop, { once: true });
        document.body.style.cursor = "move";
        document.body.style.userSelect = "none";
    };

    const startResize = (event: React.PointerEvent<HTMLButtonElement>) => {
        if (!floatingDesktop) return;
        event.preventDefault();
        event.stopPropagation();
        const startX = event.clientX;
        const startY = event.clientY;
        const startWidth = layout.width;
        const startHeight = layout.height;
        const maxWidth = Math.max(360, window.innerWidth - layout.right - 16);
        const maxHeight = Math.max(420, window.innerHeight - layout.bottom - 80);
        setFrameResizing(true);
        const move = (moveEvent: PointerEvent) => {
            const width = Math.min(maxWidth, Math.max(360, startWidth - (moveEvent.clientX - startX)));
            const height = Math.min(maxHeight, Math.max(420, startHeight - (moveEvent.clientY - startY)));
            onLayoutChange({ ...layout, width, height });
        };
        const stop = () => {
            setFrameResizing(false);
            dragCleanupRef.current?.();
            dragCleanupRef.current = null;
            document.body.style.cursor = "";
            document.body.style.userSelect = "";
        };
        dragCleanupRef.current = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", stop);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", stop, { once: true });
        document.body.style.cursor = "nwse-resize";
        document.body.style.userSelect = "none";
    };

    const panel = assistantMounted ? (
        <CanvasAssistantPanel
            nodes={nodes}
            connections={connections}
            selectedNodeIds={selectedNodeIds}
            referenceNodeClick={agentReferenceNodeClick}
            sessions={chatSessions}
            activeSessionId={activeChatId}
            agentConfig={resolvedAgentConfig}
            width={floatingDesktop ? layout.width : agentPanel.width}
            onWidthChange={(width) => {
                if (floatingDesktop) onLayoutChange({ ...layout, width });
                else setAgentPanel((current) => ({ ...current, width }));
            }}
            floating={layout.mode === "floating"}
            open={agentPanel.open}
            onToggleLayout={toggleLayout}
            onRunningChange={setRunning}
            resizing={frameResizing}
            onFocusNode={focusNode}
            onSessionsChange={handleAssistantSessionsChange}
            onAgentConfigChange={handleAgentConfigChange}
            onPasteImage={pasteAssistantImage}
            onOpenUpload={() => handleUploadRequest()}
            onOpenAssets={() => {
                assetInsertPositionRef.current = null;
                setAssetPickerTab("my-assets");
                setAssetPickerOpen(true);
            }}
            getAgentContext={getCanvasAgentContext}
            onExecuteAction={executeCanvasAgentAction}
            onRetryNode={(node) => void handleRetryNode(node)}
            onBatchStart={beginCanvasAgentBatch}
            onBatchEnd={endCanvasAgentBatch}
            onCollapseStart={closeAssistant}
            initialRequest={initialAgentRequest}
            onInitialRequestConsumed={() => setInitialAgentRequest(null)}
        />
    ) : null;

    return (
        <>
            {!agentPanel.open ? <FloatingAssistantButton theme={theme} running={running} onClick={openAssistant} /> : null}
            {panel ? (
                <div
                    ref={frameRef}
                    data-canvas-no-zoom
                    onPointerDown={floatingDesktop ? startDrag : undefined}
                    className={cn(
                        "group",
                        floatingDesktop ? "fixed" : "flex h-full shrink-0",
                        floatingDesktop && !agentPanel.open && "invisible pointer-events-none",
                    )}
                    style={floatingDesktop ? {
                        right: layout.right,
                        bottom: layout.bottom,
                        width: layout.width,
                        height: layout.height,
                        maxWidth: "calc(100vw - 32px)",
                        maxHeight: `calc(100dvh - ${layout.bottom + 80}px)`,
                        borderRadius: 22,
                        boxShadow: `${theme.shadow.panel}, 0 1px 2px rgba(0,0,0,.05), 0 42px 104px -46px ${colorTheme === "dark" ? "rgba(0,0,0,.78)" : "rgba(28,25,23,.34)"}`,
                        zIndex: CANVAS_Z.assistant,
                    } : undefined}
                >
                    {panel}
                    {floatingDesktop ? (
                        <button
                            type="button"
                            aria-label="调整助手面板大小"
                            title="拖动调整大小"
                            className="absolute left-1 top-1 z-10 grid size-3 cursor-nwse-resize place-items-center rounded-sm opacity-0 transition-opacity duration-200 group-hover:opacity-45 hover:!opacity-100 focus-visible:opacity-100"
                            style={{ color: theme.node.muted }}
                            onPointerDown={startResize}
                        >
                            <MoveDiagonal className="size-2.5" />
                        </button>
                    ) : null}
                </div>
            ) : null}
        </>
    );
}

function FloatingAssistantButton({ theme, running, onClick }: { theme: (typeof canvasThemes)[keyof typeof canvasThemes]; running: boolean; onClick: () => void }) {
    return (
        <button
            type="button"
            data-canvas-no-zoom
            onClick={onClick}
            className="fixed grid size-12 place-items-center rounded-full border shadow-2xl backdrop-blur transition hover:scale-105 active:scale-95"
            style={{
                right: 16,
                bottom: "calc(16px + env(safe-area-inset-bottom))",
                zIndex: CANVAS_Z.assistant,
                background: `linear-gradient(145deg, color-mix(in srgb, ${theme.toolbar.panel} 82%, transparent), color-mix(in srgb, ${theme.toolbar.activeBg} 55%, transparent))`,
                borderColor: `color-mix(in srgb, ${theme.toolbar.border} 75%, transparent)`,
                color: theme.node.text,
                backdropFilter: "blur(18px) saturate(150%)",
                WebkitBackdropFilter: "blur(18px) saturate(150%)",
                boxShadow: `${theme.shadow.panel}, inset 0 1px 0 rgba(255,255,255,.16), 0 0 0 1px color-mix(in srgb, var(--brand) 8%, transparent)`,
            }}
            aria-label="打开创作 Agent"
            title="创作 Agent"
        >
            <Bot className="size-5" />
            {running ? (
                <span className="absolute right-0.5 top-0.5 grid size-4 place-items-center rounded-full" style={{ background: canvasStatusColors.loading }}>
                    <LoaderCircle className="size-2.5 animate-spin text-[var(--background)]" />
                </span>
            ) : null}
        </button>
    );
}
