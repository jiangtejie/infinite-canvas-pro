"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import { saveAs } from "file-saver";
import { deleteCanvasProjects, stopCanvasTask } from "@/services/api/canvas-tasks";
import { useConfigStore, useEffectiveConfig, type AiConfig } from "@/stores/use-config-store";
import { collectImageStorageKeys } from "@/lib/storage-reference-keys";
import { deleteImagePreviews, deleteStoredImages, deleteUnusedImagePreviews, ensureImagePreview, resolveImageUrl, uploadImage, uploadRemoteImageToServer } from "@/services/image-storage";
import { createCanvasImageTask, type CanvasImageTask, type SeedableImageConfig } from "@/services/api/image";
import { createVideoGenerationTask } from "@/services/api/video";
import { normalizeFilmAspect } from "@/lib/film/film-aspects";
import { useModelConfig } from "@/hooks/use-model-config";
import { useResolvedMediaSrc } from "@/hooks/use-resolved-media-src";
import { loadFilmShotGenerationReferences } from "@/app/(user)/film/utils/film-references";
import { directorStyleFor } from "@/lib/film/director-styles";
import type { FilmShotGroup } from "@/lib/film/types";
import { requestFilmConsistencyReview } from "@/app/(user)/film/utils/film-ai-consistency";
import { FILM_IMAGE_REFERENCE_LIMIT } from "@/app/(user)/film/utils/film-shot-generation";
import { clampFilmVideoDuration, filmVideoAspect, filmVideoReferenceLimit } from "@/app/(user)/film/utils/film-video-limits";
import { filmVideoTaskRef } from "@/app/(user)/film/utils/film-video-task";
import { downloadRemoteMedia, resolveMediaUrl, uploadMediaFile, uploadRemoteMediaToServer } from "@/services/file-storage";
import { nanoid } from "nanoid";
import { getDataUrlByteSize, readImageMeta } from "@/lib/image-utils";
import { canvasThemes, type CanvasBackgroundMode } from "@/lib/canvas-theme";
import { useAssetStore } from "@/stores/use-asset-store";
import { useFilmCastStore } from "@/stores/use-film-cast-store";
import { useThemeStore } from "@/stores/use-theme-store";
import { fitNodeSize, inheritNodeSize, matchSizeOption } from "../utils/canvas-node-size";
import { captureVideoFrame, type VideoFramePosition } from "../utils/canvas-video-frame";
import { isCanvasImageNodeType } from "../utils/canvas-panorama";
import { loadCanvasPrefs, saveCanvasPrefs } from "../utils/canvas-prefs";
import { DEFAULT_CANVAS_ASSISTANT_LAYOUT } from "../utils/canvas-assistant-layout";
import { GROUP_PADDING, getNodeBounds } from "../utils/canvas-group";
import { App } from "antd";
import { NODE_DEFAULT_SIZE } from "../constants";
import { canvasTaskMediaURL } from "./lib/canvas-task-helpers";
import { NODE_STATUS_LOADING, NODE_STATUS_SUCCESS, VIDEO_NODE_MAX_HEIGHT, VIDEO_NODE_MAX_WIDTH } from "./lib/canvas-node-constants";
import { fitCanvasMediaNode, resetInterruptedGeneration } from "./lib/canvas-task-updates";
import { normalizeConnection } from "./lib/canvas-connections";
import { canAddFilmConnection } from "./lib/film-connections";
import { arrangeFilmDirectorBoard, placeFilmNodes } from "./lib/film-layout";
import { appendFilmShot } from "./lib/film-shot-create";
import { addFilmContextEdge, removeFilmContextEdge, updateFilmContextEdge } from "./lib/film-context-edges";
import { moveFilmShotAcrossScenes } from "./lib/film-shot-reorder";
import { updateFilmBeatTitle } from "./lib/film-beat";
import { buildFilmShotGenerationFromGraph } from "./lib/film-shot-generation-context";
import { filmVideoFrameBlockReason, filmVideoInput, filmVideoMode } from "./lib/film-shot-video-frames";
import { undoFilmParseGraph } from "./lib/film-script-parse";
import { filmReviewFingerprint } from "./lib/film-review";
import { selectFilmReviewInput } from "./lib/film-review-input";
import { applyFilmShotImageTaskUpdate } from "./lib/film-shot-task-updates";
import { selectActiveFilmShot, selectFilmSceneEntries, selectFilmShotContexts, selectFilmShotContextsByShot, selectFilmShotEntries, selectFilmStyleName } from "./lib/film-selectors";
import { selectFilmShotContextLens } from "./lib/film-context-lens";
import { EMPTY_FILM_CONTEXT_CENTER, selectFilmContextCenter } from "./lib/film-context-center";
import { filmAssetBoundShotNumbers } from "./lib/film-library-usage";
import { applyFilmDirectorAnalysis, buildFilmDirectorAnalysis, FilmAnalysisAbortedError, requestFilmDirectorAnalysis, type FilmDirectorAnalysisProposal, type FilmDirectorAnalysisSelection } from "./lib/film-director-analysis";
import { buildFilmAnalysisLandingGraph, planFilmAppendLanding, type FilmAnalysisLandingPlan } from "./lib/film-landing-plan";
import { applyFilmAnalysisSession, cancelFilmAnalysisSession, createFilmAnalysisSession, failFilmAnalysisSession, filmAnalysisDraftFromProposal, isFilmAnalysisExpired, patchFilmAnalysisSession, recoverFilmAnalysisNodes, type FilmScriptAction } from "./lib/film-analysis-session";
import { applyFilmAnalysisDraftCommand, type FilmAnalysisDraftCommand } from "./lib/film-analysis-draft";
import { EMPTY_FILM_ASSET_PRODUCTION_PLAN, planFilmAssetProduction } from "./lib/film-asset-production";
import { EMPTY_FILM_ASSET_VIEW, selectFilmAssetView } from "./lib/film-asset-view";
import { EMPTY_FILM_PRODUCTION_PLAN, selectFilmProductionPlan } from "./lib/film-production-plan";
import { createFilmShotGroup, removeFilmShotGroup, renameFilmShotGroup, selectFilmShotGroups } from "./lib/film-shot-groups";
import { filmContextAsset, patchFilmScriptNode, updateFilmContextAssetNode } from "./lib/film-node-patch";
import { getFilmQuickConnectActions, isLegacyFilmNodeType, type FilmCommandResult } from "./lib/film-node-registry";
import { applyFilmVersionSelections, selectFilmVersionShots, type FilmVersionKind } from "./lib/film-version-room";
import type { FilmContextNodeOption, FilmDirectorBoardModel, FilmProductionKind, FilmProductionOpenOptions, FilmShotBatchKind, FilmShotContextCreatableKind, FilmViewMode } from "./lib/film-studio-types";
import { scriptTextHash } from "@/lib/film/film-script-import";
import { applyNodeConfigPatch, audioExtension, buildImportedVideoNode, getGenerationCount, getNextDirectorOutputY, imageExtension, imageMetadata } from "./lib/canvas-node-builders";
import { buildGenerationConfig } from "./lib/canvas-generation-config";
import { cloneCanvasNodes } from "./lib/canvas-clone";
import { hydrateCanvasImages } from "./lib/canvas-media-hydrate";
import { createCanvasNode } from "./lib/canvas-node-factory";
import { syncAssistantReferences } from "./lib/canvas-assistant-references";
import { indexCanvasNodes, isAudioFile, isHiddenBatchChild } from "./lib/canvas-graph";
import { useCanvasViewport } from "./hooks/use-canvas-viewport";
import { useCanvasSelection } from "./hooks/use-canvas-selection";
import type { CanvasNodeTaskRun } from "./hooks/use-canvas-tasks";
import { useCanvasTaskSystem } from "./hooks/use-canvas-task-system";
import { useCanvasHistory } from "./hooks/use-canvas-history";
import { useCanvasClipboard } from "./hooks/use-canvas-clipboard";
import { useCanvasPointer } from "./hooks/use-canvas-pointer";
import { useCanvasGeneration } from "./hooks/use-canvas-generation";
import { useCanvasBatchGeneration } from "./hooks/use-canvas-batch-generation";
import { useFilmShotBatch } from "./hooks/use-film-shot-batch";
import { useFilmBeatTasks } from "./hooks/use-film-beat-tasks";
import { useFilmAssetProduction } from "./hooks/use-film-asset-production";
import { useCanvasRemix } from "./hooks/use-canvas-remix";
import { readOriginalSetup } from "./lib/marketing-original";
import { collectBatchTargetNodeIds } from "./lib/canvas-batch";
import { reconcileSourcePublishNodes } from "./lib/canvas-publish";
import { currentAccountId } from "@/lib/account-storage";
import { consumeRemixImageReturn, createRemixImageHandoff, readRemixImageHandoff, remixImageWorkspaceHref, resolveRemixImageMedia } from "@/lib/remix-image-handoff";
import { useUserStore } from "@/stores/use-user-store";
import { captureRemixImageTarget, forkRemixImageReturn, validateRemixImageReturnSnapshots, validateRemixImageTarget } from "./lib/canvas-remix-image-handoff";
import { archiveWork } from "@/lib/remix-works";
import { assertRemixRunStructure, collectPublishableRemixImages, findRemixRunNode, remixApprovalKey, remixFinalKey } from "./lib/canvas-source-remix";
import { forkRemixRevision, type RemixRevisionEdit } from "./lib/canvas-remix-revision";
import { remixBatchGenerationNodeIds, remixBatchResumeBlockReason, remixBatchRetryNodeIds } from "./lib/canvas-remix-batch";
import type { RemixRunGenerationResult } from "./lib/canvas-remix-actions";
import { useCanvasAgentExecutor } from "./hooks/use-canvas-agent-executor";
import { useCanvasUiState } from "./hooks/use-canvas-ui-state";
import { useCanvasFileImport } from "./hooks/use-canvas-file-import";
import { useCanvasSource } from "./hooks/use-canvas-source";
import { useCanvasAudioTrim } from "./hooks/use-canvas-audio-trim";
import { useCanvasOverlayState } from "./hooks/use-canvas-overlay-state";
import { useCanvasDerived } from "./hooks/use-canvas-derived";
import { CanvasWorkspace, type CanvasWorkspaceModel } from "./components/canvas-workspace";
import { FilmDirectorAnalysisDialog } from "./components/film-director-analysis-dialog";
import { FullscreenPreview } from "./components/fullscreen-preview";
import { CanvasFilmInspector } from "../components/canvas-film-inspector";
import { isFilmCanvasNodeType } from "../utils/film-mode";
import { createFilmAsset, importFilmAsset } from "./lib/film-asset-factory";
import { applyFilmLibraryEntry, findFilmLibraryEntry } from "@/app/(user)/film/utils/film-library";
import type { FilmAsset, FilmAssetKind } from "@/lib/film/types";
import type { FilmAssetSuggestionKind } from "@/lib/film/film-asset-suggestions";
import { normalizeFilmAssetSuggestionName } from "@/lib/film/film-asset-suggestions";
import type { FilmAssetLibrary, FilmAssetProjectKind } from "./lib/film-script-assets";
import { loadScriptProject, useScriptStore } from "@/app/(user)/script/stores/use-script-store";
import { scriptProjectFromText } from "@/app/(user)/script/utils/script-import";
import { requestFilmSceneStoryboard, upsertFilmAnalysisScene } from "@/app/(user)/film/utils/film-ai-scenes";
import { scriptSceneExcerpt } from "@/app/(user)/film/utils/film-ai-structure";
import { useFilmAnalysisPresetStore } from "@/stores/use-film-analysis-preset-store";
import { imageSizeOptions } from "@/components/image-settings-panel";
import { videoSizeOptions } from "@/components/video-settings-panel";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { FilmLibrarySaveDialog, type FilmLibrarySaveCandidate } from "./components/film-library-save-dialog";
import { type CanvasAlignKind } from "../components/canvas-toolbar";
import { CanvasRefreshShell } from "./components/canvas-refresh-shell";
import { CanvasComicBookOverlay } from "../components/canvas-comic-book-overlay";
import { CANVAS_ASSET_DRAG_TYPE } from "../components/canvas-side-panel";
import { DEFAULT_CANVAS_AGENT_PANEL, DEFAULT_CANVAS_SIDE_PANEL, nextCanvasProjectTitle, useCanvasStore, type CanvasProject } from "../stores/use-canvas-store";
import { useFilmViewStore } from "../stores/use-film-view-store";
import { useCanvasUiStore } from "../stores/use-canvas-ui-store";
import { enterCanvasZen, exitCanvasZen } from "../utils/canvas-zen";
import { isCanvasReferenceNode } from "../utils/canvas-resource-references";
import { invalidateComicPageCompositions } from "@/app/(user)/comic/utils/comic-project";
import { applyComicPageReplacement, applyComicProjectUpdate } from "./lib/comic-canvas-projection";
import { CanvasNodeType, type CanvasAgentConfig, type CanvasAssistantImage, type CanvasAssistantReference, type CanvasAssistantSession, type CanvasConnection, type CanvasFilmAssetQueue, type CanvasFilmShotQueue, type FilmAnalysisSession, type FilmAnalysisSessionDraft, type FilmContextEdgeData, type PendingConnectionCreate, type CanvasDirectorCapture, type CanvasDirectorPanorama, type CanvasDirectorVideo, type CanvasNodeData, type CanvasPendingAgentRequest, type ConnectionHandle, type InsertAssetPayload, type Position } from "../types";
import { errorMessage as toErrorMessage } from "@/lib/utils";
import { applyScriptPublicationRefresh, importScriptPublicationForFilm } from "@/services/script-film-publication";
import { isStorageNotConfiguredError } from "@/services/storage-errors";

/** 连线建点时沿用上游宽高比的节点类型：只覆盖有画面比例的媒体节点。 */
const RATIO_INHERIT_TYPES = new Set([CanvasNodeType.Image, CanvasNodeType.Video]);

/** 把 "1280x720" 这类画幅值解析成比例候选（视频画幅列表只有像素值），非像素值跳过。 */
function sizeRatioOption(option: { value: string }) {
    const match = /^(\d+)x(\d+)$/.exec(option.value);
    return match ? [{ value: option.value, width: Number(match[1]), height: Number(match[2]) }] : [];
}

/** 生成画幅候选：与图片设置面板同源（含基础比例与 2k/4k 档），用于把上游比例映射成生成尺寸。 */
const IMAGE_SIZE_CANDIDATES = imageSizeOptions;

const FILM_CONTEXT_CREATE_ACTION = { character: "create-character", location: "create-location", prop: "create-prop" } as const;

function currentFilmAssetLibrary(): FilmAssetLibrary {
    const store = useFilmCastStore.getState();
    return { character: store.characters, location: store.locations, prop: store.props, costume: store.costumes, style: store.styles };
}

function filmProjectAssetKind(node: CanvasNodeData): FilmAssetProjectKind | null {
    if (node.type === CanvasNodeType.FilmCharacter) return "character";
    if (node.type === CanvasNodeType.FilmLocation) return "location";
    if (node.type === CanvasNodeType.FilmProp) return "prop";
    return null;
}

function knownFilmAssets(library: FilmAssetLibrary, nodes: CanvasNodeData[], rules: NonNullable<CanvasProject["film"]>["assetAliases"] = []) {
    const entries: Array<{ kind: FilmAssetSuggestionKind; name: string; aliases: string[] }> = [
        ...library.character.map((asset) => ({ kind: "character" as const, name: asset.name, aliases: asset.aliases })),
        ...library.location.map((asset) => ({ kind: "location" as const, name: asset.name, aliases: asset.aliases })),
        ...library.prop.map((asset) => ({ kind: "prop" as const, name: asset.name, aliases: asset.aliases })),
        ...library.costume.map((asset) => ({ kind: "costume" as const, name: asset.name, aliases: asset.aliases })),
    ];
    const nodeKind: Partial<Record<CanvasNodeType, FilmAssetSuggestionKind>> = {
        [CanvasNodeType.FilmCharacter]: "character",
        [CanvasNodeType.FilmLocation]: "location",
        [CanvasNodeType.FilmProp]: "prop",
    };
    nodes.forEach((node) => {
        const kind = nodeKind[node.type];
        const asset = kind ? filmContextAsset(node) : undefined;
        if (kind && asset) entries.push({ kind, name: asset.name, aliases: asset.aliases });
    });
    rules.forEach((rule) => entries.push({ kind: rule.kind, name: rule.name, aliases: rule.aliases }));
    return entries;
}

export default function CanvasEditor({ studio = false }: { studio?: boolean }) {
    const params = useParams<{ id: string }>();
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
    }, []);

    if (!mounted) return <CanvasRefreshShell />;

    return <InfiniteCanvasPage key={params.id} projectId={params.id} studio={studio} />;
}

function InfiniteCanvasPage({ projectId, studio }: { projectId: string; studio: boolean }) {
    const { message } = App.useApp();
    const confirm = useConfirm();
    const router = useRouter();
    const containerRef = useRef<HTMLDivElement>(null);
    const assetInsertPositionRef = useRef<Position | null>(null);
    const draggedAssetPayloadRef = useRef<InsertAssetPayload | null>(null);
    const viewportSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const sidePanelSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const didInitialCenterRef = useRef(false);
    const uploadingMediaNodeIdsRef = useRef(new Set<string>());
    const uploadingImageNodeIdsRef = useRef(new Set<string>());

    const effectiveConfig = useEffectiveConfig();
    const resolveModelConfig = useModelConfig();
    const isAiConfigReady = useConfigStore((state) => state.isAiConfigReady);
    const openConfigDialog = useConfigStore((state) => state.openConfigDialog);
    const addAsset = useAssetStore((state) => state.addAsset);
    const cleanupAssetImages = useAssetStore((state) => state.cleanupImages);
    const filmCostumes = useFilmCastStore((state) => state.costumes);
    const hydrated = useCanvasStore((state) => state.hydrated);
    const createProject = useCanvasStore((state) => state.createProject);
    const createFilmProject = useCanvasStore((state) => state.createFilmProject);
    const createComicProject = useCanvasStore((state) => state.createComicProject);
    const loadProject = useCanvasStore((state) => state.loadProject);
    const updateProject = useCanvasStore((state) => state.updateProject);
    const renameProject = useCanvasStore((state) => state.renameProject);
    const deleteProjects = useCanvasStore((state) => state.deleteProjects);
    const currentProject = useCanvasStore((state) => state.projects.find((project) => project.id === projectId));
    const filmMode = currentProject?.domain === "film";
    const comicMode = currentProject?.domain === "comic";
    const comic = currentProject?.comic;
    const [comicView, setComicView] = useState<"book" | "workbench">("workbench");
    const colorTheme = useThemeStore((state) => state.theme);
    const theme = canvasThemes[colorTheme];
    const [nodes, setNodes] = useState<CanvasNodeData[]>([]);
    const [connections, setConnections] = useState<CanvasConnection[]>([]);
    const [chatSessions, setChatSessions] = useState<CanvasAssistantSession[]>([]);
    const [activeChatId, setActiveChatId] = useState<string | null>(null);
    const [agentConfig, setAgentConfig] = useState<CanvasAgentConfig | null>(null);
    const [initialAgentRequest, setInitialAgentRequest] = useState<{ prompt: CanvasPendingAgentRequest["prompt"]; references: CanvasAssistantReference[]; skills: CanvasPendingAgentRequest["skills"] } | null>(null);
    const [canvasTool, setCanvasTool] = useState<"select" | "pan">("select");
    const [size, setSize] = useState({ width: 1200, height: 720 });
    const { selectedNodeIds, selectedConnectionId, setSelectedConnectionId, selectedNodeIdsRef, selectOnly, selectMany, clearSelection } = useCanvasSelection();
    const [agentReferenceNodeClick, setAgentReferenceNodeClick] = useState<{ nodeId: string | null; version: number }>({ nodeId: null, version: 0 });
    const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
    const [filmInspectorNodeId, setFilmInspectorNodeId] = useState<string | null>(null);
    const filmInspectorNode = filmInspectorNodeId ? nodes.find((node) => node.id === filmInspectorNodeId) ?? null : null;
    const filmInspectorBoundShots = useMemo(() => {
        if (!filmInspectorNode || !filmContextAsset(filmInspectorNode)) return [];
        return filmAssetBoundShotNumbers(nodes, connections, filmInspectorNode.id);
    }, [connections, filmInspectorNode, nodes]);
    const [studioView, setStudioView] = useState<FilmViewMode>("board");
    const [shotFocusOpen, setShotFocusOpen] = useState(false);
    const [analysisDialog, setAnalysisDialog] = useState<{
        scriptNodeId: string;
        proposal: FilmDirectorAnalysisProposal;
        expired: boolean;
        plans?: Record<"merge" | "append" | "replace", FilmAnalysisLandingPlan>;
    } | null>(null);
    const analysisControllersRef = useRef(new Map<string, AbortController>());
    const analysisDraftRef = useRef<FilmAnalysisSessionDraft | null>(null);
    const analysisDraftPendingRef = useRef<{ scriptNodeId: string; draft: FilmAnalysisSessionDraft } | null>(null);
    const analysisDraftTimerRef = useRef<number | null>(null);
    const transferScriptRef = useRef(false);
    const [librarySaveCandidates, setLibrarySaveCandidates] = useState<FilmLibrarySaveCandidate[] | null>(null);
    const [retryingSceneKey, setRetryingSceneKey] = useState<string | null>(null);
    useEffect(() => () => {
        analysisControllersRef.current.forEach((controller) => controller.abort());
        analysisControllersRef.current.clear();
        if (analysisDraftTimerRef.current) window.clearTimeout(analysisDraftTimerRef.current);
    }, []);
    const [productionOpen, setProductionOpen] = useState(false);
    const [productionAssetIds, setProductionAssetIds] = useState<string[] | undefined>();
    const [productionShotIds, setProductionShotIds] = useState<string[] | undefined>();
    const [productionEntryKind, setProductionEntryKind] = useState<FilmProductionKind | undefined>();
    const [productionShotKind, setProductionShotKind] = useState<FilmShotBatchKind>("image");
    const [previewOpen, setPreviewOpen] = useState(false);
    const [previewShotIds, setPreviewShotIds] = useState<string[] | null>(null);
    const [shotGroupsOpen, setShotGroupsOpen] = useState(false);
    const ownedAssetQueueIdsRef = useRef<Set<string>>(new Set());
    const ownedShotQueueIdsRef = useRef<Set<string>>(new Set());
    const [versionRoom, setVersionRoom] = useState<{
        mode: "compare" | "batch";
        kind: FilmVersionKind;
        activeShotId: string | null;
        picks: Record<string, string>;
    } | null>(null);
    const [filmMediaPreviewId, setFilmMediaPreviewId] = useState<string | null>(null);
    const [consistencyReviewing, setConsistencyReviewing] = useState(false);
    const [activeSceneId, setActiveSceneId] = useState<string | null>(null);
    const [activeShotId, setActiveShotId] = useState<string | null>(null);
    const filmShots = useMemo(
        () => (filmMode ? selectFilmShotEntries(nodes, connections) : []),
        [filmMode, nodes, connections],
    );
    const filmScenes = useMemo(
        () => (filmMode ? selectFilmSceneEntries(nodes, connections, filmShots) : []),
        [filmMode, nodes, connections, filmShots],
    );
    const openFilmShotFocus = useCallback((shotId: string) => {
        setActiveShotId(shotId);
        const entry = filmShots.find((item) => item.shot.id === shotId);
        if (entry) setActiveSceneId(entry.sceneId);
        setStudioView("board");
        setShotFocusOpen(true);
    }, [filmShots]);
    const activeFilm = useMemo(
        () => selectActiveFilmShot(filmScenes, activeSceneId, activeShotId),
        [activeSceneId, activeShotId, filmScenes],
    );
    const activeFilmContexts = useMemo(
        () => (activeFilm.shot ? selectFilmShotContexts(nodes, connections, activeFilm.shot.shot.id) : []),
        [activeFilm.shot, connections, nodes],
    );
    const filmInspectorShotIndex = filmInspectorNode ? filmShots.findIndex((entry) => entry.shot.id === filmInspectorNode.id) : -1;
    const filmInspectorPreviousShot = filmInspectorShotIndex > 0 ? filmShots[filmInspectorShotIndex - 1] : undefined;
    const filmInspectorNextShot = filmInspectorShotIndex >= 0 && filmInspectorShotIndex < filmShots.length - 1 ? filmShots[filmInspectorShotIndex + 1] : undefined;
    const filmContextsByShot = useMemo(
        () => (filmMode ? selectFilmShotContextsByShot(nodes, connections, filmShots.map((entry) => entry.shot.id)) : {}),
        [connections, filmMode, filmShots, nodes],
    );
    const filmContextLenses = useMemo(() => {
        const shotNode = activeFilm.shot?.shot ?? null;
        if (!shotNode) return { image: null, video: null };
        const videoMode = filmVideoMode(shotNode.metadata?.filmShot);
        return {
            image: selectFilmShotContextLens(nodes, connections, shotNode.id, { medium: "image", maxReferences: FILM_IMAGE_REFERENCE_LIMIT, stylePresetId: currentProject?.film?.stylePresetId, directorStyleId: currentProject?.film?.directorStyleId }),
            video: selectFilmShotContextLens(nodes, connections, shotNode.id, { medium: "video", videoMode, maxReferences: filmVideoReferenceLimit(effectiveConfig.videoModel || effectiveConfig.model), stylePresetId: currentProject?.film?.stylePresetId, directorStyleId: currentProject?.film?.directorStyleId }),
        };
    }, [activeFilm.shot, connections, currentProject?.film?.directorStyleId, currentProject?.film?.stylePresetId, effectiveConfig.model, effectiveConfig.videoModel, nodes]);
    const filmStyleName = useMemo(() => (filmMode ? selectFilmStyleName(nodes) : null), [filmMode, nodes]);
    const filmSummaryOptions = useMemo(() => ({
        costumes: filmCostumes,
        videoMaxReferences: filmVideoReferenceLimit(effectiveConfig.videoModel || effectiveConfig.model),
        aspect: currentProject?.film?.aspect,
        stylePresetId: currentProject?.film?.stylePresetId,
        directorStyleId: currentProject?.film?.directorStyleId,
    }), [currentProject?.film?.aspect, currentProject?.film?.directorStyleId, currentProject?.film?.stylePresetId, effectiveConfig.model, effectiveConfig.videoModel, filmCostumes]);
    const filmMediaPreviewNode = filmMediaPreviewId ? nodes.find((node) => node.id === filmMediaPreviewId) ?? null : null;
    const filmMediaPreviewShot = filmMediaPreviewNode?.metadata?.filmShot;
    const filmMediaPreviewIsVideo = Boolean(filmMediaPreviewShot?.videoUrl || filmMediaPreviewShot?.videoStorageKey);
    const filmMediaPreviewSrc = useResolvedMediaSrc(
        filmMediaPreviewIsVideo ? filmMediaPreviewShot?.videoUrl : filmMediaPreviewShot?.imageUrl,
        filmMediaPreviewIsVideo ? filmMediaPreviewShot?.videoStorageKey : filmMediaPreviewShot?.storageKey,
        filmMediaPreviewIsVideo ? "media" : "image",
    );
    const versionRoomShots = useMemo(
        () => versionRoom ? selectFilmVersionShots(nodes, connections, versionRoom.kind, { minVersions: versionRoom.mode === "batch" ? 2 : 1 }) : [],
        [connections, nodes, versionRoom],
    );
    const filmContextCenter = useMemo(
        () => (filmMode ? selectFilmContextCenter(nodes, connections, filmCostumes, filmShots) : EMPTY_FILM_CONTEXT_CENTER),
        [connections, filmCostumes, filmMode, filmShots, nodes],
    );
    const filmAssetView = useMemo(
        () => (filmMode ? selectFilmAssetView(nodes, connections, filmContextCenter) : EMPTY_FILM_ASSET_VIEW),
        [connections, filmContextCenter, filmMode, nodes],
    );
    const filmAssetProductionPlan = useMemo(
        () => (filmMode ? planFilmAssetProduction(nodes, connections, filmAssetView) : EMPTY_FILM_ASSET_PRODUCTION_PLAN),
        [connections, filmAssetView, filmMode, nodes],
    );
    const filmProductionPlan = useMemo(
        () => (filmMode && productionOpen ? selectFilmProductionPlan(nodes, connections, {
            assetIds: productionAssetIds,
            shotIds: productionShotIds,
            entryKind: productionEntryKind,
            shotKind: productionShotKind,
            imageMaxReferences: FILM_IMAGE_REFERENCE_LIMIT,
            videoMaxReferences: filmVideoReferenceLimit(effectiveConfig.videoModel || effectiveConfig.model),
            assetQueue: currentProject?.film?.assetQueue,
            shotQueue: currentProject?.film?.shotQueue,
            assetPlan: filmAssetProductionPlan,
            stylePresetId: currentProject?.film?.stylePresetId,
            directorStyleId: currentProject?.film?.directorStyleId,
        }) : EMPTY_FILM_PRODUCTION_PLAN),
        [connections, currentProject?.film?.assetQueue, currentProject?.film?.directorStyleId, currentProject?.film?.shotQueue, currentProject?.film?.stylePresetId, effectiveConfig.model, effectiveConfig.videoModel, filmAssetProductionPlan, filmMode, nodes, productionAssetIds, productionEntryKind, productionOpen, productionShotIds, productionShotKind],
    );
    const filmShotQueueBusy = useMemo(
        () => filmShots.some((entry) => entry.shot.metadata?.status === "loading" || entry.shot.metadata?.status === "stopping"),
        [filmShots],
    );
    const filmShotGroups = useMemo(
        () => selectFilmShotGroups(currentProject?.film?.shotGroups, filmShots),
        [currentProject?.film?.shotGroups, filmShots],
    );
    const versionRoomCount = useMemo(() => {
        if (!filmMode) return 0;
        const ids = new Set([
            ...selectFilmVersionShots(nodes, connections, "image", { minVersions: 2 }).map((shot) => shot.shotId),
            ...selectFilmVersionShots(nodes, connections, "video", { minVersions: 2 }).map((shot) => shot.shotId),
        ]);
        return ids.size;
    }, [connections, filmMode, nodes]);
    const availableFilmContexts = useMemo(() => (filmMode ? nodes.flatMap((node): FilmContextNodeOption[] => {
        const context = node.metadata?.filmCharacter ? { role: "character" as const, asset: node.metadata.filmCharacter.asset }
            : node.metadata?.filmLocation ? { role: "location" as const, asset: node.metadata.filmLocation.asset }
                : node.metadata?.filmProp ? { role: "prop" as const, asset: node.metadata.filmProp.asset }
                    : node.metadata?.filmStyle ? { role: "style" as const, asset: node.metadata.filmStyle.asset }
                        : node.metadata?.filmBeat ? { role: "beat" as const, asset: null }
                            : null;
        return context ? [{ nodeId: node.id, role: context.role, name: context.asset?.name || node.title }] : [];
    }) : []), [filmMode, nodes]);
    const {
        contextMenu,
        setContextMenu,
        nodeCreatePosition,
        setNodeCreatePosition,
        pendingPanoramaImport,
        setPendingPanoramaImport,
        clearConfirmOpen,
        setClearConfirmOpen,
        deleteProjectConfirmOpen,
        setDeleteProjectConfirmOpen,
        assetPickerOpen,
        setAssetPickerOpen,
        assetPickerTab,
        setAssetPickerTab,
        isMiniMapOpen,
        setIsMiniMapOpen,
    } = useCanvasUiState();
    const closeContextMenu = useCallback(() => setContextMenu(null), [setContextMenu]);
    const { viewport, setViewport, viewportRef, subscribeViewport, focusAnimationRef, screenToCanvas, fitNodesToView, setZoomScale } = useCanvasViewport({ containerRef, size, onBeforeChange: closeContextMenu });
    const setShortcutsOpen = useCanvasUiStore((state) => state.setShortcutsOpen);
    const [backgroundMode, setBackgroundMode] = useState<CanvasBackgroundMode>("lines");
    const [showImageInfo, setShowImageInfo] = useState(false);
    const [showConnections, setShowConnections] = useState(true);
    const [sidePanel, setSidePanel] = useState(() => DEFAULT_CANVAS_SIDE_PANEL);
    const [projectLoaded, setProjectLoaded] = useState(false);
    const returnBaselineRef = useRef<{ projectId: string; updatedAt: string; ownerId: string; token: string } | null>(null);

    useEffect(() => {
        if (!projectLoaded || !currentProject) return;
        if (currentProject.domain === "film" && !studio) {
            router.replace(`/film/studio/${projectId}`);
        } else if (currentProject.domain === "comic" && !studio) {
            router.replace(`/comic/studio/${projectId}`);
        } else if (!currentProject.domain && studio) {
            router.replace(`/canvas/${projectId}`);
        }
    }, [currentProject, projectId, projectLoaded, router, studio]);
    const [toolbarNodeId, setToolbarNodeId] = useState<string | null>(null);
    const [nodeImageSettingsOpen, setNodeImageSettingsOpen] = useState(false);
    const { activeOverlay, setActiveOverlay, openOverlay, closeOverlay, togglePromptOverlay, maskEditModel, setMaskEditModel, maskEditChannelId, setMaskEditChannelId } = useCanvasOverlayState();
    const dialogNodeId = activeOverlay?.kind === "prompt" ? activeOverlay.nodeId : null;
    const referencePickerNodeId = activeOverlay?.kind === "referencePicker" ? activeOverlay.nodeId : null;
    const directorNodeId = activeOverlay?.kind === "director" ? activeOverlay.nodeId : null;
    const [trimmingAudio, setTrimmingAudio] = useState(false);
    const [agentPanel, setAgentPanel] = useState(DEFAULT_CANVAS_AGENT_PANEL);
    const [assistantLayout, setAssistantLayout] = useState(DEFAULT_CANVAS_ASSISTANT_LAYOUT);
    const [assistantMounted, setAssistantMounted] = useState(false);
    const [titleEditing, setTitleEditing] = useState(false);
    const [titleDraft, setTitleDraft] = useState("");
    const [collapsingBatchIds, setCollapsingBatchIds] = useState<Set<string>>(new Set());
    const [openingBatchIds, setOpeningBatchIds] = useState<Set<string>>(new Set());
    const [canvasNow, setCanvasNow] = useState(() => Date.now());
    const resolvedAgentConfig = useMemo<CanvasAgentConfig>(
        () => {
            const defaults = { textApiMode: "chat" as const, autoGenerateMedia: false, confirmMediaGeneration: true };
            return agentConfig ? { ...defaults, ...agentConfig } : {
                textApiMode: "chat",
                autoGenerateMedia: false,
                confirmMediaGeneration: true,
                imageQuality: effectiveConfig.quality,
                imageSize: effectiveConfig.size,
                videoQuality: effectiveConfig.vquality,
                videoSize: effectiveConfig.videoSize,
            };
        },
        [agentConfig, effectiveConfig.quality, effectiveConfig.size, effectiveConfig.videoSize, effectiveConfig.vquality],
    );
    const agentEffectiveConfig = useMemo(
        () => ({ ...effectiveConfig, quality: resolvedAgentConfig.imageQuality, size: resolvedAgentConfig.imageSize, vquality: resolvedAgentConfig.videoQuality, videoSize: resolvedAgentConfig.videoSize, count: "1", canvasImageCount: "1" }),
        [effectiveConfig, resolvedAgentConfig],
    );

    const nodesRef = useRef(nodes);
    const previewSourcesRef = useRef(new Map<string, string>());
    const consumedAgentRequestProjectRef = useRef<string | null>(null);
    const connectionsRef = useRef(connections);
    const hasLoadingTimedNodes = nodes.some((node) => node.metadata?.status === NODE_STATUS_LOADING && !node.metadata.content && (node.type === CanvasNodeType.Video || isCanvasImageNodeType(node.type) || node.type === CanvasNodeType.Audio));
    const nodeTaskRunsRef = useRef(new Map<string, CanvasNodeTaskRun>());

    const handleHistoryApplied = useCallback(() => {
        clearSelection();
        setSelectedConnectionId(null);
        setContextMenu(null);
        setActiveOverlay((current) => (current?.kind === "referencePicker" ? null : current));
    }, [clearSelection, setSelectedConnectionId, setContextMenu, setActiveOverlay]);

    const { historyRef, lastHistoryRef, historyPausedRef, historyState, cleanupCanvasFiles, cancelPendingHistoryCommit, resetHistory, undoCanvas, redoCanvas } = useCanvasHistory({
        projectLoaded,
        nodes,
        connections,
        nodesRef,
        connectionsRef,
        nodeTaskRunsRef,
        backgroundMode,
        showImageInfo,
        setBackgroundMode,
        setShowImageInfo,
        setNodes,
        setConnections,
        onHistoryApplied: handleHistoryApplied,
    });

    const { runningNodeId, setRunningNodeId, runningRequestRef, submitNodeTask, isNodeTaskActive, handleStopNode, abortNodePolling } = useCanvasTaskSystem({
        projectId,
        projectLoaded,
        nodesRef,
        nodeTaskRunsRef,
        historyRef,
        lastHistoryRef,
        setNodes,
        setConnections,
        effectiveConfig,
        isAiConfigReady,
        onError: message.error,
    });

    const getBatchGroupNodes = useCallback((activeNode: CanvasNodeData | null) => {
        if (!activeNode) return [];
        const rootId = activeNode.metadata?.batchRootId || (activeNode.metadata?.isBatchRoot ? activeNode.id : null);
        if (!rootId) return [activeNode];
        return nodes.filter(
            (n) =>
                n.metadata?.batchRootId === rootId &&
                isCanvasImageNodeType(n.type) &&
                n.metadata?.content
        );
    }, [nodes]);

    useEffect(() => {
        if (!hydrated) return;
        setProjectLoaded(false);
        setInitialAgentRequest(null);
        setActiveOverlay(null);
        consumedAgentRequestProjectRef.current = null;
        let canceled = false;

        const restore = async () => {
            const ownerId = currentAccountId();
            const token = useUserStore.getState().token;
            const deferLocalSave = Boolean(new URLSearchParams(window.location.search).get("imageReturn"));
            const project = await loadProject(projectId, { deferLocalSave });
            if (canceled || currentAccountId() !== ownerId || useUserStore.getState().token !== token) return;
            // 只有摘要（离线或读取失败）时不能进编辑器，否则会用空节点覆盖云端数据。
            if (!project || project.loaded === false) {
                router.replace(studio ? "/film" : "/canvas");
                return;
            }
            const sameSession = () => !canceled && currentAccountId() === ownerId && useUserStore.getState().token === token;
            returnBaselineRef.current = { projectId, updatedAt: project.updatedAt, ownerId, token };
            const resetNodes = resetInterruptedGeneration(project.nodes);
            try {
                const previewKeys = new Set(
                    resetNodes
                        .filter((node) => isCanvasImageNodeType(node.type))
                        .map((node) => `canvas-node:${projectId}:${node.id}`),
                );
                void deleteUnusedImagePreviews(`canvas-node:${projectId}:`, previewKeys);
                await Promise.all(
                    resetNodes.map((node) => {
                        if (!isCanvasImageNodeType(node.type)) return undefined;
                        const content = node.metadata?.content || "";
                        const storageKey = node.metadata?.storageKey;
                        const source = `${node.metadata?.primaryImageId || ""}:${node.metadata?.imageTaskResultId || ""}:${storageKey || content}`;
                        return ensureImagePreview(`canvas-node:${projectId}:${node.id}`, content, storageKey, source, true);
                    }),
                );
                // 媒体恢复失败时保留原节点，不能让单个坏节点把整页卡在加载态。
                const restoredNodes = recoverFilmAnalysisNodes(await hydrateCanvasImages(resetNodes).catch(() => resetNodes));
                if (!sameSession()) return;
                const restoredConnections = project.connections;
                for (const node of restoredNodes) {
                    const id = node.metadata?.clientTaskId;
                    if (!id) continue;
                    const run: CanvasNodeTaskRun = { id, controller: new AbortController(), backend: node.metadata?.taskBackend };
                    nodeTaskRunsRef.current.set(node.id, run);
                    nodeTaskRunsRef.current.set(`${node.id}:${id}`, run);
                }
                const restoredSessions = syncAssistantReferences(project.chatSessions || [], restoredNodes, true);
                setNodes(restoredNodes);
                setConnections(restoredConnections);
                setChatSessions(restoredSessions);
                setActiveChatId(project.activeChatId || null);
                setAgentConfig(project.agentConfig || null);
                setBackgroundMode(project.backgroundMode);
                setShowImageInfo(project.showImageInfo || false);
                setShowConnections(project.showConnections !== false);
                // 视口和面板只存在本机，避免平移/缩放触发整份画布保存。
                const prefs = await loadCanvasPrefs(projectId);
                if (!sameSession()) return;
                const restoredViewport = prefs?.viewport || project.viewport;
                didInitialCenterRef.current = restoredNodes.length > 0 || restoredViewport.x !== 0 || restoredViewport.y !== 0 || restoredViewport.k !== 1;
                setViewport(restoredViewport);
                setSidePanel(prefs?.sidePanel || project.sidePanel || DEFAULT_CANVAS_SIDE_PANEL);
                const restoredAgentPanel = prefs?.agentPanel || project.agentPanel || DEFAULT_CANVAS_AGENT_PANEL;
                setAgentPanel(restoredAgentPanel);
                setAssistantLayout({ ...DEFAULT_CANVAS_ASSISTANT_LAYOUT, ...(prefs?.assistantFrame || {}) });
                setAssistantMounted(restoredAgentPanel.open);
                resetHistory(restoredNodes, restoredConnections, project.backgroundMode, project.showImageInfo || false);
                setProjectLoaded(true);
            } catch (error) {
                if (canceled) return;
                if (!sameSession()) return;
                // 兜底：恢复异常时按原始项目数据进入，避免永远停在加载页。
                console.error("恢复画布失败，按原始项目数据进入", error);
                setNodes(resetNodes);
                setConnections(project.connections);
                setChatSessions(project.chatSessions || []);
                setActiveChatId(project.activeChatId || null);
                setAgentConfig(project.agentConfig || null);
                setBackgroundMode(project.backgroundMode);
                setShowImageInfo(project.showImageInfo || false);
                setShowConnections(project.showConnections !== false);
                setViewport(project.viewport);
                setProjectLoaded(true);
            }
        };
        void restore();
        return () => {
            canceled = true;
        };
    }, [hydrated, loadProject, projectId, resetHistory, nodeTaskRunsRef, router, setViewport, setActiveOverlay, studio]);

    useEffect(() => {
        if (!projectLoaded) return;
        if (window.matchMedia("(max-width: 767px)").matches) {
            setSidePanel((current) => current.open ? { ...current, open: false } : current);
        }
    }, [projectLoaded, projectId]);

    useEffect(() => {
        if (!projectLoaded) return;
        const openFromLink = () => {
            const params = new URLSearchParams(window.location.hash.slice(1));
            if (!params.has("agentUrl") && !params.has("agentToken")) return;
            setAssistantMounted(true);
            setAgentPanel((current) => ({ ...current, open: true }));
        };
        openFromLink();
        window.addEventListener("hashchange", openFromLink);
        return () => window.removeEventListener("hashchange", openFromLink);
    }, [projectLoaded, projectId]);

    useEffect(() => {
        if (!projectLoaded || historyPausedRef.current) return;
        if (new URLSearchParams(window.location.search).get("imageReturn")) return;
        const baseline = returnBaselineRef.current;
        if (baseline?.projectId !== projectId || baseline.ownerId !== currentAccountId()) return;
        updateProject(projectId, { nodes, connections, chatSessions, activeChatId, agentConfig, backgroundMode, showImageInfo, showConnections });
    }, [activeChatId, agentConfig, backgroundMode, chatSessions, connections, historyPausedRef, nodes, projectId, projectLoaded, showImageInfo, showConnections, updateProject]);

    useEffect(() => {
        if (!hasLoadingTimedNodes) return;
        setCanvasNow(Date.now());
        const timer = window.setInterval(() => setCanvasNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [hasLoadingTimedNodes]);

    useEffect(() => {
        if (!dialogNodeId) setNodeImageSettingsOpen(false);
    }, [dialogNodeId]);

    useEffect(() => {
        if (!projectLoaded) return;
        if (viewportSaveTimerRef.current) clearTimeout(viewportSaveTimerRef.current);
        viewportSaveTimerRef.current = setTimeout(() => {
            void saveCanvasPrefs(projectId, { viewport: viewportRef.current });
            viewportSaveTimerRef.current = null;
        }, 500);
        return () => {
            if (viewportSaveTimerRef.current) clearTimeout(viewportSaveTimerRef.current);
        };
    }, [projectId, projectLoaded, viewport, viewportRef]);

    useEffect(() => {
        if (!projectLoaded) return;
        if (sidePanelSaveTimerRef.current) clearTimeout(sidePanelSaveTimerRef.current);
        sidePanelSaveTimerRef.current = setTimeout(() => {
            void saveCanvasPrefs(projectId, { sidePanel, agentPanel, assistantFrame: assistantLayout });
            sidePanelSaveTimerRef.current = null;
        }, 500);
        return () => {
            if (sidePanelSaveTimerRef.current) clearTimeout(sidePanelSaveTimerRef.current);
        };
    }, [projectId, projectLoaded, sidePanel, agentPanel, assistantLayout]);

    useLayoutEffect(() => {
        nodesRef.current = nodes;
        connectionsRef.current = connections;
    }, [nodes, connections]);

    useEffect(() => {
        const previous = previewSourcesRef.current;
        const next = new Map<string, string>();

        nodes.forEach((node) => {
            if (!isCanvasImageNodeType(node.type)) return;
            const content = node.metadata?.content || "";
            const storageKey = node.metadata?.storageKey;
            if (!content && !storageKey) return;
            const source = `${node.metadata?.primaryImageId || ""}:${node.metadata?.imageTaskResultId || ""}:${storageKey || content}`;
            next.set(node.id, source);
            if (previous.get(node.id) !== source) void ensureImagePreview(`canvas-node:${projectId}:${node.id}`, content, storageKey, source);
        });

        const removed = [...previous.keys()].filter((id) => !next.has(id));
        previewSourcesRef.current = next;
        if (removed.length) void deleteImagePreviews(removed.map((id) => `canvas-node:${projectId}:${id}`));
    }, [nodes, projectId]);

    useEffect(() => {
        const el = containerRef.current;
        if (!el) return;

        const updateSize = () => {
            const rect = el.getBoundingClientRect();
            setSize({ width: rect.width, height: rect.height });
            if (!didInitialCenterRef.current) {
                didInitialCenterRef.current = true;
                setViewport({ x: rect.width / 2, y: rect.height / 2, k: 1 });
            }
        };

        updateSize();
        const resizeObserver = new ResizeObserver(updateSize);
        resizeObserver.observe(el);
        return () => resizeObserver.disconnect();
    }, [projectLoaded, setViewport, studioView]);

    const getCanvasCenter = useCallback(() => {
        const rect = containerRef.current?.getBoundingClientRect();
        return screenToCanvas((rect?.left || 0) + (rect?.width || size.width) / 2 + Math.random() * 360 - 180, (rect?.top || 0) + (rect?.height || size.height) / 2 + Math.random() * 240 - 120);
    }, [screenToCanvas, size.height, size.width]);

    const connectNodes = useCallback(
        (current: ConnectionHandle, targetNodeId: string) => {
            if (current.nodeId === targetNodeId) return;

            const connection = normalizeConnection(current.nodeId, targetNodeId, nodesRef.current, current.handleType);
            if (!connection) {
                message.warning("这两个节点不能这样连接");
                return;
            }
            if (connection.kind) {
                const check = canAddFilmConnection(connection, nodesRef.current, connectionsRef.current);
                if (!check.ok) {
                    message.warning(check.reason);
                    return;
                }
            }
            const exists = connectionsRef.current.some((conn) => conn.fromNodeId === connection.fromNodeId && conn.toNodeId === connection.toNodeId);
            if (!exists) {
                setConnections((prev) => [...prev, { id: nanoid(), ...connection }]);
            }
            setContextMenu(null);
        },
        [message, setContextMenu],
    );

    const handleNodeClicked = useCallback((nodeId: string) => {
        const clickedNode = nodesRef.current.find((node) => node.id === nodeId);
        if (!clickedNode) return;
        if (isLegacyFilmNodeType(clickedNode.type)) {
            message.warning("旧版影视节点已不再支持，请新建导演板项目或删除此节点");
            return;
        }
        if (clickedNode.type === CanvasNodeType.FilmShot) {
            openFilmShotFocus(clickedNode.id);
            return;
        }
        if (isFilmCanvasNodeType(clickedNode.type)) {
            setFilmInspectorNodeId(clickedNode.id);
            return;
        }
        if (comicMode && clickedNode.type === CanvasNodeType.Comic) {
            closeOverlay();
            openOverlay({ kind: "comic", nodeId: clickedNode.id, mode: "lettering" });
            return;
        }
        if (comicMode && clickedNode.type === CanvasNodeType.ComicPage) {
            closeOverlay();
            setComicView("workbench");
            const latest = useCanvasStore.getState().projects.find((project) => project.id === projectId);
            if (latest?.comic && latest.comic.stage !== "layout") updateProject(projectId, { comic: { ...latest.comic, stage: "layout" } });
            return;
        }
        if (clickedNode.type === CanvasNodeType.Group) {
            closeOverlay();
        } else if (clickedNode.type === CanvasNodeType.Text) {
            setActiveOverlay((current) => (current?.kind === "prompt" && current.nodeId === nodeId ? current : null));
        } else {
            openOverlay({ kind: "prompt", nodeId });
        }
    }, [closeOverlay, comicMode, message, openFilmShotFocus, openOverlay, projectId, setActiveOverlay, setFilmInspectorNodeId, updateProject]);

    const closeNodeCreateMenu = useCallback(() => setNodeCreatePosition(null), [setNodeCreatePosition]);

    const {
        connectingParams,
        connectionTargetNodeId,
        pendingConnectionCreate,
        mouseWorld,
        selectionBox,
        isNodeDragging,
        dropTargetGroupId,
        alignmentGuides,
        nodeDraggingRef,
        cancelPendingConnectionCreate,
        cancelPointerInteraction,
        cancelSelectionBox,
        handleCanvasPointerDown,
        handleNodePointerDown,
        handleConnectStart,
        handleKeyboardConnect,
    } = useCanvasPointer({
        nodesRef,
        connectionsRef,
        selectedNodeIdsRef,
        setNodes,
        viewportRef,
        screenToCanvas,
        selectMany,
        clearSelection,
        setSelectedConnectionId,
        setContextMenu,
        setHoveredNodeId,
        setToolbarNodeId,
        setAgentReferenceNodeClick,
        historyPausedRef,
        connectNodes,
        onNodeClicked: handleNodeClicked,
        notifyInfo: (text: string) => message.info(text),
        closeOverlay,
        closeNodeCreateMenu,
    });

    const keepNodeToolbar = useCallback(
        (nodeId: string) => {
            if (nodeDraggingRef.current || nodeImageSettingsOpen || !selectedNodeIdsRef.current.has(nodeId)) return;
            setToolbarNodeId(nodeId);
        },
        [nodeDraggingRef, nodeImageSettingsOpen, selectedNodeIdsRef, setToolbarNodeId],
    );

    const hideNodeToolbar = useCallback(() => {
        if (nodeDraggingRef.current || nodeImageSettingsOpen) return;
        setToolbarNodeId(null);
    }, [nodeDraggingRef, nodeImageSettingsOpen, setToolbarNodeId]);

    const createConnectedNode = useCallback(
        (type: CanvasNodeType, pending: PendingConnectionCreate) => {
            const workflowRef = isCanvasImageNodeType(type) ? effectiveConfig.imageWorkflowRef : type === CanvasNodeType.Video ? effectiveConfig.videoWorkflowRef : type === CanvasNodeType.Audio ? effectiveConfig.audioWorkflowRef : undefined;
            const metadata = type === CanvasNodeType.Config
                ? { model: effectiveConfig.imageModel || effectiveConfig.model, size: effectiveConfig.size, count: getGenerationCount(effectiveConfig.canvasImageCount || effectiveConfig.count), workflowRef: effectiveConfig.imageWorkflowRef }
                : workflowRef ? { workflowRef } : undefined;
            // 从媒体节点拉出新的图片/视频时沿用上游尺寸与比例：能对上画幅档位就一并切生成尺寸，否则生成参数不动。
            const sourceNode = nodesRef.current.find((node) => node.id === pending.connection.nodeId);
            const inheritsRatio = Boolean(sourceNode && RATIO_INHERIT_TYPES.has(type) && RATIO_INHERIT_TYPES.has(sourceNode.type));
            const sizeCandidates = type === CanvasNodeType.Video ? videoSizeOptions(effectiveConfig.vquality || "").flatMap(sizeRatioOption) : IMAGE_SIZE_CANDIDATES;
            const matchedSize = inheritsRatio && sourceNode
                ? matchSizeOption(sourceNode.width / Math.max(1, sourceNode.height), sizeCandidates)
                : null;
            const newNode = createCanvasNode(type, pending.position, matchedSize ? { ...metadata, size: matchedSize } : metadata);
            const inherited = inheritsRatio && sourceNode ? inheritNodeSize(sourceNode, matchedSize) : null;
            const placedNode = inherited
                ? { ...newNode, ...inherited, position: { x: newNode.position.x + newNode.width / 2 - inherited.width / 2, y: newNode.position.y + newNode.height / 2 - inherited.height / 2 } }
                : newNode;
            const connection = normalizeConnection(pending.connection.nodeId, newNode.id, [...nodesRef.current, placedNode], pending.connection.handleType);
            if (!connection) {
                message.warning("这两个节点不能这样连接");
                return;
            }
            if (connection.kind) {
                const check = canAddFilmConnection(connection, [...nodesRef.current, placedNode], connectionsRef.current);
                if (!check.ok) {
                    message.warning(check.reason);
                    return;
                }
            }
            setNodes((prev) => [...prev, placedNode]);
            setConnections((prev) => [...prev, { id: nanoid(), ...connection }]);
            selectOnly(placedNode.id);
            setSelectedConnectionId(null);
            if (type !== CanvasNodeType.Text && type !== CanvasNodeType.Audio && type !== CanvasNodeType.Director) openOverlay({ kind: "prompt", nodeId: placedNode.id });
            cancelPendingConnectionCreate();
        },
        [cancelPendingConnectionCreate, effectiveConfig.audioWorkflowRef, effectiveConfig.canvasImageCount, effectiveConfig.count, effectiveConfig.imageModel, effectiveConfig.imageWorkflowRef, effectiveConfig.model, effectiveConfig.size, effectiveConfig.videoWorkflowRef, effectiveConfig.vquality, message, openOverlay, selectOnly, setConnections, setNodes, setSelectedConnectionId],
    );

    const {
        visibleNodes, visibleConnections, nodeById, toolbarNode, infoNode, cropNode, audioTrimNode,
        maskEditNode, splitNode, upscaleNode, denoiseNode, angleNode, contextMenuNode, previewNode,
        comicNode, openDirectorNode, selectedImageNodes, selectedImageCount, canCreateComic,
        activeNodeId, canGenerateFromContextMenu,
        canEditFromContextMenu, contextMenuGenerateLabel, batchChildCountById, groupChildCountById,
        batchMotionById, relatedHighlight, selectionFocus, configInputsById, publishInputsById,
        directorPanoramasByNodeId, mentionReferencesByNodeId, connectedNodesByNodeId,
        referenceConnectedNodeIds, videoFrameOptionsByNodeId, videoResourceOptionsByNodeId,
    } = useCanvasDerived({
        nodes, connections, selectedNodeIds, collapsingBatchIds,
        viewport, size, hoveredNodeId, toolbarNodeId,
        referencePickerNodeId, activeOverlay, contextMenu,
    });

    const { audioTrimStart, setAudioTrimStart, audioTrimEnd, setAudioTrimEnd, audioTrimDuration, audioTrimPlaying, audioTrimTooShort, audioTrimRef } = useCanvasAudioTrim(audioTrimNode, message);

    const maskEditConfig = maskEditNode ? buildGenerationConfig(effectiveConfig, maskEditNode, "image") : null;
    const currentMaskEditModel = maskEditModel || maskEditConfig?.model || "";
    const currentMaskEditChannelId = maskEditChannelId || maskEditConfig?.imageChannelId || "";
    const createNode = useCallback(
        (type: CanvasNodeType, position?: Position, textContent?: string, nodeId?: string) => {
            const targetPosition = position || getCanvasCenter();
            const workflowRef = isCanvasImageNodeType(type) ? effectiveConfig.imageWorkflowRef : type === CanvasNodeType.Video ? effectiveConfig.videoWorkflowRef : type === CanvasNodeType.Audio ? effectiveConfig.audioWorkflowRef : undefined;
            const configMetadata =
                type === CanvasNodeType.Config
                    ? {
                        model: effectiveConfig.imageModel || effectiveConfig.model,
                        size: effectiveConfig.size,
                        count: getGenerationCount(effectiveConfig.canvasImageCount || effectiveConfig.count),
                        workflowRef: effectiveConfig.imageWorkflowRef,
                    }
                    : workflowRef ? { workflowRef } : undefined;
            const newNode = createCanvasNode(
                type,
                targetPosition,
                type === CanvasNodeType.Text && textContent !== undefined
                    ? { content: textContent, status: NODE_STATUS_SUCCESS }
                    : configMetadata,
                nodeId,
            );
            if (type === CanvasNodeType.Text && textContent !== undefined) newNode.title = textContent.slice(0, 32) || "Assistant Text";
            setNodes((prev) => [...prev, newNode]);
            selectOnly(newNode.id);
            setSelectedConnectionId(null);
            if (type === CanvasNodeType.Comic) openOverlay({ kind: "comic", nodeId: newNode.id });
            else if (isFilmCanvasNodeType(type)) setFilmInspectorNodeId(newNode.id);
            else if (type !== CanvasNodeType.Text && type !== CanvasNodeType.Audio && type !== CanvasNodeType.Director) openOverlay({ kind: "prompt", nodeId: newNode.id });
        },
        [effectiveConfig.audioWorkflowRef, effectiveConfig.canvasImageCount, effectiveConfig.count, effectiveConfig.imageModel, effectiveConfig.imageWorkflowRef, effectiveConfig.model, effectiveConfig.size, effectiveConfig.videoWorkflowRef, getCanvasCenter, openOverlay, selectOnly, setFilmInspectorNodeId, setSelectedConnectionId],
    );

    const createFilmAssetNode = useCallback((kind: FilmAssetKind) => {
        if (kind === "costume") {
            message.warning("服装只保留在母版库，不创建项目上下文节点");
            return;
        }
        if (kind === "style") {
            const existing = nodesRef.current.find((node) => node.metadata?.filmStyle);
            if (existing) {
                message.warning("项目已有唯一的风格圣经");
                selectOnly(existing.id);
                return;
            }
            const node = placeFilmNodes(nodesRef.current, connectionsRef.current, [createCanvasNode(CanvasNodeType.FilmStyle, getCanvasCenter())])[0];
            setNodes((prev) => [...prev, node]);
            selectOnly(node.id);
            setSelectedConnectionId(null);
            setFilmInspectorNodeId(node.id);
            return;
        }
        const action = getFilmQuickConnectActions(null, nodesRef.current, connectionsRef.current)
            .find((item) => item.id === FILM_CONTEXT_CREATE_ACTION[kind]);
        const result = action?.create(nodesRef.current, connectionsRef.current);
        if (!result) {
            message.warning("当前项目暂不支持新建该上下文");
            return;
        }
        if ("error" in result) {
            message.warning(result.error);
            return;
        }
        const createdNode = result.nodes.find((node) => node.id === result.nodeId);
        const placedNode = createdNode ? placeFilmNodes(nodesRef.current, connectionsRef.current, [createdNode])[0] : null;
        setNodes(placedNode ? result.nodes.map((node) => node.id === placedNode.id ? placedNode : node) : result.nodes);
        setConnections(result.connections);
        selectOnly(result.nodeId);
        setSelectedConnectionId(null);
        setFilmInspectorNodeId(result.nodeId);
    }, [connectionsRef, getCanvasCenter, message, nodesRef, selectOnly, setConnections, setFilmInspectorNodeId, setSelectedConnectionId, setNodes]);

    const importFilmLibraryAsset = useCallback((kind: FilmAssetKind, entry: FilmAsset) => {
        if (kind === "costume") {
            message.warning("服装只保留在母版库，不创建项目上下文节点");
            return;
        }
        if (kind === "style" && nodesRef.current.some((node) => node.metadata?.filmStyle)) {
            message.warning("项目已有唯一的风格圣经，先删除旧节点再导入");
            return;
        }
        const imported = importFilmAsset([], entry)[0];
        if (!imported) return;
        const nodeType = kind === "character" ? CanvasNodeType.FilmCharacter
            : kind === "location" ? CanvasNodeType.FilmLocation
                : kind === "prop" ? CanvasNodeType.FilmProp
                    : CanvasNodeType.FilmStyle;
        const metadata = kind === "character" ? { filmCharacter: { asset: imported } }
            : kind === "location" ? { filmLocation: { asset: imported } }
                : kind === "prop" ? { filmProp: { asset: imported } }
                    : { filmStyle: { asset: imported } };
        const node = placeFilmNodes(nodesRef.current, connectionsRef.current, [createCanvasNode(nodeType, getCanvasCenter(), metadata)])[0];
        setNodes((prev) => [...prev, node]);
        selectOnly(node.id);
        setSelectedConnectionId(null);
        setFilmInspectorNodeId(node.id);
    }, [getCanvasCenter, message, nodesRef, connectionsRef, selectOnly, setFilmInspectorNodeId, setSelectedConnectionId, setNodes]);

    const updateFilmAsset = useCallback((nodeId: string, updater: (asset: FilmAsset) => FilmAsset) => {
        setNodes((prev) => prev.map((node) => node.id === nodeId ? updateFilmContextAssetNode(node, updater) : node));
    }, [setNodes]);

    const replaceFilmLibraryAsset = useCallback((nodeId: string, entry: FilmAsset) => {
        updateFilmAsset(nodeId, (current) => applyFilmLibraryEntry(current, entry));
        message.success("已从母版库更新上下文资产");
    }, [message, updateFilmAsset]);

    const updateFilmAssetQueue = useCallback((queue: CanvasFilmAssetQueue | null) => {
        const film = useCanvasStore.getState().projects.find((project) => project.id === projectId)?.film;
        if (!film) return;
        if (queue) ownedAssetQueueIdsRef.current.add(queue.id);
        updateProject(projectId, { film: { ...film, assetQueue: queue ?? undefined } });
    }, [projectId, updateProject]);

    const updateFilmShotQueue = useCallback((queue: CanvasFilmShotQueue | null) => {
        const film = useCanvasStore.getState().projects.find((project) => project.id === projectId)?.film;
        if (!film) return;
        if (queue) ownedShotQueueIdsRef.current.add(queue.id);
        updateProject(projectId, { film: { ...film, shotQueue: queue ?? undefined } });
    }, [projectId, updateProject]);

    const stopFilmAssetTask = useCallback(async (nodeId: string) => {
        const node = nodesRef.current.find((candidate) => candidate.id === nodeId);
        const pending = node ? filmContextAsset(node)?.pendingTask : undefined;
        if (!pending || pending.kind !== "image") return;
        try {
            await stopCanvasTask("image", pending.id, false);
        } catch (error) {
            message.warning(toErrorMessage(error, "云端停止失败，已停止本地恢复"));
        }
        updateFilmAsset(nodeId, (current) => ({ ...current, pendingTask: undefined, status: "idle", errorMessage: undefined }));
        const queue = useCanvasStore.getState().projects.find((project) => project.id === projectId)?.film?.assetQueue;
        if (queue?.remainingNodeIds.includes(nodeId)) updateFilmAssetQueue(null);
        message.success("已停止资产生成");
    }, [message, nodesRef, projectId, updateFilmAsset, updateFilmAssetQueue]);

    const updateFilmShotGroups = useCallback((groups: FilmShotGroup[]) => {
        const film = useCanvasStore.getState().projects.find((project) => project.id === projectId)?.film;
        if (!film) return;
        updateProject(projectId, { film: { ...film, shotGroups: groups.length ? groups : undefined } });
    }, [projectId, updateProject]);

    const openShotGroups = useCallback(() => setShotGroupsOpen(true), []);

    const createShotGroup = useCallback((title: string, shotIds: string[]) => {
        const current = useCanvasStore.getState().projects.find((project) => project.id === projectId)?.film?.shotGroups || [];
        const valid = shotIds.filter((shotId) => nodesRef.current.some((node) => node.id === shotId && node.type === CanvasNodeType.FilmShot));
        if (!valid.length) {
            message.warning("所选镜头已不存在");
            return;
        }
        updateFilmShotGroups(createFilmShotGroup(current, title, valid));
        message.success("已创建镜头组");
    }, [message, nodesRef, projectId, updateFilmShotGroups]);

    const renameShotGroup = useCallback((id: string, title: string) => {
        const current = useCanvasStore.getState().projects.find((project) => project.id === projectId)?.film?.shotGroups || [];
        updateFilmShotGroups(renameFilmShotGroup(current, id, title));
    }, [projectId, updateFilmShotGroups]);

    const deleteShotGroup = useCallback((id: string) => {
        const current = useCanvasStore.getState().projects.find((project) => project.id === projectId)?.film?.shotGroups || [];
        updateFilmShotGroups(removeFilmShotGroup(current, id));
        message.success("已删除镜头组");
    }, [message, projectId, updateFilmShotGroups]);

    const selectShotGroup = useCallback((shotIds: string[]) => {
        useFilmViewStore.getState().update(projectId, (current) => ({ ...current, selectedShotIds: new Set(shotIds), tableSceneId: "all", tableStatus: "all", tableQuery: "" }));
        setStudioView("table");
        setShotGroupsOpen(false);
    }, [projectId]);

    const previewShotGroup = useCallback((shotIds: string[]) => {
        const valid = shotIds.filter((shotId) => filmShots.some((entry) => entry.shot.id === shotId));
        if (!valid.length) {
            message.warning("组内镜头已不存在");
            return;
        }
        setPreviewShotIds(valid);
        setPreviewOpen(true);
        setShotGroupsOpen(false);
    }, [filmShots, message]);

    const produceShotGroup = useCallback((shotIds: string[]) => {
        const valid = shotIds.filter((shotId) => filmShots.some((entry) => entry.shot.id === shotId));
        if (!valid.length) {
            message.warning("组内镜头已不存在");
            return;
        }
        setProductionAssetIds(undefined);
        setProductionShotIds(valid);
        setProductionEntryKind(undefined);
        setProductionOpen(true);
        setShotGroupsOpen(false);
    }, [filmShots, message]);

    const commitComicProject = useCallback((next: CanvasProject) => {
        if (next.title !== currentProject?.title) renameProject(projectId, next.title);
        nodesRef.current = next.nodes;
        connectionsRef.current = next.connections;
        setNodes(next.nodes);
        setConnections(next.connections);
        updateProject(projectId, { nodes: next.nodes, connections: next.connections, comic: next.comic });
    }, [currentProject?.title, projectId, renameProject, setConnections, setNodes, updateProject]);

    const replaceComicPage = useCallback((missingPageNodeId: string, imageNodeId: string) => {
        if (!currentProject) return;
        const next = applyComicPageReplacement({
            ...currentProject,
            nodes: nodesRef.current,
            connections: connectionsRef.current,
        }, missingPageNodeId, imageNodeId);
        nodesRef.current = next.nodes;
        connectionsRef.current = next.connections;
        setNodes(next.nodes);
        setConnections(next.connections);
        updateProject(projectId, { nodes: next.nodes, connections: next.connections });
        selectOnly(missingPageNodeId);
        setSelectedConnectionId(null);
    }, [currentProject, projectId, selectOnly, setConnections, setNodes, setSelectedConnectionId, updateProject]);

    const patchComicSettings = useCallback((patch: Partial<NonNullable<CanvasProject["comic"]>>) => {
        const latest = useCanvasStore.getState().projects.find((project) => project.id === projectId);
        if (!latest?.comic) return;
        const next = applyComicProjectUpdate(latest, (current) => {
            const updated = { ...current, ...patch };
            return patch.format && patch.format !== current.format ? invalidateComicPageCompositions(updated) : updated;
        });
        nodesRef.current = next.nodes;
        setNodes(next.nodes);
        updateProject(projectId, { nodes: next.nodes, comic: next.comic });
    }, [projectId, setNodes, updateProject]);

    const createComicFromSelection = useCallback(() => {
        const selected = nodesRef.current.filter((node) => selectedNodeIdsRef.current.has(node.id) && isCanvasImageNodeType(node.type) && node.metadata?.content);
        if (selected.length < 2) return;
        const ordered = [...selected].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
        const maxX = Math.max(...ordered.map((node) => node.position.x + node.width));
        const minY = Math.min(...ordered.map((node) => node.position.y));
        const maxY = Math.max(...ordered.map((node) => node.position.y + node.height));
        const comic = createCanvasNode(CanvasNodeType.Comic, { x: maxX + 260, y: (minY + maxY) / 2 }, { comicBook: { pageNodeIds: ordered.map((node) => node.id), format: "page", direction: "rtl" } });
        setNodes((prev) => [...prev, comic]);
        selectOnly(comic.id);
        setSelectedConnectionId(null);
        openOverlay({ kind: "comic", nodeId: comic.id, mode: "preview" });
    }, [nodesRef, openOverlay, selectOnly, selectedNodeIdsRef, setNodes, setSelectedConnectionId]);

    const addSelectedComicPages = useCallback((comicNodeId: string) => {
        const comicNode = nodesRef.current.find((node) => node.id === comicNodeId);
        if (!comicNode?.metadata?.comicBook) return;
        const selectedImages = nodesRef.current.filter((node) => selectedNodeIdsRef.current.has(node.id) && isCanvasImageNodeType(node.type) && Boolean(node.metadata?.content));
        const existing = new Set(comicNode.metadata.comicBook.pageNodeIds);
        const additions = selectedImages.filter((node) => !existing.has(node.id));
        if (!additions.length) return void message.info("没有可加入的新图片");
        const pageNodeIds = [...comicNode.metadata.comicBook.pageNodeIds, ...additions.map((node) => node.id)];
        setNodes((prev) => prev.map((node) => node.id === comicNodeId ? { ...node, metadata: { ...node.metadata, comicBook: { ...comicNode.metadata!.comicBook!, pageNodeIds, coverNodeId: comicNode.metadata!.comicBook!.coverNodeId || additions[0]!.id } } } : node));
        selectOnly(comicNodeId);
        setSelectedConnectionId(null);
        message.success(`已加入 ${additions.length} 张图片`);
    }, [message, nodesRef, selectOnly, selectedNodeIdsRef, setNodes, setSelectedConnectionId]);

    const deleteNodes = useCallback(
        (ids: Set<string>) => {
            if (!ids.size) return;
            const allIds = new Set(ids);
            nodesRef.current.forEach((node) => {
                if (ids.has(node.id)) node.metadata?.batchChildIds?.forEach((childId) => allIds.add(childId));
            });
            nodesRef.current.forEach((node) => {
                if (node.metadata?.isBatchRoot && node.metadata?.batchChildIds) {
                    const allChildrenDeleted = node.metadata.batchChildIds.every((childId) => allIds.has(childId));
                    if (allChildrenDeleted) allIds.add(node.id);
                }
            });
            const removedNodes = nodesRef.current.filter((node) => allIds.has(node.id));
            const remainingNodes = nodesRef.current.filter((node) => !allIds.has(node.id));
            const removedKeys = collectImageStorageKeys(removedNodes);
            const usedKeys = collectImageStorageKeys({ nodes: remainingNodes, assets: useAssetStore.getState().assets, history: historyRef.current, lastHistory: lastHistoryRef.current });
            const disposableKeys = [...removedKeys].filter((key) => !usedKeys.has(key));
            setChatSessions((sessions) => sessions.map((session) => ({
                ...session,
                messages: session.messages.map((message) => ({
                    ...message,
                    references: message.references?.map((reference) => allIds.has(reference.id) ? {
                        ...reference,
                        dataUrl: undefined,
                        url: undefined,
                        storageKey: undefined,
                    } : reference),
                })),
            })));
            if (disposableKeys.length) void deleteStoredImages(disposableKeys).catch((error) => message.error(toErrorMessage(error, "图片文件删除失败")));
            const nextNodes = remainingNodes.map((node) => {
                const nextNode = node.metadata?.groupId && allIds.has(node.metadata.groupId) ? { ...node, metadata: { ...node.metadata, groupId: undefined } } : node;
                const childIds = nextNode.metadata?.batchChildIds?.filter((childId) => !allIds.has(childId));
                if (!nextNode.metadata?.isBatchRoot || childIds?.length === nextNode.metadata.batchChildIds?.length) return nextNode;
                const primaryImageId = childIds?.includes(nextNode.metadata.primaryImageId || "") ? nextNode.metadata.primaryImageId : childIds?.[0];
                const primaryNode = remainingNodes.find((item) => item.id === primaryImageId);
                const syncPrimary = primaryImageId !== nextNode.metadata.primaryImageId && nextNode.type === CanvasNodeType.Image && !nextNode.metadata.clientTaskId;
                return {
                    ...nextNode,
                    metadata: {
                        ...nextNode.metadata,
                        batchChildIds: childIds,
                        primaryImageId,
                        status: syncPrimary ? primaryNode?.metadata?.status : nextNode.metadata.status,
                        imageTaskId: syncPrimary ? (primaryNode?.metadata?.workflowRef ? undefined : primaryNode?.metadata?.imageTaskId) : nextNode.metadata.imageTaskId,
                        workflowRef: syncPrimary ? primaryNode?.metadata?.workflowRef : nextNode.metadata.workflowRef,
                        content: primaryNode?.metadata?.content || (syncPrimary ? undefined : nextNode.metadata.content),
                        storageKey: primaryNode?.metadata?.content ? primaryNode.metadata.storageKey : syncPrimary ? "" : nextNode.metadata.storageKey,
                        bytes: primaryNode?.metadata?.content ? primaryNode.metadata.bytes : nextNode.metadata.bytes,
                        mimeType: primaryNode?.metadata?.content ? primaryNode.metadata.mimeType : nextNode.metadata.mimeType,
                        naturalWidth: primaryNode?.metadata?.naturalWidth || nextNode.metadata.naturalWidth,
                        naturalHeight: primaryNode?.metadata?.naturalHeight || nextNode.metadata.naturalHeight,
                        panoramaProjection: primaryNode?.metadata?.panoramaProjection || nextNode.metadata.panoramaProjection,
                    },
                };
            });
            const nextConnections = connectionsRef.current.filter((connection) => !allIds.has(connection.fromNodeId) && !allIds.has(connection.toNodeId));
            nodesRef.current = nextNodes;
            connectionsRef.current = nextConnections;
            selectedNodeIdsRef.current = new Set();
            setNodes(nextNodes);
            setConnections(nextConnections);
            clearSelection();
            setSelectedConnectionId(null);
            setHoveredNodeId((current) => (current && allIds.has(current) ? null : current));
            setToolbarNodeId((current) => (current && allIds.has(current) ? null : current));
            setActiveOverlay((current) => (current && allIds.has(current.nodeId) ? null : current));
            setRunningNodeId((current) => (current && allIds.has(current) ? null : current));
            setContextMenu((current) => (current?.type === "node" && allIds.has(current.nodeId) ? null : current));
            cleanupCanvasFiles({ projectId, nodes: nextNodes, chatSessions });
        },
        [chatSessions, cleanupCanvasFiles, historyRef, lastHistoryRef, message, projectId, clearSelection, selectedNodeIdsRef, setRunningNodeId, setSelectedConnectionId, setContextMenu, setActiveOverlay],
    );

    const deleteConnection = useCallback((connectionId: string) => {
        const nextConnections = connectionsRef.current.filter((connection) => connection.id !== connectionId);
        connectionsRef.current = nextConnections;
        setConnections(nextConnections);
        setSelectedConnectionId((current) => (current === connectionId ? null : current));
        setContextMenu((current) => (current?.type === "connection" && current.connectionId === connectionId ? null : current));
    }, [setSelectedConnectionId, setContextMenu]);

    const deselectCanvas = useCallback(() => {
        cancelPointerInteraction();
        clearSelection();
        setSelectedConnectionId(null);
        setContextMenu(null);
        setHoveredNodeId(null);
        setToolbarNodeId(null);
        closeOverlay();
    }, [cancelPointerInteraction, clearSelection, closeOverlay, setSelectedConnectionId, setContextMenu]);

    const clearCanvas = useCallback(() => {
        setNodes([]);
        setConnections([]);
        setRunningNodeId(null);
        deselectCanvas();
        setClearConfirmOpen(false);
        cleanupCanvasFiles({ projectId, nodes: [], chatSessions: [] });
    }, [cleanupCanvasFiles, deselectCanvas, projectId, setRunningNodeId, setClearConfirmOpen]);

    const duplicateNode = useCallback((nodeId: string) => {
        const source = nodesRef.current.find((node) => node.id === nodeId);
        if (!source || isFilmCanvasNodeType(source.type) || isLegacyFilmNodeType(source.type)) return;

        const { nodes: cloned } = cloneCanvasNodes([source], { offset: { x: 36, y: 36 }, rename: (title) => `${title} Copy` });
        const next = cloned[0];

        setNodes((prev) => [...prev, next]);
        selectOnly(next.id);
        setSelectedConnectionId(null);
        openOverlay({ kind: "prompt", nodeId: next.id });
    }, [openOverlay, selectOnly, setSelectedConnectionId]);

    const createGroupFromSelection = useCallback((nodeIds?: string[]) => {
        const selectedIds = new Set(nodeIds || Array.from(selectedNodeIdsRef.current));
        const selectedNodes = nodesRef.current.filter((node) => selectedIds.has(node.id));
        if (selectedNodes.length < 2 || selectedNodes.some((node) => node.type === CanvasNodeType.Group || node.metadata?.groupId)) return null;

        const bounds = getNodeBounds(selectedNodes);
        const width = bounds.right - bounds.left + GROUP_PADDING * 2;
        const height = bounds.bottom - bounds.top + GROUP_PADDING * 2;
        const group = createCanvasNode(CanvasNodeType.Group, {
            x: bounds.left - GROUP_PADDING + width / 2,
            y: bounds.top - GROUP_PADDING + height / 2,
        });
        group.width = width;
        group.height = height;
        group.position = { x: bounds.left - GROUP_PADDING, y: bounds.top - GROUP_PADDING };

        const nextNodes = [
            ...nodesRef.current.map((node) => (selectedIds.has(node.id) ? { ...node, metadata: { ...node.metadata, groupId: group.id } } : node)),
            group,
        ];
        nodesRef.current = nextNodes;
        selectedNodeIdsRef.current = new Set([group.id]);
        setNodes(nextNodes);
        selectOnly(group.id);
        setSelectedConnectionId(null);
        closeOverlay();
        return group.id;
    }, [closeOverlay, selectOnly, selectedNodeIdsRef, setSelectedConnectionId]);

    const groupSelectedNodes = useCallback(() => {
        if (!createGroupFromSelection()) message.warning("请选择至少 2 个未分组的节点");
    }, [createGroupFromSelection, message]);

    const ungroupSelected = useCallback(() => {
        const groupIds = new Set(nodesRef.current.filter((node) => selectedNodeIdsRef.current.has(node.id) && node.type === CanvasNodeType.Group).map((node) => node.id));
        if (!groupIds.size) return;
        const childIds: string[] = [];
        const nextNodes = nodesRef.current
            .filter((node) => !groupIds.has(node.id))
            .map((node) => {
                if (!node.metadata?.groupId || !groupIds.has(node.metadata.groupId)) return node;
                childIds.push(node.id);
                return { ...node, metadata: { ...node.metadata, groupId: undefined } };
            });
        const nextConnections = connectionsRef.current.filter((connection) => !groupIds.has(connection.fromNodeId) && !groupIds.has(connection.toNodeId));
        nodesRef.current = nextNodes;
        connectionsRef.current = nextConnections;
        setNodes(nextNodes);
        setConnections(nextConnections);
        if (childIds.length) selectMany(childIds);
        else clearSelection();
        setSelectedConnectionId(null);
        message.success(childIds.length ? `已解散分组，释放 ${childIds.length} 个节点` : "已解散分组");
    }, [clearSelection, message, selectMany, selectedNodeIdsRef, setSelectedConnectionId]);

    const alignSelectedNodes = useCallback((kind: CanvasAlignKind) => {
        const selected = nodesRef.current.filter((node) => selectedNodeIdsRef.current.has(node.id));
        if (selected.length < 2) return;
        const bounds = getNodeBounds(selected);
        let changed = false;
        const nextNodes = nodesRef.current.map((node) => {
            if (!selectedNodeIdsRef.current.has(node.id)) return node;
            let { x, y } = node.position;
            if (kind === "left") x = bounds.left;
            else if (kind === "centerX") x = (bounds.left + bounds.right) / 2 - node.width / 2;
            else if (kind === "right") x = bounds.right - node.width;
            else if (kind === "top") y = bounds.top;
            else if (kind === "centerY") y = (bounds.top + bounds.bottom) / 2 - node.height / 2;
            else y = bounds.bottom - node.height;
            if (Math.abs(x - node.position.x) < 0.01 && Math.abs(y - node.position.y) < 0.01) return node;
            changed = true;
            return { ...node, position: { x, y } };
        });
        if (!changed) return;
        nodesRef.current = nextNodes;
        setNodes(nextNodes);
    }, [selectedNodeIdsRef]);


    const fitAllNodes = useCallback(() => {
        const nodes = nodesRef.current;
        const nodeById = indexCanvasNodes(nodes);
        fitNodesToView(nodes.filter((node) => !isHiddenBatchChild(node, nodeById)));
    }, [fitNodesToView]);

    const fitSelectedNodes = useCallback(() => {
        const nodes = nodesRef.current;
        const nodeById = indexCanvasNodes(nodes);
        const selected = nodes.filter((node) => selectedNodeIdsRef.current.has(node.id)).map((node) =>
            isHiddenBatchChild(node, nodeById) ? nodeById.get(node.metadata?.batchRootId || "") || node : node);
        if (selected.length) fitNodesToView(selected);
    }, [fitNodesToView, selectedNodeIdsRef]);



    const createAndOpenProject = useCallback(() => {
        if (filmMode) {
            const id = createFilmProject(nextCanvasProjectTitle());
            router.push(`/film/studio/${id}`);
            return;
        }
        if (comicMode) {
            const id = createComicProject(nextCanvasProjectTitle());
            router.push(`/comic/studio/${id}`);
            return;
        }
        const id = createProject(nextCanvasProjectTitle());
        router.push(`/canvas/${id}`);
    }, [comicMode, createComicProject, createFilmProject, createProject, filmMode, router]);

    const deleteCurrentProject = useCallback(() => {
        void deleteCanvasProjects([projectId]).catch(() => undefined);
        deleteProjects([projectId]);
        cleanupAssetImages();
        router.push(comicMode ? "/comic" : filmMode ? "/film" : "/canvas");
    }, [cleanupAssetImages, comicMode, deleteProjects, filmMode, projectId, router]);

    const {
        imageInputRef,
        createImageFileNode,
        createVideoFileNode,
        createAudioFileNode,
        finishPanoramaImport,
        extractAudio,
        handleUploadRequest,
        handleImageInputChange,
    } = useCanvasFileImport({
        message,
        containerRef,
        size,
        screenToCanvas,
        nodesRef,
        setNodes,
        setConnections,
        nodeTaskRunsRef,
        abortNodePolling,
        selectOnly,
        setSelectedConnectionId,
        openOverlay,
        pendingPanoramaImport,
        setPendingPanoramaImport,
        setTrimmingAudio,
    });

    const handlePromptPanelChange = useCallback((nodeId: string | null) => {
        if (nodeId) openOverlay({ kind: "prompt", nodeId });
        else closeOverlay();
    }, [closeOverlay, openOverlay]);

    const { copySelectedNodes, pasteCopiedNodes, duplicateSelectedNodes, pasteSystemClipboard } = useCanvasClipboard({
        nodesRef,
        connectionsRef,
        selectedNodeIdsRef,
        setNodes,
        setConnections,
        selectOnly,
        selectMany,
        setSelectedConnectionId,
        setContextMenu,
        getCanvasCenter,
        duplicateNode,
        createImageFileNode,
        onPromptPanelChange: handlePromptPanelChange,
        notify: (text: string) => message.success(text),
    });

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            const target = event.target instanceof Element ? event.target : null;
            if (event.defaultPrevented || event.isComposing || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement || target?.closest("[data-canvas-no-zoom]:not([data-canvas-toolbar]),.ant-modal,.ant-dropdown,.ant-select-dropdown")) return;

            const key = event.key.toLowerCase();
            const isModifierShortcut = event.metaKey || event.ctrlKey;
            if (!isModifierShortcut && !event.altKey && !event.shiftKey && key === "v" && !(filmMode && shotFocusOpen)) {
                event.preventDefault();
                setCanvasTool("select");
                return;
            }
            if (!isModifierShortcut && !event.altKey && !event.shiftKey && key === "h") {
                event.preventDefault();
                setCanvasTool("pan");
                return;
            }
            if (!isModifierShortcut && !event.altKey && !event.shiftKey && key === "z" && !target?.closest("[contenteditable='true']")) {
                event.preventDefault();
                if (useCanvasUiStore.getState().zenMode) exitCanvasZen();
                else enterCanvasZen();
                return;
            }
            if (!isModifierShortcut && !event.altKey && event.shiftKey && ["Digit0", "Digit1", "Digit2"].includes(event.code)) {
                event.preventDefault();
                if (event.code === "Digit1") fitAllNodes();
                else if (event.code === "Digit2") fitSelectedNodes();
                else setZoomScale(1);
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "z") {
                event.preventDefault();
                if (event.shiftKey) redoCanvas();
                else undoCanvas();
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "y") {
                event.preventDefault();
                redoCanvas();
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "d") {
                event.preventDefault();
                duplicateSelectedNodes();
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "a") {
                event.preventDefault();
                selectMany(nodesRef.current.map((node) => node.id));
                setSelectedConnectionId(null);
                setContextMenu(null);
                cancelSelectionBox();
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "g") {
                event.preventDefault();
                createGroupFromSelection();
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "c") {
                const selection = window.getSelection();
                if (selection && !selection.isCollapsed && selection.toString()) return;

                event.preventDefault();
                copySelectedNodes();
                return;
            }

            if (isModifierShortcut && !event.altKey && key === "v") {
                event.preventDefault();
                if (!pasteCopiedNodes()) void pasteSystemClipboard();
                return;
            }

            if (event.key === "Delete" || event.key === "Backspace") {
                if (selectedNodeIdsRef.current.size) {
                    deleteNodes(new Set(selectedNodeIdsRef.current));
                } else if (selectedConnectionId) {
                    deleteConnection(selectedConnectionId);
                }
            }

            if (event.key === "Escape") {
                clearSelection();
                setSelectedConnectionId(null);
                setContextMenu(null);
                setNodeCreatePosition(null);
                cancelPointerInteraction();
                setHoveredNodeId(null);
                setToolbarNodeId(null);
                closeOverlay();
                exitCanvasZen();
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [cancelPointerInteraction, cancelSelectionBox, closeOverlay, copySelectedNodes, createGroupFromSelection, deleteConnection, deleteNodes, duplicateSelectedNodes, filmMode, fitAllNodes, fitSelectedNodes, pasteCopiedNodes, pasteSystemClipboard, redoCanvas, selectedConnectionId, setZoomScale, shotFocusOpen, undoCanvas, clearSelection, selectMany, selectedNodeIdsRef, setSelectedConnectionId, setContextMenu, setNodeCreatePosition]);

    const handleNodeResize = useCallback((nodeId: string, width: number, height: number, position?: Position, loadedNode?: CanvasNodeData) => {
        if (!loadedNode) {
            setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, width, height, position: position || node.position } : node)));
            return;
        }
        const metadata = loadedNode.metadata;
        if (!width || !height || !metadata?.clientTaskId || !metadata.content || metadata.isBatchRoot || metadata.batchRootId) return;
        if (loadedNode.type !== CanvasNodeType.Image && loadedNode.type !== CanvasNodeType.Video) return;
        const mediaSize = { content: metadata.content, width, height };
        const run = nodeTaskRunsRef.current.get(`${nodeId}:${metadata.clientTaskId}`);
        if (run) {
            run.mediaSize = mediaSize;
            if (run.task && canvasTaskMediaURL(run.task) === mediaSize.content) run.task = { ...run.task, mediaSize };
        }

        if (fitCanvasMediaNode(loadedNode, mediaSize) === loadedNode) return;
        const updates = new Map<CanvasNodeData[], CanvasNodeData[]>();
        setNodes((items) => {
            const cached = updates.get(items);
            if (cached) return cached;
            let changed = false;
            const next = items.map((item) => {
                if (item.id !== nodeId || item.metadata?.clientTaskId !== metadata.clientTaskId) return item;
                const updated = fitCanvasMediaNode(item, mediaSize);
                changed ||= updated !== item;
                return updated;
            });
            const result = changed ? next : items;
            updates.set(items, result);
            if (lastHistoryRef.current?.nodes === items) lastHistoryRef.current.nodes = result;
            return result;
        });
    }, [lastHistoryRef, nodeTaskRunsRef]);

    const toggleNodeFreeResize = useCallback((nodeId: string) => {
        setNodes((prev) =>
            prev.map((node) => {
                if (node.id !== nodeId) return node;
                const freeResize = !node.metadata?.freeResize;
                if (freeResize || !isCanvasImageNodeType(node.type)) return { ...node, metadata: { ...node.metadata, freeResize } };
                const ratio = (node.metadata?.naturalWidth || node.width) / (node.metadata?.naturalHeight || node.height || 1);
                const height = node.width / ratio;
                return { ...node, height, position: { x: node.position.x, y: node.position.y + node.height / 2 - height / 2 }, metadata: { ...node.metadata, freeResize } };
            }),
        );
    }, []);

    const handleNodeContentChange = useCallback((nodeId: string, content: string) => {
        setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, content } } : node)));
    }, []);

    const handleNodeTitleChange = useCallback((nodeId: string, title: string) => {
        setNodes((prev) => prev.map((node) => {
            if (node.id !== nodeId) return node;
            return node.type === CanvasNodeType.FilmBeat ? updateFilmBeatTitle(node, title) : { ...node, title };
        }));
    }, []);

    const arrangeFilm = useCallback(() => {
        setNodes((prev) => arrangeFilmDirectorBoard(prev, connectionsRef.current));
        window.setTimeout(() => fitAllNodes(), 80);
        message.success("已按导演板整理");
    }, [fitAllNodes, message]);

    const toggleBatchExpanded = useCallback((nodeId: string) => {
        const isExpanded = Boolean(nodesRef.current.find((node) => node.id === nodeId)?.metadata?.imageBatchExpanded);
        if (isExpanded) {
            setCollapsingBatchIds((prev) => new Set(prev).add(nodeId));
            window.setTimeout(() => {
                setCollapsingBatchIds((prev) => {
                    const next = new Set(prev);
                    next.delete(nodeId);
                    return next;
                });
            }, 320);
        } else {
            setOpeningBatchIds((prev) => new Set(prev).add(nodeId));
            window.setTimeout(() => {
                setOpeningBatchIds((prev) => {
                    const next = new Set(prev);
                    next.delete(nodeId);
                    return next;
                });
            }, 260);
        }
        setNodes((prev) =>
            prev.map((node) => {
                if (node.id !== nodeId) return node;
                return { ...node, metadata: { ...node.metadata, imageBatchExpanded: !node.metadata?.imageBatchExpanded } };
            }),
        );
    }, []);

    const setBatchPrimary = useCallback((child: CanvasNodeData) => {
        const rootId = child.metadata?.batchRootId;
        if (!rootId || !child.metadata?.content) return;
        setNodes((prev) =>
            prev.map((node) =>
                node.id === rootId
                    ? {
                        ...node,
                        width: child.width,
                        height: child.height,
                        metadata: {
                            ...node.metadata,
                            content: child.metadata?.content,
                            storageKey: child.metadata?.storageKey,
                            bytes: child.metadata?.bytes,
                            mimeType: child.metadata?.mimeType,
                            primaryImageId: child.id,
                            status: (node.type === CanvasNodeType.Image && !node.metadata?.clientTaskId) || node.metadata?.status === "stopping" || node.metadata?.status === "stopped" ? child.metadata?.status : node.metadata?.status,
                            imageTaskId: node.type === CanvasNodeType.Image && !node.metadata?.clientTaskId ? child.metadata?.imageTaskId : node.metadata?.imageTaskId,
                            naturalWidth: child.metadata?.naturalWidth,
                            naturalHeight: child.metadata?.naturalHeight,
                            freeResize: child.metadata?.freeResize,
                            panoramaProjection: child.metadata?.panoramaProjection,
                        },
                    }
                    : node,
            ),
        );
    }, []);

    const handleNodePromptChange = useCallback((nodeId: string, prompt: string) => {
        setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: node.type === CanvasNodeType.Panorama ? { ...node.metadata, prompt, panoramaSourcePrompt: prompt } : { ...node.metadata, prompt } } : node)));
    }, []);

    const handleConfigNodeChange = useCallback((nodeId: string, patch: Partial<CanvasNodeData["metadata"]>) => {
        setNodes((prev) => prev.map((node) => (node.id === nodeId ? applyNodeConfigPatch(node, patch) : node)));
        const type = nodesRef.current.find((node) => node.id === nodeId)?.type;
        if (type === CanvasNodeType.Image || type === CanvasNodeType.Video) {
            const settings = Object.fromEntries(Object.entries(patch || {}).filter(([key, value]) =>
                value !== undefined && (key === "size" || key === (type === CanvasNodeType.Image ? "quality" : "vquality"))));
            if (Object.keys(settings).length) useCanvasUiStore.setState((state) => ({
                generationDefaults: { ...state.generationDefaults, [type]: { ...state.generationDefaults[type], ...settings } },
            }));
        }
    }, []);
    const { handleParseSource, handleCancelSourceParse, handleExpandSource, handleResetSource } = useCanvasSource({ nodesRef, connectionsRef, setNodes, setConnections });

    const handleDirectorProjectChange = useCallback(
        (project: unknown) => {
            if (!directorNodeId) return;
            setNodes((prev) =>
                prev.map((node) =>
                    node.id === directorNodeId && node.type === CanvasNodeType.Director
                        ? { ...node, metadata: { ...node.metadata, directorProject: project } }
                        : node,
                ),
            );
        },
        [directorNodeId],
    );

    const handleDirectorPanoramaRemoved = useCallback(
        ({ edgeId, sourceNodeId }: Pick<CanvasDirectorPanorama, "edgeId" | "sourceNodeId">) => {
            if (!directorNodeId) return;
            const connection = connectionsRef.current.find(
                (item) => item.id === edgeId && item.fromNodeId === sourceNodeId && item.toNodeId === directorNodeId,
            );
            if (!connection) return;
            setConnections((prev) => prev.filter((item) => item.id !== connection.id));
        },
        [directorNodeId],
    );

    const handleDirectorCapturesSent = useCallback(
        async (directorNodeId: string, captures: CanvasDirectorCapture[]) => {
            const director = nodesRef.current.find((node) => node.id === directorNodeId && node.type === CanvasNodeType.Director);
            if (!director || captures.length === 0) return;

            const hideLoading = message.loading(captures.length > 1 ? "正在发送 " + captures.length + " 张截图到画布..." : "正在发送截图到画布...", 0);
            try {
                const images = await Promise.all(
                    captures.map(async (capture) => {
                        const image = await uploadImage(capture.dataUrl, { localOnly: true });
                        return {
                            id: nanoid(),
                            title: capture.fileName,
                            size: fitNodeSize(image.width, image.height),
                            metadata: imageMetadata(image),
                        };
                    }),
                );
                let y = getNextDirectorOutputY(director, nodesRef.current, connectionsRef.current);
                const imageNodes = images.map((image) => {
                    const node = {
                        id: image.id,
                        type: CanvasNodeType.Image,
                        title: image.title,
                        position: { x: director.position.x + director.width + 96, y },
                        width: image.size.width,
                        height: image.size.height,
                        metadata: image.metadata,
                    } satisfies CanvasNodeData;
                    y += node.height + 36;
                    return node;
                });
                setNodes((prev) => [...prev, ...imageNodes]);
                setConnections((prev) => [...prev, ...imageNodes.map((node) => ({ id: nanoid(), fromNodeId: director.id, toNodeId: node.id }))]);
                selectMany(imageNodes.map((node) => node.id));
                setSelectedConnectionId(null);
                message.success(captures.length > 1 ? "已发送 " + captures.length + " 张截图到画布" : "截图已发送到画布");
            } catch (error) {
                console.error("Send director captures to canvas failed:", error);
                message.error("截图发送到画布失败");
            } finally {
                hideLoading();
            }
        },
        [message, selectMany, setSelectedConnectionId],
    );

    const handleDirectorVideoSent = useCallback(
        async (directorNodeId: string, output: CanvasDirectorVideo) => {
            const director = nodesRef.current.find((node) => node.id === directorNodeId && node.type === CanvasNodeType.Director);
            if (!director) return;

            const hideLoading = message.loading("正在发送视频到画布...", 0);
            try {
                const uploaded = await uploadMediaFile(output.blob, "video");
                const video = {
                    ...uploaded,
                    width: uploaded.width || output.width,
                    height: uploaded.height || output.height,
                    durationMs: uploaded.durationMs || Math.round(output.durationSeconds * 1000),
                };
                const y = getNextDirectorOutputY(director, nodesRef.current, connectionsRef.current);
                const size = fitNodeSize(video.width, video.height, VIDEO_NODE_MAX_WIDTH, VIDEO_NODE_MAX_HEIGHT);
                const node = buildImportedVideoNode(video, output.fileName, {
                    x: director.position.x + director.width + 96 + size.width / 2,
                    y: y + size.height / 2,
                });
                setNodes((prev) => [...prev, node]);
                setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: director.id, toNodeId: node.id }]);
                selectOnly(node.id);
                setSelectedConnectionId(null);
                openOverlay({ kind: "prompt", nodeId: node.id });
                message.success("视频已发送到画布");
            } catch (error) {
                console.error("Send director video to canvas failed:", error);
                message.error("视频发送到画布失败");
            } finally {
                hideLoading();
            }
        },
        [message, openOverlay, selectOnly, setSelectedConnectionId],
    );

    const downloadNodeImage = useCallback(async (node: CanvasNodeData) => {
        if ((!isCanvasImageNodeType(node.type) && node.type !== CanvasNodeType.Video && node.type !== CanvasNodeType.Audio) || !node.metadata?.content) return;
        const filename = `canvas-${node.type}-${node.id}.${node.type === CanvasNodeType.Video ? "mp4" : node.type === CanvasNodeType.Audio ? audioExtension(node.metadata.mimeType) : imageExtension(node.metadata.content)}`;
        try {
            const url = await resolveMediaUrl(node.metadata.storageKey, node.metadata.content);
            if (!url) throw new Error("媒体已失效，请重新生成或重新上传");
            const blob = await downloadRemoteMedia(url);
            saveAs(blob, filename);
            message.success("已开始下载");
        } catch (error) {
            message.error(toErrorMessage(error, "下载失败，媒体已失效或不可用"));
        }
    }, [message]);

    const disconnectNodeReference = useCallback((fromNodeId: string, toNodeId: string) => {
        setConnections((prev) => prev.filter((connection) => connection.fromNodeId !== fromNodeId || connection.toNodeId !== toNodeId));
    }, []);

    const startNodeReferenceSelection = useCallback((nodeId: string) => {
        setActiveOverlay({ kind: "referencePicker", nodeId });
        selectOnly(nodeId);
        setSelectedConnectionId(null);
        setContextMenu(null);
        setToolbarNodeId(null);
    }, [selectOnly, setSelectedConnectionId, setContextMenu, setActiveOverlay]);

    const exitNodeReferenceSelection = useCallback(() => {
        if (!referencePickerNodeId) return;
        selectOnly(referencePickerNodeId);
        openOverlay({ kind: "prompt", nodeId: referencePickerNodeId });
    }, [openOverlay, referencePickerNodeId, selectOnly]);

    const selectNodeReference = useCallback((fromNodeId: string) => {
        if (!referencePickerNodeId || referenceConnectedNodeIds.has(fromNodeId)) return;
        const source = nodesRef.current.find((node) => node.id === fromNodeId);
        if (!source || !isCanvasReferenceNode(source)) return;
        setConnections((prev) => [...prev, { id: nanoid(), fromNodeId, toNodeId: referencePickerNodeId }]);
    }, [referenceConnectedNodeIds, referencePickerNodeId]);

    useEffect(() => {
        if (!referencePickerNodeId) return;
        const exit = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopImmediatePropagation();
            exitNodeReferenceSelection();
        };
        window.addEventListener("keydown", exit, true);
        return () => window.removeEventListener("keydown", exit, true);
    }, [exitNodeReferenceSelection, referencePickerNodeId]);

    const captureVideoNodeFrame = useCallback(
        async (nodeId: string, position: VideoFramePosition) => {
            setContextMenu(null);
            const node = nodesRef.current.find((item) => item.id === nodeId);
            const video = containerRef.current?.querySelector<HTMLVideoElement>(`[data-node-id="${CSS.escape(nodeId)}"] video`);
            if (node?.type !== CanvasNodeType.Video || !node.metadata?.content || !video) return message.error("无法截取该画面，请重试");
            try {
                const image = await uploadImage(await captureVideoFrame(node.metadata.content, position, video.currentTime));
                const size = fitNodeSize(image.width, image.height, VIDEO_NODE_MAX_WIDTH, VIDEO_NODE_MAX_HEIGHT);
                const id = nanoid();
                const x = node.position.x + node.width + 96;
                let y = node.position.y + node.height / 2 - size.height / 2;
                while (nodesRef.current.some((item) => item.id !== node.id && item.position.x < x + size.width && item.position.x + item.width > x && item.position.y < y + size.height && item.position.y + item.height > y)) y += size.height + 24;
                const frameName = position === "first" ? "首帧" : position === "last" ? "尾帧" : "当前帧";
                const child: CanvasNodeData = {
                    id,
                    type: CanvasNodeType.Image,
                    title: `${node.title || "视频"} ${frameName}`,
                    position: { x, y },
                    ...size,
                    metadata: imageMetadata(image),
                };
                setNodes((prev) => [...prev, child]);
                setConnections((prev) => [...prev, { id: nanoid(), fromNodeId: node.id, toNodeId: id }]);
                selectOnly(id);
                setSelectedConnectionId(null);
                openOverlay({ kind: "prompt", nodeId: id });
                message.success("已生成图片节点");
            } catch {
                message.error("无法截取该画面，请重试");
            }
        },
        [message, openOverlay, selectOnly, setSelectedConnectionId, setContextMenu],
    );

    const uploadNodeToCloud = useCallback(async (node: CanvasNodeData) => {
        const isImage = isCanvasImageNodeType(node.type);
        const isMedia = node.type === CanvasNodeType.Video || node.type === CanvasNodeType.Audio;
        if ((!isImage && !isMedia) || !node.metadata?.content || node.metadata.storageKey?.startsWith("server:")) return;
        const uploading = isImage ? uploadingImageNodeIdsRef.current : uploadingMediaNodeIdsRef.current;
        if (uploading.has(node.id)) return;
        uploading.add(node.id);
        const mediaName = isImage ? "图片" : node.type === CanvasNodeType.Audio ? "音频" : "视频";
        const hideLoading = message.loading(`正在上传${mediaName}至云存储...`, 0);
        try {
            const uploaded = isImage
                ? await uploadRemoteImageToServer(await resolveImageUrl(node.metadata.storageKey, node.metadata.content), "canvas-image-" + node.id + ".png")
                : await uploadRemoteMediaToServer(await resolveMediaUrl(node.metadata.storageKey, node.metadata.content), `canvas-${node.type}-${node.id}.${node.type === CanvasNodeType.Audio ? audioExtension(node.metadata.mimeType) : "mp4"}`);
            setNodes((nodes) => nodes.some((item) => item.id === node.id && item.metadata?.content === node.metadata?.content && item.metadata?.storageKey === node.metadata?.storageKey) ? nodes.map((item) => (item.id === node.id ? {
                ...item,
                metadata: {
                    ...item.metadata,
                    content: uploaded.url,
                    storageKey: uploaded.storageKey,
                    bytes: uploaded.bytes,
                    mimeType: uploaded.mimeType,
                    naturalWidth: uploaded.width || item.metadata?.naturalWidth,
                    naturalHeight: uploaded.height || item.metadata?.naturalHeight,
                },
            } : item)) : nodes);
            if (isImage) {
                setChatSessions((sessions) => syncAssistantReferences(sessions, [{
                    ...node,
                    metadata: {
                        ...node.metadata,
                        content: uploaded.url,
                        storageKey: uploaded.storageKey,
                        mimeType: uploaded.mimeType,
                    },
                }], false, node));
            }
            message.success(`${mediaName}已上传至云存储`);
        } catch (error) {
            message.error(isStorageNotConfiguredError(error) ? "未添加云存储" : toErrorMessage(error, `${mediaName}上传失败`));
        } finally {
            hideLoading();
            uploading.delete(node.id);
        }
    }, [message]);

    const saveNodeAsset = useCallback(
        async (node: CanvasNodeData) => {
            if (node.type === CanvasNodeType.Text) {
                const content = node.metadata?.content?.trim();
                if (!content) return message.error("没有可保存的文本");
                addAsset({ kind: "text", title: node.metadata?.prompt?.slice(0, 24) || "画布文本", coverUrl: "", tags: [], source: "Canvas", data: { content }, metadata: { source: "canvas", nodeId: node.id } });
                message.success("已加入我的素材");
                return;
            }
            if (node.type === CanvasNodeType.Video) {
                if (!node.metadata?.content) return message.error("没有可保存的视频");
                addAsset({ kind: "video", title: node.metadata?.prompt?.slice(0, 24) || "画布视频", coverUrl: "", tags: [], source: "Canvas", data: { url: node.metadata.content, storageKey: node.metadata.storageKey, width: node.width, height: node.height, bytes: node.metadata.bytes || 0, mimeType: node.metadata.mimeType || "video/mp4" }, metadata: { source: "canvas", nodeId: node.id, prompt: node.metadata?.prompt } });
                message.success("已加入我的素材");
                return;
            }
            if (!node.metadata?.content) return message.error("没有可保存的图片");
            try {
                const stored = !node.metadata.storageKey && node.metadata.content.startsWith("blob:") ? await uploadImage(node.metadata.content, { localOnly: true }) : null;
                const imageUrl = stored?.url || node.metadata.content;
                const storageKey = stored?.storageKey || node.metadata.storageKey;
                const dataUrl = storageKey ? "" : imageUrl;
                addAsset({
                    kind: "image",
                    title: node.metadata?.prompt?.slice(0, 24) || "画布图片",
                    coverUrl: imageUrl,
                    tags: [],
                    source: "Canvas",
                    data: {
                        dataUrl,
                        storageKey,
                        width: stored?.width || node.metadata.naturalWidth || node.width,
                        height: stored?.height || node.metadata.naturalHeight || node.height,
                        bytes: stored?.bytes || node.metadata.bytes || getDataUrlByteSize(dataUrl),
                        mimeType: stored?.mimeType || node.metadata.mimeType || "image/png",
                    },
                    metadata: { source: "canvas", nodeId: node.id, prompt: node.metadata?.prompt },
                });
                message.success("已加入我的素材");
            } catch (error) {
                message.error(error instanceof Error ? `图片加入素材失败：${error.message}` : "图片加入素材失败");
            }
        },
        [addAsset, message],
    );

    const showRemixPlan = useCallback((nodeId: string) => openOverlay({ kind: "prompt", nodeId }), [openOverlay]);
    const { planRemix, authorizeImage, reviewBatch, freshRun, resolveRemixApproval, updateBatchProgress, setupDialog } = useCanvasRemix({ nodesRef, connectionsRef, setNodes, setConnections, effectiveConfig: agentEffectiveConfig, agentConfig: resolvedAgentConfig, handleExpandSource, selectMany, openPlan: showRemixPlan });

    const {
        handleGenerateNode,
        handleRetryNode,
        createImageReversePromptNodes,
        cropImageNode,
        splitImageNode,
        maskEditImageNode,
        upscaleImageNode,
        denoiseImageNode,
        generateAngleNode,
        generateImageFromTextNode,
        runNodeGenerate,
    } = useCanvasGeneration({
        projectId,
        nodesRef,
        connectionsRef,
        setNodes,
        setConnections,
        effectiveConfig,
        isAiConfigReady,
        openConfigDialog,
        message,
        runningRequestRef,
        setRunningNodeId,
        nodeTaskRunsRef,
        submitNodeTask,
        isNodeTaskActive,
        handleStopNode,
        selectOnly,
        selectMany,
        setSelectedConnectionId,
        setContextMenu,
        openOverlay,
        closeOverlay,
        cancelPendingHistoryCommit,
        authorizeImage,
        resolveRemixApproval,
    });

    const { batchState, startBatch, stopBatch } = useCanvasBatchGeneration({
        nodesRef,
        connectionsRef,
        effectiveConfig,
        isAiConfigReady,
        openConfigDialog,
        selectMany,
        handleGenerateNode,
        handleStopNode,
        message,
        reviewBatch,
        onBatchProgress: updateBatchProgress,
    });

    const reviseRemixRun = useCallback((runId: string, edit: RemixRevisionEdit) => {
        const run = assertRemixRunStructure(nodesRef.current, connectionsRef.current, runId);
        if (run.input.ownerId !== currentAccountId()) throw new Error("账号已切换，请重新打开方案");
        const next = forkRemixRevision({ nodes: nodesRef.current, connections: connectionsRef.current, runId, newRunId: nanoid(), edit });
        nodesRef.current = next.nodes;
        connectionsRef.current = next.connections;
        setNodes(next.nodes);
        setConnections(next.connections);
        selectMany([next.planNodeId]);
        showRemixPlan(next.planNodeId);
    }, [nodesRef, connectionsRef, setNodes, setConnections, selectMany, showRemixPlan]);

    const remixImageScope = useCallback(() => ({
        ownerId: currentAccountId(), projectId, nodes: nodesRef.current, connections: connectionsRef.current,
    }), [projectId, nodesRef, connectionsRef]);
    const openRemixImageWorkspace = useCallback(async (runId: string, nodeId: string) => {
        try {
            const scope = remixImageScope();
            const token = useUserStore.getState().token;
            const baseline = returnBaselineRef.current;
            if (baseline?.projectId !== projectId || baseline.ownerId !== scope.ownerId) throw new Error("请刷新并重新打开原项目");
            const target = captureRemixImageTarget({ ...scope, runId, nodeId });
            const checkTarget = () => {
                if (useUserStore.getState().token !== token) throw new Error("登录状态已变化");
                validateRemixImageTarget(remixImageScope(), target);
            };
            const image = scope.nodes.find(node => node.id === nodeId)!.metadata!;
            await freshRun(runId);
            checkTarget();
            updateProject(projectId, { nodes: nodesRef.current, connections: connectionsRef.current });
            await useCanvasStore.getState().saveProjectNow(projectId);
            checkTarget();
            const { id } = await createRemixImageHandoff({ target, media: {
                content: image.content, storageKey: image.storageKey, width: image.naturalWidth,
                height: image.naturalHeight, bytes: image.bytes, mimeType: image.mimeType,
            } });
            checkTarget();
            router.push(remixImageWorkspaceHref(id));
        } catch (error) {
            message.warning(toErrorMessage(error, "无法打开图片修改工作台"));
        }
    }, [remixImageScope, freshRun, updateProject, projectId, nodesRef, connectionsRef, router, message]);

    useEffect(() => {
        if (!projectLoaded) return;
        const url = new URL(window.location.href);
        const id = url.searchParams.get("imageReturn");
        if (!id) return;
        let canceled = false;
        const adopt = async () => {
            try {
                const handoff = await readRemixImageHandoff(id);
                if (canceled) return;
                if (!handoff?.selected) throw new Error("未找到当前账号的回传结果");
                const { target } = handoff;
                const baseline = returnBaselineRef.current;
                const checkSession = () => {
                    if (baseline?.projectId !== projectId || returnBaselineRef.current !== baseline || baseline.ownerId !== target.ownerId || currentAccountId() !== baseline.ownerId || useUserStore.getState().token !== baseline.token) {
                        throw new Error("登录状态或画布已变化，请重新打开原项目");
                    }
                    return baseline;
                };
                checkSession();
                validateRemixImageTarget(remixImageScope(), target);
                const accepted = await confirm({
                    title: "将所选图片采用到新版本？",
                    description: "只替换原制作项的一张图，不发起生成。旧版本和定稿保留，新版本需重新确认；不采用时可在图片历史继续创作。",
                    confirmText: "采用到新版本",
                });
                if (!accepted || canceled) return;
                const selected = await resolveRemixImageMedia(handoff.selected, target.ownerId);
                await freshRun(target.runId);
                if (canceled) return;
                checkSession();
                validateRemixImageTarget(remixImageScope(), target);
                const revalidate = async () => {
                    const { updatedAt } = checkSession();
                    const snapshots = await useCanvasStore.getState().readImageReturnProjects(projectId, target.ownerId);
                    checkSession();
                    validateRemixImageReturnSnapshots(snapshots, target, updatedAt);
                };
                await revalidate();
                if (canceled) return;
                const claimed = await consumeRemixImageReturn(id, projectId);
                if (canceled) return;
                if (!claimed || JSON.stringify(claimed) !== JSON.stringify(handoff)) {
                    returnBaselineRef.current = null;
                    throw new Error("回传结果已被使用或发生变化，请重新打开项目");
                }
                await revalidate();
                if (canceled) return;
                const scope = remixImageScope();
                const project = useCanvasStore.getState().projects.find(item => item.id === projectId);
                if (!project || project.loaded === false) throw new Error("原画布项目已不可用");
                validateRemixImageTarget({ ...scope, nodes: project.nodes, connections: project.connections }, target);
                const next = forkRemixImageReturn({ ...scope, target, selected, newRunId: nanoid() });
                updateProject(projectId, { nodes: next.nodes, connections: next.connections });
                nodesRef.current = next.nodes;
                connectionsRef.current = next.connections;
                setNodes(next.nodes);
                setConnections(next.connections);
                selectMany([next.planNodeId]);
                showRemixPlan(next.planNodeId);
                message.success("已采用所选配图，请重新确认成品");
            } catch (error) {
                if (!canceled) {
                    // 不让失败回传页随后把已过期的编辑器快照自动写回。
                    returnBaselineRef.current = null;
                    message.warning(`${toErrorMessage(error, "无法采用回传图片")}。请重新打开画布，或在图片历史继续创作。`);
                }
            } finally {
                if (!canceled) {
                    const current = new URL(window.location.href);
                    if (current.pathname === url.pathname && current.searchParams.get("imageReturn") === id) {
                        current.searchParams.delete("imageReturn");
                        window.history.replaceState(window.history.state, "", current.pathname + current.search + current.hash);
                    }
                }
            }
        };
        void adopt();
        return () => { canceled = true; };
    }, [projectLoaded, projectId, remixImageScope, confirm, freshRun, updateProject, nodesRef, connectionsRef, setNodes, setConnections, selectMany, showRemixPlan, message]);

    const finalizingRuns = useRef(new Set<string>());
    const finalizeRemixRun = useCallback(async (runId: string) => {
        if (finalizingRuns.current.has(runId)) return;
        finalizingRuns.current.add(runId);
        try {
            const before = assertRemixRunStructure(nodesRef.current, connectionsRef.current, runId);
            const reviewed = (run: typeof before) => run.revision ? { ...run, approvedKey: remixApprovalKey(run) } : run;
            const finalKey = remixFinalKey(reviewed(before), nodesRef.current);
            if (!finalKey) throw new Error("请先审阅策划并完成全部配图");
            const run = await freshRun(runId);
            const owner = run.input.ownerId;
            const checkCurrent = () => {
                if (currentAccountId() !== owner) throw new Error("账号已切换，请重新确认");
                const latest = assertRemixRunStructure(nodesRef.current, connectionsRef.current, runId);
                if (finalKey !== remixFinalKey(reviewed(latest), nodesRef.current)) throw new Error("图文已变化，请重新确认");
            };
            checkCurrent();
            const images = collectPublishableRemixImages(nodesRef.current, runId);
            await archiveWork(owner, finalKey, {
                kind: "graphic",
                scene: run.input.original ? "marketing" : "remix",
                lineageId: projectId,
                source: { type: "canvas", id: projectId, title: currentProject?.title || "未命名画布" },
                projectId, projectTitle: currentProject?.title || "未命名画布", ...run.plan!.copy,
            }, images.map(image => ({ storageKey: image.metadata?.storageKey, content: image.metadata?.content })), checkCurrent);
            checkCurrent();
            setNodes(prev => prev.map(node => node.metadata?.remixRun?.id === runId && remixFinalKey(reviewed(node.metadata.remixRun), prev) === finalKey
                ? { ...node, metadata: { ...node.metadata, remixRun: { ...reviewed(node.metadata.remixRun), finalKey } } } : node));
            message.success("已定稿并保存到我的作品");
        } catch (error) {
            message.error(toErrorMessage(error, "定稿失败"));
        } finally {
            finalizingRuns.current.delete(runId);
        }
    }, [connectionsRef, currentProject?.title, freshRun, message, nodesRef, projectId, setNodes]);

    useEffect(() => {
        const next = reconcileSourcePublishNodes(nodes, connections);
        if (next.nodes === nodes && next.connections === connections) return;
        nodesRef.current = next.nodes;
        connectionsRef.current = next.connections;
        setNodes(next.nodes);
        setConnections(next.connections);
    }, [connections, connectionsRef, nodes, nodesRef, setConnections, setNodes]);

    const generateRemixRun = useCallback(async (runId: string): Promise<RemixRunGenerationResult> => {
        const unavailable = (text: string, nodeIds: string[]): RemixRunGenerationResult => ({
            status: "unavailable", total: nodeIds.length, completed: 0, failed: 0, failedNodeIds: [], nodeIds, completedNodeIds: [], message: text,
        });
        let targetNodeIds: string[] = [];
        try {
            const run = findRemixRunNode(nodesRef.current, runId)?.metadata?.remixRun;
            if (!run) {
                const result = unavailable("复刻运行不存在或已删除", []);
                message.warning(result.message!);
                return result;
            }
            const blockedReason = remixBatchResumeBlockReason(run, nodesRef.current);
            targetNodeIds = remixBatchGenerationNodeIds(run, nodesRef.current);
            if (blockedReason || !targetNodeIds.length) {
                const result = unavailable(blockedReason || "没有可生成的复刻配图，请先检查已提交任务或状态未知的节点", targetNodeIds);
                message.warning(result.message!);
                return result;
            }
            const retrying = remixBatchRetryNodeIds(run, nodesRef.current).length > 0;
            return await startBatch(targetNodeIds, { label: retrying ? "重试复刻失败项" : "复刻配图", overwrite: true, resume: run.batch && !retrying ? run.batch : undefined });
        } catch (error) {
            const text = toErrorMessage(error, "复刻配图生成失败");
            message.error(text);
            return unavailable(text, targetNodeIds);
        }
    }, [message, nodesRef, startBatch]);

    useEffect(() => {
        if (!projectLoaded) return;
        if (location.hash === "#original" && !nodes.length) {
            const key = `marketing-original:${projectId}`;
            window.history.replaceState(window.history.state, "", location.pathname + location.search);
            void (async () => {
                const setup = readOriginalSetup(sessionStorage.getItem(key), currentAccountId());
                await planRemix("", "", [], undefined, setup);
                sessionStorage.removeItem(key);
            })().catch(async error => {
                if (nodesRef.current.length) {
                    sessionStorage.removeItem(key);
                    message.error(toErrorMessage(error, "营销策划失败"));
                    return;
                }
                if (await confirm({ title: "未能开始营销策划", description: toErrorMessage(error, "请检查创作需求与模型配置"), confirmText: "返回品牌知识库", cancelText: "留在画布" })) router.push("/marketing");
            });
            return;
        }
        if (location.hash !== "#remix" || nodes.length !== 1) return;
        const source = nodes[0];
        if (source.type !== CanvasNodeType.Source || source.metadata?.sourceStatus !== "success") return;
        window.history.replaceState(window.history.state, "", location.pathname + location.search);
        void planRemix(source.id).catch(error => message.error(toErrorMessage(error, "复刻策划失败")));
    }, [projectLoaded, projectId, nodes, nodesRef, planRemix, message, confirm, router]);

    const handleRemixWithAgent = useCallback((sourceId: string) => {
        closeOverlay();
        const skills = chatSessions.find((session) => session.id === activeChatId)?.activeSkills || [];
        void planRemix(sourceId, "", skills).then(async (result) => {
            if (result && resolvedAgentConfig.autoGenerateMedia) await generateRemixRun(result.runId);
        }).catch((error) => message.error(toErrorMessage(error, "复刻策划失败")));
    }, [activeChatId, chatSessions, closeOverlay, generateRemixRun, message, planRemix, resolvedAgentConfig.autoGenerateMedia]);

    const batchTargetCount = useMemo(() => collectBatchTargetNodeIds(nodes, selectedNodeIds).length, [nodes, selectedNodeIds]);

    const handleBatchGenerateSelected = useCallback(() => {
        const ids = collectBatchTargetNodeIds(nodesRef.current, selectedNodeIdsRef.current);
        void startBatch(ids);
    }, [selectedNodeIdsRef, startBatch]);

    const handleStopBatch = useCallback(() => {
        void stopBatch();
    }, [stopBatch]);

    const handleFontSizeChange = useCallback((nodeId: string, fontSize: number) => {
        setNodes((prev) => prev.map((node) => (node.id === nodeId ? { ...node, metadata: { ...node.metadata, fontSize } } : node)));
    }, []);

    function insertAssetAt(payload: InsertAssetPayload, position?: Position, nodeId?: string) {
        const center = position || screenToCanvas((containerRef.current?.getBoundingClientRect().left || 0) + size.width / 2, (containerRef.current?.getBoundingClientRect().top || 0) + size.height / 2);
        if (payload.kind === "text") {
            createNode(CanvasNodeType.Text, position, payload.content, nodeId);
            return;
        }
        if (payload.kind === "video") {
            const spec = NODE_DEFAULT_SIZE[CanvasNodeType.Video];
            const id = nodeId || nanoid();
            const nextSize = fitNodeSize(payload.width || spec.width, payload.height || spec.height, VIDEO_NODE_MAX_WIDTH, VIDEO_NODE_MAX_HEIGHT);
            setNodes((prev) => [...prev, { id, type: CanvasNodeType.Video, title: payload.title, position: { x: center.x - nextSize.width / 2, y: center.y - nextSize.height / 2 }, width: nextSize.width, height: nextSize.height, metadata: { content: payload.url, storageKey: payload.storageKey, status: NODE_STATUS_SUCCESS, naturalWidth: payload.width, naturalHeight: payload.height } }]);
            selectOnly(id);
            setSelectedConnectionId(null);
            return;
        }
        if (payload.kind === "audio") {
            const spec = NODE_DEFAULT_SIZE[CanvasNodeType.Audio];
            const id = nodeId || nanoid();
            setNodes((prev) => [...prev, { id, type: CanvasNodeType.Audio, title: payload.title, position: { x: center.x - spec.width / 2, y: center.y - spec.height / 2 }, width: spec.width, height: spec.height, metadata: { content: payload.url, storageKey: payload.storageKey, status: NODE_STATUS_SUCCESS, bytes: payload.bytes, mimeType: payload.mimeType || "audio/mpeg", durationMs: payload.durationMs } }]);
            selectOnly(id);
            setSelectedConnectionId(null);
            return;
        }
        return insertAssistantImage({ id: nodeId || nanoid(), prompt: payload.title, dataUrl: payload.dataUrl, storageKey: payload.storageKey, source: payload.source }, position, nodeId);
    }

    const insertAssetAtRef = useRef(insertAssetAt);
    const handleDrop = useCallback(
        (event: ReactDragEvent<HTMLDivElement>) => {
            event.preventDefault();
            const payload = draggedAssetPayloadRef.current;
            if (event.dataTransfer.getData(CANVAS_ASSET_DRAG_TYPE) && payload) {
                void insertAssetAtRef.current(payload, screenToCanvas(event.clientX, event.clientY));
                return;
            }
            const files = Array.from(event.dataTransfer.files).filter((item) => item.type.startsWith("image/") || item.type.startsWith("video/") || isAudioFile(item));
            if (!files.length) return;
            const pos = screenToCanvas(event.clientX, event.clientY);
            files.forEach((item, index) => {
                const nextPosition = { x: pos.x + index * 48, y: pos.y + index * 48 };
                void (isAudioFile(item)
                    ? createAudioFileNode(item, nextPosition)
                    : item.type.startsWith("video/") ? createVideoFileNode(item, nextPosition) : createImageFileNode(item, nextPosition, files.length === 1));
            });
        },
        [createAudioFileNode, createImageFileNode, createVideoFileNode, screenToCanvas],
    );

    const pasteAssistantImage = useCallback(
        (file: File) => {
            const position = screenToCanvas((containerRef.current?.getBoundingClientRect().left || 0) + size.width / 2, (containerRef.current?.getBoundingClientRect().top || 0) + size.height / 2);
            void createImageFileNode(file, position);
            message.success("已从剪切板添加图片");
        },
        [createImageFileNode, message, screenToCanvas, size.height, size.width],
    );

    const handleAssistantSessionsChange = useCallback((sessions: CanvasAssistantSession[], activeId: string | null) => {
        setChatSessions(sessions);
        setActiveChatId(activeId);
    }, []);

    const handleAgentConfigChange = useCallback((patch: Partial<CanvasAgentConfig>) => {
        setAgentConfig((current) => ({ ...(current || resolvedAgentConfig), ...patch }));
    }, [resolvedAgentConfig]);

    const startTitleEditing = useCallback(() => {
        setTitleDraft(currentProject?.title || "未命名画布");
        setTitleEditing(true);
    }, [currentProject?.title]);

    const finishTitleEditing = useCallback(() => {
        const nextTitle = titleDraft.trim();
        if (nextTitle) renameProject(projectId, nextTitle);
        setTitleEditing(false);
    }, [projectId, renameProject, titleDraft]);

    const preventCanvasContextMenu = useCallback((event: ReactMouseEvent) => {
        if ((event.target as HTMLElement).closest("[data-node-id]")) return;
        event.preventDefault();
        setContextMenu(null);
    }, [setContextMenu]);

    const { getCanvasAgentContext, executeCanvasAgentAction, beginCanvasAgentBatch, endCanvasAgentBatch } = useCanvasAgentExecutor({
        projectId,
        projectTitle: currentProject?.title || "未命名画布",
        nodesRef,
        connectionsRef,
        selectedNodeIdsRef,
        setNodes,
        setConnections,
        agentEffectiveConfig,
        autoGenerateMedia: resolvedAgentConfig.autoGenerateMedia,
        isAiConfigReady,
        getCanvasCenter,
        handleGenerateNode,
        generateRemixRun,
        handleExpandSource,
        planRemix,
        freshRun,
        selectMany,
        setSelectedConnectionId,
        deleteNodes,
        deleteConnection,
        createGroupFromSelection,
        renameProject,
        updateProject,
    });

    const insertAssistantImage = useCallback(
        async (image: CanvasAssistantImage, position?: Position, nodeId?: string) => {
            const storedImage = { url: image.dataUrl || await resolveImageUrl(image.storageKey), storageKey: image.storageKey || "", width: 1, height: 1, bytes: 0, mimeType: "image/png" };
            const meta = storedImage.width === 1 && storedImage.height === 1 ? await readImageMeta(storedImage.url) : storedImage;
            const config = fitNodeSize(meta.width, meta.height);
            const center = position || screenToCanvas((containerRef.current?.getBoundingClientRect().left || 0) + size.width / 2, (containerRef.current?.getBoundingClientRect().top || 0) + size.height / 2);
            const id = nodeId || nanoid();
            const node: CanvasNodeData = {
                id,
                type: CanvasNodeType.Image,
                title: image.prompt.slice(0, 32) || "Generated Image",
                position: { x: center.x - config.width / 2, y: center.y - config.height / 2 },
                width: config.width,
                height: config.height,
                metadata: { ...imageMetadata({ ...storedImage, width: meta.width, height: meta.height }), prompt: image.prompt },
            };

            setNodes((prev) => [...prev, node]);
            selectOnly(id);
            setSelectedConnectionId(null);
            openOverlay({ kind: "prompt", nodeId: id });
        },
        [openOverlay, screenToCanvas, size.height, size.width, selectOnly, setSelectedConnectionId],
    );

    useLayoutEffect(() => {
        insertAssetAtRef.current = insertAssetAt;
    });

    useEffect(() => {
        if (!projectLoaded || consumedAgentRequestProjectRef.current === projectId) return;
        const request = useCanvasStore.getState().projects.find((project) => project.id === projectId)?.pendingAgentRequest;
        if (!request) return;
        consumedAgentRequestProjectRef.current = projectId;

        void (async () => {
            const center = getCanvasCenter();
            const references: CanvasAssistantReference[] = [];
            for (const [index, asset] of request.assets.entries()) {
                let payload = asset.payload;
                if (payload.kind === "image" && payload.storageKey) {
                    const dataUrl = await resolveImageUrl(payload.storageKey, payload.dataUrl);
                    payload = { ...payload, dataUrl };
                } else if ((payload.kind === "video" || payload.kind === "audio") && payload.storageKey) {
                    const url = await resolveMediaUrl(payload.storageKey, payload.url);
                    payload = { ...payload, url };
                }
                const position = { x: center.x + (index - (request.assets.length - 1) / 2) * 360, y: center.y };
                await insertAssetAtRef.current(payload, position, asset.nodeId);
                references.push(
                    payload.kind === "image"
                        ? { ...asset.reference, dataUrl: payload.dataUrl }
                        : payload.kind === "video" || payload.kind === "audio"
                            ? { ...asset.reference, url: payload.url }
                            : asset.reference,
                );
            }
            updateProject(projectId, { pendingAgentRequest: undefined });
            setInitialAgentRequest({ prompt: request.prompt, references, skills: request.skills });
        })().catch((error) => {
            consumedAgentRequestProjectRef.current = null;
            message.error(toErrorMessage(error, "首页素材插入失败"));
        });
    }, [getCanvasCenter, message, projectId, projectLoaded, updateProject]);
    const handleAssetInsert = useCallback(
        (payload: InsertAssetPayload) => {
            const position = assetInsertPositionRef.current || undefined;
            assetInsertPositionRef.current = null;
            void insertAssetAtRef.current(payload, position);
            setAssetPickerOpen(false);
            if (typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches) {
                setSidePanel((current) => ({ ...current, open: false }));
            }
        },
        [setAssetPickerOpen],
    );

    const focusNode = useCallback(
        (nodeId: string) => {
            const node = nodesRef.current.find((item) => item.id === nodeId);
            if (!node) return;
            const rootId = node.metadata?.batchRootId;
            if (rootId && !nodesRef.current.find((item) => item.id === rootId)?.metadata?.imageBatchExpanded) {
                toggleBatchExpanded(rootId);
            }
            selectOnly(node.id);
            setSelectedConnectionId(null);
            fitNodesToView([node]);
        },
        [fitNodesToView, toggleBatchExpanded, selectOnly, setSelectedConnectionId],
    );

    const applyFilmQuickAction = useCallback((result: FilmCommandResult) => {
        if ("error" in result) {
            message.warning(result.error);
            return;
        }
        setNodes(result.nodes);
        setConnections(result.connections);
        selectOnly(result.nodeId);
        setSelectedConnectionId(null);
        const target = result.nodes.find((node) => node.id === result.nodeId);
        if (target) fitNodesToView([target]);
    }, [fitNodesToView, message, selectOnly, setConnections, setNodes, setSelectedConnectionId]);

    const selectFilmShot = useCallback((shotId: string) => {
        setActiveShotId(shotId);
        const entry = filmShots.find((item) => item.shot.id === shotId);
        if (entry) setActiveSceneId(entry.sceneId);
    }, [filmShots]);

    const selectFilmScene = useCallback((sceneId: string) => {
        setActiveSceneId(sceneId);
        const scene = filmScenes.find((item) => item.id === sceneId);
        setActiveShotId(scene?.shots[0]?.shot.id ?? null);
    }, [filmScenes]);

    const createFilmShot = useCallback((sceneId?: string) => {
        const target = sceneId ?? activeFilm.scene?.id;
        if (!target || target === "unassigned") return;
        const result = appendFilmShot(nodesRef.current, connectionsRef.current, target);
        if (!result) return;
        setNodes(result.nodes);
        setConnections(result.connections);
        setActiveSceneId(target);
        setActiveShotId(result.shotId);
    }, [activeFilm.scene?.id, connectionsRef, nodesRef, setConnections, setNodes]);

    const updateFilmShot = useCallback((nodeId: string, updater: (node: CanvasNodeData) => CanvasNodeData) => {
        setNodes((prev) => prev.map((node) => (node.id === nodeId ? updater(node) : node)));
    }, [setNodes]);

    const moveFilmShot = useCallback((shotId: string, targetSceneId: string, targetShotId: string | null, after: boolean) => {
        const result = moveFilmShotAcrossScenes(nodesRef.current, connectionsRef.current, shotId, targetSceneId, targetShotId, after);
        if (!result) return;
        setNodes(result.nodes);
        setConnections(result.connections);
        setActiveSceneId(targetSceneId);
        setActiveShotId(shotId);
    }, [connectionsRef, nodesRef, setConnections, setNodes]);

    const addFilmContext = useCallback((shotId: string, nodeId: string) => {
        const context = availableFilmContexts.find((item) => item.nodeId === nodeId);
        if (!context) return;
        const result = addFilmContextEdge(nodesRef.current, connectionsRef.current, nodeId, shotId, { role: context.role, source: "manual" });
        if ("error" in result) {
            message.warning(result.error);
            return;
        }
        setConnections(result.connections);
    }, [availableFilmContexts, connectionsRef, message, nodesRef, setConnections]);

    const removeFilmContext = useCallback((edgeId: string) => {
        setConnections((prev) => removeFilmContextEdge(prev, edgeId));
    }, [setConnections]);

    const updateFilmContext = useCallback((edgeId: string, patch: Partial<Omit<FilmContextEdgeData, "role">>) => {
        setConnections((prev) => updateFilmContextEdge(prev, edgeId, patch));
    }, [setConnections]);

    const openFilmScript = useCallback(() => {
        const script = nodesRef.current.find((node) => node.type === CanvasNodeType.FilmScript);
        if (!script) {
            message.warning("当前项目没有剧本节点");
            return;
        }
        setFilmInspectorNodeId(script.id);
    }, [message, nodesRef]);

    const editFilmAsset = useCallback((nodeId: string) => setFilmInspectorNodeId(nodeId), []);

    const viewFilmShotMedia = useCallback((node: CanvasNodeData) => setFilmMediaPreviewId(node.id), []);

    const closeFilmShotFocus = useCallback(() => setShotFocusOpen(false), []);

    const createFilmShotAsset = useCallback((shotId: string, kind: FilmShotContextCreatableKind) => {        const role = kind;
        const contextNodeType = {
            character: CanvasNodeType.FilmCharacter,
            location: CanvasNodeType.FilmLocation,
            prop: CanvasNodeType.FilmProp,
        }[role];
        const contextKey = {
            character: "filmCharacter",
            location: "filmLocation",
            prop: "filmProp",
        }[role];
        const count = nodesRef.current.filter((node) => node.type === contextNodeType).length;
        const node = placeFilmNodes(nodesRef.current, connectionsRef.current, [createCanvasNode(contextNodeType, getCanvasCenter(), {
            [contextKey]: { asset: createFilmAsset(kind, count + 1) },
        })])[0];
        const result = addFilmContextEdge([...nodesRef.current, node], connectionsRef.current, node.id, shotId, { role, source: "manual" });
        if ("error" in result) {
            message.warning(result.error);
            return;
        }
        setNodes((prev) => [...prev, node]);
        setConnections(result.connections);
        selectOnly(node.id);
        setSelectedConnectionId(null);
        setFilmInspectorNodeId(node.id);
    }, [connectionsRef, getCanvasCenter, message, nodesRef, selectOnly, setConnections, setFilmInspectorNodeId, setSelectedConnectionId, setNodes]);

    const locateFilmShotInBoard = useCallback((shotId: string) => {
        selectFilmShot(shotId);
        setStudioView("board");
        setShotFocusOpen(false);
        window.setTimeout(() => focusNode(shotId), 80);
    }, [focusNode, selectFilmShot]);

    const locateFilmAssetInBoard = useCallback((nodeId: string) => {
        setStudioView("board");
        window.setTimeout(() => focusNode(nodeId), 80);
    }, [focusNode]);

    const undoFilmScriptParse = useCallback((scriptNodeId: string) => {
        const scriptNode = nodesRef.current.find((node) => node.id === scriptNodeId);
        if (!scriptNode) return;
        const result = undoFilmParseGraph(scriptNode, nodesRef.current, connectionsRef.current);
        if (!result) return;
        setNodes(result.nodes);
        setConnections(result.connections);
        nodesRef.current = result.nodes;
        connectionsRef.current = result.connections;
        message.success(scriptNode.metadata?.filmScript?.parseSnapshots?.at(-1)?.mode === "refresh" ? "已撤销上次来源刷新" : "已撤销上次导演分析");
    }, [connectionsRef, message, nodesRef, setConnections, setNodes]);

    const patchScriptAnalysis = useCallback((scriptNodeId: string, updater: (session: FilmAnalysisSession | undefined) => FilmAnalysisSession | undefined) => {
        setNodes((prev) => prev.map((node) => {
            if (node.id !== scriptNodeId || node.type !== CanvasNodeType.FilmScript) return node;
            const session = node.metadata?.filmScript?.analysis;
            const next = updater(session);
            return next === session ? node : patchFilmScriptNode(node, { analysis: next });
        }));
    }, [setNodes]);

    const persistAnalysisDraft = useCallback((pending: { scriptNodeId: string; draft: FilmAnalysisSessionDraft }) => {
        patchScriptAnalysis(pending.scriptNodeId, (current) => current ? patchFilmAnalysisSession(current, { draft: pending.draft, status: "ready" }) : current);
    }, [patchScriptAnalysis]);

    const flushAnalysisDraft = useCallback(() => {
        if (analysisDraftTimerRef.current) {
            window.clearTimeout(analysisDraftTimerRef.current);
            analysisDraftTimerRef.current = null;
        }
        const pending = analysisDraftPendingRef.current;
        analysisDraftPendingRef.current = null;
        if (pending) persistAnalysisDraft(pending);
    }, [persistAnalysisDraft]);

    const openFilmAnalysis = useCallback((scriptNodeId: string) => {
        const scriptNode = nodesRef.current.find((node) => node.id === scriptNodeId && node.type === CanvasNodeType.FilmScript);
        const session = scriptNode?.metadata?.filmScript?.analysis;
        if (!scriptNode || !session?.draft) {
            message.info("还没有可继续确认的导演分析提案");
            return;
        }
        const proposal = buildFilmDirectorAnalysis(session.draft.episodes, session.draft.suggestions, scriptNode, nodesRef.current, connectionsRef.current, currentProject?.film, currentFilmAssetLibrary(), session.draft.structurePlan ?? session.structurePlan);
        session.warnings?.forEach((warning) => proposal.conflicts.push({ level: "warning", message: warning }));
        if (session.sceneErrors && Object.keys(session.sceneErrors).length) {
            proposal.sceneErrors = session.sceneErrors;
            proposal.conflicts.push({ level: "warning", message: `${Object.keys(session.sceneErrors).length} 场分镜失败，可在镜头页单独重做。` });
        }
        analysisDraftRef.current = session.draft;
        if (analysisDraftTimerRef.current) {
            window.clearTimeout(analysisDraftTimerRef.current);
            analysisDraftTimerRef.current = null;
        }
        analysisDraftPendingRef.current = null;
        const nodes = nodesRef.current;
        const connections = connectionsRef.current;
        const plans = {
            merge: buildFilmAnalysisLandingGraph(session.draft.episodes, scriptNode, nodes, connections, "merge").plan,
            replace: buildFilmAnalysisLandingGraph(session.draft.episodes, scriptNode, nodes, connections, "replace").plan,
            append: planFilmAppendLanding(nodes, session.draft.episodes),
        };
        setAnalysisDialog({ scriptNodeId, proposal, expired: isFilmAnalysisExpired(session, scriptNode.metadata?.filmScript?.text || ""), plans });
    }, [connectionsRef, currentProject, message, nodesRef]);

    const closeAnalysisDialog = useCallback(() => {
        flushAnalysisDraft();
        analysisDraftRef.current = null;
        setAnalysisDialog(null);
    }, [flushAnalysisDraft]);

    const editFilmAnalysisDraft = useCallback((command: FilmAnalysisDraftCommand) => {
        if (!analysisDialog) return;
        const scriptNode = nodesRef.current.find((node) => node.id === analysisDialog.scriptNodeId && node.type === CanvasNodeType.FilmScript);
        const session = scriptNode?.metadata?.filmScript?.analysis;
        const base = analysisDraftRef.current ?? session?.draft;
        if (!scriptNode || !session?.draft || !base) return;
        const nextDraft = applyFilmAnalysisDraftCommand(base, command);
        if (nextDraft === base) return;
        analysisDraftRef.current = nextDraft;
        const proposal = buildFilmDirectorAnalysis(nextDraft.episodes, nextDraft.suggestions, scriptNode, nodesRef.current, connectionsRef.current, currentProject?.film, currentFilmAssetLibrary(), nextDraft.structurePlan ?? session.structurePlan);
        session.warnings?.forEach((warning) => proposal.conflicts.push({ level: "warning", message: warning }));
        if (session.sceneErrors && Object.keys(session.sceneErrors).length) {
            proposal.sceneErrors = session.sceneErrors;
            proposal.conflicts.push({ level: "warning", message: `${Object.keys(session.sceneErrors).length} 场分镜失败，可在镜头页单独重做。` });
        }
        setAnalysisDialog((prev) => prev && prev.scriptNodeId === scriptNode.id ? { ...prev, proposal } : prev);
        analysisDraftPendingRef.current = { scriptNodeId: scriptNode.id, draft: nextDraft };
        if (analysisDraftTimerRef.current) window.clearTimeout(analysisDraftTimerRef.current);
        analysisDraftTimerRef.current = window.setTimeout(() => {
            analysisDraftTimerRef.current = null;
            const pending = analysisDraftPendingRef.current;
            analysisDraftPendingRef.current = null;
            if (pending) persistAnalysisDraft(pending);
        }, 400);
    }, [analysisDialog, connectionsRef, currentProject, nodesRef, persistAnalysisDraft]);

    const runFilmDirectorAnalysis = useCallback(async (scriptNodeId: string) => {
        const scriptNode = nodesRef.current.find((node) => node.id === scriptNodeId && node.type === CanvasNodeType.FilmScript);
        const text = scriptNode?.metadata?.filmScript?.text || "";
        if (!scriptNode || !text.trim()) {
            message.warning("先在剧本节点填写正文");
            return;
        }
        if (analysisControllersRef.current.has(scriptNodeId)) return;
        const config = resolveModelConfig("text");
        if (!config) return;
        const controller = new AbortController();
        analysisControllersRef.current.set(scriptNodeId, controller);
        const presetOptions = useFilmAnalysisPresetStore.getState().options;
        const analysisOptions = {
            ...presetOptions,
            targetDuration: presetOptions.targetDuration ?? currentProject?.film?.targetDuration,
            directorStyleId: presetOptions.directorStyleId ?? currentProject?.film?.directorStyleId,
        };
        const started = createFilmAnalysisSession(scriptTextHash(text), analysisOptions);
        patchScriptAnalysis(scriptNodeId, () => started);
        const library = currentFilmAssetLibrary();
        let seedCharacters: Array<{ name: string; description?: string }> | undefined;
        const source = scriptNode.metadata?.filmScript?.source;
        if (source?.projectId) {
            try {
                if (!useScriptStore.getState().documents[source.projectId]) await loadScriptProject(source.projectId);
                const document = useScriptStore.getState().documents[source.projectId];
                seedCharacters = document?.characters.filter((character) => character.name.trim()).map((character) => ({
                    name: character.name.trim(),
                    description: [character.role, character.description].filter(Boolean).join("："),
                }));
            } catch {
                seedCharacters = undefined;
            }
        }
        try {
            const proposal = await requestFilmDirectorAnalysis(config, scriptNode, {
                pacing: analysisOptions.pacing,
                shotDensity: analysisOptions.shotDensity,
                targetDuration: analysisOptions.targetDuration,
                directorStyle: directorStyleFor(analysisOptions.directorStyleId),
                extractAssets: analysisOptions.extractAssets !== false,
                film: currentProject?.film,
                nodes: nodesRef.current,
                connections: connectionsRef.current,
                library,
                knownAssets: knownFilmAssets(library, nodesRef.current, currentProject?.film?.assetAliases),
                seedCharacters,
                signal: controller.signal,
                onStructure: (plan) => patchScriptAnalysis(scriptNodeId, (session) => session?.id === started.id ? patchFilmAnalysisSession(session, { structurePlan: plan, progress: { stage: "shots", done: 0, total: plan.scenes.length } }) : session),
                onProgress: (stage, done, total) => patchScriptAnalysis(scriptNodeId, (session) => session?.id === started.id ? patchFilmAnalysisSession(session, { progress: { stage, done, total } }) : session),
            });
            if (!proposal.totals.scenes) {
                patchScriptAnalysis(scriptNodeId, (session) => session?.id === started.id ? failFilmAnalysisSession(session, "AI 没有拆出有效场次") : session);
                message.warning("AI 没有拆出有效场次");
                return;
            }
            const warnings = proposal.conflicts.filter((conflict) => conflict.message.startsWith("资产提取")).map((conflict) => conflict.message);
            patchScriptAnalysis(scriptNodeId, (session) => session?.id === started.id ? patchFilmAnalysisSession(session, {
                status: "ready",
                draft: filmAnalysisDraftFromProposal(proposal),
                progress: undefined,
                error: undefined,
                warnings,
            }) : session);
            const toastKey = `film-analysis-ready-${started.id}`;
            message.success({
                key: toastKey,
                duration: 8,
                content: (
                    <span className="inline-flex items-center gap-3">
                        <span>导演分析已就绪 · {proposal.totals.scenes} 场 {proposal.totals.shots} 镜</span>
                        <button type="button" className="shrink-0 underline underline-offset-2" onClick={() => { message.destroy(toastKey); openFilmAnalysis(scriptNodeId); }}>打开</button>
                    </span>
                ),
            });
        } catch (error) {
            if (controller.signal.aborted) {
                const partial = error instanceof FilmAnalysisAbortedError ? error.proposal : undefined;
                patchScriptAnalysis(scriptNodeId, (session) => {
                    if (session?.id !== started.id) return session;
                    const cancelled = cancelFilmAnalysisSession(session, partial ? filmAnalysisDraftFromProposal(partial) : undefined);
                    return partial ? patchFilmAnalysisSession(cancelled, { warnings: ["资产提取已中止，继续确认后可单独重新分析。"] }) : cancelled;
                });
                message.info(partial ? "导演分析已中止，已完成的结构可继续确认" : "导演分析已中止");
                return;
            }
            const errorText = toErrorMessage(error, "导演分析失败");
            patchScriptAnalysis(scriptNodeId, (session) => session?.id === started.id ? failFilmAnalysisSession(session, errorText) : session);
            message.error(errorText);
        } finally {
            if (analysisControllersRef.current.get(scriptNodeId) === controller) analysisControllersRef.current.delete(scriptNodeId);
        }
    }, [connectionsRef, currentProject, message, nodesRef, openFilmAnalysis, patchScriptAnalysis, resolveModelConfig]);

    const retryFilmAnalysisScene = useCallback(async (structureSceneKey: string) => {
        const scriptNodeId = analysisDialog?.scriptNodeId;
        const scriptNode = scriptNodeId ? nodesRef.current.find((node) => node.id === scriptNodeId && node.type === CanvasNodeType.FilmScript) : undefined;
        const session = scriptNode?.metadata?.filmScript?.analysis;
        const plan = session?.structurePlan ?? session?.draft?.structurePlan;
        const planScene = plan?.scenes.find((scene) => `${scene.episodeTitle}::${scene.sceneName}` === structureSceneKey);
        if (!scriptNodeId || !scriptNode || !session?.draft || !plan || !planScene) {
            message.warning("缺少可重做的场次结构，请重新分析");
            return;
        }
        if (retryingSceneKey || analysisControllersRef.current.has(scriptNodeId)) return;
        const config = resolveModelConfig("text");
        if (!config) return;
        const controller = new AbortController();
        analysisControllersRef.current.set(scriptNodeId, controller);
        setRetryingSceneKey(structureSceneKey);
        try {
            const scene = await requestFilmSceneStoryboard(config, planScene, scriptSceneExcerpt(scriptNode.metadata?.filmScript?.text || "", planScene), {
                pacing: session.options.pacing,
                shotDensity: session.options.shotDensity,
                targetDuration: session.options.targetDuration,
                directorStyle: directorStyleFor(session.options.directorStyleId),
                signal: controller.signal,
            });
            const nextEpisodes = upsertFilmAnalysisScene(session.draft.episodes, plan, planScene, scene);
            const nextDraft = { ...session.draft, episodes: nextEpisodes };
            const nextErrors = { ...(session.sceneErrors ?? {}) };
            delete nextErrors[structureSceneKey];
            analysisDraftRef.current = nextDraft;
            if (analysisDraftTimerRef.current) {
                window.clearTimeout(analysisDraftTimerRef.current);
                analysisDraftTimerRef.current = null;
            }
            analysisDraftPendingRef.current = null;
            patchScriptAnalysis(scriptNodeId, (current) => current?.id === session.id ? patchFilmAnalysisSession(current, { draft: nextDraft, sceneErrors: Object.keys(nextErrors).length ? nextErrors : undefined, status: "ready" }) : current);
            const proposal = buildFilmDirectorAnalysis(nextEpisodes, nextDraft.suggestions, scriptNode, nodesRef.current, connectionsRef.current, currentProject?.film, currentFilmAssetLibrary(), plan);
            proposal.sceneErrors = Object.keys(nextErrors).length ? nextErrors : undefined;
            session.warnings?.forEach((warning) => proposal.conflicts.push({ level: "warning", message: warning }));
            if (Object.keys(nextErrors).length) proposal.conflicts.push({ level: "warning", message: `${Object.keys(nextErrors).length} 场分镜失败，可继续单独重做。` });
            setAnalysisDialog((prev) => prev && prev.scriptNodeId === scriptNodeId ? { ...prev, proposal } : prev);
            message.success("已重新分镜本场");
        } catch (error) {
            if (controller.signal.aborted) {
                message.info("已中止本场重做");
                return;
            }
            const errorText = toErrorMessage(error, "本场重新分镜失败");
            patchScriptAnalysis(scriptNodeId, (current) => current?.id === session.id ? patchFilmAnalysisSession(current, { sceneErrors: { ...(current.sceneErrors ?? {}), [structureSceneKey]: errorText } }) : current);
            setAnalysisDialog((prev) => prev ? { ...prev, proposal: { ...prev.proposal, sceneErrors: { ...(prev.proposal.sceneErrors ?? {}), [structureSceneKey]: errorText } } } : prev);
            message.error(errorText);
        } finally {
            if (analysisControllersRef.current.get(scriptNodeId) === controller) analysisControllersRef.current.delete(scriptNodeId);
            setRetryingSceneKey(null);
        }
    }, [analysisDialog, connectionsRef, currentProject, message, nodesRef, patchScriptAnalysis, resolveModelConfig, retryingSceneKey]);

    const syncFilmAnalysisAliases = useCallback(async (updates: Array<{ kind: FilmAssetSuggestionKind; libraryAssetId: string; name: string; aliases: string[] }>) => {
        const ok = await confirm({
            title: "同步别名到母版库？",
            description: `将把 ${updates.length} 项资产的新叫法合并进母版库别名；之后其他项目的导演分析会按这些别名复用同一资产。`,
            confirmText: "同步别名",
            stacked: true,
        });
        if (!ok) return;
        updates.forEach((update) => useFilmCastStore.getState().updateAsset(update.kind, update.libraryAssetId, { aliases: update.aliases }));
        const latest = useCanvasStore.getState().projects.find((project) => project.id === projectId);
        if (latest?.film) {
            const rules = [...(latest.film.assetAliases ?? [])];
            updates.forEach((update) => {
                const name = normalizeFilmAssetSuggestionName(update.name);
                const index = rules.findIndex((rule) => rule.kind === update.kind && normalizeFilmAssetSuggestionName(rule.name) === name);
                if (index >= 0) rules[index] = { ...rules[index], aliases: [...new Set([...rules[index].aliases, ...update.aliases])] };
                else rules.push({ kind: update.kind, name: update.name, aliases: update.aliases });
            });
            updateProject(projectId, { film: { ...latest.film, assetAliases: rules } });
        }
        message.success("已同步别名到母版库");
    }, [confirm, message, projectId, updateProject]);

    const applyDirectorAnalysis = useCallback((selection: FilmDirectorAnalysisSelection) => {
        if (!analysisDialog) return;
        if (analysisDraftTimerRef.current) {
            window.clearTimeout(analysisDraftTimerRef.current);
            analysisDraftTimerRef.current = null;
        }
        analysisDraftPendingRef.current = null;
        analysisDraftRef.current = null;
        const result = applyFilmDirectorAnalysis(nodesRef.current, connectionsRef.current, analysisDialog.proposal, selection);
        if ("error" in result) {
            message.warning(result.error);
            return;
        }
        const summary = {
            scenes: result.sceneCount,
            shots: result.shotCount,
            assets: result.createdAssetNodes.length,
            appliedAt: new Date().toISOString(),
            mode: selection.mode,
        };
        const nextNodes = result.nodes.map((node) => {
            if (node.id !== result.nodeId || node.type !== CanvasNodeType.FilmScript) return node;
            const session = node.metadata?.filmScript?.analysis;
            return session ? patchFilmScriptNode(node, { analysis: applyFilmAnalysisSession(session, summary) }) : node;
        });
        setNodes(nextNodes);
        setConnections(result.connections);
        setAnalysisDialog(null);
        setStudioView("board");
        const createdIds = result.createdNodes.map((node) => node.id);
        const previousSelection = new Set(selectedNodeIdsRef.current);
        selectMany(createdIds);
        window.setTimeout(() => fitNodesToView(nextNodes), 80);
        window.setTimeout(() => {
            const current = selectedNodeIdsRef.current;
            if (current.size === createdIds.length && createdIds.every((id) => current.has(id))) selectMany(previousSelection);
        }, 3000);
        const toastKey = `film-analysis-${result.nodeId}-${Date.now()}`;
        const selectedAssetKeys = new Set(selection.assetKeys);
        const aliasUpdates = analysisDialog.proposal.assets.items.flatMap((item) => {
            if (!item.libraryAsset || !selectedAssetKeys.has(item.key)) return [];
            const existingNames = new Set([item.libraryAsset.name, ...item.libraryAsset.aliases].map(normalizeFilmAssetSuggestionName));
            const extra = item.aliases.filter((alias) => alias.trim() && !existingNames.has(normalizeFilmAssetSuggestionName(alias)));
            const renamed = normalizeFilmAssetSuggestionName(item.name) !== normalizeFilmAssetSuggestionName(item.libraryAsset.name) ? [item.name] : [];
            if (!extra.length && !renamed.length) return [];
            return [{
                kind: item.kind,
                libraryAssetId: item.libraryAsset.id,
                name: item.libraryAsset.name,
                aliases: [...new Set([...item.libraryAsset.aliases, ...extra, ...renamed])],
            }];
        });
        if (aliasUpdates.length) void syncFilmAnalysisAliases(aliasUpdates);        const ruleUpdates = analysisDialog.proposal.assets.items
            .filter((item) => item.kind !== "costume" && selectedAssetKeys.has(item.key) && item.aliases.length)
            .map((item) => ({ kind: item.kind, name: item.name, aliases: item.aliases }));
        if (ruleUpdates.length) {
            const latest = useCanvasStore.getState().projects.find((project) => project.id === projectId);
            if (latest?.film) {
                const rules = [...(latest.film.assetAliases ?? [])];
                ruleUpdates.forEach((update) => {
                    const name = normalizeFilmAssetSuggestionName(update.name);
                    const index = rules.findIndex((rule) => rule.kind === update.kind && normalizeFilmAssetSuggestionName(rule.name) === name);
                    if (index >= 0) rules[index] = { ...rules[index], aliases: [...new Set([...rules[index].aliases, ...update.aliases])] };
                    else rules.push({ kind: update.kind, name: update.name, aliases: update.aliases });
                });
                updateProject(projectId, { film: { ...latest.film, assetAliases: rules } });
            }
        }
        const candidates = result.createdAssetNodes.flatMap((node) => {
            const kind = filmProjectAssetKind(node);
            const asset = filmContextAsset(node);
            return kind && asset ? [{ nodeId: node.id, kind, asset }] : [];
        });
        if (candidates.length) setLibrarySaveCandidates(candidates);
        message.success({
            key: toastKey,
            duration: 6,
            content: (
                <span className="inline-flex items-center gap-3">
                    <span>已写入 {result.sceneCount} 场 / {result.shotCount} 镜{result.createdAssetNodes.length ? `，新建 ${result.createdAssetNodes.length} 项资产` : ""}{result.boundCount ? `，关联 ${result.boundCount} 处提及` : ""}</span>
                    <button type="button" className="shrink-0 underline underline-offset-2" onClick={() => { message.destroy(toastKey); clearSelection(); undoFilmScriptParse(result.nodeId); }}>撤销</button>
                </span>
            ),
        });
    }, [analysisDialog, clearSelection, connectionsRef, fitNodesToView, message, nodesRef, projectId, selectMany, selectedNodeIdsRef, setConnections, setNodes, syncFilmAnalysisAliases, undoFilmScriptParse, updateProject]);

    const saveFilmLibraryCandidates = useCallback((selected: FilmLibrarySaveCandidate[]) => {
        const patched = selected.flatMap(({ nodeId, kind, asset }) => {
            useFilmCastStore.getState().saveAsset(kind, asset);
            const state = useFilmCastStore.getState();
            const list = kind === "character" ? state.characters : kind === "location" ? state.locations : state.props;
            const saved = findFilmLibraryEntry(list, asset);
            return saved ? [{ nodeId, libraryAssetId: saved.id }] : [];
        });
        if (patched.length) {
            setNodes((prev) => prev.map((node) => {
                const hit = patched.find((item) => item.nodeId === node.id);
                return hit ? updateFilmContextAssetNode(node, (asset) => ({ ...asset, sourceLibraryAssetId: hit.libraryAssetId })) : node;
            }));
        }
        setLibrarySaveCandidates(null);
        message.success(`已存入母版库 ${patched.length} 项`);
    }, [message, setNodes]);

    const importFilmScriptSource = useCallback(async (scriptNodeId: string, scriptProjectId: string) => {
        const result = await importScriptPublicationForFilm({ projectId: scriptProjectId, filmId: projectId });
        const nextNodes = nodesRef.current.map((node) => node.id === scriptNodeId ? patchFilmScriptNode(node, { text: result.text, source: result.source }) : node);
        nodesRef.current = nextNodes;
        setNodes(nextNodes);
        updateProject(projectId, { nodes: nextNodes });
        message.success("已导入剧本来源，可在来源卡片预览并刷新");
        return { projectId: scriptProjectId, publicationId: result.source.publicationId };
    }, [message, nodesRef, projectId, setNodes, updateProject]);

    const transferFilmScriptToProject = useCallback(async (scriptNodeId: string) => {
        const scriptNode = nodesRef.current.find((node) => node.id === scriptNodeId && node.type === CanvasNodeType.FilmScript);
        const text = scriptNode?.metadata?.filmScript?.text || "";
        if (!scriptNode || !text.trim()) {
            message.warning("先在剧本节点填写正文");
            return;
        }
        if (transferScriptRef.current) return;
        transferScriptRef.current = true;
        try {
            const document = scriptProjectFromText(text, `${currentProject?.title || "画布剧本"} 剧本`);
            const projectId = await useScriptStore.getState().importProject(document);
            await useScriptStore.getState().lockVersion(projectId, { scope: "project", label: "画布剧本转存" });
            const imported = await importFilmScriptSource(scriptNodeId, projectId);
            if (imported) message.success("已转存为剧本项目并发布回当前画布");
        } catch (error) {
            message.error(toErrorMessage(error, "转存剧本项目失败"));
        } finally {
            transferScriptRef.current = false;
        }
    }, [currentProject, importFilmScriptSource, message, nodesRef]);

    const handleFilmScriptAction = useCallback((scriptNodeId: string, action: FilmScriptAction) => {
        if (action === "analyze") {
            void runFilmDirectorAnalysis(scriptNodeId);
            return;
        }
        if (action === "cancel") {
            analysisControllersRef.current.get(scriptNodeId)?.abort();
            return;
        }
        if (action === "open") {
            openFilmAnalysis(scriptNodeId);
            return;
        }
        if (action === "undo") {
            undoFilmScriptParse(scriptNodeId);
            return;
        }
        if (action === "transfer") {
            void transferFilmScriptToProject(scriptNodeId);
            return;
        }
        setFilmInspectorNodeId(scriptNodeId);
    }, [openFilmAnalysis, runFilmDirectorAnalysis, transferFilmScriptToProject, undoFilmScriptParse]);

    const openFilmShotVersions = useCallback((shotId: string, kind: FilmVersionKind) => {
        const shot = selectFilmVersionShots(nodesRef.current, connectionsRef.current, kind, { minVersions: 1 }).find((item) => item.shotId === shotId);
        if (!shot) {
            message.info("当前镜头还没有可管理的版本");
            return;
        }
        setVersionRoom({ mode: "compare", kind, activeShotId: shotId, picks: {} });
    }, [connectionsRef, message, nodesRef]);

    const openVersionBatch = useCallback(() => {
        const image = selectFilmVersionShots(nodesRef.current, connectionsRef.current, "image", { minVersions: 2 });
        const video = selectFilmVersionShots(nodesRef.current, connectionsRef.current, "video", { minVersions: 2 });
        const kind: FilmVersionKind = image.length ? "image" : "video";
        const shots = kind === "image" ? image : video;
        if (!shots.length) {
            message.info("还没有多版本镜头");
            return;
        }
        setVersionRoom({ mode: "batch", kind, activeShotId: shots[0]?.shotId ?? null, picks: {} });
    }, [connectionsRef, message, nodesRef]);

    const changeVersionRoomMode = useCallback((mode: "compare" | "batch") => {
        if (!versionRoom) return;
        const shots = selectFilmVersionShots(nodesRef.current, connectionsRef.current, versionRoom.kind, { minVersions: mode === "batch" ? 2 : 1 });
        if (!shots.length) {
            message.info(mode === "batch" ? "还没有多版本镜头可批量挑选" : "当前类型没有可管理的版本");
            return;
        }
        setVersionRoom({ ...versionRoom, mode, activeShotId: shots[0]?.shotId ?? null });
    }, [connectionsRef, message, nodesRef, versionRoom]);

    const changeVersionRoomKind = useCallback((kind: FilmVersionKind) => {
        if (!versionRoom) return;
        const shots = selectFilmVersionShots(nodesRef.current, connectionsRef.current, kind, { minVersions: versionRoom.mode === "batch" ? 2 : 1 });
        if (!shots.length) {
            message.info(`当前镜头没有${kind === "image" ? "分镜图" : "视频"}版本`);
            return;
        }
        setVersionRoom({ ...versionRoom, kind, activeShotId: shots[0]?.shotId ?? null, picks: {} });
    }, [connectionsRef, message, nodesRef, versionRoom]);

    const setFilmVersionCurrent = useCallback((shotId: string, kind: FilmVersionKind, versionId: string) => {
        if (!shotId || !versionId) return;
        setNodes((prev) => applyFilmVersionSelections(prev, [{ shotId, kind, versionId }]));
    }, [setNodes]);

    const pickFilmVersion = useCallback((shotId: string, versionId: string) => {
        setVersionRoom((prev) => {
            if (!prev) return prev;
            const picks = { ...prev.picks };
            if (picks[shotId] === versionId) delete picks[shotId];
            else picks[shotId] = versionId;
            return { ...prev, picks };
        });
    }, []);

    const applyFilmVersionPicks = useCallback(() => {
        if (!versionRoom) return;
        const selections = Object.entries(versionRoom.picks).map(([shotId, versionId]) => ({ shotId, kind: versionRoom.kind, versionId }));
        if (!selections.length) return;
        setNodes((prev) => applyFilmVersionSelections(prev, selections));
        setVersionRoom(null);
        message.success(`已应用 ${selections.length} 镜最佳版本`);
    }, [message, setNodes, versionRoom]);

    const closeVersionRoom = useCallback(() => setVersionRoom(null), []);

    const refreshFilmPublication = useCallback(async (scriptProjectId: string, publicationId: string, expectedHash: string) => {
        const publication = await applyScriptPublicationRefresh(scriptProjectId, publicationId, expectedHash);
        const film = useCanvasStore.getState().projects.find((project) => project.id === publication.filmProjectId);
        if (!film) throw new Error("影视项目不存在");
        setNodes(film.nodes);
        setConnections(film.connections);
        nodesRef.current = film.nodes;
        connectionsRef.current = film.connections;
        message.success("影视画布已刷新");
    }, [connectionsRef, message, nodesRef, setConnections, setNodes]);

    const runFilmConsistencyReview = useCallback(async () => {
        const latestProject = useCanvasStore.getState().projects.find((project) => project.id === projectId);
        if (!latestProject?.film) return;
        const input = selectFilmReviewInput(nodesRef.current, connectionsRef.current, latestProject.film, latestProject.title, filmCostumes);
        if (!input.shots.length) {
            message.warning("还没有镜头，先拆镜或手动添加");
            return;
        }
        const config = resolveModelConfig("text");
        if (!config) return;
        setConsistencyReviewing(true);
        try {
            const fingerprint = filmReviewFingerprint(input);
            const review = await requestFilmConsistencyReview(config, input);
            const latest = useCanvasStore.getState().projects.find((item) => item.id === projectId);
            if (!latest?.film) return;
            updateProject(projectId, { film: { ...latest.film, consistencyReview: { ...review, graphFingerprint: fingerprint } } });
            message.success(review.issues.length ? `一致性检查完成：${review.issues.length} 条问题` : "一致性检查完成：未发现问题");
        } catch (error) {
            message.error(toErrorMessage(error, "一致性检查失败"));
        } finally {
            setConsistencyReviewing(false);
        }
    }, [connectionsRef, filmCostumes, message, nodesRef, projectId, resolveModelConfig, updateProject]);

    const clearFilmConsistencyReview = useCallback(() => {
        const latest = useCanvasStore.getState().projects.find((project) => project.id === projectId);
        if (!latest?.film) return;
        updateProject(projectId, { film: { ...latest.film, consistencyReview: undefined } });
    }, [projectId, updateProject]);

    const generateFilmShotImage = useCallback(async (shotId: string) => {
        const node = nodesRef.current.find((item) => item.id === shotId);
        const payload = node?.metadata?.filmShot;
        if (!node || !payload) return;
        if (!(payload.prompt || payload.description).trim()) {
            message.warning("先填写画面描述或提示词");
            return;
        }
        if (node.metadata?.status === "loading") return;
        const config = resolveModelConfig("image");
        if (!config) return;
        const imageConfig = {
            ...config,
            count: "1",
            size: normalizeFilmAspect(currentProject?.film?.aspect),
        } as SeedableImageConfig;
        const context = buildFilmShotGenerationFromGraph(nodesRef.current, connectionsRef.current, shotId, {
            medium: "image",
            maxReferences: FILM_IMAGE_REFERENCE_LIMIT,
            costumes: filmCostumes,
            stylePresetId: currentProject?.film?.stylePresetId,
            directorStyleId: currentProject?.film?.directorStyleId,
        });
        if (!context) return;
        const { images, missingReferenceIds } = await loadFilmShotGenerationReferences(context);
        const generationContext = { ...context, missingReferenceIds };
        const clientTaskId = `client_film_shot_image_${nanoid()}`;
        const startedAt = Date.now();
        setNodes((prev) => prev.map((item) => item.id === shotId && item.metadata?.filmShot ? {
            ...item,
            metadata: {
                ...item.metadata,
                status: "loading",
                clientTaskId,
                imageTaskId: clientTaskId,
                imageTaskResultId: undefined,
                startedAt,
                progress: 0,
                errorDetails: undefined,
                filmShotTaskKind: "image",
                filmShot: {
                    ...item.metadata.filmShot,
                    errorMessage: "",
                    lastFailedTaskKind: undefined,
                    pendingTask: { kind: "image", id: clientTaskId, startedAt, generationContext },
                },
            },
        } : item));
        try {
            const task = await submitNodeTask(shotId, clientTaskId, (signal, onServerTask) => createCanvasImageTask(imageConfig, generationContext.prompt, images, {
                signal,
                onServerTask,
                nodeId: shotId,
                sourceId: projectId,
                clientTaskId,
            }), undefined, { prompt: generationContext.prompt, model: imageConfig.model, size: imageConfig.size });
            if (!isNodeTaskActive(shotId, clientTaskId)) return;
            setNodes((prev) => applyFilmShotImageTaskUpdate(prev, shotId, task, clientTaskId));
        } catch (error) {
            if (!isNodeTaskActive(shotId, clientTaskId)) return;
            const errorDetails = toErrorMessage(error, "分镜图生成失败");
            setNodes((prev) => applyFilmShotImageTaskUpdate(prev, shotId, {
                id: clientTaskId,
                status: "failed",
                error: { message: errorDetails },
            } as CanvasImageTask, clientTaskId));
            message.error(errorDetails);
        }
    }, [connectionsRef, currentProject?.film?.aspect, currentProject?.film?.directorStyleId, currentProject?.film?.stylePresetId, filmCostumes, isNodeTaskActive, message, nodesRef, projectId, resolveModelConfig, setNodes, submitNodeTask]);

    const stopFilmShotImage = useCallback(async (shotId: string) => {
        await handleStopNode(shotId);
        setNodes((prev) => prev.map((item) => item.id === shotId && item.metadata?.filmShot ? {
            ...item,
            metadata: {
                ...item.metadata,
                filmShot: { ...item.metadata.filmShot, pendingTask: undefined },
            },
        } : item));
    }, [handleStopNode, setNodes]);

    const generateFilmShotVideo = useCallback(async (shotId: string) => {
        const node = nodesRef.current.find((item) => item.id === shotId);
        const payload = node?.metadata?.filmShot;
        if (!node || !payload) return;
        if (!(payload.prompt || payload.description).trim()) {
            message.warning("先填写画面描述或提示词");
            return;
        }
        if (node.metadata?.status === "loading") return;
        const videoMode = filmVideoMode(payload);
        const frameBlockReason = filmVideoFrameBlockReason(videoMode, payload.firstFrame);
        if (frameBlockReason) {
            message.warning(frameBlockReason);
            return;
        }
        const config = resolveModelConfig("video");
        if (!config) return;
        const model = config.model || config.videoModel || "";
        const videoConfig: AiConfig = {
            ...config,
            size: filmVideoAspect(currentProject?.film?.aspect ?? "16:9", model),
            videoSeconds: String(clampFilmVideoDuration(payload.duration ?? 4, model)),
            ...(payload.negativePrompt ? { videoNegativePrompt: payload.negativePrompt } : {}),
        };
        const context = buildFilmShotGenerationFromGraph(nodesRef.current, connectionsRef.current, shotId, {
            medium: "video",
            maxReferences: filmVideoReferenceLimit(model),
            videoMode,
            includeStoryboard: videoMode === "reference",
            includePreviousShot: videoMode === "reference",
            costumes: filmCostumes,
            stylePresetId: currentProject?.film?.stylePresetId,
            directorStyleId: currentProject?.film?.directorStyleId,
        });
        if (!context) return;
        const { images, missingReferenceIds } = await loadFilmShotGenerationReferences(context);
        const generationContext = { ...context, missingReferenceIds };
        const input = filmVideoInput(videoMode, images, shotId);
        if (videoMode === "frames" && !input.firstFrame) {
            message.warning("首帧图片不可用，请重新选择");
            return;
        }
        const clientTaskId = `client_video_task_${nanoid()}`;
        const startedAt = Date.now();
        setNodes((prev) => prev.map((item) => item.id === shotId && item.metadata?.filmShot ? {
            ...item,
            metadata: {
                ...item.metadata,
                status: "loading",
                clientTaskId,
                startedAt,
                progress: 0,
                errorDetails: undefined,
                filmShotTaskKind: "video",
                filmShot: { ...item.metadata.filmShot, errorMessage: "", lastFailedTaskKind: undefined, pendingTask: undefined },
            },
        } : item));
        try {
            const task = await submitNodeTask(shotId, clientTaskId, (signal, onServerTask) =>
                createVideoGenerationTask(videoConfig, generationContext.prompt, input, undefined, {
                    clientTaskId,
                    source: "canvas",
                    sourceId: shotId,
                    onServerTask,
                    signal,
                }).then((created) => created.task), undefined, { prompt: generationContext.prompt, model: videoConfig.model, size: videoConfig.size, duration: Number(videoConfig.videoSeconds) || undefined });
            if (!isNodeTaskActive(shotId, clientTaskId)) return;
            const taskRef = filmVideoTaskRef(task);
            setNodes((prev) => prev.map((item) => item.id === shotId && item.metadata?.filmShot ? {
                ...item,
                metadata: {
                    ...item.metadata,
                    status: "loading",
                    clientTaskId,
                    startedAt,
                    progress: 0,
                    videoTaskVideoId: task.video_id,
                    filmShotTaskKind: "video",
                    filmShot: { ...item.metadata.filmShot, errorMessage: "", lastFailedTaskKind: undefined, pendingTask: { ...taskRef, generationContext } },
                },
            } : item));
        } catch (error) {
            if (!isNodeTaskActive(shotId, clientTaskId)) return;
            const errorDetails = toErrorMessage(error, "分镜视频生成失败");
            setNodes((prev) => prev.map((item) => item.id === shotId && item.metadata?.filmShot ? {
                ...item,
                metadata: {
                    ...item.metadata,
                    status: "error",
                    errorDetails,
                    clientTaskId: undefined,
                    filmShotTaskKind: undefined,
                    filmShot: { ...item.metadata.filmShot, errorMessage: errorDetails, lastFailedTaskKind: "video", pendingTask: undefined },
                },
            } : item));
            message.error(errorDetails);
        }
    }, [connectionsRef, currentProject?.film?.aspect, currentProject?.film?.directorStyleId, currentProject?.film?.stylePresetId, filmCostumes, isNodeTaskActive, message, nodesRef, resolveModelConfig, setNodes, submitNodeTask]);

    const stopFilmShotVideo = useCallback(async (shotId: string) => {
        await handleStopNode(shotId);
        setNodes((prev) => prev.map((item) => item.id === shotId && item.metadata?.filmShot ? {
            ...item,
            metadata: {
                ...item.metadata,
                filmShot: { ...item.metadata.filmShot, pendingTask: undefined },
            },
        } : item));
    }, [handleStopNode, setNodes]);

    const { updateFilmBeat, decomposeFilmBeat, generateFilmBeatPreview, stopFilmBeatTask, locateFilmBeatShots } = useFilmBeatTasks({
        projectId,
        nodesRef,
        connectionsRef,
        setNodes,
        resolveModelConfig,
        setStudioView,
        setShotFocusOpen,
        selectFilmShot,
        focusNode,
        fitNodesToView,
        stylePresetId: currentProject?.film?.stylePresetId,
        directorStyleId: currentProject?.film?.directorStyleId,
        message,
    });

    const handleFilmShotImage = useCallback((shotId: string) => {
        void generateFilmShotImage(shotId);
    }, [generateFilmShotImage]);

    const handleFilmShotVideo = useCallback((shotId: string) => {
        void generateFilmShotVideo(shotId);
    }, [generateFilmShotVideo]);

    const { batchState: filmShotBatchState, startBatch: startFilmShotBatch, stopBatch: stopFilmShotBatch } = useFilmShotBatch({
        nodesRef,
        connectionsRef,
        generate: (shotId, kind) => kind === "image" ? generateFilmShotImage(shotId) : generateFilmShotVideo(shotId),
        stop: async (shotId, kind) => {
            if (kind === "image") await stopFilmShotImage(shotId);
            else await stopFilmShotVideo(shotId);
        },
        ensureConfig: (kind) => Boolean(resolveModelConfig(kind)),
        resolveReferenceLimit: (kind) => kind === "image" ? FILM_IMAGE_REFERENCE_LIMIT : filmVideoReferenceLimit(effectiveConfig.videoModel || effectiveConfig.model),
        onQueueChange: updateFilmShotQueue,
        stylePresetId: currentProject?.film?.stylePresetId,
        directorStyleId: currentProject?.film?.directorStyleId,
        message,
    });

    const { state: filmAssetProductionState, start: startFilmAssetProduction, stop: stopFilmAssetProduction } = useFilmAssetProduction({
        nodesRef,
        connectionsRef,
        projectId,
        updateAsset: updateFilmAsset,
        onQueueChange: updateFilmAssetQueue,
        message,
    });

    useEffect(() => {
        const queue = currentProject?.film?.assetQueue;
        if (!filmMode || !projectLoaded || !queue) return;
        if (ownedAssetQueueIdsRef.current.has(queue.id)) return;
        if (filmAssetProductionState.running || filmAssetProductionPlan.totals.pending > 0) return;
        ownedAssetQueueIdsRef.current.add(queue.id);
        const remaining = queue.remainingNodeIds.filter((nodeId) => {
            const item = filmAssetProductionPlan.items.find((candidate) => candidate.nodeId === nodeId);
            return item && !item.ready && !item.pending && !item.blocked;
        });
        if (!remaining.length) {
            updateFilmAssetQueue(null);
            return;
        }
        message.info("已恢复资产生产队列");
        void startFilmAssetProduction(remaining, { id: queue.id, startedAt: queue.startedAt });
    }, [currentProject?.film?.assetQueue, filmAssetProductionPlan, filmAssetProductionState.running, filmMode, message, projectLoaded, startFilmAssetProduction, updateFilmAssetQueue]);

    useEffect(() => {
        const queue = currentProject?.film?.shotQueue;
        if (!filmMode || !projectLoaded || !queue) return;
        if (ownedShotQueueIdsRef.current.has(queue.id)) return;
        if (filmShotBatchState.running || filmShotQueueBusy) return;
        ownedShotQueueIdsRef.current.add(queue.id);
        const remaining = queue.remainingShotIds.filter((shotId) => {
            const payload = filmShots.find((entry) => entry.shot.id === shotId)?.shot.metadata?.filmShot;
            return queue.kind === "image"
                ? !(payload?.imageUrl || payload?.storageKey)
                : !(payload?.videoUrl || payload?.videoStorageKey);
        });
        if (!remaining.length) {
            updateFilmShotQueue(null);
            return;
        }
        message.info("已恢复镜头制作队列");
        void startFilmShotBatch(remaining, queue.kind, { resume: { id: queue.id, startedAt: queue.startedAt }, skipConfirm: true });
    }, [currentProject?.film?.shotQueue, filmMode, filmShotBatchState.running, filmShotQueueBusy, filmShots, message, projectLoaded, startFilmShotBatch, updateFilmShotQueue]);

    useEffect(() => () => {
        if (focusAnimationRef.current) cancelAnimationFrame(focusAnimationRef.current);
    }, [focusAnimationRef]);

    if (!projectLoaded) return <CanvasRefreshShell />;
    const activeFilmShotNode = activeFilm.shot?.shot ?? null;
    const activeFilmShotPayload = activeFilmShotNode?.metadata?.filmShot;
    const filmShotTaskKind = activeFilmShotNode?.metadata?.filmShotTaskKind;
    const filmShotBusy = activeFilmShotNode?.metadata?.status === "loading";
    const filmFailedTaskKind = activeFilmShotPayload?.lastFailedTaskKind ?? filmShotTaskKind;
    const filmImageGenerating = filmShotBusy && filmShotTaskKind === "image";
    const filmImageError = activeFilmShotNode?.metadata?.status === "error" && filmFailedTaskKind === "image"
        ? activeFilmShotNode.metadata.errorDetails || activeFilmShotPayload?.errorMessage || "分镜图生成失败"
        : null;
    const canGenerateFilmImage = Boolean(activeFilmShotNode && (activeFilmShotPayload?.prompt || activeFilmShotPayload?.description || "").trim() && !filmShotBusy);
    const filmVideoGenerating = filmShotBusy && filmShotTaskKind === "video";
    const filmVideoError = activeFilmShotNode?.metadata?.status === "error" && filmFailedTaskKind === "video"
        ? activeFilmShotNode.metadata.errorDetails || activeFilmShotPayload?.errorMessage || "分镜视频生成失败"
        : null;
    const filmVideoFrameError = filmVideoMode(activeFilmShotPayload) === "frames" ? filmVideoFrameBlockReason("frames", activeFilmShotPayload?.firstFrame) : "";
    const canGenerateFilmVideo = Boolean(activeFilmShotNode && (activeFilmShotPayload?.prompt || activeFilmShotPayload?.description || "").trim() && !filmVideoFrameError && !filmShotBusy);
    const comicStudio = comicMode && currentProject ? {
        project: currentProject,
        view: comicView,
        onViewChange: setComicView,
        onChangeProject: commitComicProject,
    } : undefined;

    const filmStudio: FilmDirectorBoardModel | undefined = filmMode ? {
        projectId,
        view: studioView,
        onViewChange: (view) => {
            setStudioView(view);
        },
        onArrangeBoard: arrangeFilm,
        shotFocusOpen,
        onOpenShotFocus: openFilmShotFocus,
        onCloseShotFocus: closeFilmShotFocus,
        previewOpen,
        previewShotIds,
        onOpenPreview: () => {
            setPreviewShotIds(null);
            setPreviewOpen(true);
        },
        onClosePreview: () => {
            setPreviewOpen(false);
            setPreviewShotIds(null);
        },
        shotGroups: {
            open: shotGroupsOpen,
            groups: filmShotGroups,
            onOpen: openShotGroups,
            onClose: () => setShotGroupsOpen(false),
            onCreate: createShotGroup,
            onRename: renameShotGroup,
            onDelete: deleteShotGroup,
            onSelect: selectShotGroup,
            onPreview: previewShotGroup,
            onProduce: produceShotGroup,
        },
        onSaveShotGroup: openShotGroups,
        aspect: currentProject?.film?.aspect ?? "16:9",
        scenes: filmScenes,
        shots: filmShots,
        activeSceneId: activeFilm.scene?.id ?? null,
        activeShot: activeFilm.shot,
        activeContexts: activeFilmContexts,
        contextsByShot: filmContextsByShot,
        contextLenses: filmContextLenses,
        versionRoom: versionRoom ? {
            mode: versionRoom.mode,
            kind: versionRoom.kind,
            shots: versionRoomShots,
            activeShotId: versionRoom.activeShotId,
            picks: versionRoom.picks,
            onModeChange: changeVersionRoomMode,
            onKindChange: changeVersionRoomKind,
            onSetCurrent: setFilmVersionCurrent,
            onPick: pickFilmVersion,
            onApply: applyFilmVersionPicks,
            onClose: closeVersionRoom,
        } : null,
        versionRoomCount,
        onOpenVersionCompare: (shotId, kind) => openFilmShotVersions(shotId, kind),
        onOpenVersionBatch: openVersionBatch,
        contextCenter: filmContextCenter,
        productionCenter: {
            open: productionOpen,
            plan: filmProductionPlan,
            initialAssetIds: productionAssetIds,
            initialShotIds: productionShotIds,
            initialKind: productionEntryKind,
            assetState: filmAssetProductionState,
            shotBatch: filmShotBatchState,
            onKindChange: setProductionShotKind,
            onStartAssets: (nodeIds) => {
                void startFilmAssetProduction(nodeIds);
            },
            onStopAssets: () => {
                void stopFilmAssetProduction();
            },
            onStartShots: (shotIds, kind) => {
                void startFilmShotBatch(shotIds, kind);
            },
            onStopShots: () => {
                void stopFilmShotBatch();
            },
            onLocate: (target, id) => {
                setProductionOpen(false);
                setProductionAssetIds(undefined);
                setProductionShotIds(undefined);
                setProductionEntryKind(undefined);
                if (target === "asset") locateFilmAssetInBoard(id);
                else locateFilmShotInBoard(id);
            },
            onClose: () => {
                setProductionOpen(false);
                setProductionAssetIds(undefined);
                setProductionShotIds(undefined);
                setProductionEntryKind(undefined);
            },
        },
        onOpenProduction: (options?: FilmProductionOpenOptions) => {
            setProductionAssetIds(options?.assetIds);
            setProductionShotIds(options?.shotIds);
            setProductionEntryKind(options?.kind ?? (options?.assetIds ? "asset" : undefined));
            if (options?.kind === "image" || options?.kind === "video") setProductionShotKind(options.kind);
            else if (currentProject?.film?.shotQueue?.kind) setProductionShotKind(currentProject.film.shotQueue.kind);
            setProductionOpen(true);
        },
        onCreateAsset: (kind) => {
            createFilmAssetNode(kind);
        },
        onImportAssetFromLibrary: (kind, entry) => {
            importFilmLibraryAsset(kind, entry);
        },
        onReplaceAssetFromLibrary: replaceFilmLibraryAsset,
        onLocateAsset: locateFilmAssetInBoard,
        shotBatch: filmShotBatchState,
        onStopShotBatch: () => {
            void stopFilmShotBatch();
        },
        consistencyReviewing,
        onRunConsistencyReview: () => {
            void runFilmConsistencyReview();
        },
        onClearConsistencyReview: clearFilmConsistencyReview,
        styleName: filmStyleName,
        onSceneChange: selectFilmScene,
        onSelectShot: selectFilmShot,
        onUpdateShot: updateFilmShot,
        onMoveShot: moveFilmShot,
        onCreateShot: createFilmShot,
        onLocateShot: locateFilmShotInBoard,
        imageGenerating: filmImageGenerating,
        imageError: filmImageError,
        taskProgress: activeFilmShotNode?.metadata?.progress ?? 0,
        canGenerateImage: canGenerateFilmImage,
        onGenerateImage: (shotId) => {
            void generateFilmShotImage(shotId);
        },
        onStopImage: (shotId) => {
            void stopFilmShotImage(shotId);
        },
        videoGenerating: filmVideoGenerating,
        videoError: filmVideoError,
        canGenerateVideo: canGenerateFilmVideo,
        onGenerateVideo: (shotId) => {
            void generateFilmShotVideo(shotId);
        },
        onStopVideo: (shotId) => {
            void stopFilmShotVideo(shotId);
        },
        availableContexts: availableFilmContexts,
        onAddContext: addFilmContext,
        onRemoveContext: removeFilmContext,
        onUpdateContext: updateFilmContext,
        onEditAsset: setFilmInspectorNodeId,
        onOpenScript: openFilmScript,
        onCreateShotAsset: createFilmShotAsset,
        onUpdateBeat: updateFilmBeat,
        onDecomposeBeat: (beatId) => {
            void decomposeFilmBeat(beatId);
        },
        onGenerateBeatPreview: (beatId) => {
            void generateFilmBeatPreview(beatId);
        },
        onStopBeatTask: stopFilmBeatTask,
        onLocateBeatShots: locateFilmBeatShots,
    } : undefined;
    const workspace: CanvasWorkspaceModel = {
        stage: {
            theme, nodes, selectedNodeIds, selectedImageCount, focusNode,
            addSelectedComicPages, handleUploadRequest, selectOnly,
            containerRef, viewport, canvasTool, backgroundMode, showConnections,
            alignmentGuides, focusAnimationRef, viewportRef, subscribeViewport, setViewport,
            setContextMenu, referencePickerNodeId, handleCanvasPointerDown, deselectCanvas,
            setNodeCreatePosition, screenToCanvas, preventCanvasContextMenu, handleDrop,
            connections, visibleConnections, nodeById, selectedConnectionId, relatedHighlight, selectionFocus,
            setSelectedConnectionId, clearSelection, setToolbarNodeId, connectingParams,
            mouseWorld, connectionTargetNodeId, visibleNodes, activeNodeId,
            referenceConnectedNodeIds, dialogNodeId, selectionBox, batchChildCountById,
            groupChildCountById, dropTargetGroupId, collapsingBatchIds, openingBatchIds,
            batchMotionById, showImageInfo, mentionReferencesByNodeId, canvasNow,
            configInputsById, publishInputsById, handleConfigNodeChange, closeOverlay, runningNodeId,
            connectedNodesByNodeId, videoFrameOptionsByNodeId, videoResourceOptionsByNodeId, handleNodePromptChange,
            handleRetryNode, handleGenerateNode, handleStopNode, disconnectNodeReference,
            startNodeReferenceSelection, setNodeImageSettingsOpen, openOverlay, togglePromptOverlay,
            nodesRef, handleNodePointerDown, nodeDraggingRef, setHoveredNodeId,
            handleConnectStart, handleKeyboardConnect, handleNodeResize, handleNodeContentChange,
            handleNodeTitleChange, toggleBatchExpanded, setBatchPrimary, selectNodeReference,
            pendingConnectionCreate, createConnectedNode, cancelPendingConnectionCreate, nodeCreatePosition,
            createNode, assetInsertPositionRef, setAssetPickerTab, setAssetPickerOpen,
            handleParseSource: async (nodeId, input) => {
                const result = await handleParseSource(nodeId, input);
                if (!result.ok && result.reason) message.error(result.reason);
            },
            handleCancelSourceParse: (nodeId) => {
                handleCancelSourceParse(nodeId);
            },
            handleRemixWithAgent,
            generateRemixRun, finalizeRemixRun, reviseRemixRun, openRemixImageWorkspace,
            projectLoaded, exitNodeReferenceSelection,
            filmMode, comic, onOpenComicWorkbench: () => setComicView("workbench"), filmSummaryOptions, applyFilmQuickAction,
            generateFilmShotImage: handleFilmShotImage,
            generateFilmShotVideo: handleFilmShotVideo,
            openFilmShotVersions,
            viewFilmShotMedia,
            openFilmShotFocus,
            openFilmScript,
            onFilmScriptAction: handleFilmScriptAction,
            editFilmAsset,
            createFilmShot,
            updateFilmBeat,
            decomposeFilmBeat: (beatId) => {
                void decomposeFilmBeat(beatId);
            },
            generateFilmBeatPreview: (beatId) => {
                void generateFilmBeatPreview(beatId);
            },
            stopFilmBeatTask,
            locateFilmBeatShots,
        },
        overlays: {
            theme, nodes, selectedNodeIds,
            sidePanelOpen: sidePanel.open,
            sidePanelAvailable: !filmMode && !(comicMode && currentProject),
            onToggleSidePanel: () => {
                const nextOpen = !sidePanel.open;
                setSidePanel((current) => ({ ...current, open: nextOpen }));
                if (nextOpen && typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches) {
                    setAssistantMounted(false);
                    setAgentPanel((current) => ({ ...current, open: false }));
                }
            },
            historyState, handleUploadRequest, undoCanvas, redoCanvas,
            viewport, canvasTool, backgroundMode, setViewport,
            setContextMenu, showImageInfo, showConnections,
            onShowConnectionsChange: (show) => {
                setShowConnections(show);
                if (!show) setSelectedConnectionId(null);
            }, closeOverlay, handleRetryNode,
            openOverlay, togglePromptOverlay, createNode, setAssetPickerTab,
            setAssetPickerOpen, openDirectorNode, directorPanoramasByNodeId, colorTheme,
            handleDirectorProjectChange, handleDirectorPanoramaRemoved, handleDirectorCapturesSent, handleDirectorVideoSent,
            isNodeDragging, nodeImageSettingsOpen, toolbarNode, keepNodeToolbar,
            hideNodeToolbar, handleFontSizeChange, generateImageFromTextNode, extractAudio,
            handleExpandSource: (nodeId) => {
                const result = handleExpandSource(nodeId);
                if (!result.ok) {
                    if (result.needsSync) message.warning(`素材更新被阻止，请先处理节点：${result.blockedNodeIds?.join("、") || "未知节点"}`);
                    else if (result.reason) message.warning(result.reason);
                } else {
                    message.success(result.updated ? "素材已同步到画布" : "素材已展开到画布");
                }
            },
            handleResetSource: (nodeId) => {
                const result = handleResetSource(nodeId);
                if (!result.ok) {
                    if (result.reason) message.warning(result.reason);
                    return;
                }
                if (result.blocked) message.warning(`已清理 ${result.removed || 0} 个素材节点，${result.blocked} 个已连接下游所以保留`);
                else message.success(`已清理 ${result.removed || 0} 个素材节点`);
            },
            downloadNodeImage, saveNodeAsset, uploadNodeToCloud,
            effectiveConfig, setMaskEditModel, setMaskEditChannelId, createImageReversePromptNodes,
            toggleNodeFreeResize, deleteNodes, alignSelectedNodes, groupSelectedNodes,
            ungroupSelected, duplicateSelectedNodes, setCanvasTool, setBackgroundMode,
            setShowImageInfo, isMiniMapOpen, size, setZoomScale,
            fitAllNodes, fitSelectedNodes, setIsMiniMapOpen, setShortcutsOpen,
            contextMenu, contextMenuNode, canGenerateFromContextMenu, canEditFromContextMenu,
            contextMenuGenerateLabel, captureVideoNodeFrame, runNodeGenerate, duplicateNode,
            deleteConnection, pendingPanoramaImport, finishPanoramaImport, imageInputRef,
            handleImageInputChange,
            batchState, canBatchGenerate: batchTargetCount > 0,
            onBatchGenerate: handleBatchGenerateSelected, onStopBatch: handleStopBatch,
            canCreateComic, createComicFromSelection,
        },
        dialogs: {
            handleAssetInsert, currentProject, setDeleteProjectConfirmOpen, setClearConfirmOpen,
            closeOverlay, assetInsertPositionRef, setAssetPickerOpen, extractAudio,
            downloadNodeImage, setMaskEditModel, setMaskEditChannelId, size,
            infoNode, audioTrimNode, trimmingAudio, audioTrimTooShort,
            audioTrimRef, audioTrimStart, audioTrimEnd, audioTrimDuration,
            setAudioTrimStart, setAudioTrimEnd, audioTrimPlaying, message,
            cropNode, cropImageNode, maskEditNode, maskEditConfig,
            currentMaskEditModel, currentMaskEditChannelId, openConfigDialog, maskEditImageNode,
            splitNode, splitImageNode, upscaleNode, upscaleImageNode,
            denoiseNode, denoiseImageNode,
            angleNode, generateAngleNode, previewNode,
            getBatchGroupNodes, setActiveOverlay, deleteProjectConfirmOpen, deleteCurrentProject,
            clearConfirmOpen, clearCanvas, assetPickerOpen, assetPickerTab,
        },
        assistant: {
            nodes, connections, selectedNodeIds, focusNode, setAssistantMounted,
            setAgentPanel, handleUploadRequest, agentPanel, setSidePanel, assetInsertPositionRef,
            setAssetPickerTab, setAssetPickerOpen, assistantMounted,
            agentReferenceNodeClick, chatSessions, activeChatId, resolvedAgentConfig,
            handleAssistantSessionsChange, handleAgentConfigChange, pasteAssistantImage, getCanvasAgentContext,
            executeCanvasAgentAction, handleRetryNode, beginCanvasAgentBatch, endCanvasAgentBatch, initialAgentRequest, setInitialAgentRequest,
            layout: assistantLayout, onLayoutChange: setAssistantLayout,
        },
        shell: {
            theme, nodes, selectedNodeIds, sidePanel,
            setSidePanel, focusNode, draggedAssetPayloadRef, handleAssetInsert,
            currentProject, titleDraft,
            titleEditing, setTitleDraft, startTitleEditing, finishTitleEditing,
            setTitleEditing, historyState, router, createAndOpenProject,
            setDeleteProjectConfirmOpen, setClearConfirmOpen, handleUploadRequest, undoCanvas,
            redoCanvas,
            filmMode,
        },
        filmStudio,
        comicStudio,
    };

    return <>
        <CanvasWorkspace model={workspace} />
        {setupDialog}
        {comicNode ? <CanvasComicBookOverlay key={`${comicNode.id}:${activeOverlay?.kind === "comic" ? activeOverlay.mode || "preview" : "preview"}`} node={comicNode} nodes={nodes} selectedImageNodes={selectedImageNodes} comic={currentProject?.comic} initialMode={activeOverlay?.kind === "comic" ? activeOverlay.mode || "preview" : "preview"} onChange={(patch) => handleConfigNodeChange(comicNode.id, patch)} onChangeComic={patchComicSettings} onReplaceComicPage={replaceComicPage} onClose={closeOverlay} /> : null}
        <CanvasFilmInspector
            open={Boolean(filmInspectorNode)}
            node={filmInspectorNode}
            onClose={() => setFilmInspectorNodeId(null)}
            onChange={(nodeId, updater) => {
                setNodes((prev) => prev.map((node) => (node.id === nodeId ? updater(node) : node)));
            }}
            onImportScriptSource={importFilmScriptSource}
            hasSourceScenes={nodes.some((node) => node.type === CanvasNodeType.FilmScene && Boolean(node.metadata?.filmScene?.scriptSourceKey))}
            onScriptAction={handleFilmScriptAction}
            onApplyPublicationRefresh={refreshFilmPublication}
            boundShotNumbers={filmInspectorBoundShots}
            onImportLibraryAsset={importFilmLibraryAsset}
            onStopAssetTask={(nodeId) => {
                void stopFilmAssetTask(nodeId);
            }}
            shotContexts={filmInspectorNode ? filmContextsByShot[filmInspectorNode.id] || [] : []}
            shotPrevious={filmInspectorPreviousShot ? { id: filmInspectorPreviousShot.shot.id, shotNo: filmInspectorPreviousShot.shot.metadata?.filmShot?.shotNo || filmInspectorPreviousShot.shot.title } : null}
            shotNext={filmInspectorNextShot ? { id: filmInspectorNextShot.shot.id, shotNo: filmInspectorNextShot.shot.metadata?.filmShot?.shotNo || filmInspectorNextShot.shot.title } : null}
            onOpenShotFocus={openFilmShotFocus}
            onLocateShot={locateFilmShotInBoard}
        />
        {analysisDialog ? (
            <FilmDirectorAnalysisDialog
                key={`${analysisDialog.scriptNodeId}:${analysisDialog.proposal.sourceHash}`}
                theme={theme}
                proposal={analysisDialog.proposal}
                expired={analysisDialog.expired}
                plans={analysisDialog.plans}
                targetDuration={currentProject?.film?.targetDuration}
                onRetryScene={(sceneKey) => void retryFilmAnalysisScene(sceneKey)}
                retryingSceneKey={retryingSceneKey}
                onEdit={editFilmAnalysisDraft}
                onApply={applyDirectorAnalysis}
                onCancel={closeAnalysisDialog}
            />
        ) : null}
        {librarySaveCandidates ? (
            <FilmLibrarySaveDialog
                key={librarySaveCandidates.map((item) => item.nodeId).join(":")}
                theme={theme}
                assets={librarySaveCandidates}
                onClose={() => setLibrarySaveCandidates(null)}
                onSave={saveFilmLibraryCandidates}
            />
        ) : null}
        {filmMediaPreviewNode && filmMediaPreviewSrc ? (
            <FullscreenPreview
                key={`${filmMediaPreviewNode.id}:${filmMediaPreviewIsVideo ? "video" : "image"}`}
                src={filmMediaPreviewSrc}
                alt={filmMediaPreviewShot?.description || `${filmMediaPreviewShot?.shotNo || "镜头"} 预览`}
                isVideo={filmMediaPreviewIsVideo}
                onDownload={() => saveAs(filmMediaPreviewSrc, `${filmMediaPreviewShot?.shotNo || "shot"}-${filmMediaPreviewIsVideo ? "video.mp4" : "image.png"}`)}
                onClose={() => setFilmMediaPreviewId(null)}
            />
        ) : null}
    </>;
}

