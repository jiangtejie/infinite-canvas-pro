"use client";

import { useState } from "react";
import { Alert, Button, Checkbox, Input, Modal, Radio, Spin } from "antd";
import type { RemixDirection, RemixDirections } from "../remix-types";
import { CANVAS_DIALOG_SIZE } from "../utils/canvas-dialog-size";

type Props = {
    result?: RemixDirections;
    loading: boolean;
    error?: string;
    onRetry: () => void;
    onCancel: () => void;
    onChoose: (direction: RemixDirection, aspects: string[]) => void;
};

const fields = [["title", "标题"], ["audience", "受众"], ["sellingPoint", "卖点"], ["visual", "视觉"]] as const;

export function CanvasRemixDirections(props: Props) {
    return <Modal open title="选择创作方向" width={CANVAS_DIALOG_SIZE.sm} mask={{ closable: false }} destroyOnHidden onCancel={props.onCancel} footer={null}>
        <RemixDirectionsContent key={props.loading ? "loading" : JSON.stringify(props.result)} {...props} />
    </Modal>;
}

export function RemixDirectionsContent({ result, loading, error, onRetry, onCancel, onChoose }: Props) {
    const analysis = result?.analysis;
    const [aspects, setAspects] = useState(() => Object.keys(analysis ?? {}));
    const [index, setIndex] = useState(0);
    const [drafts, setDrafts] = useState(() => result?.directions ?? []);
    const direction = drafts[index];
    const cancel = <Button onClick={onCancel}>取消</Button>;

    if (loading || error || !direction) return <div className="space-y-4 pt-2">
        {loading ? <div role="status" className="flex items-center gap-2 py-3"><Spin size="small" />正在策划创作方向…</div>
            : <Alert type="error" showIcon title={error || "未获得创作方向，请重试"} />}
        <div className="flex justify-end gap-2">{cancel}{!loading && <Button type="primary" onClick={onRetry}>重试</Button>}</div>
    </div>;

    const valid = (!analysis || aspects.length > 0) && fields.every(([key]) => direction[key].trim());
    return <>
        <div className="max-h-[65dvh] space-y-4 overflow-y-auto py-2 pr-1">
            {analysis && <section className="space-y-1.5">
                <div className="text-sm font-medium">借鉴范围（至少选择一项）</div>
                <Checkbox.Group<string> value={aspects} onChange={setAspects} className="flex-col gap-1.5">
                    {Object.entries(analysis).map(([key, text]) => <Checkbox key={key} value={key}>
                        {key}：<span className="text-muted-foreground">{text}</span>
                    </Checkbox>)}
                </Checkbox.Group>
            </section>}
            <Radio.Group aria-label="创作方向" value={index} onChange={event => setIndex(event.target.value)} className="flex flex-wrap gap-y-2">
                {result?.directions.map((item, i) => <Radio key={i} value={i}>{item.title.trim() || `方向 ${i + 1}`}</Radio>)}
            </Radio.Group>
            <div className="space-y-2">
                <div className="text-xs text-muted-foreground">可调整所选方向，以下各项均为必填</div>
                {fields.map(([key, label]) => <label key={key} className="flex items-start gap-3 text-sm">
                    <span className="shrink-0 pt-1.5">{label}</span>
                    <Input.TextArea aria-label={label} required autoSize={{ minRows: 1, maxRows: 3 }} value={direction[key]}
                        status={direction[key].trim() ? undefined : "error"}
                        onChange={event => setDrafts(drafts.map((item, i) => i === index ? { ...item, [key]: event.target.value } : item))} />
                </label>)}
            </div>
        </div>
        <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Button type="text" className="mr-auto" onClick={onRetry}>另提方向</Button>
            {cancel}
            <Button type="primary" disabled={!valid} onClick={() => onChoose(direction, aspects)}>选用方向</Button>
        </div>
    </>;
}
