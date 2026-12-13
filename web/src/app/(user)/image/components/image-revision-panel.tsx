"use client";

import { useState } from "react";
import { Button, Image } from "antd";
import type { GeneratedImage } from "../history";

export function ImageRevisionPanel({ parent, original, adopted, onClear, onMaskEdit, onContinue, onReturn, returnLabel = "将采用的图片返回画布", returning }: {
    parent?: GeneratedImage;
    original?: GeneratedImage;
    adopted?: GeneratedImage;
    onClear?: () => void;
    onMaskEdit?: () => void;
    onContinue: (image: GeneratedImage) => void;
    onReturn?: () => void;
    returnLabel?: string;
    returning?: boolean;
}) {
    const [comparing, setComparing] = useState(false);
    const candidate = parent && parent.id !== original?.id ? parent : adopted || parent;
    if (!candidate) return onClear ? <Button className="self-start" size="small" onClick={onClear}>退出继续修改</Button> : null;
    const canCompare = original && original.id !== candidate.id;
    return (
        <section aria-label="图片版本" className="mb-3 shrink-0 space-y-2 rounded-xl border border-border p-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
                {parent && <span>待修改：{parent.id === original?.id ? "原图" : "候选图"}</span>}
                {adopted && <span className="font-medium text-brand-ink">已有采用结果</span>}
                {canCompare && <Button size="small" aria-pressed={comparing} onClick={() => setComparing(!comparing)}>对比原图</Button>}
                {adopted && onReturn && <Button size="small" type="primary" loading={returning} onClick={onReturn}>{returnLabel}</Button>}
                {onMaskEdit && <Button size="small" onClick={onMaskEdit}>局部重绘</Button>}
                {onClear && <Button size="small" type="text" onClick={onClear}>退出继续修改</Button>}
            </div>
            <div className="flex flex-wrap gap-3">
                {comparing && canCompare && <figure><Image src={original.dataUrl} alt="原图" className="max-h-56 max-w-full object-contain" /><figcaption className="text-xs">原图</figcaption></figure>}
                <figure><Image src={candidate.dataUrl} alt={candidate.id === adopted?.id ? "已采用图片" : "待修改图片"} className="max-h-40 max-w-full object-contain" /></figure>
                {adopted && adopted.id !== candidate.id && <figure><Image src={adopted.dataUrl} alt="已采用图片" className="max-h-40 max-w-full object-contain" /></figure>}
                {adopted && parent?.id !== adopted.id && <Button size="small" onClick={() => onContinue(adopted)}>从采用版本继续</Button>}
            </div>
        </section>
    );
}
