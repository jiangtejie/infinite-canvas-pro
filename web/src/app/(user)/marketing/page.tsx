"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { MarketingSelection } from "@/lib/marketing";
import { CanvasRemixSetup, type RemixSetupResult } from "../canvas/components/canvas-remix-setup";
import { useCanvasStore } from "../canvas/stores/use-canvas-store";
import { App, Alert, Button, Empty, Select, Spin, Tag } from "antd";
import { Building2, MapPin, Package, Pencil, Plus, Store, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { RingProgress } from "@/components/ui/ring-progress";
import { StatusDot } from "@/components/ui/status-dot";
import { createMarketingBrand, createMarketingLocation, createMarketingOffering, createMarketingWorkspace, isMarketingFactValid, summarizeMarketingWorkspace, type MarketingListing, type MarketingWorkspace } from "@/lib/marketing";
import { errorMessage } from "@/lib/utils";
import { useMarketingStore } from "@/stores/use-marketing-store";
import { useUserStore } from "@/stores/use-user-store";
import { MarketingEntityEditor, type MarketingEditorValue } from "./components/marketing-entity-editor";
import { MarketingQuickCreate, type QuickMarketingInput } from "./components/marketing-quick-create";

export default function MarketingPage() {
    const { message } = App.useApp();
    const confirm = useConfirm();
    const router = useRouter();
    const [creation, setCreation] = useState<{ selection?: MarketingSelection } | null>(null);
    const startCreation = (result: RemixSetupResult | null) => {
        if (!result?.original) return setCreation(null);
        try {
            const title = `营销创作 · ${Array.from(result.original.goal).slice(0, 30).join("")}`;
            const id = useCanvasStore.getState().importProject({ title, nodes: [], connections: [] });
            sessionStorage.setItem(`marketing-original:${id}`, JSON.stringify({ ownerId: useUserStore.getState().user?.id || "guest", result }));
            setCreation(null);
            router.push(`/canvas/${id}#original`);
        } catch (err) {
            message.error(errorMessage(err, "无法启动营销创作，请检查浏览器存储"));
        }
    };
    const workspaces = useMarketingStore((state) => state.workspaces);
    const details = useMarketingStore((state) => state.details);
    const offline = useMarketingStore((state) => state.offline);
    const loading = useMarketingStore((state) => state.loading);
    const load = useMarketingStore((state) => state.load);
    const ensureDetail = useMarketingStore((state) => state.ensureDetail);
    const save = useMarketingStore((state) => state.save);
    const remove = useMarketingStore((state) => state.remove);
    const token = useUserStore((state) => state.token);
    const [workspaceId, setWorkspaceId] = useState("");
    const [brandId, setBrandId] = useState("");
    const [editing, setEditing] = useState<MarketingEditorValue | null>(null);
    const [quickOpen, setQuickOpen] = useState(false);
    const [error, setError] = useState("");
    const [detailError, setDetailError] = useState("");
    const [busy, setBusy] = useState(false);
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        setNow(Date.now());
        const timer = window.setInterval(() => setNow(Date.now()), 60_000);
        return () => window.clearInterval(timer);
    }, []);
    const workspace = workspaces.find((item) => item.id === workspaceId) || workspaces[0];
    const detail = workspace ? details[workspace.id] : undefined;
    const detailLoaded = Boolean(detail);
    const brand = detail?.brands.find((item) => item.id === brandId) || detail?.brands[0];
    const readiness = detail && now ? summarizeMarketingWorkspace(detail, now) : [];
    const readinessDone = readiness.filter((item) => !item.suggestions.length).length;
    const readinessPercent = readiness.length ? Math.round((readinessDone / readiness.length) * 100) : 100;
    const refresh = async () => { setError(""); try { await load(true); } catch (err) { setError(errorMessage(err, "资料加载失败")); } };
    useEffect(() => { void load().catch((err) => setError(errorMessage(err, "资料加载失败"))); }, [load]);
    const workspaceToLoad = workspace?.id || "";
    useEffect(() => {
        if (!workspaceToLoad || detailLoaded) {
            setDetailError("");
            return;
        }
        setDetailError("");
        void ensureDetail(workspaceToLoad).catch((err) => setDetailError(errorMessage(err, "资料加载失败")));
    }, [workspaceToLoad, detailLoaded, ensureDetail]);
    const createWorkspace = () => setEditing({ kind: "workspace", item: createMarketingWorkspace() });
    const createQuickWorkspace = async (input: QuickMarketingInput) => {
        const workspace = createMarketingWorkspace({ name: input.workspaceName.trim(), industry: input.industry.trim() });
        const brand = createMarketingBrand(workspace.id, { name: input.brandName.trim() });
        const location = createMarketingLocation(workspace.id, brand.id, { name: input.locationName.trim(), kind: input.locationKind, city: input.city.trim(), district: input.district.trim(), address: input.address.trim() });
        const offering = input.offeringName.trim() ? createMarketingOffering(workspace.id, brand.id, { name: input.offeringName.trim(), kind: input.offeringKind }) : null;
        workspace.brands = [brand];
        workspace.locations = [location];
        workspace.offerings = offering ? [offering] : [];
        workspace.listings = offering ? [{ workspaceId: workspace.id, locationId: location.id, offeringId: offering.id, available: true, highlights: "", facts: [] }] : [];
        const saved = await save(workspace);
        setWorkspaceId(saved.id);
        setBrandId(saved.brands[0]?.id || "");
        message.success("单店资料已创建，可继续补充事实和图片");
    };
    const saveEditor = async (value: MarketingEditorValue, listings: MarketingListing[]) => {
        let next: MarketingWorkspace;
        if (value.kind === "workspace") next = value.item;
        else {
            if (!detail) throw new Error("资料详情尚未加载");
            const replace = <T extends { id: string }>(items: T[], item: T) => items.some((entry) => entry.id === item.id) ? items.map((entry) => entry.id === item.id ? item : entry) : [...items, item];
            next = { ...detail, listings };
            if (value.kind === "brand") next.brands = replace(detail.brands, value.item);
            if (value.kind === "location") next.locations = replace(detail.locations, value.item);
            if (value.kind === "offering") next.offerings = replace(detail.offerings, value.item);
        }
        const saved = await save(next);
        setWorkspaceId(saved.id);
        if (value.kind === "brand") setBrandId(value.item.id);
        message.success("营销资料已保存");
    };
    const deleteItem = async (kind: "workspace" | "brand" | "location" | "offering", id: string, name: string) => {
        if (kind !== "workspace" && !detail) return;
        if (!workspace) return;
        const summary = kind === "workspace" ? "将删除该空间的品牌、门店和商品资料；画布内已有的复刻记录与图片会保留。" : kind === "brand" ? "将同时移除该品牌的门店、商品和可售关联；已有复刻记录会保留。" : "将移除资料及对应门店商品关联；已有复刻记录会保留。";
        if (!await confirm({ title: `删除「${name}」？`, description: summary, confirmText: "删除资料", tone: "danger" })) return;
        setBusy(true);
        try {
            if (kind === "workspace") await remove(id);
            else {
                const current = detail!;
                const locations = current.locations.filter((item) => kind === "brand" ? item.brandId !== id : kind !== "location" || item.id !== id);
                const offerings = current.offerings.filter((item) => kind === "brand" ? item.brandId !== id : kind !== "offering" || item.id !== id);
                await save({ ...current, brands: current.brands.filter((item) => kind !== "brand" || item.id !== id), locations, offerings, listings: current.listings.filter((item) => locations.some((location) => location.id === item.locationId) && offerings.some((offering) => offering.id === item.offeringId)) });
            }
            message.success("资料已删除");
        } catch (err) { message.error(errorMessage(err, "删除失败")); } finally { setBusy(false); }
    };
    const editorWorkspace = editing?.kind === "workspace" ? editing.item : detail;
    return <main className="h-full overflow-y-auto text-foreground"><div className="page-shell space-y-7 py-10 sm:py-12">
        <PageHeader title="品牌知识库" description="可直接填写目标开始营销创作，也可从品牌、门店或商品引用资料。" actions={<div className="flex flex-wrap gap-2"><Button icon={<Store className="size-4" />} onClick={() => setQuickOpen(true)}>快速创建单店</Button><Button icon={<Plus className="size-4" />} onClick={createWorkspace}>新建资料空间</Button><Button type="primary" onClick={() => setCreation({})}>营销创作</Button></div>} />
        {creation && <CanvasRemixSetup original initialSelection={creation.selection} onResolve={startCreation} />}
        {!token ? <Alert type="info" showIcon title="当前保存在本机浏览器" description="登录后可将游客资料接管到账户。图片复用“我的素材”，跨设备使用前需要同步图片文件。" /> : null}
        {offline ? <Alert type="info" showIcon title="当前使用本机缓存" description="网络不可用，展示上次加载的营销资料；恢复网络后请刷新。" /> : null}
        {error ? <Alert type="error" showIcon title={error} action={<Button size="small" onClick={() => void refresh()}>重试</Button>} /> : null}
        {loading && !workspaces.length ? <div className="py-20 text-center"><Spin /></div> : !workspace ? <Empty description="先创建一个资料空间，填写经营主体与行业，再添加品牌、门店和商品。"><div className="flex flex-wrap justify-center gap-2"><Button type="primary" onClick={createWorkspace}>创建第一份资料</Button><Button icon={<Store className="size-4" />} onClick={() => setQuickOpen(true)}>快速创建单店</Button></div></Empty> : <>
            <div className="flex flex-wrap items-center gap-3 border-b border-border pb-5"><Building2 className="size-5 text-muted-foreground" /><Select className="min-w-48 flex-1 sm:max-w-sm" aria-label="选择营销资料空间" showSearch optionFilterProp="label" value={workspace.id} options={workspaces.map((item) => ({ value: item.id, label: item.name }))} onChange={(id) => { setWorkspaceId(id); setBrandId(""); }} /><Tag>{workspace.industry || "未指定行业"}</Tag><Button type="text" disabled={!detail} icon={<Pencil className="size-4" />} onClick={() => detail && setEditing({ kind: "workspace", item: detail })}>企业资料</Button><Button type="text" danger disabled={busy} aria-label="删除资料空间" icon={<Trash2 className="size-4" />} onClick={() => void deleteItem("workspace", workspace.id, workspace.name)} /></div>
            {detail ? <section className="space-y-3 rounded-xl border border-border/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold">可用于复刻的资料</h2><span className="text-xs text-muted-foreground">{readinessDone}/{readiness.length} 项完整</span></div>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                    <RingProgress value={readinessPercent} label="资料完整度" className="mx-auto shrink-0 sm:mx-0" />
                    <div className="flex flex-1 flex-wrap gap-2">
                        {readiness.map((item) => <span key={`${item.scope}:${item.id}`} className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-card/40 px-2.5 py-1 text-[11px] text-muted-foreground"><StatusDot tone={item.suggestions.length ? "brand" : "green"} />{item.name || "未命名"} · {item.suggestions.length ? "建议补充" : "资料完整"}</span>)}
                    </div>
                </div>
                {readiness.some((item) => item.suggestions.length) ? <Alert type="info" showIcon title="部分主体仍可补充" description={readiness.flatMap((item) => item.suggestions.map((suggestion) => `${item.name || "未命名"}：${suggestion}`)).join("；")} /> : null}
            </section> : null}
            {!detailLoaded ? detailError ? <Alert type="error" showIcon title={detailError} action={<Button size="small" onClick={() => { setDetailError(""); void ensureDetail(workspace.id).catch((err) => setDetailError(errorMessage(err, "资料加载失败"))); }}>重试</Button>} /> : <div className="py-20 text-center"><Spin /></div> : <>
            <div className="flex flex-wrap items-center gap-3"><span className="text-sm text-muted-foreground">品牌</span><Select className="min-w-44 flex-1 sm:max-w-xs" aria-label="选择品牌" placeholder="先添加品牌" value={brand?.id} options={detail!.brands.map((item) => ({ value: item.id, label: item.name }))} onChange={setBrandId} /><Button icon={<Plus className="size-4" />} onClick={() => setEditing({ kind: "brand", item: createMarketingBrand(workspace.id) })}>添加品牌</Button>{brand ? <><Button onClick={() => setCreation({ selection: { workspaceId: workspace.id, scope: "brand", brandId: brand.id } })}>为品牌创作</Button><Button type="text" onClick={() => setEditing({ kind: "brand", item: brand })}>品牌资料</Button><Button type="text" danger disabled={busy} aria-label="删除品牌" icon={<Trash2 className="size-4" />} onClick={() => void deleteItem("brand", brand.id, brand.name)} /></> : null}</div>
            {brand ? <div className="grid gap-8 lg:grid-cols-2">
                <section className="space-y-4"><div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 text-base font-semibold"><MapPin className="size-4" />门店与服务点</h2><Button size="small" icon={<Plus className="size-3.5" />} onClick={() => setEditing({ kind: "location", item: createMarketingLocation(workspace.id, brand.id) })}>添加门店</Button></div><p className="text-xs leading-5 text-muted-foreground">门店负责城市特点与本店卖点；编辑门店可配置实际提供的商品与服务。</p>{detail!.locations.filter((item) => item.brandId === brand.id).map((item) => <article key={item.id} className="flex gap-3 border-b border-border py-4"><div className="min-w-0 flex-1"><h3 className="font-medium">{item.name}</h3><p className="mt-1 text-xs text-muted-foreground">{[item.city, item.district, item.address].filter(Boolean).join(" · ") || "未填写位置"}</p><p className="mt-2 text-xs text-muted-foreground">{detail!.listings.filter((listing) => listing.locationId === item.id && listing.available).length} 项可用商品 / 服务 · {item.facts.filter((fact) => isMarketingFactValid(fact, now)).length} 项确认事实</p></div><Button size="small" aria-label={`为门店${item.name}创作`} onClick={() => setCreation({ selection: { workspaceId: workspace.id, scope: "location", brandId: brand.id, locationId: item.id } })}>创作</Button><Button size="small" onClick={() => setEditing({ kind: "location", item })}>编辑</Button><Button type="text" size="small" danger disabled={busy} aria-label={`删除${item.name}`} icon={<Trash2 className="size-4" />} onClick={() => void deleteItem("location", item.id, item.name)} /></article>)}{!detail!.locations.some((item) => item.brandId === brand.id) ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无门店或服务点" /> : null}</section>
                <section className="space-y-4"><div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 text-base font-semibold"><Package className="size-4" />商品与服务</h2><Button size="small" icon={<Plus className="size-3.5" />} onClick={() => setEditing({ kind: "offering", item: createMarketingOffering(workspace.id, brand.id) })}>添加商品</Button></div><p className="text-xs leading-5 text-muted-foreground">品牌共用商品资料；价格、可售情况和推荐特点可按门店独立维护。</p>{detail!.offerings.filter((item) => item.brandId === brand.id).map((item) => <article key={item.id} className="flex gap-3 border-b border-border py-4"><div className="min-w-0 flex-1"><h3 className="font-medium">{item.name}</h3><p className="mt-1 text-xs text-muted-foreground">{item.kind === "product" ? "商品" : "服务"}{item.category ? ` · ${item.category}` : ""}</p><p className="mt-2 text-xs text-muted-foreground">{item.assets.length} 张关联图片 · {item.facts.filter((fact) => isMarketingFactValid(fact, now)).length} 项确认事实</p></div><Button size="small" aria-label={`为商品${item.name}创作`} onClick={() => setCreation({ selection: { workspaceId: workspace.id, scope: "offering", brandId: brand.id, offeringIds: [item.id] } })}>创作</Button><Button size="small" onClick={() => setEditing({ kind: "offering", item })}>编辑</Button><Button type="text" size="small" danger disabled={busy} aria-label={`删除${item.name}`} icon={<Trash2 className="size-4" />} onClick={() => void deleteItem("offering", item.id, item.name)} /></article>)}{!detail!.offerings.some((item) => item.brandId === brand.id) ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无商品或服务" /> : null}</section>
            </div> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="添加品牌后即可维护门店和商品" />}
            </>}
        </>}
        {editing && editorWorkspace ? <MarketingEntityEditor key={`${editing.kind}:${editing.item.id}`} value={editing} workspace={editorWorkspace} onSave={saveEditor} onClose={() => setEditing(null)} /> : null}
        <MarketingQuickCreate open={quickOpen} onClose={() => setQuickOpen(false)} onCreate={createQuickWorkspace} />
    </div></main>;
}
