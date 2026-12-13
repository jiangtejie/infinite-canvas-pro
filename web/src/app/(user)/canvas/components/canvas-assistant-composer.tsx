"use client";

import { useMemo, useRef, useState, type CSSProperties } from "react";
import { Brain, FolderOpen, ImageIcon, Navigation, Plus, SlidersHorizontal, Square, Upload, Video } from "lucide-react";
import { Button } from "antd";
import { createPortal } from "react-dom";

import { canvasThemes } from "@/lib/canvas-theme";
import { cn } from "@/lib/utils";
import { useEffectiveConfig } from "@/stores/use-config-store";
import { useThemeStore } from "@/stores/use-theme-store";
import { CanvasNodeType, type CanvasAgentConfig, type CanvasAgentSkillSelection, type CanvasAssistantReference } from "../types";
import { CANVAS_Z } from "../[id]/lib/canvas-layer";
import type { CanvasResourceReference } from "../utils/canvas-resource-references";
import { getComposerToolbarMode } from "../utils/canvas-assistant-composer-layout";
import { useMenuNavigation } from "../utils/use-menu-navigation";
import { CanvasAgentSkillPopover } from "./canvas-agent-skill-popover";
import { CanvasImageSettingsPopover } from "./canvas-image-settings-popover";
import { CanvasPromptChipInput } from "./canvas-prompt-chip-input";
import { CanvasVideoSettingsPopover } from "./canvas-video-settings-popover";

export type CanvasAssistantComposerProps = {
    prompt: string;
    isRunning: boolean;
    references: CanvasAssistantReference[];
    availableReferences?: CanvasResourceReference[];
    pendingReferences?: CanvasResourceReference[];
    selectedSkills?: CanvasAgentSkillSelection[];
    agentConfig: CanvasAgentConfig;
    onAgentConfigChange: (patch: Partial<CanvasAgentConfig>) => void;
    onPromptChange: (prompt: string) => void;
    onReferenceIdsChange: (ids: string[]) => void;
    onSkillSelect?: (skill: CanvasAgentSkillSelection) => void;
    onSkillRemove?: (id: string, source: CanvasAgentSkillSelection["source"]) => void;
    onSubmit: (prompt?: string, referenceIds?: string[]) => void | Promise<void>;
    onStop?: () => void;
    onOpenUpload: () => void;
    onOpenAssets: () => void;
    onPasteImage: (file: File) => void;
    homeMode?: boolean;
};

export function CanvasAssistantComposer({
    prompt,
    isRunning,
    references,
    availableReferences,
    pendingReferences,
    selectedSkills,
    agentConfig,
    onAgentConfigChange,
    onPromptChange,
    onReferenceIdsChange,
    onSkillSelect,
    onSkillRemove,
    onSubmit,
    onStop,
    onOpenUpload,
    onOpenAssets,
    onPasteImage,
    homeMode = false,
}: CanvasAssistantComposerProps) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const [assetMenuOpen, setAssetMenuOpen] = useState(false);
    const [homeSettingsOpen, setHomeSettingsOpen] = useState(false);
    const [assetMenuPosition, setAssetMenuPosition] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
    const assetMenuRef = useRef<HTMLDivElement>(null);
    const assetMenuPanelRef = useRef<HTMLDivElement>(null);
    const canSend = isRunning || Boolean(prompt.trim());
    const toolbarMode = getComposerToolbarMode(homeMode, homeSettingsOpen);
    const showAdvancedControls = toolbarMode !== "compact";
    const assetMenuNavigation = useMenuNavigation({ open: assetMenuOpen, onClose: () => setAssetMenuOpen(false), panelRef: assetMenuPanelRef, ignoreRef: assetMenuRef, escapeScope: "document", closeOnViewportChange: true });
    const effectiveConfig = useEffectiveConfig();
    const reasoningEnabled = agentConfig.textReasoningEnabled === true;
    const imageConfig = useMemo(() => ({ ...effectiveConfig, quality: agentConfig.imageQuality, size: agentConfig.imageSize }), [agentConfig.imageQuality, agentConfig.imageSize, effectiveConfig]);
    const videoConfig = useMemo(() => ({ ...effectiveConfig, activeChannelId: effectiveConfig.videoChannelId || effectiveConfig.activeChannelId, vquality: agentConfig.videoQuality, size: agentConfig.videoSize }), [agentConfig.videoQuality, agentConfig.videoSize, effectiveConfig]);
    const promptReferences = useMemo(() => {
        const seen = new Set<string>();
        return [...(availableReferences || []), ...references.map(assistantToPromptReference)].filter((reference) => {
            if (seen.has(reference.nodeId)) return false;
            seen.add(reference.nodeId);
            return true;
        });
    }, [availableReferences, references]);
    const submit = (nextPrompt = prompt, referenceIds = references.map((reference) => reference.id)) => onSubmit(nextPrompt, referenceIds);

    return (
        <div className="px-2 pb-2" onWheelCapture={(event) => event.stopPropagation()}>
            <div className={cn(homeMode && "composer-beam relative rounded-[24px]")}>
                <div className={cn("border", homeMode ? "home-composer-frame relative rounded-[24px] px-4 pb-3 pt-4" : "rounded-[18px] px-3 pb-2.5 pt-3 focus-within:outline-1 focus-within:outline-offset-2 focus-within:outline-brand-ink/70")} style={{
                    background: `linear-gradient(160deg, color-mix(in srgb, ${theme.toolbar.panel} 78%, transparent), color-mix(in srgb, ${theme.node.panel} 58%, transparent))`,
                    borderColor: homeMode ? "color-mix(in srgb, var(--brand-ink) 30%, transparent)" : `color-mix(in srgb, ${theme.node.stroke} 65%, transparent)`,
                    backdropFilter: "blur(16px) saturate(145%)",
                    WebkitBackdropFilter: "blur(16px) saturate(145%)",
                    boxShadow: homeMode ? undefined : "inset 0 1px 0 rgba(255,255,255,.1), 0 16px 38px -30px rgba(0,0,0,.55)",
                }}>
                    {homeMode ? (
                        <>
                            <span aria-hidden className="home-composer-corner tl" />
                            <span aria-hidden className="home-composer-corner tr" />
                            <span aria-hidden className="home-composer-corner bl" />
                            <span aria-hidden className="home-composer-corner br" />
                        </>
                    ) : null}
                    <CanvasPromptChipInput
                        value={prompt}
                        references={promptReferences}
                        pendingReferences={pendingReferences}
                        skills={selectedSkills}
                        onSkillRemove={onSkillRemove}
                        onChange={onPromptChange}
                        onReferenceIdsChange={onReferenceIdsChange}
                        onPasteImage={onPasteImage}
                        onSubmit={submit}
                        className={cn("thin-scrollbar w-full px-1 py-0", homeMode ? "min-h-12 max-h-[200px] text-[15px] leading-6" : "min-h-14 max-h-[220px] text-sm leading-5")}
                        style={{ color: theme.node.text }}
                        placeholder="描述创作目标，或让我继续操作画布"
                        placeholderClassName="!left-1 !top-0"
                    />
                    <div className={cn("@container grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2", homeMode ? "mt-3" : "mt-2.5")}>
                        <div className="flex min-w-0 flex-wrap items-center gap-1">
                            <div ref={assetMenuRef} className="relative">
                                <Button type="text" shape="circle" className="!h-7 !w-7 !min-w-7" style={{ color: theme.node.text, background: assetMenuOpen ? theme.toolbar.activeBg : undefined }} icon={<Plus className="size-3.5" />} title="添加素材" aria-label="添加素材" aria-haspopup="menu" aria-expanded={assetMenuOpen} onClick={() => {
                                    if (assetMenuOpen) {
                                        setAssetMenuOpen(false);
                                        return;
                                    }
                                    const rect = assetMenuRef.current?.getBoundingClientRect();
                                    if (!rect) return;
                                    const menuHeight = 96;
                                    const openDown = window.innerHeight - rect.bottom >= menuHeight + 16;
                                    setAssetMenuPosition(openDown ? { left: rect.left, top: rect.bottom + 8 } : { left: rect.left, bottom: window.innerHeight - rect.top + 8 });
                                    setAssetMenuOpen(true);
                                }} />
                                {assetMenuOpen && assetMenuPosition
                                    ? createPortal(
                                          <div
                                              ref={assetMenuPanelRef}
                                              role="menu"
                                              onKeyDown={assetMenuNavigation.handleKeyDown}
                                              className="w-40 overflow-hidden rounded-xl border p-1"
                                              style={{ position: "fixed", zIndex: CANVAS_Z.popover, left: assetMenuPosition.left, top: assetMenuPosition.top, bottom: assetMenuPosition.bottom, background: theme.toolbar.panel, borderColor: theme.node.stroke, boxShadow: theme.shadow.float, "--canvas-menu-hover": theme.toolbar.itemHover } as CSSProperties}
                                          >
                                              <button type="button" role="menuitem" className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-[var(--canvas-menu-hover)]" style={{ color: theme.node.text }} onClick={() => { setAssetMenuOpen(false); onOpenUpload(); }}>
                                                  <Upload className="size-4 shrink-0 opacity-70" />
                                                  上传文件
                                              </button>
                                              <button type="button" role="menuitem" className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-[var(--canvas-menu-hover)]" style={{ color: theme.node.text }} onClick={() => { setAssetMenuOpen(false); onOpenAssets(); }}>
                                                  <FolderOpen className="size-4 shrink-0 opacity-70" />
                                                  我的素材
                                              </button>
                                          </div>,
                                          document.body,
                                      )
                                    : null}
                            </div>
                            {onSkillSelect && onSkillRemove ? <CanvasAgentSkillPopover compact selectedSkills={selectedSkills} onSelect={onSkillSelect} onDeleteSelected={onSkillRemove} /> : null}
                            <div id={homeMode ? "home-composer-settings" : undefined} role="group" aria-label={homeMode ? "图片与视频生成设置" : undefined} className={`${showAdvancedControls ? "flex" : "hidden"} min-w-0 flex-wrap items-center gap-1`}>
                                <span aria-hidden className="mx-0.5 h-4 w-px shrink-0" style={{ background: `color-mix(in srgb, ${theme.node.stroke} 70%, transparent)` }} />
                                <CanvasImageSettingsPopover
                                    config={imageConfig}
                                    placement="bottomLeft"
                                    showCount={false}
                                    compact
                                    buttonIcon={<ImageIcon className="size-3.5" />}
                                    buttonClassName="!h-7 !max-w-[74px] !justify-start !gap-1 !rounded-full !px-2 !text-[11px] !font-medium"
                                    onConfigChange={(key, value) => {
                                        if (key === "quality") onAgentConfigChange({ imageQuality: value });
                                        else if (key === "size") onAgentConfigChange({ imageSize: value });
                                    }}
                                />
                                <CanvasVideoSettingsPopover
                                    config={videoConfig}
                                    placement="bottomLeft"
                                    visualOnly
                                    compact
                                    buttonIcon={<Video className="size-3.5" />}
                                    buttonClassName="!h-7 !max-w-[84px] !justify-start !gap-1 !rounded-full !px-2 !text-[11px] !font-medium"
                                    onConfigChange={(key, value) => {
                                        if (key === "vquality") onAgentConfigChange({ videoQuality: value });
                                        else if (key === "size") onAgentConfigChange({ videoSize: value });
                                    }}
                                />
                            </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                            {homeMode ? <button
                                type="button"
                                className="grid size-7 shrink-0 place-items-center rounded-full border transition-colors hover:opacity-90 active:scale-95"
                                style={{ color: theme.node.muted, borderColor: homeSettingsOpen ? theme.node.stroke : "transparent", backgroundColor: homeSettingsOpen ? theme.toolbar.activeBg : "transparent" }}
                                title={homeSettingsOpen ? "收起生成设置" : "展开生成设置"}
                                aria-label={homeSettingsOpen ? "收起生成设置" : "展开生成设置"}
                                aria-controls="home-composer-settings"
                                aria-expanded={homeSettingsOpen}
                                onClick={() => setHomeSettingsOpen((value) => !value)}
                            >
                                <SlidersHorizontal className="size-3.5" />
                            </button> : null}
                            {showAdvancedControls ? <button
                                type="button"
                                className="grid size-7 shrink-0 place-items-center rounded-full border transition-colors hover:opacity-90 active:scale-95"
                                style={{
                                    borderColor: reasoningEnabled ? "color-mix(in oklab, var(--brand) 45%, transparent)" : "color-mix(in oklab, var(--brand) 22%, transparent)",
                                    backgroundColor: reasoningEnabled ? "color-mix(in oklab, var(--brand) 12%, transparent)" : "transparent",
                                    color: reasoningEnabled ? "var(--brand)" : "color-mix(in oklab, var(--brand) 55%, transparent)",
                                    boxShadow: reasoningEnabled ? "0 0 12px -6px var(--brand)" : "none",
                                }}
                                title={reasoningEnabled ? "推理已开启" : "推理已关闭"}
                                aria-label={reasoningEnabled ? "关闭推理" : "开启推理"}
                                aria-pressed={reasoningEnabled}
                                onClick={() => onAgentConfigChange({ textReasoningEnabled: !reasoningEnabled })}
                            >
                                <Brain className="size-3.5" />
                            </button> : null}
                            <button
                                type="button"
                                className="grid size-8 shrink-0 place-items-center rounded-full border transition-colors hover:opacity-90 active:scale-95"
                                style={{
                                    borderColor: canSend ? "transparent" : "color-mix(in oklab, var(--brand) 28%, transparent)",
                                    backgroundColor: canSend ? "var(--brand)" : "color-mix(in oklab, var(--brand) 7%, transparent)",
                                    color: canSend ? "var(--brand-contrast)" : "color-mix(in oklab, var(--brand) 55%, transparent)",
                                    boxShadow: canSend ? "0 0 18px -7px var(--brand)" : "none",
                                }}
                                disabled={!canSend}
                                onClick={() => (isRunning ? onStop?.() : void submit())}
                                title={isRunning ? "停止" : "发送"}
                                aria-label={isRunning ? "停止" : "发送"}
                            >
                                {isRunning ? <Square className="size-3 fill-current" /> : <Navigation className="size-3.5 fill-current" />}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export function assistantToPromptReference(reference: CanvasAssistantReference): CanvasResourceReference {
    const kind = reference.type === CanvasNodeType.Video ? "video" : reference.type === CanvasNodeType.Audio ? "audio" : reference.type === CanvasNodeType.Text ? "text" : "image";
    return { id: reference.id, nodeId: reference.id, kind, label: reference.label || reference.title, title: reference.title, previewUrl: reference.dataUrl || reference.url, text: reference.text, active: true };
}
