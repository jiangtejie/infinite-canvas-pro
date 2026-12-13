"use client";

import { App, Button, Image, Input, Modal, Pagination, Select, Tag, Typography } from "antd";
import { Bot, CheckCircle2, Copy, Download, Images, Layers3, LoaderCircle, Play, Plus, Sparkles, Trash2 } from "lucide-react";
import { accountScopedStore, currentAccountId } from "@/lib/account-storage";
import { nanoid } from "nanoid";
import { saveAs } from "file-saver";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { useConfirm } from "@/components/ui/confirm-dialog";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/state-panel";
import { useCopyText } from "@/hooks/use-copy-text";
import { SearchField } from "@/components/ui/search-field";
import { useScreenLoadTiming } from "@/hooks/use-screen-load-timing";
import { AssetPickerModal, type InsertAssetPayload } from "@/components/assets/asset-picker-modal";
import { canvasThemes } from "@/lib/canvas-theme";
import { formatBytes, formatDuration, getDataUrlByteSize, readImageMeta } from "@/lib/image-utils";
import { archiveWork } from "@/lib/remix-works";
import { consumeSeriesImageReturn, createSeriesImageHandoff, readSeriesImageHandoff } from "@/lib/series-image-handoff";
import { createZip } from "@/lib/zip";
import { createCanvasImageTask, requestEdit, requestGeneration, requestImageQuestion } from "@/services/api/image";
import { deleteUserWorkflow, draftUserWorkflow, fetchUserConfig, fetchUserWorkflows, saveUserWorkflow } from "@/services/api/user-config";
import { deleteStoredImages, getImageBlob, getProxyUrl, imageToDataUrl, resolveImageUrl, uploadImage } from "@/services/image-storage";
import { channelProtocolForConfig, localChannelForActiveModel, useConfigStore, useEffectiveConfig, type AiConfig } from "@/stores/use-config-store";
import { useThemeStore } from "@/stores/use-theme-store";
import { useUserStore } from "@/stores/use-user-store";
import type { ReferenceImage } from "@/types/image";
import { errorMessage } from "@/lib/utils";
import { nowMs, nowPerformanceMs } from "@/lib/now";

import { buildImageHistoryLog, buildRunConfig, buildSeriesPromptDraftRequest, createBlankWorkflow, createDefaultInputValues, createStarterWorkflows, describeModelSelection, isDisposableReferenceFile, normalizeAgentDraft, normalizeWorkflow, parseSeriesPromptDrafts, recordToWorkflow, referenceUsedByWorkflowTask, renderWorkflowPrompt, resolveWorkflowRuntime, serializeHistoryLog, workflowForRetry, workflowToRecord } from "./creative-workflow-model";
import type { CreativeWorkflow, GenerationCategory, ImageHistoryLog, SeriesAdoptedMedia, SeriesPromptDraft, SeriesRun, WorkflowExternalTaskFailure, WorkflowExternalTaskStart, WorkflowExternalTaskSuccess, WorkflowGenerationConfig, WorkflowRunResult, WorkflowTask } from "./creative-workflow-types";
import { SeriesQueue } from "./creative-workflow-model";
import { ImageRequestError } from "@/services/api/image/types";
import { useWorkflowTaskRecovery } from "./use-workflow-task-recovery";
import { WorkflowAgentModal } from "./workflow-agent-modal";
import { appendSeriesPrompts, canAppendSeriesPrompt, resolveSeriesAppendTargets, type SeriesAppendScope } from "./series-batch-append";
import { seriesAdoptedCandidate, seriesDeliveryGapText, seriesDeliveryGaps, isSeriesRunFinalized, seriesFinalizeKey, seriesItemCandidates, seriesItemIdentity, seriesZipFileName, seriesZipName } from "./series-delivery";
import { canRunSeriesItem, createSeriesRun, markSeriesItemUnsubmitted, markUnrecoveredSeriesRunning, mergeResultIds, normalizeSeriesRun, refreshSeriesRun, seriesContinueIds, seriesIncompleteSummary, seriesRetryIds, seriesRetryTarget, seriesRunOwnerPrefix, seriesRunStorageKey, seriesRunTasks, seriesRunWorkflow, removeUnknownSeriesTask, settleSeriesRunItem, updateSeriesRunItems } from "./series-run";
import { SeriesDeliveryPreview, SeriesPromptDraftCard, WorkflowCard, WorkflowTaskCard, type SeriesDeliveryPreviewItem } from "./workflow-cards";
import { WorkflowEditorModal, WorkflowVariableInput } from "./workflow-editor-modal";

const WORKFLOW_STORE_KEY = "infinite-canvas:creative-workflows";
const ACTIVE_SERIES_WORKFLOW_KEY = "infinite-canvas:series-runs:active";
const CATEGORY_STORE_KEY = "infinite-canvas:image_generation_categories";
const workflowStore = accountScopedStore("creative_workflows");
const imageLogStore = accountScopedStore("image_generation_logs");
const categoryStore = accountScopedStore("image_generation_categories");

const WORKFLOW_TASK_POLL_INTERVAL_MS = 10000;

export function CreativeWorkflowWorkspace({
    embedded = false,
    hideTaskList = false,
    onGenerationLogSaved,
    onWorkflowTaskStarted,
    onWorkflowTaskSuccess,
    onWorkflowTaskFailure,
}: {
    embedded?: boolean;
    hideTaskList?: boolean;
    onGenerationLogSaved?: () => void;
    onWorkflowTaskStarted?: (task: WorkflowExternalTaskStart) => void;
    onWorkflowTaskSuccess?: (task: WorkflowExternalTaskSuccess) => void;
    onWorkflowTaskFailure?: (task: WorkflowExternalTaskFailure) => void;
} = {}) {
    useScreenLoadTiming(embedded ? "工作流（嵌入）" : "工作流");
    const { message } = App.useApp();
    const copyText = useCopyText();
    const confirm = useConfirm();
    const router = useRouter();
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const effectiveConfig = useEffectiveConfig();
    const user = useUserStore((state) => state.user);
    const isAiConfigReady = useConfigStore((state) => state.isAiConfigReady);
    const openConfigDialog = useConfigStore((state) => state.openConfigDialog);
    const token = useUserStore((state) => state.token);
    const isUserReady = useUserStore((state) => state.isReady);
    const ownerId = useUserStore((state) => state.user?.id || "guest");
    const [workflows, setWorkflows] = useState<CreativeWorkflow[]>([]);
    const [editingWorkflow, setEditingWorkflow] = useState<CreativeWorkflow | null>(null);
    const [runningWorkflow, setRunningWorkflow] = useState<CreativeWorkflow | null>(null);
    const [inputValues, setInputValues] = useState<Record<string, string>>({});
    const [workflowReferences, setWorkflowReferences] = useState<ReferenceImage[]>([]);
    const workflowReferenceInputRef = useRef<HTMLInputElement>(null);
    const [workflowAssetPickerOpen, setWorkflowAssetPickerOpen] = useState(false);
    const [runResults, setRunResults] = useState<WorkflowRunResult[]>([]);
    const [workflowTasks, setWorkflowTasks] = useState<WorkflowTask[]>([]);
    const [stoppingTaskIds, setStoppingTaskIds] = useState<string[]>([]);
    const [seriesDrafts, showDrafts] = useState<SeriesPromptDraft[]>([]);
    const seriesQueue = useMemo(() => new SeriesQueue(), [ownerId]);
    const runCache = useMemo(() => new Map<string, SeriesRun>(), [ownerId]);
    const [seriesRunTick, setSeriesRunTick] = useState(0);
    const activeRunner = useRef("");
    const isSeriesBusy = (id: string) => seriesQueue.busy(id);
    const liveQueue = useRef<SeriesQueue | null>(null);
    const currentOwner = () => liveQueue.current === seriesQueue && (useUserStore.getState().user?.id || "guest") === ownerId;
    const storeSeriesRun = (run: SeriesRun) => {
        runCache.set(run.workflowId, run);
        setSeriesRunTick((value) => value + 1);
        if (activeRunner.current === run.workflowId) showDrafts(run.items);
        const key = seriesRunStorageKey(run.workflowId, ownerId);
        if (run.items.length) void workflowStore.setItem(key, run);
        else void workflowStore.removeItem(key);
    };
    const setSeriesDrafts = (change: SeriesPromptDraft[] | ((items: SeriesPromptDraft[]) => SeriesPromptDraft[]), workflowId = runningWorkflow?.id) => {
        if (!workflowId || !currentOwner()) return;
        const run = runCache.get(workflowId);
        if (!run) return;
        const items = typeof change === "function" ? change(run.items) : change;
        storeSeriesRun(updateSeriesRunItems(run, items));
    };
    const [seriesDraftLoading, setSeriesDraftLoading] = useState(false);
    const [seriesBatchAppend, setSeriesBatchAppend] = useState("");
    const [seriesAppendScope, setSeriesAppendScope] = useState<SeriesAppendScope>("unfinished");
    const [seriesAppendIds, setSeriesAppendIds] = useState<string[]>([]);
    const [seriesSelectedIds, setSeriesSelectedIds] = useState<string[]>([]);
    const [seriesReplaceDraftId, setSeriesReplaceDraftId] = useState("");
    const [seriesHistoryImages, setSeriesHistoryImages] = useState<ImageHistoryLog["images"]>([]);
    const [seriesMedia, setSeriesMedia] = useState<Record<string, SeriesDisplayMedia>>({});
    const [seriesDelivering, setSeriesDelivering] = useState<"" | "finalize" | "download">("");
    const seriesDraftRefs = useRef(new Map<string, HTMLDivElement>());
    const seriesReturnHandled = useRef(false);
    const seriesWorkflowHandled = useRef(false);
    const resetSeriesBatchAppend = () => {
        setSeriesBatchAppend("");
        setSeriesAppendScope("unfinished");
        setSeriesAppendIds([]);
    };
    const [now, setNow] = useState(() => nowMs());
    const [query, setQuery] = useState("");
    const [workflowCategory, setWorkflowCategory] = useState("all");
    const [workflowPage, setWorkflowPage] = useState(1);
    const [agentOpen, setAgentOpen] = useState(false);
    const [agentPrompt, setAgentPrompt] = useState("");
    const [agentScope, setAgentScope] = useState<"private" | "public">("private");
    const [agentTextModel, setAgentTextModel] = useState("");
    const [agentTextChannelId, setAgentTextChannelId] = useState("");
    const [agentLoading, setAgentLoading] = useState(false);
    const [agentDraft, setAgentDraft] = useState<CreativeWorkflow | null>(null);
    const [agentWarnings, setAgentWarnings] = useState<string[]>([]);
    const [agentReferences, setAgentReferences] = useState<ReferenceImage[]>([]);
    const [agentAssetPickerOpen, setAgentAssetPickerOpen] = useState(false);
    const workflowSyncEnabledRef = useRef(false);
    const restoredSeries = useRef(new Map<string, string>());
    const workflowTasksRef = useRef<WorkflowTask[]>([]);
    useLayoutEffect(() => {
        workflowTasksRef.current = workflowTasks;
    });
    useLayoutEffect(() => {
        activeRunner.current = "";
        runCache.clear();
        restoredSeries.current.clear();
        setRunningWorkflow(null);
        showDrafts([]);
        setWorkflowTasks([]);
        setSeriesSelectedIds([]);
        setSeriesReplaceDraftId("");
        setSeriesHistoryImages([]);
        setSeriesMedia({});
        liveQueue.current = seriesQueue;
        return () => { liveQueue.current = null; };
    }, [seriesQueue, runCache]);
    const recoverWorkflowTasksRef = useRef<() => Promise<string[]>>(async () => []);
    const pollRecoveredTasksRef = useRef<() => Promise<void>>(async () => undefined);

    const filteredWorkflows = useMemo(() => {
        const text = query.trim().toLowerCase();
        return workflows.filter((workflow) => {
            if (workflowCategory !== "all" && (workflow.category || "未分类") !== workflowCategory) return false;
            if (!text) return true;
            return [workflow.name, workflow.category, workflow.description].some((value) => value.toLowerCase().includes(text));
        });
    }, [query, workflowCategory, workflows]);

    const workflowCategories = useMemo(() => Array.from(new Set(workflows.map((workflow) => workflow.category || "未分类"))).sort((a, b) => a.localeCompare(b, "zh-CN")), [workflows]);
    const workflowPageSize = 12;
    const workflowMaxPage = Math.max(1, Math.ceil(filteredWorkflows.length / workflowPageSize));
    const visibleWorkflows = filteredWorkflows.slice((workflowPage - 1) * workflowPageSize, workflowPage * workflowPageSize);

    useEffect(() => {
        setWorkflowPage(1);
    }, [query, workflowCategory]);

    useEffect(() => {
        setWorkflowPage((current) => Math.min(current, workflowMaxPage));
    }, [workflowMaxPage]);

    const renderedPrompt = useMemo(() => (runningWorkflow ? renderWorkflowPrompt(runningWorkflow, inputValues) : ""), [inputValues, runningWorkflow]);
    const runningTasks = workflowTasks.filter((task) => task.status === "running");
    const runningTaskCount = runningTasks.length;
    const seriesGenerateIds = seriesDrafts.filter((item) => canRunSeriesItem(item, isSeriesBusy)).map((item) => item.id);
    const seriesContinue = seriesContinueIds(seriesDrafts, isSeriesBusy);
    const seriesRetry = seriesRetryIds(seriesDrafts, isSeriesBusy);
    const seriesSummary = seriesIncompleteSummary(seriesDrafts);
    const seriesSummaryText = [seriesSummary.pending ? `未提交 ${seriesSummary.pending}` : "", seriesSummary.failed ? `失败 ${seriesSummary.failed}` : "", seriesSummary.unknown ? `待核对 ${seriesSummary.unknown}` : "", seriesSummary.missing ? `缺少结果 ${seriesSummary.missing}` : ""].filter(Boolean).join(" · ");
    const activeSeriesRun = useMemo(() => (runningWorkflow?.mode === "multi_image_series" ? runCache.get(runningWorkflow.id) || null : null), [runCache, runningWorkflow, seriesRunTick]);
    const seriesFinalized = Boolean(activeSeriesRun && isSeriesRunFinalized(activeSeriesRun));
    const seriesSelectedDrafts = seriesDrafts.filter((item) => seriesSelectedIds.includes(item.id));
    const seriesRunnableSelected = seriesSelectedDrafts.filter((item) => canRunSeriesItem(item, isSeriesBusy)).map((item) => item.id);
    const seriesBusy = seriesDrafts.some(item => isSeriesBusy(item.id) || item.status === "running");
    const agentModel = agentTextModel || effectiveConfig.textModel || "";
    const agentChannelId = agentTextChannelId || effectiveConfig.textChannelId;
    const agentModelInfo = useMemo(() => describeModelSelection(effectiveConfig, agentModel, agentChannelId), [agentChannelId, agentModel, effectiveConfig]);

    const refreshWorkflowsRef = useRef<() => Promise<void>>(async () => undefined);

    useEffect(() => {
        if (!isUserReady) return;
        // 先加载模板再恢复任务，避免恢复出的任务点「重试」时还查不到对应工作流。
        void (async () => {
            await refreshWorkflowsRef.current().catch(() => undefined);
            const prefix = seriesRunOwnerPrefix(ownerId);
            const runs: SeriesRun[] = [];
            for (const key of await workflowStore.keys()) {
                if (!key.startsWith(prefix)) continue;
                const workflowId = key.slice(prefix.length);
                const run = await loadSeriesRun(workflowId);
                if (!run) continue;
                runs.push(run);
                // 运行中/待核对项先注册队列做回写兜底；是否还有存活任务等日志恢复后再判断。
                for (const item of run.items) {
                    if (item.taskId && (item.status === "running" || item.status === "unknown")) {
                        restoredSeries.current.set(item.taskId, item.id);
                        seriesQueue.recover(workflowId, item.id, item.taskId);
                    }
                }
            }
            if (!currentOwner()) return;
            // 嵌入生图页时工作流抽屉一旦打开就由 workspace 统一恢复/轮询任务（生图页随后跳过工作流日志的通用轮询）。
            const recoveredTaskIds = await recoverWorkflowTasksRef.current().catch((): string[] => []);
            if (!currentOwner()) return;
            // 日志恢复完成后，没有可恢复任务的运行中项转为待核对（绝不自动重提），再按运行记录补齐失败/待核对任务卡。
            const knownTaskIds = new Set([...recoveredTaskIds, ...workflowTasksRef.current.map((task) => task.id)]);
            const markedRuns = runs.map((run) => {
                // 恢复期间运行可能被结算更新：以最新缓存为准，只把仍停留在运行中的项转为待核对。
                const current = runCache.get(run.workflowId) || run;
                const marked = markUnrecoveredSeriesRunning(current, knownTaskIds);
                if (marked !== current) storeSeriesRun(marked);
                return marked;
            });
            setWorkflowTasks((value) => {
                const existing = new Set(value.map((task) => task.id));
                const cards = markedRuns.flatMap((run) => seriesRunTasks(run, existing));
                return cards.length ? [...cards.filter((task) => !existing.has(task.id)), ...value] : value;
            });
        })();
    }, [embedded, isUserReady, token]);

    useEffect(() => {
        if (!agentTextModel && effectiveConfig.textModel) setAgentTextModel(effectiveConfig.textModel);
        if (!agentTextChannelId && effectiveConfig.textChannelId) setAgentTextChannelId(effectiveConfig.textChannelId);
    }, [agentTextChannelId, agentTextModel, effectiveConfig.model, effectiveConfig.textChannelId, effectiveConfig.textModel]);

    useEffect(() => {
        if (!runningTaskCount) return;
        const timer = window.setInterval(() => setNow(nowMs()), 1000);
        return () => window.clearInterval(timer);
    }, [runningTaskCount]);

    useEffect(() => {
        if (!runningTaskCount) return;
        void pollRecoveredTasksRef.current();
        const timer = window.setInterval(() => {
            void pollRecoveredTasksRef.current();
        }, WORKFLOW_TASK_POLL_INTERVAL_MS);
        return () => window.clearInterval(timer);
    }, [runningTaskCount]);

    const loadSeriesRun = useCallback(async (workflowId: string) => {
        if (!runCache.has(workflowId)) {
            const stored = await workflowStore.getItem<SeriesRun>(seriesRunStorageKey(workflowId, ownerId));
            if (stored && !runCache.has(workflowId)) runCache.set(workflowId, normalizeSeriesRun(stored, workflowId));
        }
        return runCache.get(workflowId) || null;
    }, [runCache, ownerId]);

    const refreshWorkflows = async () => {
        if (token) {
            try {
                const config = await fetchUserConfig(token);
                workflowSyncEnabledRef.current = config.syncCapabilities?.workflows === true;
                if (!workflowSyncEnabledRef.current) throw new Error("workflow sync unavailable");
                const remote = await fetchUserWorkflows<CreativeWorkflow>(token);
                const workflows = remote.map(recordToWorkflow).sort((a, b) => b.updatedAt - a.updatedAt);
                if (workflows.length) {
                    setWorkflows(workflows);
                    await workflowStore.setItem(WORKFLOW_STORE_KEY, workflows);
                    return;
                }
                const local = await workflowStore.getItem<CreativeWorkflow[]>(WORKFLOW_STORE_KEY);
                const seed = local?.length ? local.map(normalizeWorkflow) : createStarterWorkflows(effectiveConfig);
                const saved = await Promise.all(seed.map((workflow) => saveUserWorkflow(token, workflowToRecord(normalizeWorkflow(workflow)))));
                setWorkflows(saved.map(recordToWorkflow).sort((a, b) => b.updatedAt - a.updatedAt));
                return;
            } catch {
                // Use local workflows when account sync is unavailable.
            }
        }
        const stored = await workflowStore.getItem<CreativeWorkflow[]>(WORKFLOW_STORE_KEY);
        if (stored?.length) {
            setWorkflows(stored.map(normalizeWorkflow).sort((a, b) => b.updatedAt - a.updatedAt));
            return;
        }
        const seed = createStarterWorkflows(effectiveConfig);
        setWorkflows(seed);
        await workflowStore.setItem(WORKFLOW_STORE_KEY, seed);
    };
    useLayoutEffect(() => {
        refreshWorkflowsRef.current = refreshWorkflows;
    });

    const saveWorkflows = async (items: CreativeWorkflow[]) => {
        const sorted = [...items].sort((a, b) => b.updatedAt - a.updatedAt);
        setWorkflows(sorted);
        await workflowStore.setItem(WORKFLOW_STORE_KEY, sorted);
    };

    const openRunner = useCallback((workflow: CreativeWorkflow) => {
        activeRunner.current = workflow.id;
        setRunningWorkflow(workflow);
        setInputValues(createDefaultInputValues(workflow));
        setWorkflowReferences([]);
        showDrafts([]);
        setSeriesSelectedIds([]);
        setSeriesReplaceDraftId("");
        if (workflow.mode === "multi_image_series") {
            void workflowStore.setItem(ACTIVE_SERIES_WORKFLOW_KEY, workflow.id);
            void loadSeriesRun(workflow.id).then(run => {
                if (!run || activeRunner.current !== workflow.id) return;
                // 已有运行实例：恢复当次输入与参考图，而不是回到表单默认值。
                setInputValues({ ...createDefaultInputValues(workflow), ...run.inputValues });
                setWorkflowReferences(run.references);
                showDrafts(run.items);
            });
        }
    }, [loadSeriesRun]);

    const closeRunner = () => {
        activeRunner.current = "";
        setRunningWorkflow(null);
        showDrafts([]);
        setSeriesSelectedIds([]);
        setSeriesReplaceDraftId("");
        resetSeriesBatchAppend();
    };

    const restoredSeriesRunnerRef = useRef(false);
    // 从我的作品继续系列：按模板 id 打开运行器并恢复当次输入；模板已删除则如实提示，不自动生成。
    useEffect(() => {
        if (!isUserReady || seriesWorkflowHandled.current || !workflows.length) return;
        const workflowId = new URLSearchParams(window.location.search).get("seriesWorkflow");
        if (!workflowId) return;
        seriesWorkflowHandled.current = true;
        try {
            const url = new URL(window.location.href);
            url.searchParams.delete("seriesWorkflow");
            window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
        } catch {
            // 地址栏无法改写时忽略，参数只消费一次。
        }
        const workflow = workflows.find(item => item.id === workflowId);
        if (!workflow) {
            message.warning("原系列已删除，作品仍可在我的作品下载");
            return;
        }
        restoredSeriesRunnerRef.current = true;
        openRunner(workflow);
    }, [isUserReady, workflows, openRunner]);
    useEffect(() => {
        if (restoredSeriesRunnerRef.current || !workflows.length) return;
        restoredSeriesRunnerRef.current = true;
        void (async () => {
            const activeId = await workflowStore.getItem<string>(ACTIVE_SERIES_WORKFLOW_KEY);
            if (!activeId) return;
            const workflow = workflows.find((item) => item.id === activeId && item.mode === "multi_image_series");
            if (!workflow) return;
            const run = await loadSeriesRun(activeId);
            if (run?.items.length) openRunner(workflow);
        })();
    }, [loadSeriesRun, openRunner, workflows]);

    const seriesRunId = runningWorkflow?.mode === "multi_image_series" ? runningWorkflow.id : "";
    // 每次打开运行只读一遍本账号图片历史，用于解析结果 id、替换候选和交付图。
    useEffect(() => {
        if (!seriesRunId) {
            setSeriesHistoryImages([]);
            return;
        }
        let active = true;
        const owner = ownerId;
        void (async () => {
            const images: ImageHistoryLog["images"] = [];
            await imageLogStore.iterate<ImageHistoryLog, void>((log) => {
                if (log?.images?.length) images.push(...log.images);
            });
            if (!active || currentAccountId() !== owner) return;
            setSeriesHistoryImages(images);
        })().catch(() => undefined);
        return () => { active = false; };
    }, [ownerId, seriesRunId]);

    const seriesAdoptedMediaKey = seriesDrafts.map((draft) => `${draft.id}:${draft.adoptedMedia?.resultId || ""}:${draft.adoptedMedia?.storageKey || ""}:${draft.adoptedMedia?.content || ""}`).join("|");
    useEffect(() => {
        if (!seriesRunId) {
            setSeriesMedia({});
            return;
        }
        let active = true;
        const owner = ownerId;
        void (async () => {
            const sources = new Map<string, SeriesAdoptedMedia>();
            const register = (key: string | undefined, media: SeriesAdoptedMedia) => {
                if (key && !sources.has(key)) sources.set(key, media);
            };
            for (const image of seriesHistoryImages) register(image.id, { resultId: image.id, storageKey: image.storageKey, content: image.dataUrl, width: image.width, height: image.height, bytes: image.bytes, mimeType: image.mimeType });
            for (const result of runResults) register(result.id, { resultId: result.id, storageKey: result.storageKey, content: result.imageUrl, width: result.width, height: result.height, bytes: result.bytes, mimeType: result.mimeType });
            for (const draft of seriesDrafts) {
                const media = draft.adoptedMedia;
                if (media) register(media.resultId || media.storageKey, media);
            }
            const resolved = await Promise.all([...sources].map(async ([key, media]) => {
                const content = await resolveImageUrl(media.storageKey, media.content || "").catch(() => "");
                return [key, { ...media, displayUrl: content }] as const;
            }));
            if (!active || currentAccountId() !== owner) return;
            const next: Record<string, SeriesDisplayMedia> = {};
            for (const [key, media] of resolved) {
                if (!media.displayUrl) continue;
                next[key] = media;
                if (media.resultId) next[media.resultId] = media;
                if (media.storageKey) next[media.storageKey] = media;
            }
            setSeriesMedia(next);
        })().catch(() => undefined);
        return () => { active = false; };
    }, [ownerId, runResults, seriesAdoptedMediaKey, seriesHistoryImages, seriesRunId]);

    /** 本项展示与交付使用的媒体：显式采用媒体优先，其次按采用 id 从历史或会话结果解析。 */
    const seriesItemMediaOf = (draft: SeriesPromptDraft): SeriesDisplayMedia | undefined => {
        const own = draft.adoptedMedia;
        const key = own?.resultId || own?.storageKey;
        if (key && seriesMedia[key]) return seriesMedia[key];
        if (own?.content) return { ...own, displayUrl: own.content };
        if (own) return undefined;
        const adoptedId = seriesAdoptedCandidate(draft);
        return adoptedId ? seriesMedia[adoptedId] : undefined;
    };

    // 深度编辑返回：先按账号、运行、制作项身份复核，再一次性消费回传并采用，全程不生成。
    useEffect(() => {
        if (!isUserReady || seriesReturnHandled.current) return;
        const returnId = new URLSearchParams(window.location.search).get("seriesReturn");
        if (!returnId) return;
        seriesReturnHandled.current = true;
        const clearReturnParam = () => {
            try {
                const url = new URL(window.location.href);
                if (!url.searchParams.has("seriesReturn")) return;
                url.searchParams.delete("seriesReturn");
                window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
            } catch {
                // 地址栏无法改写时忽略，回传令牌已在下方校验过。
            }
        };
        void (async () => {
            const owner = ownerId;
            const warn = (text: string) => {
                if (currentAccountId() === owner) message.warning(text);
            };
            try {
                const handoff = await readSeriesImageHandoff(returnId);
                if (!handoff) return warn("系列回传记录不存在或账号已切换，图片仍保留在图片历史");
                const run = await loadSeriesRun(handoff.target.workflowId);
                if (!run) return warn("找不到对应的系列运行，未自动采用返回的图片");
                if (run.createdAt !== handoff.target.runCreatedAt) return warn("系列运行已更新，未自动采用返回的图片");
                const item = run.items.find((entry) => entry.id === handoff.target.draftId);
                if (!item) return warn("制作项已不存在，未自动采用返回的图片");
                if (seriesItemIdentity(item) !== handoff.target.itemIdentity) return warn("制作项内容已变化，未自动采用返回的图片");
                if (!currentOwner() || currentAccountId() !== owner) return;
                const claimed = await consumeSeriesImageReturn(returnId, run.workflowId, item.id);
                if (!claimed?.selected) return warn("回传已被使用或未选择图片，图片仍保留在图片历史");
                if (!currentOwner() || currentAccountId() !== owner) return;
                // 消费后重读最新运行并重新核对身份，避免用消费前的快照覆盖期间结算的新结果。
                const latest = await loadSeriesRun(run.workflowId);
                if (!currentOwner() || currentAccountId() !== owner) return;
                const live = latest?.items.find((entry) => entry.id === item.id);
                if (!latest || latest.createdAt !== handoff.target.runCreatedAt || !live || seriesItemIdentity(live) !== handoff.target.itemIdentity) {
                    return warn("制作项内容已变化，未自动采用返回的图片，图片仍保留在图片历史");
                }
                if (live.locked) return warn("制作项已锁定，未自动采用返回的图片，图片仍保留在图片历史");
                const media = claimed.selected;
                const hadAdopted = Boolean(live.adoptedId || live.adoptedMedia);
                const nextItem: SeriesPromptDraft = {
                    ...live,
                    resultIds: mergeResultIds(live.resultIds, media.resultId ? [media.resultId] : []),
                    adoptedId: media.resultId || live.adoptedId,
                    adoptedMedia: { resultId: media.resultId, storageKey: media.storageKey, content: durableSeriesContent(media.content), width: media.width, height: media.height, bytes: media.bytes, mimeType: media.mimeType },
                };
                if (!hadAdopted) {
                    nextItem.status = "success";
                    delete nextItem.error;
                }
                storeSeriesRun(updateSeriesRunItems(latest, latest.items.map((entry) => (entry.id === live.id ? nextItem : entry))));
                const workflow = workflows.find((entry) => entry.id === latest.workflowId) || seriesRunWorkflow(latest);
                if (runningWorkflow?.id !== latest.workflowId) openRunner(workflow);
                message.success("已采用返回的图片，未提交新的生成任务");
            } catch (error) {
                if (currentAccountId() === owner) message.error(errorMessage(error, "系列回传失败，图片仍保留在图片历史"));
            } finally {
                clearReturnParam();
            }
        })();
    }, [isUserReady, token]);

    const toggleSeriesSelected = (id: string, checked: boolean) => {
        setSeriesSelectedIds((value) => (checked ? Array.from(new Set([...value, id])) : value.filter((item) => item !== id)));
    };

    const locateSeriesDraft = (id: string) => {
        seriesDraftRefs.current.get(id)?.scrollIntoView({ block: "center", behavior: "smooth" });
    };

    const lockSeriesSelected = (locked: boolean) => {
        const ids = seriesSelectedDrafts.filter((item) => !isSeriesBusy(item.id) && item.status !== "running" && item.status !== "unknown").map((item) => item.id);
        if (!ids.length) {
            message.warning("所选制作项正在运行或待核对，暂不能锁定");
            return;
        }
        setSeriesDrafts((items) => items.map((item) => (ids.includes(item.id) ? { ...item, locked } : item)));
        message.success(locked ? `已锁定 ${ids.length} 张` : `已解锁 ${ids.length} 张`);
    };

    const adoptSeriesCandidate = (draftId: string, resultId: string) => {
        if (seriesDrafts.find((draft) => draft.id === draftId)?.locked) {
            message.warning("本项已锁定，请先解锁再替换采用图");
            return;
        }
        const media = seriesMedia[resultId];
        if (!media?.displayUrl) {
            message.warning("这张候选图已不可用");
            return;
        }
        const adoptedMedia: SeriesAdoptedMedia = { resultId, storageKey: media.storageKey, content: durableSeriesContent(media.content), width: media.width, height: media.height, bytes: media.bytes, mimeType: media.mimeType };
        setSeriesDrafts((items) => items.map((draft) => (draft.id === draftId ? { ...draft, adoptedId: resultId, adoptedMedia } : draft)));
        setSeriesReplaceDraftId("");
        message.success("已替换本项采用图，没有提交新的生成任务");
    };

    const handoffSeriesItem = async (draft: SeriesPromptDraft) => {
        if (!activeSeriesRun || !currentOwner()) return;
        if (draft.locked) {
            message.warning("本项已锁定，请先解锁再深度编辑");
            return;
        }
        const media = seriesItemMediaOf(draft);
        if (!media?.displayUrl) {
            message.warning("本项还没有可用于深度编辑的图片");
            return;
        }
        const owner = ownerId;
        try {
            // 先保存运行，再交给图片工作台；返回时按 createdAt、draftId 和制作项身份复核。
            await workflowStore.setItem(seriesRunStorageKey(activeSeriesRun.workflowId, ownerId), activeSeriesRun);
            const handoff = await createSeriesImageHandoff({
                target: { ownerId: owner, workflowId: activeSeriesRun.workflowId, runCreatedAt: activeSeriesRun.createdAt, draftId: draft.id, itemIdentity: seriesItemIdentity(draft) },
                media: { resultId: media.resultId, storageKey: media.storageKey, content: media.content || media.displayUrl, width: media.width, height: media.height, bytes: media.bytes, mimeType: media.mimeType },
            });
            if (!currentOwner() || currentAccountId() !== owner) return;
            router.push(`/image?seriesHandoff=${handoff.id}`);
        } catch (error) {
            message.error(errorMessage(error, "无法打开单图深度编辑"));
        }
    };

    const finalizeSeriesRun = async () => {
        const run = activeSeriesRun;
        if (!run || !currentOwner()) return;
        const gaps = seriesDeliveryGaps(seriesDrafts, (draft) => Boolean(seriesItemMediaOf(draft)?.displayUrl));
        if (gaps.length) {
            message.warning(`还有未完成项：${seriesDeliveryGapText(gaps)}`);
            return;
        }
        const owner = ownerId;
        setSeriesDelivering("finalize");
        try {
            const finalKey = seriesFinalizeKey(run);
            const sources = run.items.map((draft) => {
                const media = seriesItemMediaOf(draft);
                return { storageKey: media?.storageKey, content: media?.content || media?.displayUrl };
            });
            await archiveWork(owner, finalKey, {
                kind: "series",
                lineageId: `series:${run.workflowId}:${run.createdAt}`,
                source: { type: "workflow", id: run.workflowId, title: run.snapshot.name },
                projectId: run.workflowId, projectTitle: run.snapshot.name, title: run.snapshot.name, body: "", tags: [],
            }, sources, () => {
                if (!currentOwner() || currentAccountId() !== owner) throw new Error("账号已切换，已取消定稿");
            });
            if (!currentOwner() || currentAccountId() !== owner) return;
            const at = nowMs();
            storeSeriesRun({ ...run, finalized: { at, finalKey, order: run.items.map((draft) => draft.id) }, updatedAt: at });
            message.success("整组已定稿，可下载交付");
        } catch (error) {
            message.error(errorMessage(error, "整组定稿失败"));
        } finally {
            setSeriesDelivering("");
        }
    };

    const downloadSeriesZip = async () => {
        const run = activeSeriesRun;
        if (!run || !currentOwner()) return;
        const gaps = seriesDeliveryGaps(seriesDrafts, (draft) => Boolean(seriesItemMediaOf(draft)?.displayUrl));
        if (gaps.length) {
            message.warning(`还不能下载：${seriesDeliveryGapText(gaps)}`);
            return;
        }
        if (!isSeriesRunFinalized(run)) {
            message.warning("请先整组定稿，下载顺序与定稿一致");
            return;
        }
        const owner = ownerId;
        setSeriesDelivering("download");
        try {
            const items = new Map<string, SeriesPromptDraft>(seriesDrafts.map((draft) => [draft.id, draft]));
            const files: { name: string; data: Blob }[] = [];
            for (const [index, id] of (run.finalized?.order || []).entries()) {
                const draft = items.get(id);
                const media = draft ? seriesItemMediaOf(draft) : undefined;
                if (!draft || !media?.displayUrl) throw new Error(`第 ${index + 1} 张图片已不可用，请重新定稿`);
                files.push({ name: seriesZipName(index, draft.title, media.mimeType), data: await seriesMediaBlob(media) });
            }
            const zip = await createZip(files);
            if (!currentOwner() || currentAccountId() !== owner) return;
            saveAs(zip, seriesZipFileName(run.snapshot.name));
            message.success(`已打包 ${files.length} 张图片`);
        } catch (error) {
            message.error(errorMessage(error, "整组下载失败"));
        } finally {
            setSeriesDelivering("");
        }
    };

    const addWorkflowReferences = async (files?: FileList | null) => {
        const imageFiles = Array.from(files || []).filter((file) => file.type.startsWith("image/"));
        const next = await Promise.all(
            imageFiles.map(async (file) => {
                const image = await uploadImage(file);
                return { id: nanoid(), name: file.name, type: image.mimeType, dataUrl: image.url, storageKey: image.storageKey, source: "upload" as const, temporary: true };
            }),
        );
        setWorkflowReferences((value) => [...value, ...next]);
    };

    const removeWorkflowReference = async (id: string) => {
        const reference = workflowReferences.find((item) => item.id === id);
        setWorkflowReferences((value) => value.filter((item) => item.id !== id));
        if (reference?.storageKey && isDisposableReferenceFile(reference) && !referenceUsedByWorkflowTask(reference, workflowTasks)) {
            try {
                await deleteStoredImages([reference.storageKey]);
            } catch (error) {
                message.error(errorMessage(error, "参考图文件删除失败"));
            }
        }
    };

    const addAgentReferences = async (files?: FileList | null) => {
        const imageFiles = Array.from(files || []).filter((file) => file.type.startsWith("image/"));
        const next = await Promise.all(
            imageFiles.map(async (file) => {
                const image = await uploadImage(file);
                return { id: nanoid(), name: file.name, type: image.mimeType, dataUrl: image.url, storageKey: image.storageKey, source: "upload" as const, temporary: true };
            }),
        );
        setAgentReferences((value) => [...value, ...next]);
    };

    const removeAgentReference = async (id: string) => {
        const reference = agentReferences.find((item) => item.id === id);
        setAgentReferences((value) => value.filter((item) => item.id !== id));
        if (reference?.storageKey && isDisposableReferenceFile(reference)) {
            try {
                await deleteStoredImages([reference.storageKey]);
            } catch (error) {
                message.error(errorMessage(error, "参考图文件删除失败"));
            }
        }
    };

    const cleanupAgentReferences = async () => {
        const keys = agentReferences.filter(isDisposableReferenceFile).map((item) => item.storageKey).filter((key): key is string => Boolean(key));
        setAgentReferences([]);
        if (keys.length) await deleteStoredImages(keys).catch((error) => message.error(errorMessage(error, "参考图文件删除失败")));
    };

    const insertWorkflowAsset = (payload: InsertAssetPayload) => {
        if (payload.kind === "text") {
            const text = payload.content.trim();
            if (text) setInputValues((value) => ({ ...value, [runningWorkflow?.variables[0]?.key || "asset_text"]: text }));
            setWorkflowAssetPickerOpen(false);
            return;
        }
        if (payload.kind !== "image") {
            message.warning("视频素材不能作为工作流参考图");
            return;
        }
        setWorkflowReferences((value) => [
            ...value,
            {
                id: nanoid(),
                name: payload.title,
                type: payload.mimeType || "image/png",
                dataUrl: payload.dataUrl,
                storageKey: payload.storageKey,
                source: payload.source === "asset" ? "asset" : "library",
                assetId: payload.assetId,
                temporary: false,
            },
        ]);
        setWorkflowAssetPickerOpen(false);
    };

    const insertAgentAsset = (payload: InsertAssetPayload) => {
        if (payload.kind === "text") {
            const text = payload.content.trim();
            if (text) setAgentPrompt((value) => (value.trim() ? `${value.trim()}\n\n${text}` : text));
            setAgentAssetPickerOpen(false);
            return;
        }
        if (payload.kind !== "image") {
            message.warning("视频素材不能作为工作流 Agent 参考图");
            return;
        }
        setAgentReferences((value) => [
            ...value,
            {
                id: nanoid(),
                name: payload.title,
                type: payload.mimeType || "image/png",
                dataUrl: payload.dataUrl,
                storageKey: payload.storageKey,
                source: payload.source === "asset" ? "asset" : "library",
                assetId: payload.assetId,
                temporary: false,
            },
        ]);
        setAgentAssetPickerOpen(false);
    };

    const saveWorkflow = async (workflow: CreativeWorkflow) => {
        if (!workflow.name.trim()) {
            message.error("请输入工作流名称");
            return;
        }
        if (!workflow.config.promptTemplate.trim()) {
            message.error("请输入提示词模板");
            return;
        }
        const now = nowMs();
        let normalized = normalizeWorkflow({ ...workflow, name: workflow.name.trim(), category: workflow.category.trim(), updatedAt: now, createdAt: workflow.createdAt || now });
        try {
            if (token && workflowSyncEnabledRef.current) {
                normalized = recordToWorkflow(await saveUserWorkflow(token, workflowToRecord(normalized)));
                await refreshWorkflows();
            } else {
                await saveWorkflows([normalized, ...workflows.filter((item) => item.id !== normalized.id)]);
            }
        } catch (error) {
            await saveWorkflows([normalized, ...workflows.filter((item) => item.id !== normalized.id)]);
            message.warning(error instanceof Error && error.message === "接口不存在" ? "工作流同步接口不可用，已先保存到本地。请重启后端后再同步到账号。" : "远端保存失败，已先保存到本地");
        }
        if (agentDraft?.id === workflow.id) {
            await cleanupAgentReferences();
            setAgentDraft(null);
        }
        setEditingWorkflow(null);
        message.success("工作流已保存");
    };

    const duplicateWorkflow = async (workflow: CreativeWorkflow) => {
        const now = nowMs();
        const copy = normalizeWorkflow({ ...workflow, id: nanoid(), ownerUserId: undefined, editable: true, scope: "private", name: `${workflow.name} 副本`, createdAt: now, updatedAt: now, lastRunAt: undefined });
        try {
            if (token && workflowSyncEnabledRef.current) {
                await saveUserWorkflow(token, workflowToRecord(copy));
                await refreshWorkflows();
            } else {
                await saveWorkflows([copy, ...workflows]);
            }
        } catch (error) {
            await saveWorkflows([copy, ...workflows]);
            message.warning(error instanceof Error && error.message === "接口不存在" ? "工作流同步接口不可用，副本已先保存到本地。请重启后端。" : "远端复制失败，副本已先保存到本地");
        }
    };

    const deleteWorkflow = async (workflow: CreativeWorkflow) => {
        const confirmed = await confirm({
            title: "删除工作流",
            description: `确定删除「${workflow.name}」吗？本地模板会被移除，已开始的系列运行和图片历史不受影响。`,
            confirmText: "删除",
            tone: "danger",
        });
        if (!confirmed) return;
        try {
            if (token && workflowSyncEnabledRef.current) {
                await deleteUserWorkflow(token, workflow.id);
                await refreshWorkflows();
            } else {
                await saveWorkflows(workflows.filter((item) => item.id !== workflow.id));
            }
        } catch (error) {
            await saveWorkflows(workflows.filter((item) => item.id !== workflow.id));
            message.warning(error instanceof Error && error.message === "接口不存在" ? "工作流同步接口不可用，已先从本地移除。请重启后端。" : "远端删除失败，已先从本地移除");
        }
        if (runningWorkflow?.id === workflow.id) setRunningWorkflow(null);
    };

    const runWorkflowAgent = async () => {
        const text = agentPrompt.trim();
        if (!text) {
            message.error("请输入工作流需求");
            return;
        }
        if (!token) {
            message.warning("请先登录后使用工作流创建 Agent");
            return;
        }
        setAgentLoading(true);
        try {
            const textModel = agentTextModel || effectiveConfig.textModel || effectiveConfig.model;
            const textChannelId = agentTextChannelId || effectiveConfig.textChannelId;
            const textConfig = { ...effectiveConfig, model: textModel, textModel, textChannelId, activeChannelId: textChannelId };
            if (!isAiConfigReady(textConfig, textModel)) {
                openConfigDialog(true);
                return;
            }
            const localChannel = effectiveConfig.channelMode === "local" ? localChannelForActiveModel(textConfig) : null;
            const referenceDataUrls = await Promise.all(agentReferences.map((image) => imageToDataUrl(image)));
            const result = await draftUserWorkflow<Partial<CreativeWorkflow>>(token, {
                prompt: text,
                scope: agentScope,
                model: textModel,
                channelId: textChannelId,
                channelMode: effectiveConfig.channelMode,
                protocol: channelProtocolForConfig(textConfig),
                baseUrl: localChannel?.baseUrl,
                apiKey: localChannel?.apiKey,
                references: referenceDataUrls.filter(Boolean),
            });
            setAgentDraft(normalizeAgentDraft(result.draft, effectiveConfig, agentScope));
            setAgentWarnings(result.warnings || []);
        } catch (error) {
            message.error(errorMessage(error, "工作流 Agent 生成失败"));
        } finally {
            setAgentLoading(false);
        }
    };

    const applyAgentDraft = () => {
        if (!agentDraft) return;
        setEditingWorkflow(agentDraft);
        setAgentOpen(false);
    };

    const runWorkflow = async () => {
        if (!runningWorkflow) return;
        const missing = runningWorkflow.variables.find((item) => item.required && !String(inputValues[item.key] || "").trim());
        if (missing) {
            message.error(`请填写 ${missing.label}`);
            return;
        }
        if (runningWorkflow.mode === "multi_image_series") {
            await generateSeriesPromptDrafts();
            return;
        }
        void startWorkflowImageTask(runningWorkflow, renderedPrompt, { ...inputValues }, [...workflowReferences]);
    };

    const generateSeriesPromptDrafts = async () => {
        if (!runningWorkflow) return;
        const promptModel = runningWorkflow.seriesConfig.promptModel || effectiveConfig.textModel || effectiveConfig.model;
        const promptChannelId = runningWorkflow.seriesConfig.promptChannelId || effectiveConfig.textChannelId;
        const textConfig = { ...effectiveConfig, model: promptModel, textModel: promptModel, textChannelId: promptChannelId, activeChannelId: promptChannelId, systemPrompt: effectiveConfig.systemPrompts.workflow || effectiveConfig.systemPrompt };
        if (!isAiConfigReady(textConfig, promptModel)) {
            message.warning("请先完成文本模型配置");
            openConfigDialog(true);
            return;
        }
        setSeriesDraftLoading(true);
        try {
            const count = Math.max(1, Math.min(20, Number(runningWorkflow.seriesConfig.targetCount) || Number(runningWorkflow.config.count) || 4));
            const answer = await requestImageQuestion(textConfig, [{ role: "user", content: buildSeriesPromptDraftRequest(runningWorkflow, renderedPrompt, count, inputValues) }], () => {});
            if (!currentOwner() || activeRunner.current !== runningWorkflow.id) return;
            const drafts = parseSeriesPromptDrafts(answer, count, renderedPrompt);
            // 生成草稿即建立运行实例：冻结当次模板、输入和参考图；重新生成则整体替换并刷新快照。
            const existing = runCache.get(runningWorkflow.id);
            storeSeriesRun(existing
                ? refreshSeriesRun(existing, runningWorkflow, { ...inputValues }, [...workflowReferences], drafts)
                : createSeriesRun(runningWorkflow, inputValues, workflowReferences, drafts));
            message.success("多图提示词已生成，请审核后生成图片");
            if (runningWorkflow.seriesConfig.reviewRequired === false) {
                runAllSeriesDrafts(drafts);
            }
        } catch (error) {
            message.error(errorMessage(error, "多图提示词生成失败"));
        } finally {
            setSeriesDraftLoading(false);
        }
    };

    const updateSeriesDraft = (id: string, patch: Partial<SeriesPromptDraft>) => {
        const item = seriesDrafts.find((draft) => draft.id === id);
        if (item?.locked && (patch.title !== undefined || patch.prompt !== undefined)) {
            message.warning("已锁定，请先解锁再修改标题或提示词");
            return;
        }
        setSeriesDrafts((value) => value.map((draft) => (draft.id === id ? { ...draft, ...patch } : draft)));
    };

    const onSeriesSettled = (taskId: string, id: string, patch: Partial<SeriesPromptDraft>) => {
        if (!currentOwner() || !seriesQueue.finish(id, taskId)) return;
        for (const run of runCache.values()) {
            const items = settleSeriesRunItem(run.items, { draftId: id, taskId, status: patch.status === "success" ? "success" : "failed", error: patch.error, resultIds: patch.resultIds });
            if (!items) continue;
            storeSeriesRun(updateSeriesRunItems(run, items));
            break;
        }
    };
    const { pollRecoveredWorkflowTasks, recoverWorkflowTasks, trackWorkflowTaskLogs, saveWorkflowTaskLog, stopWorkflowTask } = useWorkflowTaskRecovery({
        token,
        effectiveConfig,
        stoppingTaskIds,
        setWorkflowTasks,
        setRunResults,
        setStoppingTaskIds,
        resolveSeriesDraftId: (taskId) => restoredSeries.current.get(taskId),
        onSeriesRecovered: (task) => {
            if (task.seriesDraftId) seriesQueue.recover(task.seriesWorkflowId || task.workflowId, task.seriesDraftId, task.id);
        },
        onSeriesSettled,
        onGenerationLogSaved,
        onWorkflowTaskSuccess,
        onWorkflowTaskFailure,
    });
    useLayoutEffect(() => {
        pollRecoveredTasksRef.current = pollRecoveredWorkflowTasks;
        recoverWorkflowTasksRef.current = recoverWorkflowTasks;
    });

    const moveSeriesDraft = (id: string, direction: -1 | 1) => {
        if (seriesDrafts.find((item) => item.id === id)?.locked) {
            message.warning("已锁定，请先解锁再调整顺序");
            return;
        }
        setSeriesDrafts((value) => {
            const index = value.findIndex((item) => item.id === id);
            const target = index + direction;
            if (index < 0 || target < 0 || target >= value.length) return value;
            const next = [...value];
            [next[index], next[target]] = [next[target], next[index]];
            return next;
        });
    };

    const deleteSeriesDraft = (id: string) => {
        if (seriesDrafts.find((item) => item.id === id)?.locked) {
            message.warning("已锁定，请先解锁再删除");
            return;
        }
        setSeriesDrafts((value) => value.filter((item) => item.id !== id));
    };

    const markSeriesDraftUnsubmitted = async (id: string) => {
        const item = seriesDrafts.find((draft) => draft.id === id);
        if (!item || item.status !== "unknown") return;
        const confirmed = await confirm({
            title: "标记为未提交",
            description: "确认这一张没有在生成？标记后会清除任务记录并回到待生成，可重新生成。",
            confirmText: "标记未提交",
        });
        if (!confirmed) return;
        if (item.taskId) seriesQueue.finish(item.id, item.taskId);
        setSeriesDrafts((items) => markSeriesItemUnsubmitted(items, id));
        setWorkflowTasks((tasks) => removeUnknownSeriesTask(tasks, id));
        message.success("已标记为未提交，可继续生成");
    };

    const clearSeriesDrafts = async () => {
        setSeriesDrafts([]);
        message.success("已清空多图草稿");
    };

    const applySeriesBatchAppend = () => {
        const text = seriesBatchAppend.trim();
        if (!text) {
            message.warning("请输入要追加的批量要求");
            return;
        }
        const { ids, lockedIds } = resolveSeriesAppendTargets(seriesDrafts, isSeriesBusy, seriesAppendScope, seriesAppendIds);
        if (lockedIds.length) {
            message.error(`选中的 ${lockedIds.length} 张草稿已锁定，请先解锁再追加`);
            return;
        }
        if (!ids.length) {
            message.warning("当前范围没有可追加的草稿");
            return;
        }
        setSeriesDrafts((value) => appendSeriesPrompts(value, text, isSeriesBusy, seriesAppendScope, seriesAppendIds));
        resetSeriesBatchAppend();
    };

    const runSeriesDraft = (draft: SeriesPromptDraft, index: number) => {
        if (!runningWorkflow || !canRunSeriesItem(draft, isSeriesBusy)) return;
        // 继续生成沿用运行快照：模板后来被修改也不改变本组参数与输入。
        const run = runCache.get(runningWorkflow.id);
        const workflow = run ? seriesRunWorkflow(run) : runningWorkflow;
        startWorkflowImageTask(workflow, draft.prompt.trim(), { ...(run?.inputValues || inputValues) }, [...(run?.references || workflowReferences)], 1, draft.id, draft.title || `第 ${index + 1} 张`, index + 1);
    };

    const runAllSeriesDrafts = (items = seriesDrafts) => items.forEach(runSeriesDraft);

    const runSeriesDraftsById = (ids: string[]) => {
        ids.forEach((id) => {
            const index = seriesDrafts.findIndex((item) => item.id === id);
            if (index >= 0) runSeriesDraft(seriesDrafts[index], index);
        });
    };

    /** 生成所选：显式选中的锁定/待核对项不静默丢弃，提示名称与数量后再生成其余项。 */
    const runSelectedSeriesDrafts = () => {
        const locked = seriesSelectedDrafts.filter((item) => item.locked).length;
        const unknown = seriesSelectedDrafts.filter((item) => !item.locked && item.status === "unknown").length;
        const skipped = [locked ? `锁定 ${locked} 张` : "", unknown ? `待核对 ${unknown} 张` : ""].filter(Boolean);
        if (skipped.length) message.warning(`已跳过 ${skipped.join("、")}，请先解锁或核对后再生成`);
        if (!seriesRunnableSelected.length) {
            if (!skipped.length) message.warning("所选制作项都没有可生成的当前草稿");
            return;
        }
        runSeriesDraftsById(seriesRunnableSelected);
    };

    const startWorkflowImageTask = (workflow: CreativeWorkflow, promptSnapshot: string, inputSnapshot: Record<string, string>, referencesSnapshot: ReferenceImage[], countOverride?: number, seriesDraftId?: string, seriesTitle?: string, seriesIndex?: number) => {
        const runtime = resolveWorkflowRuntime(workflow, effectiveConfig);
        const model = runtime.model;
        const runConfig = buildRunConfig(effectiveConfig, workflow.config, runtime);
        if (!isAiConfigReady(runConfig, model)) {
            message.warning("请先完成 API 配置");
            openConfigDialog(true);
            return;
        }

        const taskId = nanoid();
        const launch = async () => {
            if (!currentOwner()) return;
            if (seriesDraftId) setSeriesDrafts(items => items.map(item => item.id === seriesDraftId ? { ...item, taskId, status: "running", error: undefined } : item), workflow.id);
            const startedAt = nowMs();
            const count = Math.max(1, Math.min(10, countOverride || Number(runConfig.count) || 1));
            const taskConfig = { ...workflow.config, model, imageModel: model, imageChannelId: runtime.channelId, apiMode: runtime.apiMode, count: String(count) };
            const snapshot = { workflowId: workflow.id, workflowName: workflow.name, prompt: promptSnapshot, inputs: inputSnapshot, references: referencesSnapshot, model, apiMode: runtime.apiMode, config: taskConfig, count, startedAt };
            onWorkflowTaskStarted?.({ taskId, ...snapshot });
            setWorkflowTasks(value => [
                { id: taskId, ...snapshot, status: "running", images: [], seriesDraftId, seriesTitle, seriesIndex },
                ...value.filter(item => !seriesDraftId || item.seriesDraftId !== seriesDraftId || item.status !== "failed"),
            ]);
            message.success(seriesTitle ? `${seriesTitle} 已开始生成` : "工作流任务已开始");
            const request = { taskId, workflow, prompt: promptSnapshot, inputSnapshot, references: referencesSnapshot, runConfig, taskConfig, model, count, startedAt, seriesDraftId, seriesTitle, seriesIndex };
            if (runConfig.channelMode === "remote" || (runConfig.channelMode === "local" && token)) return createWorkflowImageTasks(request);
            return executeWorkflowTask({ ...request, performanceStartedAt: nowPerformanceMs() });
        };
        if (!seriesDraftId) return launch();
        const limit = Math.max(1, Math.min(6, Number(workflow.seriesConfig.concurrency) || 3));
        seriesQueue.enqueue(workflow.id, seriesDraftId, taskId, limit, () => void launch()?.catch(error => {
            const reason = errorMessage(error, "工作流图片任务创建失败");
            onSeriesSettled(taskId, seriesDraftId, { status: "failed", error: reason });
            setWorkflowTasks(items => items.map(t => t.id === taskId ? { ...t, status: "failed", error: reason } : t));
            message.error(reason);
        }));
    };

    const retryWorkflowTask = async (task: WorkflowTask) => {
        if (task.seriesDraftId) {
            // 重试只认运行快照：模板被修改或删除后仍按当次参数重发，制作项换了新任务则拒绝旧卡重试。
            const run = await loadSeriesRun(task.seriesWorkflowId || task.workflowId);
            if (!currentOwner()) return;
            const target = run ? seriesRetryTarget(run, task) : null;
            if (!target) {
                message.warning(run ? "草稿已重试、锁定或状态变化，请从当前草稿处理" : "找不到该任务的运行记录，请从当前模板重新生成");
                return;
            }
            void startWorkflowImageTask(target.workflow, target.item.prompt.trim(), target.inputs, target.references, 1, target.item.id, target.item.title || `第 ${target.index + 1} 张`, target.index + 1);
            return;
        }
        const workflow = workflowForRetry(task);
        if (!workflow) return;
        const template = workflows.find(item => item.id === workflow.id);
        if (template) workflow.seriesConfig = template.seriesConfig;
        void startWorkflowImageTask(workflow, task.prompt, { ...task.inputs }, task.references, task.count, task.seriesDraftId, task.seriesTitle, task.seriesIndex);
    };

    const createWorkflowImageTasks = async ({
        taskId,
        workflow,
        prompt,
        inputSnapshot,
        references,
        runConfig,
        taskConfig,
        model,
        count,
        startedAt,
        seriesDraftId,
        seriesTitle,
        seriesIndex,
    }: {
        taskId: string;
        workflow: CreativeWorkflow;
        prompt: string;
        inputSnapshot: Record<string, string>;
        references: ReferenceImage[];
        runConfig: AiConfig;
        taskConfig: WorkflowGenerationConfig;
        model: string;
        count: number;
        startedAt: number;
        seriesDraftId?: string;
        seriesTitle?: string;
        seriesIndex?: number;
    }) => {
        const category = await ensureWorkflowCategory(workflow.name);
        const taskLogs = Array.from({ length: count }, (_, index) => {
            const id = nanoid();
            const clientTaskId = `client_workflow_image_task_${taskId}_${index}`;
            return buildImageHistoryLog({
                id,
                workflow,
                prompt,
                config: { ...taskConfig, channelMode: runConfig.channelMode, activeChannelId: runConfig.activeChannelId },
                model,
                images: [],
                durationMs: 0,
                inputs: inputSnapshot,
                references,
                categoryIds: category ? [category.id] : [],
                seriesTitle,
                seriesIndex,
                status: "生成中",
                task: { id: clientTaskId, status: "queued", progress: 0, source: "workflow", source_id: id, createdAt: startedAt.toString(), created_at: startedAt.toString() },
            });
        });
        const createdLogs: ImageHistoryLog[] = [];
        const settled = await Promise.allSettled(
            taskLogs.map(async (log, index) => {
                let submitted = false;
                const link = { seriesDraftId, seriesWorkflowId: workflow.id };
                try {
                    if (seriesDraftId && log.task) await saveWorkflowTaskLog({ ...log, task: { ...log.task, ...link } });
                    const task = await createCanvasImageTask({ ...runConfig, seedIndex: index, seedCount: count, count: "1" }, prompt, references, { source: "workflow", sourceId: log.id, clientTaskId: log.task?.id || `${taskId}:${index}`, onServerTask: () => { submitted = true; } });
                    const savedLog = { ...log, task: { ...task, ...link }, lastPolledAt: nowMs() };
                    await saveWorkflowTaskLog(savedLog);
                    createdLogs.push(savedLog);
                } catch (error) {
                    if (seriesDraftId && submitted && !(error instanceof ImageRequestError) && log.task) {
                        createdLogs.push({ ...log, task: { ...log.task, ...link } });
                        setSeriesDrafts(items => items.map(item => item.taskId === taskId ? { ...item, status: "unknown", error: "提交结果未知，正在核对原任务" } : item), workflow.id);
                        return;
                    }
                    const messageText = errorMessage(error, "工作流图片任务创建失败");
                    await saveWorkflowTaskLog({ ...log, status: "失败", durationMs: nowMs() - startedAt, failCount: 1, errors: [messageText], lastPolledAt: nowMs() });
                    throw error;
                }
            }),
        );
        const createdCount = settled.filter((item) => item.status === "fulfilled").length;
        if (createdCount) trackWorkflowTaskLogs(taskId, createdLogs, startedAt, seriesDraftId);
        onGenerationLogSaved?.();
        if (!createdCount) {
            const messageText = "工作流图片任务创建失败";
            if (seriesDraftId) onSeriesSettled(taskId, seriesDraftId, { status: "failed", error: messageText });
            setWorkflowTasks((value) => value.map((task) => (task.id === taskId ? { ...task, status: "failed", endedAt: nowMs(), durationMs: nowMs() - startedAt, error: messageText } : task)));
            onWorkflowTaskFailure?.({ taskId, error: messageText, durationMs: nowMs() - startedAt, endedAt: nowMs() });
            message.error(messageText);
            return;
        }
        message.success(`已创建 ${createdCount} 个工作流图片任务`);
        if (createdCount < count) message.warning(`${count - createdCount} 个工作流图片任务创建失败`);
    };

    const executeWorkflowTask = async ({
        taskId,
        workflow,
        prompt,
        inputSnapshot,
        references,
        runConfig,
        taskConfig,
        model,
        count,
        startedAt,
        performanceStartedAt,
        seriesDraftId,
        seriesTitle,
        seriesIndex,
    }: {
        taskId: string;
        workflow: CreativeWorkflow;
        prompt: string;
        inputSnapshot: Record<string, string>;
        references: ReferenceImage[];
        runConfig: AiConfig;
        taskConfig: WorkflowGenerationConfig;
        model: string;
        count: number;
        startedAt: number;
        performanceStartedAt: number;
        seriesDraftId?: string;
        seriesTitle?: string;
        seriesIndex?: number;
    }) => {
        try {
            const images = await Promise.all(Array.from({ length: count }, () => (references.length ? requestEdit({ ...runConfig, count: "1" }, prompt, references) : requestGeneration({ ...runConfig, count: "1" }, prompt))));
            const flattened = images.flat();
            if (!flattened.length) throw new Error("接口没有返回图片");
            const durationMs = nowPerformanceMs() - performanceStartedAt;
            const storedImages = await Promise.all(
                flattened.map(async (image) => {
                    const meta = image.width && image.height && image.mimeType ? { width: image.width, height: image.height, mimeType: image.mimeType } : await readImageMeta(image.dataUrl);
                    return {
                        id: image.id,
                        dataUrl: image.dataUrl,
                        displayUrl: image.dataUrl,
                        storageKey: image.storageKey || "",
                        durationMs,
                        width: meta.width,
                        height: meta.height,
                        bytes: image.bytes || getDataUrlByteSize(image.dataUrl),
                        mimeType: image.mimeType || meta.mimeType,
                    };
                }),
            );
            const category = await ensureWorkflowCategory(workflow.name);
            const log = buildImageHistoryLog({
                workflow,
                prompt,
                config: taskConfig,
                model,
                images: storedImages,
                durationMs,
                inputs: inputSnapshot,
                references,
                categoryIds: category ? [category.id] : [],
                seriesTitle,
                seriesIndex,
            });
            await imageLogStore.setItem(log.id, serializeHistoryLog(log));
            onGenerationLogSaved?.();
            const finishedAt = nowMs();
            setWorkflows((value) => {
                const next = value.map((item) => (item.id === workflow.id ? { ...item, lastRunAt: finishedAt, updatedAt: finishedAt } : item)).sort((a, b) => b.updatedAt - a.updatedAt);
                void workflowStore.setItem(WORKFLOW_STORE_KEY, next);
                return next;
            });
            if (token && workflowSyncEnabledRef.current && workflow.editable !== false) void saveUserWorkflow(token, workflowToRecord({ ...workflow, lastRunAt: finishedAt, updatedAt: finishedAt })).catch(() => {});
            setRunningWorkflow((value) => (value?.id === workflow.id ? { ...value, lastRunAt: finishedAt, updatedAt: finishedAt } : value));
            const nextResults = storedImages.map((image) => ({
                id: image.id,
                workflowId: workflow.id,
                workflowName: workflow.name,
                prompt,
                imageUrl: image.displayUrl,
                storageKey: image.storageKey,
                width: image.width,
                height: image.height,
                bytes: image.bytes,
                mimeType: image.mimeType,
                durationMs,
                createdAt: finishedAt,
            }));
            if (seriesDraftId) {
                onSeriesSettled(taskId, seriesDraftId, { status: "success", resultIds: nextResults.map((image) => image.id) });
            }
            setWorkflowTasks((value) =>
                value.map((task) =>
                    task.id === taskId
                        ? {
                              ...task,
                              status: "success",
                              endedAt: finishedAt,
                              durationMs,
                              images: nextResults,
                          }
                        : task,
                ),
            );
            setRunResults((value) => [...nextResults, ...value]);
            onWorkflowTaskSuccess?.({ taskId, images: nextResults, durationMs, endedAt: finishedAt });
            message.success("工作流运行完成，结果已写入生图历史");
        } catch (error) {
            const finishedAt = nowMs();
            const messageText = errorMessage(error, "工作流运行失败");
            if (seriesDraftId) {
                onSeriesSettled(taskId, seriesDraftId, { status: "failed", error: messageText });
            }
            setWorkflowTasks((value) =>
                value.map((task) =>
                    task.id === taskId
                        ? {
                              ...task,
                              status: "failed",
                              endedAt: finishedAt,
                              durationMs: finishedAt - startedAt,
                              error: messageText,
                          }
                        : task,
                ),
            );
            onWorkflowTaskFailure?.({ taskId, error: messageText, durationMs: finishedAt - startedAt, endedAt: finishedAt });
            message.error(messageText);
        }
    };

    const seriesPreviewItems: SeriesDeliveryPreviewItem[] = seriesDrafts.map((draft, index) => {
        const status = isSeriesBusy(draft.id) && draft.status !== "unknown" ? "running" : draft.status;
        return { id: draft.id, number: index + 1, title: draft.title || `第 ${index + 1} 张`, status, locked: draft.locked, mediaUrl: seriesItemMediaOf(draft)?.displayUrl, candidates: seriesItemCandidates(draft).length };
    });
    const seriesReplaceDraft = seriesDrafts.find((draft) => draft.id === seriesReplaceDraftId) || null;

    const createActions = (
        <>
            <Button icon={<Bot className="size-4" />} onClick={() => setAgentOpen(true)}>
                AI 创建
            </Button>
            <Button icon={<Layers3 className="size-4" />} onClick={() => setEditingWorkflow(createBlankWorkflow(effectiveConfig, "multi_image_series"))}>
                新建多图
            </Button>
            <Button type="primary" icon={<Plus className="size-4" />} onClick={() => setEditingWorkflow(createBlankWorkflow(effectiveConfig))}>
                新建工作流
            </Button>
        </>
    );

    return (
        <main className={`${embedded ? "h-full" : "h-full overflow-y-auto bg-transparent"} text-foreground`}>
            <div className={`relative isolate flex flex-col ${embedded ? "h-full gap-4 overflow-y-auto p-4" : "page-shell gap-6 py-10 sm:py-12"}`}>
                {embedded ? (
                    <section className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
                        <p className="min-w-0 text-xs leading-5 text-muted-foreground">选择模板并启动任务，结果会写入生图历史。</p>
                        <div className="flex flex-wrap items-center gap-2">{createActions}</div>
                    </section>
                ) : (
                    <PageHeader
                        title="工作流"
                        description="把固定提示词与参数沉淀成模板，每次只填变量，就能批量复用同一套创作方法。"
                        meta={
                            <>
                                <span className="chip chip-brand">{filteredWorkflows.length} 个模板</span>
                                {runningTaskCount ? <span className="chip">{runningTaskCount} 运行中</span> : null}
                            </>
                        }
                        actions={createActions}
                    />
                )}

                {embedded && runningTaskCount ? (
                    <section className="rounded-xl border border-border/70 bg-card/70 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-sm font-medium">
                                <LoaderCircle className="size-4 animate-spin" />
                                运行中任务
                                <Tag className="!m-0" color="processing">{runningTaskCount}</Tag>
                            </div>
                            <span className="text-xs text-muted-foreground">完成后结果会写入生图历史，可随时停止</span>
                        </div>
                        <div className="mt-2 space-y-1.5">
                            {runningTasks.map((task) => (
                                <div key={task.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border/60 bg-background/40 px-2.5 py-1.5 text-xs">
                                    <span className="min-w-0 flex-1 truncate" title={task.prompt}>{task.workflowName}{task.seriesTitle ? ` · ${task.seriesTitle}` : ""}</span>
                                    <span className="shrink-0 tabular-nums text-muted-foreground">{task.images.length}/{task.count} 张</span>
                                    <span className="shrink-0 tabular-nums text-muted-foreground">已用 {formatDuration(now - task.startedAt)}</span>
                                    <Button size="small" danger loading={stoppingTaskIds.includes(task.id)} onClick={() => void stopWorkflowTask(task)}>停止</Button>
                                </div>
                            ))}
                        </div>
                    </section>
                ) : null}

                <div className="flex flex-wrap items-center gap-3">
                    <SearchField value={query} onChange={setQuery} placeholder="搜索名称、分类、描述" />
                    <Select
                        className="w-32 shrink-0"
                        aria-label="工作流分类"
                        value={workflowCategory}
                        options={[{ value: "all", label: "全部分类" }, ...workflowCategories.map((category) => ({ value: category, label: category }))]}
                        onChange={setWorkflowCategory}
                    />
                </div>

                <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {visibleWorkflows.map((workflow) => (
                        <WorkflowCard key={workflow.id} workflow={workflow} onRun={() => openRunner(workflow)} onEdit={() => setEditingWorkflow(workflow)} onCopy={() => void duplicateWorkflow(workflow)} onDelete={() => void deleteWorkflow(workflow)} />
                    ))}
                    {!filteredWorkflows.length ? (
                        <div className="col-span-full rounded-xl border border-dashed border-border/70 bg-card/30">
                            <EmptyState title="暂无工作流" description="新建一个模板，或让 AI 根据描述生成工作流。" />
                        </div>
                    ) : null}
                </section>
                {filteredWorkflows.length > workflowPageSize ? <Pagination className="justify-center" current={workflowPage} pageSize={workflowPageSize} total={filteredWorkflows.length} showSizeChanger={false} onChange={setWorkflowPage} /> : null}

                {!hideTaskList && workflowTasks.length ? (
                    <section className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-base font-semibold">
                                <LoaderCircle className={`size-4 ${runningTaskCount ? "animate-spin" : ""}`} />
                                工作流任务
                                <Tag className="!m-0">{workflowTasks.length} 个</Tag>
                                {runningTaskCount ? (
                                    <Tag className="!m-0" color="processing">
                                        {runningTaskCount} 运行中
                                    </Tag>
                                ) : null}
                            </div>
                            <Button size="small" onClick={() => setWorkflowTasks((value) => value.filter((task) => task.status === "running"))}>
                                清理已完成
                            </Button>
                        </div>
                        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3">
                            {workflowTasks.map((task) => (
                                <WorkflowTaskCard key={task.id} task={task} now={now} stopping={stoppingTaskIds.includes(task.id)} onCopyPrompt={() => copyText(task.prompt)} onRetry={() => retryWorkflowTask(task)} onStop={() => void stopWorkflowTask(task)} onDownload={(image, index) => saveAs(image.imageUrl, `workflow-task-${index + 1}.png`)} />
                            ))}
                        </div>
                    </section>
                ) : null}

                {!hideTaskList && runResults.length ? (
                    <section className="space-y-3">
                        <div className="flex items-center gap-2 text-base font-semibold">
                            <Sparkles className="size-4" />
                            最近运行结果
                            <Tag className="!m-0">{runResults.length} 张</Tag>
                        </div>
                        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
                            {runResults.map((result, index) => (
                                <div key={result.id} className="overflow-hidden rounded-xl border border-border bg-card transition-[border-color,box-shadow] hover:border-border/70 hover:shadow-sm">
                                    <Image src={result.imageUrl} alt={result.workflowName} className="aspect-[4/3] object-cover" />
                                    <div className="space-y-1 p-2 text-xs">
                                        <div className="line-clamp-1 font-medium">{result.workflowName}</div>
                                        <div className="flex flex-wrap gap-1 text-muted-foreground">
                                            <Tag className="!m-0 !text-[10px]">
                                                {result.width}x{result.height}
                                            </Tag>
                                            <Tag className="!m-0 !text-[10px]">{formatBytes(result.bytes)}</Tag>
                                            <Tag className="!m-0 !text-[10px]">{formatDuration(result.durationMs)}</Tag>
                                        </div>
                                        <div className="flex justify-end gap-1">
                                            <Button size="small" icon={<Copy className="size-3.5" />} onClick={() => copyText(result.prompt)} />
                                            <Button size="small" icon={<Download className="size-3.5" />} onClick={() => saveAs(result.imageUrl, `workflow-${index + 1}.png`)} />
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </section>
                ) : null}
            </div>

            <WorkflowEditorModal
                open={Boolean(editingWorkflow)}
                workflow={editingWorkflow}
                modelConfig={effectiveConfig}
                theme={theme}
                onChange={setEditingWorkflow}
                onCancel={() => setEditingWorkflow(null)}
                onSave={(workflow) => void saveWorkflow(workflow)}
            />
            <WorkflowAgentModal
                open={agentOpen}
                onClose={() => setAgentOpen(false)}
                effectiveConfig={effectiveConfig}
                openConfigDialog={openConfigDialog}
                agentPrompt={agentPrompt}
                onPromptChange={setAgentPrompt}
                agentScope={agentScope}
                onScopeChange={setAgentScope}
                agentModel={agentModel}
                agentChannelId={agentChannelId}
                onModelChange={(model, channelId) => {
                    setAgentTextModel(model);
                    setAgentTextChannelId(channelId || "");
                }}
                agentModelInfo={agentModelInfo}
                agentReferences={agentReferences}
                onAddReferences={addAgentReferences}
                onRemoveReference={removeAgentReference}
                onOpenAssetPicker={() => setAgentAssetPickerOpen(true)}
                agentLoading={agentLoading}
                onGenerate={runWorkflowAgent}
                agentDraft={agentDraft}
                agentWarnings={agentWarnings}
                onApplyDraft={applyAgentDraft}
            />
            <Modal title={runningWorkflow?.name || "运行工作流"} open={Boolean(runningWorkflow)} width={980} onCancel={closeRunner} footer={null} destroyOnHidden>
                {runningWorkflow ? (
                    <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
                        <div className="space-y-3">
                            <div className="rounded-lg border border-border p-3">
                                <div className="text-sm font-medium">变量输入</div>
                                <div className="mt-3 space-y-3">
                                    {runningWorkflow.variables.map((variable) => (
                                        <WorkflowVariableInput key={variable.id} variable={variable} value={inputValues[variable.key] || ""} onChange={(value) => setInputValues((current) => ({ ...current, [variable.key]: value }))} />
                                    ))}
                                    {!runningWorkflow.variables.length ? <EmptyState className="py-6" title="此工作流没有变量" /> : null}
                                </div>
                            </div>
                            <div className="rounded-lg border border-border p-3">
                                <div className="flex items-center justify-between gap-3">
                                    <div className="text-sm font-medium">参考图</div>
                                    <div className="flex gap-2">
                                        <Button size="small" onClick={() => setWorkflowAssetPickerOpen(true)}>
                                            我的素材
                                        </Button>
                                        <Button size="small" onClick={() => workflowReferenceInputRef.current?.click()}>
                                            上传
                                        </Button>
                                    </div>
                                </div>
                                <input
                                    ref={workflowReferenceInputRef}
                                    type="file"
                                    accept="image/*"
                                    multiple
                                    className="hidden"
                                    onChange={(event) => {
                                        const input = event.currentTarget;
                                        void addWorkflowReferences(input.files).finally(() => {
                                            input.value = "";
                                        });
                                    }}
                                />
                                {workflowReferences.length ? (
                                    <div className="mt-3 grid grid-cols-4 gap-2">
                                        {workflowReferences.map((image) => (
                                            <div key={image.id} className="group relative overflow-hidden rounded-md border border-border">
                                                <img loading="lazy" decoding="async" src={image.dataUrl} alt={image.name} className="aspect-square w-full object-cover" />
                                                <button
                                                    type="button"
                                                    className="absolute right-1 top-1 grid size-6 place-items-center rounded bg-black/65 text-white opacity-0 transition group-hover:opacity-100"
                                                    onClick={() => void removeWorkflowReference(image.id)}
                                                    aria-label="删除参考图"
                                                >
                                                    <Trash2 className="size-3.5" />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <div className="mt-3 rounded-md border border-dashed border-border py-5 text-center text-xs text-muted-foreground">未添加参考图</div>
                                )}
                            </div>
                            <Button block type="primary" size="large" disabled={seriesBusy} loading={seriesDraftLoading} icon={runningWorkflow.mode === "multi_image_series" ? <Layers3 className="size-4" /> : <Play className="size-4" />} onClick={() => void runWorkflow()}>
                                {runningWorkflow.mode === "multi_image_series" ? "生成提示词" : "启动任务"}
                            </Button>
                            <p className="mt-1.5 text-center text-[10px] leading-4 text-muted-foreground/70">
                                计费：平台工作流按后台单价扣算力点{user ? ` · 当前余额 ${user.credits.toLocaleString()}` : ""}；个人渠道工作流不扣积分。
                            </p>
                        </div>
                        <div className="space-y-3">
                            <div className="rounded-lg border border-border p-3">
                                <div className="mb-2 flex items-center justify-between">
                                    <span className="text-sm font-medium">生成提示词预览</span>
                                    <Button size="small" icon={<Copy className="size-3.5" />} onClick={() => copyText(renderedPrompt)}>
                                        复制
                                    </Button>
                                </div>
                                <Typography.Paragraph className="!mb-0 max-h-72 overflow-y-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-sm dark:bg-background">{renderedPrompt || "填写变量后会在这里预览最终提示词"}</Typography.Paragraph>
                            </div>
                            <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                                <InfoPill label="模型" value={resolveWorkflowRuntime(runningWorkflow, effectiveConfig).model} />
                                <InfoPill label="接口" value={resolveWorkflowRuntime(runningWorkflow, effectiveConfig).apiMode === "chat" ? "Chat" : resolveWorkflowRuntime(runningWorkflow, effectiveConfig).apiMode === "responses" ? "Responses" : "Images"} />
                                <InfoPill label="尺寸" value={runningWorkflow.config.size || effectiveConfig.size} />
                                <InfoPill label={runningWorkflow.mode === "multi_image_series" ? "草稿数量" : "数量"} value={`${runningWorkflow.mode === "multi_image_series" ? runningWorkflow.seriesConfig.targetCount || "4" : runningWorkflow.config.count || "1"} 张`} />
                            </div>
                            {runningWorkflow.mode === "multi_image_series" ? (
                                <div className="rounded-lg border border-border p-3">
                                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex items-center gap-2 text-sm font-medium">
                                            <Layers3 className="size-4" />
                                            多图提示词
                                            <Tag className="!m-0">{seriesDrafts.length} 条</Tag>
                                        </div>
                                        <div className="flex flex-wrap justify-end gap-2">
                                            {seriesDrafts.length ? (
                                                <Button size="small" danger disabled={seriesBusy} onClick={() => void clearSeriesDrafts()}>
                                                    清空草稿
                                                </Button>
                                            ) : null}
                                            <Button size="small" disabled={seriesBusy} loading={seriesDraftLoading} onClick={() => void generateSeriesPromptDrafts()}>
                                                重新生成
                                            </Button>
                                            {seriesContinue.length ? (
                                                <Button size="small" onClick={() => runSeriesDraftsById(seriesContinue)}>
                                                    继续未完成（{seriesContinue.length}）
                                                </Button>
                                            ) : null}
                                            {seriesRetry.length ? (
                                                <Button size="small" onClick={() => runSeriesDraftsById(seriesRetry)}>
                                                    重试失败（{seriesRetry.length}）
                                                </Button>
                                            ) : null}
                                            <Button size="small" type="primary" disabled={!seriesGenerateIds.length} onClick={() => void runAllSeriesDrafts()}>
                                                全部生成
                                            </Button>
                                        </div>
                                    </div>
                                    {seriesDrafts.length ? (
                                        <>
                                            {activeSeriesRun ? (
                                                <div className="mb-2.5 rounded-lg border border-border/70 bg-background/40 p-2.5">
                                                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                                        <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                                                            <Images className="size-3.5" />
                                                            整组预览
                                                            <Tag className="!m-0">{seriesDrafts.length} 张</Tag>
                                                            {seriesFinalized ? <Tag className="!m-0" color="success">已定稿</Tag> : null}
                                                        </div>
                                                        <div className="flex flex-wrap justify-end gap-1.5">
                                                            <Button size="small" disabled={!seriesSelectedDrafts.length} onClick={() => lockSeriesSelected(true)}>锁定所选</Button>
                                                            <Button size="small" disabled={!seriesSelectedDrafts.length} onClick={() => lockSeriesSelected(false)}>解锁所选</Button>
                                                            <Button size="small" disabled={!seriesSelectedDrafts.length} onClick={runSelectedSeriesDrafts}>生成所选（{seriesRunnableSelected.length}）</Button>
                                                            <Button size="small" icon={<CheckCircle2 className="size-3.5" />} loading={seriesDelivering === "finalize"} disabled={seriesFinalized} onClick={() => void finalizeSeriesRun()}>{seriesFinalized ? "已定稿" : "整组定稿"}</Button>
                                                            <Button size="small" icon={<Download className="size-3.5" />} loading={seriesDelivering === "download"} onClick={() => void downloadSeriesZip()}>整组下载</Button>
                                                        </div>
                                                    </div>
                                                    <SeriesDeliveryPreview
                                                        items={seriesPreviewItems}
                                                        selected={seriesSelectedIds}
                                                        onSelect={toggleSeriesSelected}
                                                        onLocate={locateSeriesDraft}
                                                        onReplace={setSeriesReplaceDraftId}
                                                        onDeepEdit={(id) => {
                                                            const draft = seriesDrafts.find((entry) => entry.id === id);
                                                            if (draft) void handoffSeriesItem(draft);
                                                        }}
                                                        onMarkUnsubmitted={(id) => void markSeriesDraftUnsubmitted(id)}
                                                    />
                                                    <p className="mt-1.5 text-[10px] leading-4 text-muted-foreground">{seriesFinalized ? "下载顺序与定稿一致；修改内容、顺序或采用图后会解除定稿。" : "整组定稿后才能整组下载；缺图、失败或待核对项可先在预览里定位处理。"}</p>
                                                </div>
                                            ) : null}
                                            {seriesSummaryText ? <div className="mb-2 text-xs text-muted-foreground">{seriesSummaryText}</div> : null}
                                            <div className="mb-2 flex flex-wrap items-center gap-2">
                                                <Select<SeriesAppendScope>
                                                    aria-label="批量追加范围"
                                                    className="w-28"
                                                    value={seriesAppendScope}
                                                    onChange={setSeriesAppendScope}
                                                    options={[{ label: "未完成", value: "unfinished" }, { label: "选中", value: "selected" }, { label: "全部", value: "all" }]}
                                                />
                                                {seriesAppendScope === "selected" && (
                                                    <Select<string[]>
                                                        mode="multiple"
                                                        allowClear
                                                        maxTagCount="responsive"
                                                        className="min-w-40 flex-1"
                                                        placeholder="选择要追加的草稿"
                                                        value={seriesAppendIds.filter((id) => seriesDrafts.some((item) => item.id === id))}
                                                        onChange={setSeriesAppendIds}
                                                        options={seriesDrafts.map((item, index) => ({
                                                            label: `第 ${index + 1} 张 ${item.title}`,
                                                            value: item.id,
                                                            disabled: !canAppendSeriesPrompt(item, isSeriesBusy, "all"),
                                                        }))}
                                                    />
                                                )}
                                                <Typography.Text type="secondary">跳过已锁定、排队中、运行中和状态未知的草稿</Typography.Text>
                                            </div>
                                            <div className="mb-3 flex gap-2">
                                                <Input value={seriesBatchAppend} placeholder="批量追加要求，例如：统一使用同一套品牌色和字体风格" onChange={(event) => setSeriesBatchAppend(event.target.value)} />
                                                <Button onClick={applySeriesBatchAppend}>批量追加（{resolveSeriesAppendTargets(seriesDrafts, isSeriesBusy, seriesAppendScope, seriesAppendIds).ids.length}）</Button>
                                            </div>
                                            <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                                                {seriesDrafts.map((draft, index) => (
                                                    <div key={draft.id} ref={(node) => {
                                                        if (node) seriesDraftRefs.current.set(draft.id, node);
                                                        else seriesDraftRefs.current.delete(draft.id);
                                                    }}>
                                                        <SeriesPromptDraftCard
                                                            draft={isSeriesBusy(draft.id) && draft.status !== "unknown" ? { ...draft, status: "running" } : draft}
                                                            index={index}
                                                            isFirst={index === 0}
                                                            isLast={index === seriesDrafts.length - 1}
                                                            onChange={(patch) => updateSeriesDraft(draft.id, patch)}
                                                            onToggleLock={() => updateSeriesDraft(draft.id, { locked: !draft.locked })}
                                                            onGenerate={() => void runSeriesDraft(draft, index)}
                                                            onCopy={() => copyText(draft.prompt)}
                                                            onMoveUp={() => moveSeriesDraft(draft.id, -1)}
                                                            onMoveDown={() => moveSeriesDraft(draft.id, 1)}
                                                            onDelete={() => deleteSeriesDraft(draft.id)}
                                                            onMarkUnsubmitted={() => void markSeriesDraftUnsubmitted(draft.id)}
                                                        />
                                                    </div>
                                                ))}
                                            </div>
                                        </>
                                    ) : (
                                        <div className="rounded-md border border-dashed border-border py-10 text-center text-sm text-muted-foreground">点击“生成提示词”后在这里审核每张图的提示词</div>
                                    )}
                                </div>
                            ) : null}
                        </div>
                    </div>
                ) : null}
            </Modal>
            <Modal title={seriesReplaceDraft ? `替换「${seriesReplaceDraft.title || "未命名"}」的采用图` : "替换采用图"} open={Boolean(seriesReplaceDraft)} footer={null} width={560} onCancel={() => setSeriesReplaceDraftId("")} destroyOnHidden>
                {seriesReplaceDraft ? (
                    seriesItemCandidates(seriesReplaceDraft).length ? (
                        <div className="grid grid-cols-3 gap-2">
                            {seriesItemCandidates(seriesReplaceDraft).map((resultId) => {
                                const media = seriesMedia[resultId];
                                const adopted = seriesAdoptedCandidate(seriesReplaceDraft) === resultId;
                                return (
                                    <div key={resultId} className="overflow-hidden rounded-md border border-border/70">
                                        {media?.displayUrl ? <Image src={media.displayUrl} alt={resultId} className="aspect-square w-full object-cover" /> : <div className="grid aspect-square place-items-center bg-muted/40 p-2 text-center text-[11px] text-muted-foreground">图片已不可用</div>}
                                        <Button block size="small" type={adopted ? "primary" : "default"} disabled={!media?.displayUrl || adopted} onClick={() => adoptSeriesCandidate(seriesReplaceDraft.id, resultId)}>
                                            {adopted ? "当前采用" : "采用这张"}
                                        </Button>
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <p className="py-6 text-center text-sm text-muted-foreground">本项还没有候选图，可先重试或重新生成</p>
                    )
                ) : null}
            </Modal>
            <AssetPickerModal open={agentAssetPickerOpen} defaultTab="my-assets" onInsert={insertAgentAsset} onClose={() => setAgentAssetPickerOpen(false)} />
            <AssetPickerModal open={workflowAssetPickerOpen} defaultTab="my-assets" onInsert={insertWorkflowAsset} onClose={() => setWorkflowAssetPickerOpen(false)} />
        </main>
    );
}

function InfoPill({ label, value }: { label: string; value: string }) {
    return (
        <div className="rounded-md bg-muted px-3 py-2 dark:bg-background">
            <div>{label}</div>
            <div className="mt-1 truncate text-foreground">{value}</div>
        </div>
    );
}

async function ensureWorkflowCategory(name: string) {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const categories = (await categoryStore.getItem<GenerationCategory[]>(CATEGORY_STORE_KEY)) || [];
    const existing = categories.find((item) => item.name === trimmed);
    if (existing) return existing;
    const nextCategory = { id: nanoid(), name: trimmed, createdAt: nowMs() };
    await categoryStore.setItem(CATEGORY_STORE_KEY, [...categories, nextCategory]);
    return nextCategory;
}

type SeriesDisplayMedia = SeriesAdoptedMedia & { displayUrl: string };

/** 只把账号内可复用的地址写进采用媒体；blob:/data: 会话地址不持久化，改由 storageKey 解析。 */
function durableSeriesContent(value?: string) {
    return value && /^(?:https?:\/\/|\/(?!\/))/i.test(value) ? value : undefined;
}

async function seriesMediaBlob(media: SeriesDisplayMedia) {
    if (media.storageKey?.startsWith("image:")) {
        const local = await getImageBlob(media.storageKey).catch(() => null);
        if (local?.size) return local;
    }
    const response = await fetch(getProxyUrl(media.displayUrl)).catch(() => null);
    const blob = response ? await response.blob() : null;
    if (!response?.ok || !blob?.size || !blob.type.startsWith("image/")) throw new Error("图片读取失败，未打包");
    return blob;
}

