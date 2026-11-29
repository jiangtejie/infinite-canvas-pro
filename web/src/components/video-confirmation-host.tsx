"use client";

import { useEffect, useState } from "react";
import { App, Button, Checkbox, Modal, Tag, Typography } from "antd";

import { useVideoConfirmationStore } from "@/stores/use-video-confirmation-store";

export function VideoConfirmationHost() {
    const { message } = App.useApp();
    const request = useVideoConfirmationStore((state) => state.request);
    const notice = useVideoConfirmationStore((state) => state.notice);
    const settle = useVideoConfirmationStore((state) => state.settle);
    const clearNotice = useVideoConfirmationStore((state) => state.clearNotice);
    const [checks, setChecks] = useState([false, false, false]);

    useEffect(() => {
        if (!notice) return;
        message.info(notice);
        clearNotice();
    }, [clearNotice, message, notice]);

    useEffect(() => {
        if (request?.kind === "consent") setChecks([false, false, false]);
    }, [request]);

    const quotePrompt = request?.kind === "quote" ? request.prompt : null;
    const consent = request?.kind === "consent" ? request.challenge : null;
    const consentReady = checks.every(Boolean);
    const toggle = (index: number, checked: boolean) => setChecks((value) => value.map((item, current) => current === index ? checked : item));

    return (
        <>
            <Modal
                open={Boolean(quotePrompt)}
                title="确认生成费用"
                centered
                mask={{ closable: false }}
                destroyOnHidden
                onCancel={() => settle(false)}
                footer={[
                    <Button key="cancel" size="large" onClick={() => settle(false)}>取消</Button>,
                    <Button key="ok" size="large" type="primary" onClick={() => settle(true)}>确认生成</Button>,
                ]}
            >
                {quotePrompt ? (
                    <div className="space-y-3">
                        <div className="text-2xl font-semibold">{quotePrompt.quote.currency} {quotePrompt.quote.quote.toFixed(4)}</div>
                        {quotePrompt.quote.estimated ? <Tag color="gold">估算价格</Tag> : null}
                        <Typography.Text type="secondary">{quotePrompt.model} · {quotePrompt.duration}{quotePrompt.resolution ? ` · ${quotePrompt.resolution}` : ""}{quotePrompt.ratio ? ` · ${quotePrompt.ratio}` : ""}</Typography.Text>
                        <Typography.Paragraph type="secondary" className="!mb-0">确认后才会创建视频任务并按上游报价扣费。</Typography.Paragraph>
                    </div>
                ) : null}
            </Modal>
            <Modal
                open={Boolean(consent)}
                title="提交前需要确认"
                centered
                width={560}
                mask={{ closable: false }}
                destroyOnHidden
                onCancel={() => settle(false)}
                footer={[
                    <Button key="cancel" size="large" onClick={() => settle(false)}>取消</Button>,
                    <Button key="ok" size="large" type="primary" disabled={!consentReady} onClick={() => settle(true)}>同意并继续</Button>,
                ]}
            >
                {consent ? (
                    <div className="space-y-4">
                        <Typography.Paragraph className="!mb-0">{consent.message}</Typography.Paragraph>
                        {consent.policyText ? <div className="max-h-48 overflow-auto rounded-lg border p-3 text-xs whitespace-pre-wrap">{consent.policyText}</div> : null}
                        <Checkbox checked={checks[0]} onChange={(event) => toggle(0, event.target.checked)}>我已阅读并同意当前服务条款与隐私政策</Checkbox>
                        <Checkbox checked={checks[1]} onChange={(event) => toggle(1, event.target.checked)}>我确认有权使用所提交的图片、视频和音频素材</Checkbox>
                        <Checkbox checked={checks[2]} onChange={(event) => toggle(2, event.target.checked)}>我知悉提交素材可能被审核</Checkbox>
                    </div>
                ) : null}
            </Modal>
        </>
    );
}
