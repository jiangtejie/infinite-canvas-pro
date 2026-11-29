"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Input, InputNumber, Modal, Select, Switch } from "antd";

import { useModelConfig } from "@/hooks/use-model-config";
import type { ComicDirection, ComicFormat, ComicPipelineBrief } from "../types";
import { createComicPipelineState, estimateComicImages } from "../pipeline/comic-pipeline-brief";
import { useCanvasStore } from "../../canvas/stores/use-canvas-store";
import { CANVAS_DIALOG_SIZE } from "../../canvas/utils/canvas-dialog-size";

type ComicCreateDraft = {
    idea: string;
    genre: string;
    style: string;
    format: ComicFormat;
    direction: ComicDirection;
    targetPages: number;
    autoCharacterPortraits: boolean;
    sourceScript: string;
};

const EMPTY_DRAFT: ComicCreateDraft = { idea: "", genre: "", style: "", format: "page", direction: "rtl", targetPages: 12, autoCharacterPortraits: true, sourceScript: "" };
const FORMAT_OPTIONS = [{ value: "page", label: "页漫（翻页）" }, { value: "strip", label: "条漫（竖向滚动）" }];
const DIRECTION_OPTIONS = [{ value: "rtl", label: "右 → 左（日漫）" }, { value: "ltr", label: "左 → 右" }];

export function ComicCreateDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
    const router = useRouter();
    const { message } = App.useApp();
    const createComicProject = useCanvasStore((state) => state.createComicProject);
    const resolveModelConfig = useModelConfig();
    const [draft, setDraft] = useState<ComicCreateDraft>(EMPTY_DRAFT);
    const [advancedOpen, setAdvancedOpen] = useState(false);
    useEffect(() => {
        if (open) {
            setDraft(EMPTY_DRAFT);
            setAdvancedOpen(false);
        }
    }, [open]);
    const patch = (value: Partial<ComicCreateDraft>) => setDraft((current) => ({ ...current, ...value }));
    const estimated = estimateComicImages(draft.targetPages, draft.autoCharacterPortraits);

    const submit = () => {
        const idea = draft.idea.trim();
        if (!idea) return void message.warning("先写一句想法，AI 才能展开整本方案");
        const textConfig = resolveModelConfig("text");
        const imageConfig = resolveModelConfig("image");
        if (!textConfig || !imageConfig) return;
        const brief: ComicPipelineBrief = {
            idea,
            genre: draft.genre.trim(),
            style: draft.style.trim(),
            format: draft.format,
            direction: draft.direction,
            targetPages: draft.targetPages,
            autoCharacterPortraits: draft.autoCharacterPortraits,
            sourceScript: draft.sourceScript.trim() || undefined,
        };
        const id = createComicProject(idea.slice(0, 60), createComicPipelineState(brief, { model: imageConfig.model, size: imageConfig.size }));
        onClose();
        router.push(`/comic/studio/${id}`);
    };

    return (
        <Modal open={open} title="新建漫画" width={CANVAS_DIALOG_SIZE.sm} okText="创建并生成方案" cancelText="取消" onOk={submit} onCancel={onClose} destroyOnHidden mask={{ closable: false }}>
            <div className="space-y-4 py-2">
                <p className="text-xs leading-5 text-muted-foreground">一句想法必填。创建后 AI 先出整本方案，方案通过才开始出图。</p>
                <label className="block space-y-2 text-sm">
                    <span>一句想法</span>
                    <Input value={draft.idea} maxLength={300} placeholder="雨夜追凶：落魄刑警循着一卷匿名录像追到旧码头…" onChange={(event) => patch({ idea: event.target.value })} />
                </label>
                <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block space-y-2 text-sm">
                        <span>成品形态</span>
                        <Select className="w-full" value={draft.format} options={FORMAT_OPTIONS} onChange={(format) => patch({ format })} />
                    </label>
                    <label className="block space-y-2 text-sm">
                        <span>目标页数</span>
                        <InputNumber className="w-full" min={8} max={60} step={4} precision={0} value={draft.targetPages} onChange={(value) => patch({ targetPages: value ?? 12 })} />
                    </label>
                </div>
                {draft.format === "page" ? (
                    <label className="block space-y-2 text-sm">
                        <span>阅读方向</span>
                        <Select className="w-full" value={draft.direction} options={DIRECTION_OPTIONS} onChange={(direction) => patch({ direction })} />
                    </label>
                ) : null}
                <Button type="link" size="small" className="!px-0" onClick={() => setAdvancedOpen((current) => !current)}>
                    {advancedOpen ? "收起更多设定" : "更多设定（题材 / 画风 / 剧本 / 定妆图）"}
                </Button>
                {advancedOpen ? (
                    <div className="space-y-4 rounded-lg border border-border/70 bg-muted/20 p-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <label className="block space-y-2 text-sm">
                                <span>题材 / 类型</span>
                                <Input value={draft.genre} maxLength={100} placeholder="留空由 AI 决定；悬疑、奇幻、美食…" onChange={(event) => patch({ genre: event.target.value })} />
                            </label>
                            <label className="block space-y-2 text-sm">
                                <span>画风</span>
                                <Input value={draft.style} maxLength={200} placeholder="留空由 AI 决定；黑白网点、强对比…" onChange={(event) => patch({ style: event.target.value })} />
                            </label>
                        </div>
                        <div className="space-y-2 text-sm">
                            <div className="flex items-center justify-between gap-3"><span>主角定妆图</span><Switch checked={draft.autoCharacterPortraits} onChange={(checked) => patch({ autoCharacterPortraits: checked })} /></div>
                            <p className="text-xs leading-5 text-muted-foreground">方案审核页可按需生成，每张计入图片额度；不生成也能开始制作。</p>
                        </div>
                        <label className="block space-y-2 text-sm">
                            <span>已有剧本 / 大纲（可选）</span>
                            <Input.TextArea rows={4} value={draft.sourceScript} maxLength={20000} placeholder="粘贴已有剧情或大纲，AI 会以此为底稿改写成分镜。" onChange={(event) => patch({ sourceScript: event.target.value })} />
                        </label>
                    </div>
                ) : null}
                <p className="rounded-lg border border-border/70 bg-muted/40 p-3 text-xs leading-5 text-muted-foreground">页数 8–60；预计生成 {estimated} 张图片，上限同为 {estimated} 张，方案审核时可以调整上限。</p>
            </div>
        </Modal>
    );
}
