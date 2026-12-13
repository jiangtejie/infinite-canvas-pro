"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useParams } from "next/navigation";
import { ArrowDown, ArrowUp, ChevronDown, CircleAlert, GripVertical, LoaderCircle, Plus, Send, X } from "lucide-react";
import { currentAccountId } from "@/lib/account-storage";
import { saveWorkVariant, workId } from "@/lib/remix-works";
import { App, Button, Input, Modal, QRCode, Select, Tag, theme as antdTheme } from "antd";

import { canvasStatusColors } from "@/app/(user)/canvas/lib/canvas-palette";
import { canvasThemes } from "@/lib/canvas-theme";
import {
    confirmPublishRecord,
    createPublishRecord,
    fetchPublishChannels,
    preflightPublish,
    uploadPublishMedia,
    type PublishChannels,
    type PublishImageInput,
    type PublishIssue,
    type PublishMedia,
    type PublishRecord,
} from "@/services/api/publish";
import { useThemeStore } from "@/stores/use-theme-store";
import {
    buildDefaultPublishDraft,
    canvasImageBlob,
    isPublishDraftDirty,
    needsPublishVersionChoice,
    publishChannelReasonText,
    publishImageFileName,
    publishQrExpired,
    reorderPublishImageIds,
    resolvePublishSource,
    PUBLISH_MAX_IMAGES,
    PUBLISH_TAGS_LIMIT,
    PUBLISH_TITLE_LIMIT,
    type CanvasPublishInputImage,
    type CanvasPublishInputs,
    type CanvasPublishVersionChoice,
} from "../[id]/lib/canvas-publish";
import type { CanvasNodeData, CanvasNodeMetadata, CanvasPublishRecord } from "../types";
import { errorMessage } from "@/lib/utils";

export type CanvasPublishNodePanelProps = {
    node: CanvasNodeData;
    inputs: CanvasPublishInputs;
    remixReviewKey?: string | null;
    /** 画布缩放较低时切换为单列堆叠，避免双列在反缩放后过窄。 */
    compact?: boolean;
    onChange: (patch: Partial<CanvasNodeMetadata>) => void;
    onClose: () => void;
};

/**
 * 发布节点面板：直接编辑要发布的标题/正文/话题与图片（已选图可排序/移除，未选图折叠添加），
 * 转存图片、预检并生成抖音扫码发布二维码。
 */
export function CanvasPublishNodePanel({ node, inputs, remixReviewKey, compact = false, onChange, onClose }: CanvasPublishNodePanelProps) {
    const confirmDraft = useConfirm();
    const remixPending = remixReviewKey === null;
    const staleVersion = remixReviewKey !== undefined && node.metadata?.publishRemixKey !== remixReviewKey;
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const { token } = antdTheme.useToken();
    const { message } = App.useApp();
    const projectId = useParams<{ id: string }>().id;
    const [channels, setChannels] = useState<PublishChannels | null>(null);
    const [channelsError, setChannelsError] = useState("");
    const [uploading, setUploading] = useState<{ current: number; total: number } | null>(null);
    const [issues, setIssues] = useState<PublishIssue[]>([]);
    const [confirming, setConfirming] = useState(false);
    const [qrOpen, setQrOpen] = useState(false);
    const [addImagesOpen, setAddImagesOpen] = useState(false);
    const [draggingImageId, setDraggingImageId] = useState("");
    const [dragOverImageId, setDragOverImageId] = useState("");
    const [publishedUrl, setPublishedUrl] = useState(node.metadata?.publishRecord?.publishedUrl || "");
    const [now, setNow] = useState(() => Date.now());
    const [versionChoiceOpen, setVersionChoiceOpen] = useState(false);
    const uploadCacheRef = useRef(new Map<string, PublishMedia>());
    const publishingRef = useRef(false);
    const versionChoiceRef = useRef<((choice?: CanvasPublishVersionChoice) => void) | null>(null);
    const record = remixPending || staleVersion ? undefined : node.metadata?.publishRecord;
    const recordId = record?.id || "";
    const recordPublishedUrl = record?.publishedUrl || "";
    const qrExpiresAt = record?.status === "confirmed" ? "" : record?.expiresAt || "";
    const generating = node.metadata?.publishStatus === "generating";
    const uploadBusy = uploading !== null;
    const busy = generating || uploadBusy || confirming;
    const locked = generating || uploadBusy;
    const draft = node.metadata?.publishDraft;
    const defaultDraft = buildDefaultPublishDraft(inputs);
    const draftTitle = draft?.title ?? defaultDraft.title;
    const draftBody = draft?.body ?? defaultDraft.body;
    const draftTags = draft?.tags ?? defaultDraft.tags;
    const draftImageNodeIds = draft?.imageNodeIds ?? defaultDraft.imageNodeIds;
    const imageByNodeId = new Map(inputs.images.map((item) => [item.nodeId, item]));
    const selectedImageIds = draftImageNodeIds.filter((nodeId) => imageByNodeId.has(nodeId)).slice(0, PUBLISH_MAX_IMAGES);
    const selectedImages = selectedImageIds.map((nodeId) => imageByNodeId.get(nodeId)!);
    const unselectedImages = inputs.images.filter((item) => !selectedImageIds.includes(item.nodeId));
    const orderedImages = selectedImages.slice(0, PUBLISH_MAX_IMAGES);
    const channel = channels?.channels.find((item) => item.id === "douyin-h5") || channels?.channels[0];
    const channelReady = Boolean(channel?.available);
    const unavailableText = channelsError || (channels && !channelReady ? publishChannelReasonText(channel?.reason) : "");
    const expired = record ? record.status !== "confirmed" && publishQrExpired(record, now) : false;
    const draftSnapshot = node.metadata?.publishDraftSnapshot;
    const currentDraft = { title: draftTitle, body: draftBody, tags: draftTags, imageNodeIds: draftImageNodeIds };
    const draftDirty = isPublishDraftDirty(record, currentDraft, draftSnapshot);
    const reviewSnapshot = remixReviewKey === undefined ? undefined : JSON.stringify([node.id, remixReviewKey, currentDraft, selectedImageIds, defaultDraft]);
    const latestReview = useRef(reviewSnapshot);
    useLayoutEffect(() => {
        latestReview.current = reviewSnapshot;
        return () => { latestReview.current = undefined; };
    }, [reviewSnapshot]);
    const hideQr = Boolean(record && draftDirty && record.status !== "confirmed");
    const stopPointer = (event: { stopPropagation: () => void }) => event.stopPropagation();
    const askVersionChoice = () => new Promise<CanvasPublishVersionChoice | undefined>((resolve) => {
        versionChoiceRef.current = resolve;
        setVersionChoiceOpen(true);
    });
    const settleVersionChoice = (choice?: CanvasPublishVersionChoice) => {
        setVersionChoiceOpen(false);
        versionChoiceRef.current?.(choice);
        versionChoiceRef.current = null;
    };

    // 面板关闭或卸载时结束等待中的版本选择，避免发布流程悬空。
    useEffect(() => () => {
        versionChoiceRef.current?.(undefined);
        versionChoiceRef.current = null;
    }, []);

    useEffect(() => {
        let cancelled = false;
        fetchPublishChannels()
            .then((data) => {
                if (cancelled) return;
                setChannels(data);
                setChannelsError("");
            })
            .catch((error: unknown) => {
                if (cancelled) return;
                setChannelsError(errorMessage(error, "发布渠道加载失败"));
            });
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        setPublishedUrl(recordPublishedUrl);
    }, [recordId, recordPublishedUrl]);

    useEffect(() => {
        if (!qrExpiresAt) return;
        const timer = window.setInterval(() => setNow(Date.now()), 30_000);
        return () => window.clearInterval(timer);
    }, [qrExpiresAt]);

    const updateDraft = (patch: Partial<{ title: string; body: string; tags: string[]; imageNodeIds: string[] }>) => {
        onChange({
            publishDraft: { title: draftTitle, body: draftBody, tags: draftTags, imageNodeIds: draftImageNodeIds, ...patch },
            publishStatus: "idle",
            publishError: undefined,
        });
    };

    const toggleImage = (imageNodeId: string) => {
        if (locked) return;
        const next = selectedImageIds.includes(imageNodeId) ? selectedImageIds.filter((id) => id !== imageNodeId) : [...selectedImageIds, imageNodeId];
        updateDraft({ imageNodeIds: next });
    };

    const moveImage = (imageNodeId: string, offset: number) => {
        if (locked) return;
        const index = selectedImageIds.indexOf(imageNodeId);
        const target = index + offset;
        if (index < 0 || target < 0 || target >= selectedImageIds.length) return;
        const next = [...selectedImageIds];
        [next[index], next[target]] = [next[target], next[index]];
        updateDraft({ imageNodeIds: next });
    };

    const reorderImage = (fromNodeId: string, toNodeId: string) => {
        if (locked || !fromNodeId || fromNodeId === toNodeId) return;
        const next = reorderPublishImageIds(selectedImageIds, fromNodeId, toNodeId);
        if (next !== selectedImageIds) updateDraft({ imageNodeIds: next });
    };

    const uploadOneImage = async (item: CanvasPublishInputImage, index: number): Promise<PublishImageInput> => {
        const cacheKey = item.image.storageKey || item.image.dataUrl;
        const cached = uploadCacheRef.current.get(cacheKey);
        if (cached) return { url: cached.url, width: cached.width, height: cached.height, bytes: cached.bytes, mimeType: cached.mimeType };
        const blob = await canvasImageBlob({ url: item.image.dataUrl, storageKey: item.image.storageKey });
        const media = await uploadPublishMedia(blob, publishImageFileName(item.title, blob.type || item.image.type, index));
        uploadCacheRef.current.set(cacheKey, media);
        return { url: media.url, width: media.width, height: media.height, bytes: media.bytes, mimeType: media.mimeType };
    };

    const generate = async () => {
        if (busy || remixPending || publishingRef.current) return;
        if (!channelReady) {
            message.warning(unavailableText || "发布渠道暂不可用");
            return;
        }
        const title = draftTitle.trim();
        if (!title) {
            message.warning("请先填写发布标题");
            return;
        }
        if (!orderedImages.length) {
            message.warning("请至少勾选一张图片");
            return;
        }
        const checkReview = () => {
            if (latestReview.current !== reviewSnapshot) throw new Error("定稿版本或发布草稿已变化，请重新确认后生成二维码");
        };
        publishingRef.current = true;
        try {
            if (remixReviewKey !== undefined && (selectedImageIds.length !== draftImageNodeIds.length || JSON.stringify(currentDraft) !== JSON.stringify(defaultDraft))) {
                const accepted = await confirmDraft({
                    title: "确认发布内容",
                    stacked: true,
                    width: "min(560px, calc(100vw - 48px))",
                    description: (
                        <div className="max-h-[55vh] space-y-2 overflow-y-auto break-words">
                            <div>草稿与定稿不同，请核对以下内容后再上传。</div>
                            <div>标题：{title}</div>
                            <div className="whitespace-pre-wrap">正文：{draftBody || "无"}</div>
                            <div>标签：{draftTags.map((tag) => `#${tag}`).join(" ") || "无"}</div>
                            <div>图片顺序（共 {orderedImages.length} 张）</div>
                            <div className="grid grid-cols-4 gap-2">
                                {orderedImages.map((item, index) => (
                                    <div key={item.nodeId}>
                                        <img src={item.image.dataUrl} alt={item.title} className="h-20 w-full rounded object-contain" />
                                        <div className="truncate">{index + 1}. {item.title}</div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ),
                    confirmText: "确认并上传",
                    cancelText: "返回编辑",
                });
                if (!accepted) return;
                checkReview();
            }
            let choice: CanvasPublishVersionChoice | undefined;
            if (needsPublishVersionChoice(remixReviewKey, currentDraft, defaultDraft)) {
                choice = await askVersionChoice();
                if (!choice) return;
                checkReview();
            }
            onChange({ publishStatus: "generating", publishError: undefined });
            setIssues([]);
            const owner = currentAccountId();
            const checkAccount = () => {
                if (currentAccountId() !== owner) throw new Error("账号已切换，请重新确认后发布");
            };
            checkAccount();
            const originalWorkId = remixReviewKey ? await workId(projectId, remixReviewKey) : "";
            checkReview();
            checkAccount();
            const images: PublishImageInput[] = [];
            for (const [index, item] of orderedImages.entries()) {
                setUploading({ current: index + 1, total: orderedImages.length });
                images.push(await uploadOneImage(item, index));
                checkReview();
                checkAccount();
            }
            setUploading(null);
            // 另存新版本前先按现内容预检：预检失败不会留下孤立的新版本。
            const input = { title, body: draftBody, tags: draftTags, images, ...resolvePublishSource(projectId, remixReviewKey, undefined, originalWorkId), nodeId: node.id };
            const preflightResult = await preflightPublish(input);
            checkReview();
            checkAccount();
            setIssues(preflightResult.preflight.issues);
            if (!preflightResult.preflight.passed) {
                const firstError = preflightResult.preflight.issues.find((issue) => issue.level === "error")?.message || "发布内容未通过预检";
                onChange({ publishStatus: "error", publishError: firstError });
                message.error(firstError);
                return;
            }
            // 预检通过后才归档新版本；归档失败直接报错，不创建发布记录。
            let variantId: string | undefined;
            if (choice === "variant" && remixReviewKey) {
                const variant = await saveWorkVariant(owner, originalWorkId, { title, body: draftBody, tags: draftTags },
                    orderedImages.map((item) => ({ storageKey: item.image.storageKey, content: item.image.dataUrl })));
                checkReview();
                checkAccount();
                variantId = variant.id;
                message.success("已保存新作品版本");
            }
            const { source, sourceId } = resolvePublishSource(projectId, remixReviewKey, choice, originalWorkId, variantId);
            const created = await createPublishRecord({ ...input, source, sourceId });
            checkReview();
            checkAccount();
            onChange({
                ...(remixReviewKey !== undefined ? { publishRemixKey: remixReviewKey } : {}),
                publishDraft: { title, body: draftBody, tags: draftTags, imageNodeIds: selectedImageIds },
                publishDraftSnapshot: { title, body: draftBody, tags: draftTags, imageNodeIds: selectedImageIds },
                publishStatus: "idle",
                publishError: undefined,
                publishRecord: toCanvasPublishRecord(created.record),
            });
            message.success("发布二维码已生成");
        } catch (error) {
            const reason = errorMessage(error, "生成发布二维码失败");
            onChange({ publishStatus: "error", publishError: reason });
            message.error(reason);
        } finally {
            publishingRef.current = false;
            setUploading(null);
        }
    };

    const confirm = async () => {
        if (!record || confirming) return;
        setConfirming(true);
        try {
            const result = await confirmPublishRecord(record.id, publishedUrl.trim());
            onChange({ publishRecord: toCanvasPublishRecord(result.record) });
            message.success(result.record.status === "confirmed" ? "已标记为发布成功" : "发布记录已更新");
        } catch (error) {
            message.error(errorMessage(error, "标记发布失败"));
        } finally {
            setConfirming(false);
        }
    };

    const inputStyle = { background: theme.toolbar.panel, color: theme.node.text, borderColor: theme.node.stroke };

    return (
        <div
            data-canvas-no-zoom
            className="thin-scrollbar max-h-[min(76vh,680px)] w-full overflow-y-auto rounded-2xl border p-4 backdrop-blur-lg"
            style={{ background: theme.toolbar.panel, backgroundImage: theme.toolbar.sheen, boxShadow: theme.shadow.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
            onMouseDown={stopPointer}
            onPointerDown={stopPointer}
            onWheel={stopPointer}
        >
            <div className="mb-3 flex items-center justify-between gap-2">
                <span className="flex items-baseline gap-1.5 text-sm font-semibold">
                    <Send className="size-4 self-center" style={{ color: theme.node.muted }} />
                    发布
                    <span className="text-[11px] font-normal" style={{ color: theme.node.muted }}>{channel?.label || "抖音扫码"}</span>
                </span>
                <div className="flex items-center gap-1.5">
                    {record?.mock || channels?.mock ? <Tag className="!m-0 !text-[10px]" color="warning">MOCK</Tag> : null}
                    {record?.status === "confirmed" ? <Tag className="!m-0 !text-[10px]" color="success">已发布</Tag> : null}
                    <Button type="text" size="small" className="!size-7 !min-w-7 !p-0" aria-label="关闭发布面板" style={{ color: theme.node.muted }} icon={<X className="size-4" />} onPointerDown={stopPointer} onMouseDown={stopPointer} onClick={onClose} />
                </div>
            </div>

            {unavailableText ? (
                <div className="mb-2 flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[11px] leading-5" style={{ background: theme.node.fill, borderColor: theme.node.stroke, color: token.colorWarning }}>
                    <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                    <span>{unavailableText}</span>
                </div>
            ) : null}

            <div className={`mt-3 grid gap-4 ${compact ? "" : "md:grid-cols-[minmax(0,1fr)_232px]"}`}>
                <div className="order-2 min-w-0 space-y-2.5 text-[11px] md:self-start md:border-l md:pl-4" style={{ borderColor: theme.node.stroke }}>
                        <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-semibold">二维码</span>
                            {record ? <Tag className="!m-0 !text-[10px]" color={record.status === "confirmed" ? "success" : "processing"}>{record.status === "confirmed" ? "已发布" : "待扫码发布"}</Tag> : null}
                        </div>

                        {record ? (
                            <div className="space-y-1.5">
                                {hideQr ? (
                                    <div className="flex flex-col items-center justify-center gap-1 rounded-lg border px-2 py-6 text-center" style={{ background: theme.node.fill, borderColor: theme.node.stroke, color: token.colorWarning }}>
                                        <CircleAlert className="size-4" />
                                        <span className="text-[10px] leading-4">内容已修改，请重新生成二维码</span>
                                    </div>
                                ) : (
                                    <div className="flex justify-center rounded-lg bg-white p-1.5">
                                        <QRCode value={record.qrText} size={160} bordered={false} errorLevel="L" bgColor="#ffffff" color="#111111" status={expired ? "expired" : "active"} onRefresh={expired ? () => void generate() : undefined} />
                                    </div>
                                )}
                                <div className="space-y-0.5 text-[10px] leading-4" style={{ color: theme.node.placeholder }}>
                                    <p className="m-0">抖音 App 扫码 → 编辑页 → 确认发布</p>
                                    <p className="m-0" style={{ color: expired ? token.colorWarning : theme.node.placeholder }}>{expired ? "二维码已过期，请重新生成。" : `有效期至 ${formatPublishDeadline(record.expiresAt)}`}</p>
                                    {record.mock ? <p className="m-0" style={{ color: token.colorWarning }}>MOCK 模拟，二维码不会打开真实发布页。</p> : null}
                                    {hideQr ? <p className="m-0" style={{ color: token.colorWarning }}>当前二维码是旧内容。</p> : null}
                                </div>

                                {record.status !== "confirmed" ? (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <Button size="small" type="primary" loading={generating || uploadBusy} disabled={!channelReady || generating || uploadBusy || confirming} onPointerDown={stopPointer} onMouseDown={stopPointer} onClick={() => void generate()}>
                                            重新生成
                                        </Button>
                                        <Button size="small" disabled={expired || hideQr} onPointerDown={stopPointer} onMouseDown={stopPointer} onClick={() => setQrOpen(true)}>
                                            放大二维码
                                        </Button>
                                        {uploadBusy ? <span className="text-[10px]" style={{ color: theme.node.placeholder }}>上传 {uploading.current}/{uploading.total}…</span> : null}
                                    </div>
                                ) : null}

                                {node.metadata?.publishError ? (
                                    <div className="flex items-start gap-1.5 rounded-lg border px-2 py-1.5 text-[10px] leading-4" style={{ borderColor: theme.node.stroke, color: token.colorError }}>
                                        <CircleAlert className="mt-0.5 size-3 shrink-0" />
                                        <span>{node.metadata.publishError}</span>
                                    </div>
                                ) : null}

                                {issues.length ? <IssueList issues={issues} /> : null}

                                <div className="space-y-1 border-t pt-1.5" style={{ borderColor: theme.node.stroke }}>
                                    <div className="text-[10px] font-medium" style={{ color: theme.node.muted }}>回填作品链接</div>
                                    <Input size="small" value={publishedUrl} placeholder="https://www.douyin.com/..." style={inputStyle} onChange={(event) => setPublishedUrl(event.target.value)} onPointerDown={stopPointer} onMouseDown={stopPointer} />
                                    <Button size="small" type="primary" className="!w-full" loading={confirming} disabled={confirming} onPointerDown={stopPointer} onMouseDown={stopPointer} onClick={() => void confirm()}>
                                        {record.status === "confirmed" ? "更新作品链接" : "标记已发布"}
                                    </Button>
                                    {record.status === "confirmed" && record.publishedUrl ? (
                                        <a href={record.publishedUrl} target="_blank" rel="noreferrer" className="block truncate text-[10px] underline underline-offset-2" style={{ color: theme.node.muted }} onPointerDown={stopPointer} onMouseDown={stopPointer}>
                                            {record.publishedUrl}
                                        </a>
                                    ) : null}
                                </div>
                            </div>
                        ) : (
                            <div className="space-y-1.5">
                                <p className="m-0 text-[10px] leading-4" style={{ color: remixPending || node.metadata?.publishRecord ? token.colorWarning : theme.node.placeholder }}>
                                    {remixPending ? "请先确认整组定稿，再生成二维码。" : node.metadata?.publishRecord ? "定稿版本已变化，请重新生成二维码。" : "按图片顺序转存并预检。"}
                                </p>
                                {node.metadata?.publishError ? (
                                    <div className="flex items-start gap-1.5 rounded-lg border px-2 py-1.5 text-[10px] leading-4" style={{ borderColor: theme.node.stroke, color: token.colorError }}>
                                        <CircleAlert className="mt-0.5 size-3 shrink-0" />
                                        <span>{node.metadata.publishError}</span>
                                    </div>
                                ) : null}
                                {issues.length ? <IssueList issues={issues} /> : null}
                                <Button type="primary" className="!w-full" loading={generating || uploadBusy} disabled={remixPending || !channelReady || busy || !orderedImages.length} onPointerDown={stopPointer} onMouseDown={stopPointer} onClick={() => void generate()}>
                                    {generating && !uploadBusy ? <LoaderCircle className="size-3.5 animate-spin" /> : null}
                                    生成二维码
                                </Button>
                                {uploadBusy ? <p className="m-0 text-[10px]" style={{ color: theme.node.placeholder }}>正在上传图片 {uploading.current}/{uploading.total}…</p> : generating ? <p className="m-0 text-[10px]" style={{ color: theme.node.placeholder }}>正在预检并生成二维码…</p> : null}
                            </div>
                        )}
                </div>

                <div className="order-1 min-w-0 space-y-3">
                    <div className="space-y-3">
                        <div className="text-[11px] font-medium" style={{ color: theme.node.muted }}>发布内容</div>
                <Input value={draftTitle} maxLength={PUBLISH_TITLE_LIMIT} showCount disabled={locked} placeholder="发布标题" style={inputStyle} onChange={(event) => updateDraft({ title: event.target.value })} onPointerDown={stopPointer} onMouseDown={stopPointer} />
                <Input.TextArea rows={4} value={draftBody} maxLength={1000} showCount disabled={locked} placeholder="发布正文" style={inputStyle} onChange={(event) => updateDraft({ body: event.target.value })} onPointerDown={stopPointer} onMouseDown={stopPointer} />
                <Select
                    mode="tags"
                    maxCount={PUBLISH_TAGS_LIMIT}
                    value={draftTags}
                    disabled={locked}
                    placeholder="输入话题后回车"
                    style={{ width: "100%" }}
                    onChange={(values: string[]) => updateDraft({ tags: normalizePublishTags(values) })}
                />
                <div className="text-[11px]" style={{ color: theme.node.placeholder }}>标题 {PUBLISH_TITLE_LIMIT} 字 · 正文 1000 字 · 话题 {PUBLISH_TAGS_LIMIT} 个</div>

                <div className="space-y-2 border-t pt-3" style={{ borderColor: theme.node.stroke }}>
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium" style={{ color: theme.node.muted }}>发布图片</span>
                        <span className="text-[11px]" style={{ color: theme.node.placeholder }}>已选 {selectedImages.length} 张</span>
                    </div>
                    {selectedImages.length ? (
                        <div className="grid grid-cols-4 gap-1.5">
                            {selectedImages.map((item, index) => (
                                <div
                                    key={item.nodeId}
                                    className={`relative overflow-hidden rounded-md border transition ${locked ? "" : "cursor-grab active:cursor-grabbing"} ${draggingImageId === item.nodeId ? "opacity-45" : ""}`}
                                    style={{ borderColor: dragOverImageId === item.nodeId && draggingImageId !== item.nodeId ? token.colorPrimary : theme.node.stroke }}
                                    draggable={!locked}
                                    onDragStart={(event) => {
                                        if (locked) {
                                            event.preventDefault();
                                            return;
                                        }
                                        event.dataTransfer.effectAllowed = "move";
                                        event.dataTransfer.setData("text/plain", item.nodeId);
                                        setDraggingImageId(item.nodeId);
                                    }}
                                    onDragOver={(event) => {
                                        if (locked || !draggingImageId) return;
                                        event.preventDefault();
                                        event.dataTransfer.dropEffect = "move";
                                        setDragOverImageId(item.nodeId);
                                    }}
                                    onDragLeave={() => setDragOverImageId((current) => current === item.nodeId ? "" : current)}
                                    onDrop={(event) => {
                                        event.preventDefault();
                                        const fromNodeId = event.dataTransfer.getData("text/plain") || draggingImageId;
                                        reorderImage(fromNodeId, item.nodeId);
                                        setDraggingImageId("");
                                        setDragOverImageId("");
                                    }}
                                    onDragEnd={() => {
                                        setDraggingImageId("");
                                        setDragOverImageId("");
                                    }}
                                >
                                    <img src={item.image.dataUrl} alt={item.title} draggable={false} className="h-16 w-full object-cover" />
                                    <span className="absolute left-1 top-1 grid size-4 place-items-center rounded-full text-[10px] font-semibold" style={{ background: theme.toolbar.panel, color: theme.node.text }}>{index + 1}</span>
                                    <button type="button" className="absolute right-1 top-1 grid size-4 place-items-center rounded-full transition hover:opacity-80" style={{ background: theme.toolbar.panel, color: theme.node.text }} aria-label={`移除第 ${index + 1} 张发布图片`} disabled={locked} onClick={() => toggleImage(item.nodeId)}>
                                        <X className="size-3" />
                                    </button>
                                    <span className="pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 rounded p-0.5 opacity-70 [@media(pointer:coarse)]:hidden" style={{ background: theme.toolbar.panel, color: theme.node.text }} aria-hidden="true">
                                        <GripVertical className="size-3" />
                                    </span>
                                    <div className="absolute inset-x-0 bottom-0 hidden items-center justify-between px-0.5 [@media(pointer:coarse)]:flex" style={{ background: theme.toolbar.panel }}>
                                        <button type="button" className="grid size-5 place-items-center rounded" style={{ color: theme.node.text, opacity: index === 0 ? 0.35 : 1 }} aria-label="图片前移" disabled={locked || index === 0} onClick={() => moveImage(item.nodeId, -1)}>
                                            <ArrowUp className="size-3" />
                                        </button>
                                        <button type="button" className="grid size-5 place-items-center rounded" style={{ color: theme.node.text, opacity: index === selectedImages.length - 1 ? 0.35 : 1 }} aria-label="图片后移" disabled={locked || index === selectedImages.length - 1} onClick={() => moveImage(item.nodeId, 1)}>
                                            <ArrowDown className="size-3" />
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <p className="m-0 text-[11px]" style={{ color: theme.node.placeholder }}>还没有选择发布图片，请连接图片节点后添加。</p>
                    )}
                    {unselectedImages.length ? (
                        <div>
                            <button type="button" className="flex items-center gap-1 text-[11px] transition hover:opacity-80" style={{ color: theme.node.muted }} aria-expanded={addImagesOpen} onClick={() => setAddImagesOpen((open) => !open)}>
                                <ChevronDown className={`size-3.5 transition-transform ${addImagesOpen ? "rotate-180" : ""}`} />
                                添加上游图片（{unselectedImages.length}）
                            </button>
                            {addImagesOpen ? (
                                <div className="mt-1.5 grid grid-cols-6 gap-1.5">
                                    {unselectedImages.map((item) => (
                                        <button key={item.nodeId} type="button" className="relative overflow-hidden rounded-md border transition hover:opacity-90" style={{ borderColor: theme.node.stroke }} aria-label={`加入发布图片：${item.title}`} disabled={locked || selectedImages.length >= PUBLISH_MAX_IMAGES} onClick={() => toggleImage(item.nodeId)}>
                                            <img src={item.image.dataUrl} alt={item.title} draggable={false} className="h-12 w-full object-cover opacity-75" />
                                            <span className="absolute right-1 top-1 grid size-4 place-items-center rounded-full" style={{ background: theme.toolbar.panel, color: theme.node.text }}>
                                                <Plus className="size-3" />
                                            </span>
                                        </button>
                                    ))}
                                </div>
                            ) : null}
                        </div>
                    ) : null}
                    <div className="text-[11px]" style={{ color: theme.node.placeholder }}>拖动排序，按顺序转存；取消选择后可重新添加上游图片。</div>
                </div>
            </div>
                </div>
            </div>

            <Modal
                open={versionChoiceOpen}
                onCancel={() => settleVersionChoice()}
                centered
                width={480}
                destroyOnHidden
                title="发布内容不同于定稿"
                mask={{ closable: true }}
                footer={
                    <div className="flex flex-wrap justify-end gap-2">
                        <Button onClick={() => settleVersionChoice("once")}>仅本次使用</Button>
                        <Button type="primary" onClick={() => settleVersionChoice("variant")}>保存新版本并发布</Button>
                    </div>
                }
            >
                <p className="m-0 text-sm leading-6" style={{ color: theme.node.muted }}>
                    当前发布草稿与定稿不同。仅本次使用不会改动原定稿；保存新版本会在上传和预检通过后，按当前标题、正文、话题和图片顺序归档新版本，再用新版本生成二维码。
                </p>
            </Modal>

            <Modal open={qrOpen} onCancel={() => setQrOpen(false)} footer={null} centered width={520} title="抖音扫码发布" destroyOnHidden>
                <div className="flex flex-col items-center gap-3 py-2">
                    {record && !draftDirty ? <QRCode value={record.qrText} size={400} bordered={false} bgColor="#ffffff" color="#111111" /> : (
                        <p className="m-0 py-10 text-center text-sm" style={{ color: theme.node.muted }}>{remixPending ? "请先确认整组定稿，再生成二维码。" : "内容已修改，当前二维码是旧内容，请重新生成。"}</p>
                    )}
                    {record && !draftDirty ? <p className="m-0 text-center text-sm text-muted-foreground">抖音 App 扫码 → 编辑页 → 确认发布</p> : null}
                    {record?.mock ? <p className="m-0 text-center text-xs text-amber-500">当前为 MOCK 模式，二维码不会真正打开抖音发布页。</p> : null}
                </div>
            </Modal>
        </div>
    );
}

function IssueList({ issues }: { issues: PublishIssue[] }) {
    return (
        <ul className="m-0 list-none space-y-1 p-0">
            {issues.map((issue, index) => (
                <li key={`${issue.code}-${index}`} className="flex items-start gap-1.5 text-[11px] leading-5">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full" style={{ background: issue.level === "error" ? canvasStatusColors.error : canvasStatusColors.loading }} />
                    <span>{issue.message}</span>
                </li>
            ))}
        </ul>
    );
}

function normalizePublishTags(values: string[]) {
    const tags: string[] = [];
    for (const value of values) {
        const tag = value.trim().replace(/^#+/, "");
        if (!tag || tags.includes(tag)) continue;
        tags.push(tag);
        if (tags.length >= PUBLISH_TAGS_LIMIT) break;
    }
    return tags;
}

function toCanvasPublishRecord(record: PublishRecord): CanvasPublishRecord {
    return {
        id: record.id,
        qrText: record.qrText,
        expiresAt: record.expiresAt,
        mock: record.mock,
        status: record.status === "confirmed" ? "confirmed" : "issued",
        publishedUrl: record.publishedUrl || undefined,
    };
}

function formatPublishDeadline(iso: string) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    const pad = (value: number) => String(value).padStart(2, "0");
    return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
