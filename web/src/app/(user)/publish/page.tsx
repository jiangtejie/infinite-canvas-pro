"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { App, Button, Input, Modal, QRCode, Tag } from "antd";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, LoadingState } from "@/components/ui/state-panel";
import { listWorks, type Work } from "@/lib/remix-works";
import { currentAccountId } from "@/lib/account-storage";
import { useUserStore } from "@/stores/use-user-store";
import { confirmPublishRecord, createPublishRecord, fetchPublishChannels, fetchPublishRecords, preflightPublish, uploadPublishMedia, type PublishInput, type PublishRecord } from "@/services/api/publish";
import { publishChannelReasonText, publishImageBlob, publishImageFileName } from "../canvas/[id]/lib/canvas-publish";
import { publishQueue, publishState, type PublishRow } from "./queue";

function PublishCenter({ owner }: { owner: string }) {
    const { message } = App.useApp();
    const [works, setWorks] = useState<Work[]>([]);
    const [records, setRecords] = useState<PublishRecord[]>();
    const [failed, setFailed] = useState(false);
    const [filter, setFilter] = useState("全部");
    const [selected, setSelected] = useState<PublishRow>();
    const [url, setUrl] = useState("");
    const [busy, setBusy] = useState(false);
    const [now, setNow] = useState(Date.now);
    const record = selected?.record;
    const content = record?.package ?? selected?.work;
    const state = publishState(record, now);

    useEffect(() => {
        let active = true;
        const timer = setInterval(() => setNow(Date.now()), 1000);
        Promise.all([listWorks(owner), fetchPublishRecords()]).then(([items, result]) => {
            if (!active) return;
            setWorks(items);
            setRecords(result.records);
            const id = new URLSearchParams(location.search).get("work");
            if (id) {
                const row = publishQueue(items, result.records).find(item => item.work?.id === id);
                if (row?.work && row.work.kind !== "graphic") {
                    message.warning("仅图文作品可以发布，已忽略该作品");
                } else {
                    setSelected(row);
                    setUrl(row?.record?.publishedUrl || "");
                }
            }
        }).catch(() => { if (active) setFailed(true); });
        return () => { active = false; clearInterval(timer); };
    }, [owner, message]);

    async function submit(confirm: boolean) {
        if (!selected || !content || busy) return;
        if (!confirm && selected.work && selected.work.kind !== "graphic") {
            message.warning("仅图文作品可以发布");
            return;
        }
        const checkOwner = () => {
            if (currentAccountId() !== owner) throw new Error("账号已切换，请重新操作");
        };
        setBusy(true);
        try {
            checkOwner();
            let next: PublishRecord;
            if (confirm && record) {
                next = (await confirmPublishRecord(record.id, url.trim())).record;
            } else {
                const channel = (await fetchPublishChannels()).channels.find(c => c.id === "douyin-h5");
                if (!channel?.available) throw new Error(publishChannelReasonText(channel?.reason));
                const input: PublishInput = {
                    title: content.title, body: content.body, tags: content.tags, images: record?.package.images ?? [],
                    source: record?.source ?? "work", sourceId: record?.sourceId ?? selected.work?.id, nodeId: record?.nodeId,
                };
                if (!record && selected.work) {
                    for (const [index, image] of selected.work.images.entries()) {
                        const blob = await publishImageBlob(image);
                        checkOwner();
                        input.images.push(await uploadPublishMedia(blob, publishImageFileName(content.title, blob.type, index)));
                    }
                }
                checkOwner();
                const { preflight } = await preflightPublish(input);
                if (!preflight.passed) throw new Error(preflight.issues.find(issue => issue.level === "error")?.message || "发布预检失败");
                checkOwner();
                next = (await createPublishRecord(input)).record;
            }
            checkOwner();
            setNow(Date.now());
            setRecords(prev => [next, ...(prev || []).filter(item => item.id !== next.id && item.id !== record?.id)]);
            setSelected({ work: selected.work, record: next });
            setUrl(next.publishedUrl || "");
            setFilter("全部");
            message.success(confirm ? "发布记录已更新" : "二维码已生成");
        } catch (error) {
            message.error(error instanceof Error ? error.message : "操作失败，请重试");
        } finally { setBusy(false); }
    }

    if (failed) return <div role="alert">发布记录加载失败，请刷新重试。</div>;
    if (!records) return <LoadingState layout="wide" label="正在读取发布记录" />;
    const rows = publishQueue(works, records)
        .filter(row => Boolean(row.record) || row.work?.kind === "graphic")
        .filter(row => filter === "全部" || publishState(row.record, now) === filter);
    return <>
        <div className="flex flex-wrap gap-2">{["全部", "待发布", "待扫码", "已过期", "已发布"].map(label =>
            <Button key={label} type={filter === label ? "primary" : "text"} onClick={() => setFilter(label)}>{label}</Button>)}</div>
        {rows.length ? <div className="surface-card divide-y divide-border rounded-xl border border-border bg-card">
            {rows.map(row => {
                const item = row.record ?? row.work!;
                const status = publishState(row.record, now);
                return <div key={item.id} className="flex flex-wrap items-center gap-3 p-4">
                    <div className="min-w-0 flex-1 basis-44">
                        <div className="truncate font-medium">{item.title}</div>
                        <div className="mt-1 text-xs text-muted-foreground">{row.record?.mock ? "模拟渠道" : "抖音图文"} · {row.record?.imageCount ?? row.work?.images.length} 张 · {new Date(item.createdAt).toLocaleString("zh-CN")}</div>
                    </div>
                    <Tag color={status === "已发布" ? "success" : status === "已过期" ? "warning" : "default"}>{status}</Tag>
                    <Button onClick={() => { setSelected(row); setUrl(row.record?.publishedUrl || ""); }}>{status === "待发布" ? "去发布" : status === "待扫码" ? "查看二维码" : "查看详情"}</Button>
                </div>;
            })}
        </div> : <EmptyState title="暂无相关记录" description="本机定稿作品和当前账号的发布记录会显示在这里。" />}
        <Modal open={!!selected} title="抖音图文发布" footer={null} onCancel={() => setSelected(undefined)} closable={!busy} keyboard={!busy} mask={{ closable: !busy }}>
            {content && <div className="flex max-h-[70dvh] flex-col gap-4 overflow-auto py-2 [overflow-wrap:anywhere]">
                <div><strong>{content.title}</strong> · {content.images.length} 张图片</div>
                <div className="whitespace-pre-wrap">{content.body}</div>
                <div className="text-brand-ink">{content.tags.map(tag => `#${tag}`).join(" ")}</div>
                {record?.mock && <strong>模拟渠道，非真实发布</strong>}
                {state === "待扫码" && record && <div className="flex flex-col items-center gap-2">
                    <QRCode value={record.qrText} size={200} errorLevel="L" bgColor="#fff" color="#111" />
                    <span>用抖音扫码，在手机上确认发布后再手动标记。</span>
                </div>}
                {(!record || state === "已过期") && <Button type="primary" loading={busy} onClick={() => void submit(false)}>{record ? "重新生成二维码" : "上传图片并生成二维码"}</Button>}
                {record && <>
                    <Input placeholder="抖音作品链接（选填）" value={url} disabled={busy} onChange={event => setUrl(event.target.value)} />
                    <Button disabled={busy} onClick={() => void submit(true)}>{state === "已发布" ? "更新作品链接" : "标记已发布"}</Button>
                </>}
            </div>}
        </Modal>
    </>;
}

export default function PublishPage() {
    const owner = useUserStore(s => s.user?.id);
    const ready = useUserStore(s => s.isReady);
    return <main className="h-full overflow-auto text-foreground">
        <div className="page-shell project-list flex flex-col gap-6 py-10 sm:py-12">
            <PageHeader title="发布管理" description="待发布作品来自本机，扫码记录跟随账号。发布结果由你手动确认。" className="pb-0" />
            {!ready ? <LoadingState layout="wide" label="正在确认账号" /> : owner ? <PublishCenter key={owner} owner={owner} /> : <Link className="text-brand-ink" href="/login">登录后管理发布</Link>}
        </div>
    </main>;
}
