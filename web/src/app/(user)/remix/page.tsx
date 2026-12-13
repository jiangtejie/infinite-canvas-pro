"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input } from "antd";
import { ArrowRight } from "lucide-react";
import { parseContentSource } from "@/services/api/content";
import { useUserStore } from "@/stores/use-user-store";
import { errorMessage } from "@/lib/utils";
import { useCanvasStore } from "../canvas/stores/use-canvas-store";
import { CanvasNodeType } from "../canvas/types";
import { createCanvasNode } from "../canvas/[id]/lib/canvas-node-factory";
import { parsedSourceMetadata } from "../canvas/[id]/hooks/use-canvas-source";
import { sourceNodeHasMaterial } from "../canvas/[id]/lib/canvas-node-meta";
import { fitSourceNodeSize } from "../canvas/utils/canvas-node-size";

export default function RemixPage() {
    const router = useRouter();
    const user = useUserStore(s => s.token ? s.user?.id : undefined);
    const hydrated = useCanvasStore(s => s.hydrated);
    const [input, setInput] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [preview, setPreview] = useState<{ owner: string; result: Awaited<ReturnType<typeof parseContentSource>> }>();
    const result = user && preview?.owner === user ? preview.result : undefined;

    async function parse() {
        if (!user || !input.trim() || busy) return;
        setBusy(true);
        setError("");
        try {
            const parsed = await parseContentSource(input.trim());
            if (!sourceNodeHasMaterial(parsedSourceMetadata(input.trim(), parsed.source, parsed.warnings))) throw new Error("没有可用的参考内容，请更换链接。");
            setPreview({ owner: user, result: parsed });
        } catch (e) {
            setError(errorMessage(e, "解析失败，请检查分享链接。"));
        } finally {
            setBusy(false);
        }
    }

    function openCanvas() {
        if (!result || !hydrated || busy) return;
        const { source, warnings } = result;
        const title = `参考创作 · ${(source.title || source.text || source.author || "抖音素材").trim().slice(0, 36)}`;
        const node = createCanvasNode(CanvasNodeType.Source, { x: 0, y: 0 }, parsedSourceMetadata(input.trim(), source, warnings));
        const first = source.images[0];
        if (first?.width && first.height) Object.assign(node, fitSourceNodeSize(first.width, first.height));
        node.position = { x: Math.max(16, (window.innerWidth - node.width) / 2), y: Math.max(64, (window.innerHeight - node.height) / 2) };
        setBusy(true);
        const id = useCanvasStore.getState().importProject({ title, nodes: [node], connections: [] });
        router.push(`/canvas/${id}#remix`);
    }

    return <main className="h-full overflow-auto text-foreground">
        <div className="mx-auto max-w-3xl px-5 py-12 sm:py-20">
            <span className="eyebrow">营销创作</span>
            <h1 className="mt-4 text-3xl font-semibold">复刻与借鉴</h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">核对参考后，在画布选择严格复刻或创意借鉴。严格复刻按原图顺序和数量制作；创意借鉴可选借鉴范围、创作方向和图片数量。两种方式都可结合品牌资料。</p>
            <section className="mt-8 rounded-2xl border border-border bg-card p-5 sm:p-7">
                {!user ? <><p className="mb-5 text-sm">登录后可解析抖音分享链接，创建复刻项目。</p><Button href="/login?redirect=/remix" type="primary">登录后继续</Button></> : result ? <>
                    <h2 className="break-words text-lg font-medium">{result.source.title || "参考内容"}</h2>
                    <p className="my-3 text-xs text-muted-foreground">{result.source.author || "抖音"} · {result.source.images.length} 张图片</p>
                    <p className="max-h-64 overflow-auto text-sm leading-6 whitespace-pre-wrap break-words">{result.source.text}</p>
                    {result.warnings.map((w,i) => <p key={i} className="mt-2 text-xs text-brand-ink">{w}</p>)}
                    <div className="mt-6 flex flex-wrap justify-end gap-3"><Button disabled={busy} onClick={() => setPreview(undefined)}>更换参考</Button><Button type="primary" disabled={!hydrated} loading={busy} onClick={openCanvas}>创建画布并选择创作方式</Button></div>
                </> : <>
                    <label className="mb-3 block text-sm font-medium" htmlFor="reference">抖音分享内容</label>
                    <Input.TextArea id="reference" rows={5} value={input} disabled={busy} onChange={e => { setInput(e.target.value); setError(""); }} placeholder="粘贴抖音链接或包含链接的完整分享文案" />
                    {error && <p role="alert" className="mt-3 text-sm break-words text-destructive">{error}</p>}
                    <div className="mt-5 flex justify-end"><Button type="primary" icon={<ArrowRight className="size-4" />} iconPlacement="end" disabled={!input.trim()} loading={busy} onClick={parse}>解析参考</Button></div>
                </>}
            </section>
        </div>
    </main>;
}
