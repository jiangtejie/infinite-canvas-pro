"use client";

import { useRef, useState } from "react";
import { Button, Checkbox, Input, Select } from "antd";
import { previewRemixRevision, type RemixRevisionEdit } from "../[id]/lib/canvas-remix-revision";
import { canvasStatusColors } from "../lib/canvas-palette";
import type { RemixRun, SourceRemixPlan } from "../remix-types";

const COPY_LABELS = { title: "标题", body: "正文", tags: "标签" };

export function CanvasRemixRevisionEditor({ run, pendingImageNumbers = [], onRevise, onClose }: {
    run: RemixRun & { plan: SourceRemixPlan };
    pendingImageNumbers?: number[];
    onRevise: (runId: string, edit: RemixRevisionEdit) => void;
    onClose: () => void;
}) {
    const [copy, setCopy] = useState(run.plan.copy);
    const [tags, setTags] = useState(run.plan.copy.tags.join("\n"));
    const [images, setImages] = useState(run.plan.visual.images);
    const [preview, setPreview] = useState<ReturnType<typeof previewRemixRevision>>();
    const [reviewAcknowledged, setReviewAcknowledged] = useState(false);
    const [error, setError] = useState("");
    const saving = useRef(false);
    const inspiration = !run.input.original && Boolean(run.input.settings.inspiration);
    const sourceOptions = run.input.sourceImages.map((source, index) => ({ value: source.nodeId, label: source.title || `原图 ${index + 1}` }));
    const referenceOptions = run.input.marketing?.assets.map((asset) => ({ value: asset.assetId, label: asset.title || asset.assetId })) ?? [];

    function changeImage(index: number, patch: Partial<RemixRevisionEdit["images"][number]>) {
        setImages((current) => current.map((image, i) => i === index ? { ...image, ...patch } : image));
    }

    function review() {
        setError("");
        setReviewAcknowledged(false);
        try {
            const result = previewRemixRevision(run, { copy: { ...copy, tags: tags.split(/\r?\n/).map((tag) => tag.trim()).filter(Boolean) }, images });
            if (!result.affectedCopyFields.length && !result.dirtyImageNumbers.length && !result.reviewRequired) {
                setError("没有需要保存的修改");
                return;
            }
            setPreview(result);
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : "无法预览修改");
        }
    }

    function save() {
        if (!preview || (preview.reviewRequired && !reviewAcknowledged) || saving.current) return;
        saving.current = true;
        setError("");
        try {
            onRevise(run.id, { copy: preview.plan.copy, images: preview.plan.visual.images, reviewAcknowledged });
        } catch (cause) {
            saving.current = false;
            setError(cause instanceof Error ? cause.message : "无法保存新版本");
            return;
        }
        onClose();
    }

    const slotNames = (numbers: number[]) => numbers.map((number) => `第 ${number} 张 · ${run.plan.visual.images[number - 1]?.role ?? "配图"}`).join("、");
    const pending = pendingImageNumbers.filter(number => !preview?.dirtyImageNumbers.includes(number));

    return <div className="space-y-4 text-sm">
        {preview ? <div className="space-y-3" aria-label="修改影响">
            <h4 className="font-semibold">确认修改范围</h4>
            {preview.affectedCopyFields.length ? <p>文案变更：{preview.affectedCopyFields.map((field) => COPY_LABELS[field]).join("、")}</p> : null}
            <p>{preview.dirtyImageNumbers.length ? `本次修改待重做：${slotNames(preview.dirtyImageNumbers)}` : "本次修改没有新增待重做配图。"}</p>
            {pending.length ? <p>沿用上版待重做项：{slotNames(pending)}</p> : null}
            {preview.reviewRequired ? <div className="space-y-2 rounded-lg border border-current/15 p-3">
                <h5 className="font-medium">需要人工核查</h5>
                {preview.affectedFactIds.length ? <ul className="list-disc space-y-1 pl-5">{preview.affectedFactIds.map((id) => {
                    const fact = run.input.marketing?.facts.find((item) => item.id === id);
                    return <li key={id}>{fact ? `${fact.label}：${fact.value}（${fact.subject} · ${fact.source}）` : id}</li>;
                })}</ul> : null}
                {preview.reviewImageNumbers.length ? <p>核对画面文字：{slotNames(preview.reviewImageNumbers)}</p> : null}
                <p>引用不能代替语义核查。请核对文案与相关画面；如果某张图确实要改，请返回修改该图提示词。</p>
                <Checkbox checked={reviewAcknowledged} onChange={(event) => setReviewAcknowledged(event.target.checked)}>我已核查相关文案、事实和画面文字</Checkbox>
            </div> : null}
            <p className="text-xs opacity-75">保存为新版本，保留旧方案和结果，不发起生成。需要生图时，另行确认实际范围、模型和费用；新版本需重新确认成品。</p>
        </div> : <>
            <p className="text-xs opacity-75">只修改文案和单图要求，不改变槽位数量、顺序或职责。{!run.input.original && !inspiration ? "严格复刻：原图与顺序锁定。" : null}</p>
            <label className="block space-y-1"><span>标题</span><Input value={copy.title} onChange={(event) => setCopy({ ...copy, title: event.target.value })} /></label>
            <label className="block space-y-1"><span>正文</span><Input.TextArea rows={4} value={copy.body} onChange={(event) => setCopy({ ...copy, body: event.target.value })} /></label>
            <label className="block space-y-1"><span>标签（每行一个）</span><Input.TextArea rows={2} value={tags} onChange={(event) => setTags(event.target.value)} /></label>
            {images.map((image, index) => <details key={index} className="rounded-lg border border-current/15 px-3 py-2.5">
                <summary className="cursor-pointer font-medium">第 {index + 1} 张 · {image.role}</summary>
                <div className="mt-3 space-y-3">
                    <label className="block space-y-1"><span>图片提示词</span><Input.TextArea aria-label={`第 ${index + 1} 张图片提示词`} rows={3} value={image.prompt} onChange={(event) => changeImage(index, { prompt: event.target.value })} /></label>
                    {referenceOptions.length ? <label className="block space-y-1"><span>营销参考</span><Select mode="multiple" aria-label={`第 ${index + 1} 张营销参考`} className="w-full" value={image.referenceAssetIds} options={referenceOptions} onChange={(referenceAssetIds: string[]) => changeImage(index, { referenceAssetIds })} /></label> : null}
                    {inspiration ? <label className="block space-y-1"><span>借鉴原图</span><Select aria-label={`第 ${index + 1} 张原图`} className="w-full" value={image.sourceImageId} options={[{ label: "不引用原图", value: "" }, ...sourceOptions]} onChange={(sourceImageId: string) => changeImage(index, { sourceImageId })} /></label> : image.sourceImageId ? <p className="text-xs opacity-75">锁定原图：{sourceOptions.find((source) => source.value === image.sourceImageId)?.label || image.sourceImageId}</p> : null}
                </div>
            </details>)}
        </>}
        {error ? <p role="alert" style={{ color: canvasStatusColors.error }}>{error}</p> : null}
        <div className="flex flex-wrap justify-end gap-2">
            <Button onClick={onClose}>取消</Button>
            {preview ? <>
                <Button onClick={() => { setPreview(undefined); setError(""); }}>返回编辑</Button>
                <Button type="primary" disabled={preview.reviewRequired && !reviewAcknowledged} onClick={save}>确认并保存新版本</Button>
            </> : <Button type="primary" onClick={review}>查看修改影响</Button>}
        </div>
    </div>;
}
