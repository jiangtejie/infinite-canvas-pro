"use client";

import { useCallback, useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { nanoid } from "nanoid";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { requestCreditCost } from "@/constant/credits";
import { currentAccountId } from "@/lib/account-storage";
import { marketingSnapshotKey } from "@/lib/marketing";
import { approveCanvasRemix } from "@/services/api/canvas-remix-approval";
import { usesAccountProxy } from "@/services/api/ai-request";
import { useConfigStore, type AiConfig } from "@/stores/use-config-store";
import { CanvasRemixSetup, type RemixSetupResult } from "../../components/canvas-remix-setup";
import { RemixGenerationSummary } from "../../components/canvas-remix-plan-panel";
import { buildCanvasAgentRequestConfig } from "../../agent/canvas-agent-request";
import { assertRemixInputFresh, currentMarketingSnapshot, requestRemixDirections, requestRemixPlan, resolveRemixSkills, type RemixPlanner } from "../../remix-planner";
import { selectDirection } from "../../remix-directions";
import { CanvasRemixDirections } from "../../components/canvas-remix-directions";
import type { RemixDirections, RemixSettings } from "../../remix-types";
import { REMIX_CORE_VERSION } from "../../remix-policy";
import type { RemixBatchProgress, RemixInput, RemixRun, RemixSkillSelection } from "../../remix-types";
import { CanvasNodeType, type CanvasAgentConfig, type CanvasConnection, type CanvasNodeData } from "../../types";
import { applySourceRemixPlan, assertRemixRunStructure, collectSourceMaterialNodes, findRemixRunNode, planSourceRemix, remixApprovalKey } from "../lib/canvas-source-remix";
import { assertRemixAccountFresh, remixApprovalHeaders } from "../lib/canvas-remix-approval";
import { getRemixReviewImages } from "../lib/canvas-remix-actions";
import { buildCanvasNodeRequestPrompt } from "../lib/canvas-request-prompt";
import { buildGenerationConfig } from "../lib/canvas-generation-config";
import { pauseRemixBatches, remixBatchTargetRunId, updateRemixBatchProgress } from "../lib/canvas-remix-batch";
import { originalSource, type OriginalSetup } from "../lib/marketing-original";
import { canReuseRemixFreshness } from "../lib/remix-freshness";
import { sourceExpansionNeedsSync, sourceMaterialSignature } from "../lib/canvas-source-plan";
import { canvasWorkflowModel } from "../lib/canvas-workflow-tasks";
import { sourceNodeText } from "../lib/canvas-node-meta";
import type { CanvasSourceActionResult } from "./use-canvas-source";

type SetupRequest = { sourceText: string; sourceTitle: string; initialSkills: RemixSkillSelection[]; instruction: string; resolve: (result: RemixSetupResult | null) => void };
type Options = {
    nodesRef: MutableRefObject<CanvasNodeData[]>;
    connectionsRef: MutableRefObject<CanvasConnection[]>;
    setNodes: Dispatch<SetStateAction<CanvasNodeData[]>>;
    setConnections: Dispatch<SetStateAction<CanvasConnection[]>>;
    effectiveConfig: AiConfig;
    agentConfig: CanvasAgentConfig;
    handleExpandSource: (id: string) => CanvasSourceActionResult;
    selectMany: (ids: Iterable<string>) => void;
    openPlan: (id: string) => void;
    planner?: RemixPlanner;
};

export function useCanvasRemix({ nodesRef, connectionsRef, setNodes, setConnections, effectiveConfig, agentConfig, handleExpandSource, selectMany, openPlan, planner = requestRemixPlan }: Options) {
    const confirm = useConfirm();
    const [setup, setSetup] = useState<SetupRequest | null>(null);
    const setupRef = useRef<SetupRequest | null>(null);
    const [directions, setDirections] = useState<React.ReactNode>(null);
    const planningRef = useRef<AbortController | null>(null);
    const mountedRef = useRef(true);
    const reviewRef = useRef(false);
    const freshCacheRef = useRef(new Map<string, string>());
    const commit = useCallback((next: CanvasNodeData[], edges = connectionsRef.current) => {
        nodesRef.current = next;
        connectionsRef.current = edges;
        setNodes(next);
        setConnections(edges);
    }, [connectionsRef, nodesRef, setConnections, setNodes]);
    useEffect(() => {
        mountedRef.current = true;
        const freshCache = freshCacheRef.current;
        commit(pauseRemixBatches(nodesRef.current));
        return () => { mountedRef.current = false; planningRef.current?.abort(); setupRef.current?.resolve(null); setupRef.current = null; freshCache.clear(); };
    }, [commit, nodesRef]);
    const settle = useCallback((result: RemixSetupResult | null) => {
        const pending = setupRef.current;
        setupRef.current = null;
        setSetup(null);
        pending?.resolve(result);
    }, []);

    const planRemix = useCallback(async (sourceId: string, instruction = "", skills: RemixSkillSelection[] = [], signal?: AbortSignal, setupInput?: OriginalSetup) => {
        if (planningRef.current || setupRef.current) throw new Error("已有复刻策划正在准备或执行，请先完成或取消");
        const source = nodesRef.current.find((node) => node.id === sourceId && node.type === CanvasNodeType.Source);
        const prior = nodesRef.current.find(node => node.id === sourceId)?.metadata?.remixRun;
        if (prior?.input.original) assertRemixAccountFresh(prior, currentAccountId());
        const start = setupInput || (prior?.input.original ? { original: prior.input.original, settings: prior.input.settings, selection: prior.input.marketing?.selection } : undefined);
        if (!source && !start) throw new Error("素材源已不存在");
        signal?.throwIfAborted();
        const controller = new AbortController();
        planningRef.current = controller;
        const abort = () => { controller.abort(); settle(null); };
        signal?.addEventListener("abort", abort, { once: true });
        let runId = "";
        try {
            const result = start || await new Promise<RemixSetupResult | null>((resolve) => {
                const request = { sourceText: sourceNodeText(source!), sourceTitle: source!.title, initialSkills: skills, instruction, resolve };
                setupRef.current = request;
                setSetup(request);
            });
            if (!result) return null;
            controller.signal.throwIfAborted();
            const config = buildCanvasAgentRequestConfig(effectiveConfig, agentConfig);
            if (!useConfigStore.getState().isAiConfigReady(config, config.model)) throw new Error("请先配置可读图的文本模型与渠道");
            if (source) {
                const expanded = handleExpandSource(sourceId);
                if (!expanded.ok) throw new Error(expanded.reason || `素材同步被阻止，请处理：${expanded.blockedNodeIds?.join("、") || "引用冲突"}`);
            }
            const live = source && nodesRef.current.find(node => node.id === sourceId);
            if (!start && (!live || sourceExpansionNeedsSync(live, nodesRef.current))) throw new Error("展开素材尚未同步，请更新后重试");
            const ownerId = currentAccountId();
            const [marketing, resolved] = await Promise.all([result.selection ? currentMarketingSnapshot(result.selection) : undefined, resolveRemixSkills(result.settings.skills)]);
            controller.signal.throwIfAborted();
            if (ownerId !== currentAccountId()) throw new Error("账号已切换");
            const input: RemixInput = {
                ownerId,
                ...(start ? originalSource(start.original) : {
                    sourceNodeId: sourceId, sourceSignature: sourceMaterialSignature(live!), sourceText: sourceNodeText(live!),
                    sourceImages: collectSourceMaterialNodes(nodesRef.current, sourceId).materialImages.map((node) => ({ nodeId: node.id, title: node.title, url: node.metadata?.content || "", storageKey: node.metadata?.storageKey, width: node.metadata?.naturalWidth, height: node.metadata?.naturalHeight, mimeType: node.metadata?.mimeType })),
                }),
                settings: structuredClone(result.settings), marketing, marketingKey: marketing ? marketingSnapshotKey(marketing) : undefined, skills: resolved.snapshots, coreVersion: REMIX_CORE_VERSION,
            };
            if (input.sourceImages.length + (marketing?.assets.length || 0) > 60) throw new Error("本次参考图超过 60 张，请减少营销图片");
            if (input.original || input.settings.inspiration) {
                const selected = await new Promise<RemixSettings | null>((resolve) => {
                    let result: RemixDirections | undefined;
                    let loading = false;
                    const cancel = () => resolve(null);
                    controller.signal.addEventListener("abort", cancel, { once: true });
                    const show = (error?: string) => setDirections(<CanvasRemixDirections result={result} loading={loading} error={error}
                        onCancel={() => controller.abort()} onRetry={load} onChoose={(direction, aspects) => {
                            if (!result || loading) return;
                            const settings = selectDirection(input.settings, result, direction, aspects);
                            controller.signal.removeEventListener("abort", cancel);
                            resolve(settings);
                        }} />);
                    async function load() {
                        if (loading || controller.signal.aborted) return;
                        loading = true;
                        show();
                        try {
                            if (currentAccountId() !== ownerId) throw new Error("账号已切换");
                            result = await requestRemixDirections(input, config, controller.signal, result?.directions || []);
                            loading = false;
                            if (!controller.signal.aborted) show();
                        } catch (error) {
                            loading = false;
                            if (!controller.signal.aborted) show(error instanceof Error ? error.message : "生成方向失败");
                        }
                    }
                    void load();
                });
                if (mountedRef.current) setDirections(null);
                if (!selected) return null;
                input.settings = selected;
                await assertRemixInputFresh(input);
                controller.signal.throwIfAborted();
                if (!start && !nodesRef.current.some(node => node.id === sourceId && sourceMaterialSignature(node) === input.sourceSignature)) throw new Error("选择方向期间素材发生变化，请重新策划");
            }
            runId = nanoid();
            const run: RemixRun = { id: runId, createdAt: new Date().toISOString(), input, binding: "active",
                lineageId: input.original ? prior?.lineageId || prior?.id || runId : undefined };
            const scaffold = planSourceRemix({ source: live, nodes: nodesRef.current, connections: connectionsRef.current, run });
            commit(scaffold.nodes.map((node) => node.id === scaffold.planNodeId ? { ...node, metadata: { ...node.metadata, status: "loading", startedAt: Date.now() } } : node), scaffold.connections);
            selectMany([scaffold.planNodeId]);
            openPlan(scaffold.planNodeId);
            const plan = await planner(input, resolved.content, config, controller.signal);
            controller.signal.throwIfAborted();
            await assertRemixInputFresh(input);
            controller.signal.throwIfAborted();
            const currentSource = nodesRef.current.find((node) => node.id === sourceId);
            if (!start && (!currentSource || sourceMaterialSignature(currentSource) !== input.sourceSignature)) throw new Error("策划期间原素材发生变化，请重新策划");
            if (!findRemixRunNode(nodesRef.current, runId)) throw new Error("策划节点已删除，结果未写入画布");
            const applied = applySourceRemixPlan(nodesRef.current, connectionsRef.current, runId, plan);
            commit(applied.nodes, applied.connections);
            openPlan(scaffold.planNodeId);
            return { runId, planNodeId: scaffold.planNodeId, copyNodeId: scaffold.copyNodeId, imageNodeIds: scaffold.imageNodeIds };
        } catch (error) {
            if (mountedRef.current && runId) commit(nodesRef.current.map((node) => node.metadata?.remixRun?.id === runId ? { ...node, metadata: { ...node.metadata, status: "error", errorDetails: error instanceof Error ? error.message : "策划失败", remixRun: { ...node.metadata.remixRun, error: error instanceof Error ? error.message : "策划失败" } } } : node));
            throw error;
        } finally { signal?.removeEventListener("abort", abort); planningRef.current = null; }
    }, [agentConfig, commit, connectionsRef, effectiveConfig, handleExpandSource, nodesRef, openPlan, planner, selectMany, settle]);

    const freshRun = useCallback(async (id: string, cached = false) => {
        const run = assertRemixRunStructure(nodesRef.current, connectionsRef.current, id);
        assertRemixAccountFresh(run, currentAccountId());
        const key = remixApprovalKey(run);
        if (cached && canReuseRemixFreshness(freshCacheRef.current, id, key)) return run;
        await assertRemixInputFresh(run.input);
        const current = assertRemixRunStructure(nodesRef.current, connectionsRef.current, id);
        if (key !== remixApprovalKey(current)) throw new Error("策划在校验期间已变化，请重新审阅");
        freshCacheRef.current.set(id, key);
        return current;
    }, [connectionsRef, nodesRef]);

    const reviewRuns = useCallback(async (ids: string[], nodeIds: string[]) => {
        if (reviewRef.current) throw new Error("已有复刻生成正在等待确认");
        reviewRef.current = true;
        try {
            const runs = await Promise.all([...new Set(ids)].map((id) => freshRun(id)));
            if (runs.some(run => run.finalKey)) throw new Error("已定稿，请通过局部修改创建新版本");
            if (runs.some(run => run.revision?.reviewPending)) throw new Error("请先核查修改影响");
            const scopes = runs.map((run) => ({ run, images: getRemixReviewImages(run, nodesRef.current, nodeIds) }));
            if (scopes.some(({ images }) => images.some(({ metadata }) => metadata?.imageTaskUnknown || metadata?.status === "loading" || metadata?.status === "stopping"))) throw new Error("请先核对在途或状态未知的任务");
            const targetCount = scopes.reduce((total, scope) => total + scope.images.length, 0);
            if (!targetCount) throw new Error("本次复刻没有可生成的配图");
            const keys = runs.map(remixApprovalKey);
            const modelCosts = useConfigStore.getState().publicSettings?.modelChannel.modelCosts;
            const quotes = scopes.flatMap(({ images }) => images.map(node => {
                const config = buildGenerationConfig(effectiveConfig, node, "image");
                const model = node.metadata?.workflowRef ? canvasWorkflowModel(node.metadata.workflowRef) : config.model;
                return { model, credits: requestCreditCost({ channelMode: config.channelMode, modelCosts, model, count: 1 }) };
            }));
            const model = [...new Set(quotes.map(quote => quote.model))].join("、");
            const credits = quotes.every(quote => quote.credits > 0) ? quotes.reduce((total, quote) => total + quote.credits, 0) : 0;
            const accepted = await confirm({
                title: targetCount === 1 && scopes[0].images[0]?.metadata?.status !== "idle" ? "确认重做 1 张配图" : `确认生成 ${targetCount} 张配图`,
                width: "min(560px, calc(100vw - 48px))",
                stacked: true,
                description: <RemixGenerationSummary scopes={scopes} count={targetCount} model={model} credits={credits} />,
                confirmText: "确认并生成",
                cancelText: "暂不生成",
            });
            if (!accepted || !mountedRef.current) return false;
            const current = await Promise.all(runs.map((run) => freshRun(run.id)));
            if (current.some((run, index) => run.finalKey || remixApprovalKey(run) !== keys[index])) throw new Error("确认期间策划发生变化，请重新审阅");
            const approvalEntries = await Promise.all(current.map(async (run) => {
                const images = getRemixReviewImages(run, nodesRef.current, nodeIds);
                if (!images.length) throw new Error("复刻策划没有可生成的配图");
                const slots = await Promise.all(images.map(async (node) => {
                    const generationConfig = buildGenerationConfig(effectiveConfig, node, "image");
                    const compiled = await buildCanvasNodeRequestPrompt({ nodeId: node.id, mode: "image", prompt: node.metadata?.prompt || "", nodes: nodesRef.current, connections: connectionsRef.current });
                    return { nodeId: node.id, model: node.metadata?.workflowRef ? canvasWorkflowModel(node.metadata.workflowRef) : generationConfig.model, prompt: compiled.requestPrompt };
                }));
                const key = remixApprovalKey(run);
                const approval = usesAccountProxy(effectiveConfig) ? await approveCanvasRemix({
                    requestId: nanoid(), runId: run.id, approvalKey: key, sourceSignature: run.input.sourceSignature,
                    marketingKey: run.input.marketingKey, coreVersion: run.input.coreVersion, skills: run.input.skills, slots,
                }) : undefined;
                return [run.id, { key, approval }] as const;
            }));
            if (approvalEntries.some(([id]) => !findRemixRunNode(nodesRef.current, id))) throw new Error("复刻运行已删除，审批未写入画布");
            if (current.some((run) => currentAccountId() !== run.input.ownerId)) throw new Error("账号已切换，请重新审阅");
            const approvals = new Map(approvalEntries);
            commit(nodesRef.current.map((node) => node.metadata?.remixRun && approvals.has(node.metadata.remixRun.id) ? {
                ...node,
                metadata: { ...node.metadata, remixRun: { ...node.metadata.remixRun, finalKey: undefined, approvedKey: approvals.get(node.metadata.remixRun.id)!.key, approval: approvals.get(node.metadata.remixRun.id)!.approval } },
            } : node));
            return true;
        } finally { reviewRef.current = false; }
    }, [commit, confirm, connectionsRef, effectiveConfig, freshRun, nodesRef]);

    const authorizeImage = useCallback(async (nodeId: string, mode: string, prompt: string, background: boolean) => {
        const node = nodesRef.current.find((item) => item.id === nodeId);
        if (!node?.metadata?.remixRunId) return true;
        if (node.metadata.remixRole !== "image" || mode !== "image") throw new Error("复刻文案、策划与参考图由运行记录管理，请通过“另做一版”修改");
        const runId = node.metadata.remixRunId;
        const live = nodesRef.current.find((item) => item.id === nodeId);
        if (!live || live.metadata?.prompt !== prompt) throw new Error("复刻提示词已变化，请重新策划");
        if (!background) return reviewRuns([runId], [nodeId]);
        const run = await freshRun(runId, true);
        if (run.approvedKey !== remixApprovalKey(run)) throw new Error("尚未确认整组策划，请先审阅后生成");
        return true;
    }, [freshRun, nodesRef, reviewRuns]);
    const reviewBatch = useCallback(async (nodeIds: string[]): Promise<boolean | null> => {
        const targets = nodeIds.map((id) => nodesRef.current.find((node) => node.id === id));
        const ids = [...new Set(targets.flatMap((node) => node?.metadata?.remixRole === "image" && node.metadata.remixRunId ? [node.metadata.remixRunId] : []))];
        if (!ids.length) return null;
        remixBatchTargetRunId(nodesRef.current, nodeIds);
        if (targets.some((node) => !node?.metadata?.remixRunId || node.metadata.remixRole !== "image")) throw new Error("请将复刻配图与普通图片分开批量生成，以明确审阅范围");
        return reviewRuns(ids, nodeIds);
    }, [nodesRef, reviewRuns]);

    const resolveRemixApproval = useCallback((nodeId: string, model: string, requestPrompt: string) => {
        const node = nodesRef.current.find((item) => item.id === nodeId);
        if (!node?.metadata?.remixRunId) return undefined;
        const run = assertRemixRunStructure(nodesRef.current, connectionsRef.current, node.metadata.remixRunId);
        assertRemixAccountFresh(run, currentAccountId());
        if (run.approvedKey !== remixApprovalKey(run)) throw new Error("尚未确认整组策划，请先审阅后生成");
        if (!usesAccountProxy(effectiveConfig)) return undefined;
        return remixApprovalHeaders(run, nodeId, model, requestPrompt, Date.now(), currentAccountId());
    }, [connectionsRef, effectiveConfig, nodesRef]);

    const updateBatchProgress = useCallback((nodeIds: string[], progress: Omit<RemixBatchProgress, "id" | "runId">) => {
        commit(updateRemixBatchProgress(nodesRef.current, nodeIds, progress));
    }, [commit, nodesRef]);

    return { planRemix, authorizeImage, reviewBatch, freshRun, resolveRemixApproval, updateBatchProgress, setupDialog: directions ?? (setup ? <CanvasRemixSetup config={buildCanvasAgentRequestConfig(effectiveConfig, agentConfig)} sourceText={setup.sourceText} key={setup.sourceTitle} sourceTitle={setup.sourceTitle} initialSkills={setup.initialSkills} instruction={setup.instruction} onResolve={settle} /> : null) };
}
