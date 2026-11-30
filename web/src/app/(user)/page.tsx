"use client";

import { ArrowRight, ArrowUpRight, Clapperboard, ExternalLink, History, Images, Sparkles, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { type CSSProperties, type ChangeEvent, type PointerEvent as ReactPointerEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { App, Button, Image, Tag } from "antd";
import { nanoid } from "nanoid";
import { useRouter } from "next/navigation";

import { navigationTools, type NavigationToolSlug } from "@/constant/navigation-tools";
import { EmptyState, ErrorState } from "@/components/ui/state-panel";
import { NeuralField } from "@/components/ui/neural-field";
import { fetchPrompts, type Prompt } from "@/services/api/prompts";
import { cn, errorMessage } from "@/lib/utils";
import { uploadAssetMediaFile } from "@/services/file-storage";
import { uploadImage } from "@/services/image-storage";
import { useEffectiveConfig } from "@/stores/use-config-store";
import { AssetPickerModal } from "@/components/assets/asset-picker-modal";
import { CanvasAssistantComposer } from "./canvas/components/canvas-assistant-composer";
import { useCanvasStore, nextCanvasProjectTitle } from "./canvas/stores/use-canvas-store";
import { canvasResourceLabel } from "./canvas/utils/canvas-resource-references";
import { HomeBannerCarousel, type HomeBanner } from "./home-banner-carousel";
import {
    MAX_CANVAS_AGENT_SKILLS,
    CanvasNodeType,
    type CanvasAgentConfig,
    type CanvasAgentSkillSelection,
    type CanvasAssistantReference,
    type InsertAssetPayload,
    type PendingAgentAsset,
} from "./canvas/types";


const HOME_BANNERS: HomeBanner[] = [
    { imageUrl: "/banners/88-anim-480.webp", imageSrcSet: "/banners/88-anim-480.webp 480w", videoUrl: "", linkUrl: "https://88api.ai/sign-up?aff=25ty", alt: "88API 创作服务" },
    { imageUrl: "/banners/metaso-anim-480.webp", imageSrcSet: "/banners/metaso-anim-480.webp 480w", videoUrl: "", linkUrl: "https://metaso.cn/minimax-h3/?s=tt", alt: "秘塔搜索创作服务" },
    { imageUrl: "/banners/3ddirectortl-anim-480.webp", imageSrcSet: "/banners/3ddirectortl-anim-480.webp 480w", videoUrl: "", linkUrl: "", alt: "三维导演工具展示" },
    { imageUrl: "/banners/agent-anim-480.webp", imageSrcSet: "/banners/agent-anim-480.webp 480w", videoUrl: "/banners/agent-vp9.webm", videoMp4Url: "/banners/agent.mp4", linkUrl: "", alt: "Agent 工作流演示" },
    { imageUrl: "/banners/panorama-anim-480.webp", imageSrcSet: "/banners/panorama-anim-480.webp 480w", videoUrl: "", linkUrl: "", alt: "全景创作展示" },
    { imageUrl: "/banners/3ddirector-anim-480.webp", imageSrcSet: "/banners/3ddirector-anim-480.webp 480w", videoUrl: "", linkUrl: "", alt: "三维导演案例" },
];

const HOME_STARTERS = [
    { label: "设计一张封面", prompt: "帮我设计一张自媒体封面，先和我确认主题、标题与视觉风格，再整理画面方案。" },
    { label: "策划视频分镜", prompt: "帮我策划一条 30 秒短视频，先确认主题和受众，再整理脚本、镜头与画面提示词。" },
    { label: "梳理创作灵感", prompt: "帮我梳理一个内容选题，先询问我的创作方向，再给出三个不同角度的创意方案。" },
];

const HOME_TOOL_COPY: Record<string, string> = {
    canvas: "无限缩放节点画布，把灵感与结果连成一条线。",
    image: "提示词驱动生图，参考图与质量集中管理。",
    video: "文生视频与图生视频，镜头参数集中在一处。",
    workflows: "固定提示词与参数沉淀成模板，批量复用。",
    prompts: "按标题、分类与标签检索灵感，随时收藏。",
    assets: "文本、图片、视频与音频统一归档引用。",
    comic: "从故事企划、角色设定到分格画面，逐步完成漫画。",
    marketing: "整理品牌、门店与商品资料，为内容创作提供依据。",
    film: "剧本、角色、分镜与成片，项目制影视创作台。",
    script: "从想法到分场、人物和对白，先写出一版可拍的剧本。",
};

const HOME_TOOL_TONES: Record<NavigationToolSlug, { line: string; ink: string }> = {
    canvas: { line: "var(--silver)", ink: "var(--silver-ink)" },
    image: { line: "var(--lavender)", ink: "var(--lavender-ink)" },
    video: { line: "var(--cyan)", ink: "var(--cyan-ink)" },
    comic: { line: "var(--rose)", ink: "var(--rose-ink)" },
    workflows: { line: "var(--brand)", ink: "var(--brand-ink)" },
    film: { line: "var(--cyan)", ink: "var(--cyan-ink)" },
    script: { line: "var(--mint)", ink: "var(--mint-ink)" },
    assets: { line: "var(--rose)", ink: "var(--rose-ink)" },
    "asset-library": { line: "var(--silver)", ink: "var(--silver-ink)" },
    marketing: { line: "var(--brand)", ink: "var(--brand-ink)" },
    prompts: { line: "var(--mint)", ink: "var(--mint-ink)" },
};

const HOME_TOOL_GROUPS: Array<{ label: string; icon: LucideIcon; slugs: NavigationToolSlug[] }> = [
    { label: "创作工具", icon: Sparkles, slugs: ["image", "video", "comic", "workflows"] },
    { label: "影视创作", icon: Clapperboard, slugs: ["film", "script"] },
    { label: "资产与资料", icon: Images, slugs: ["marketing", "assets", "prompts"] },
];

const HOME_TOOL_BY_SLUG = new Map(navigationTools.map((tool) => [tool.slug, tool]));
const HOME_CANVAS_TOOL = HOME_TOOL_BY_SLUG.get("canvas")!;

function trackSpotlight(event: ReactPointerEvent<HTMLElement>) {
    if (event.pointerType !== "mouse") return;
    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty("--spot-x", `${event.clientX - rect.left}px`);
    event.currentTarget.style.setProperty("--spot-y", `${event.clientY - rect.top}px`);
}

function toPendingAgentAsset(payload: InsertAssetPayload, label: string): PendingAgentAsset {
    const nodeId = nanoid();
    let reference: CanvasAssistantReference;
    if (payload.kind === "text") {
        reference = { id: nodeId, type: CanvasNodeType.Text, title: payload.title, label, text: payload.content };
    } else {
        const common = { id: nodeId, title: payload.title, label, storageKey: payload.storageKey, mimeType: payload.mimeType };
        if (payload.kind === "image") reference = { ...common, type: CanvasNodeType.Image, dataUrl: payload.dataUrl };
        else if (payload.kind === "video") reference = { ...common, type: CanvasNodeType.Video, url: payload.url };
        else reference = { ...common, type: CanvasNodeType.Audio, url: payload.url };
    }
    return { nodeId, payload, reference };
}

export default function IndexPage() {
    const { message } = App.useApp();
    const router = useRouter();
    const effectiveConfig = useEffectiveConfig();
    const createProject = useCanvasStore((state) => state.createProject);
    const hydrated = useCanvasStore((state) => state.hydrated);
    const projects = useCanvasStore((state) => state.projects);
    const [promptShowcase, setPromptShowcase] = useState<Prompt[]>([]);
    const [promptShowcaseStatus, setPromptShowcaseStatus] = useState<"loading" | "success" | "error">("loading");
    const [previewIndex, setPreviewIndex] = useState(0);
    const [previewOpen, setPreviewOpen] = useState(false);
    const [prompt, setPrompt] = useState("");
    const [pendingAssets, setPendingAssets] = useState<PendingAgentAsset[]>([]);
    const [selectedSkills, setSelectedSkills] = useState<CanvasAgentSkillSelection[]>([]);
    const [assetPickerOpen, setAssetPickerOpen] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [agentConfig, setAgentConfig] = useState<CanvasAgentConfig>(() => ({
        textApiMode: "chat",
        autoGenerateMedia: false,
        imageQuality: effectiveConfig.quality,
        imageSize: effectiveConfig.size,
        videoQuality: effectiveConfig.vquality,
        videoSize: effectiveConfig.videoSize,
    }));
    const composerRef = useRef<HTMLDivElement>(null);
    const uploadInputRef = useRef<HTMLInputElement>(null);
    const pendingAssetCountsRef = useRef<Record<InsertAssetPayload["kind"], number>>({ text: 0, image: 0, video: 0, audio: 0 });
    const recentProjects = useMemo(() => [...projects].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 3), [projects]);
    const CanvasIcon = HOME_CANVAS_TOOL.icon;

    const loadPromptShowcase = useCallback(() => {
        setPromptShowcaseStatus("loading");
        void fetchPrompts({ pageSize: 12 })
            .then((data) => {
                setPromptShowcase(data.items);
                setPromptShowcaseStatus("success");
            })
            .catch(() => setPromptShowcaseStatus("error"));
    }, []);

    useEffect(() => {
        loadPromptShowcase();
    }, [loadPromptShowcase]);

    const addPendingAsset = (payload: InsertAssetPayload) => {
        const asset = toPendingAgentAsset(payload, canvasResourceLabel(payload.kind, pendingAssetCountsRef.current[payload.kind]++));
        setPendingAssets((current) => [...current, asset]);
        setPrompt((current) => `${current}${current.endsWith(" ") ? "" : " "}${asset.reference.label} `);
    };

    const uploadFile = async (file: File) => {
        try {
            if (file.type.startsWith("image/")) {
                const uploaded = await uploadImage(file);
                addPendingAsset({ kind: "image", dataUrl: uploaded.url, title: file.name, ...uploaded });
            } else if (file.type.startsWith("video/") || file.type.startsWith("audio/")) {
                const uploaded = await uploadAssetMediaFile(file);
                if (file.type.startsWith("video/")) addPendingAsset({ kind: "video", title: file.name, ...uploaded });
                else addPendingAsset({ kind: "audio", title: file.name, ...uploaded });
            } else {
                throw new Error("仅支持图片、视频和音频文件");
            }
        } catch (error) {
            message.error(errorMessage(error, "素材上传失败"));
        }
    };

    const onUploadInputChange = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void uploadFile(file);
    };

    const submit = (nextPrompt = prompt, referenceIds = pendingAssets.map((asset) => asset.nodeId)) => {
        const text = nextPrompt.trim();
        if (!text || submitting) return;
        if (!hydrated) {
            message.info("画布数据正在加载，请稍后再试");
            return;
        }
        setSubmitting(true);
        const projectId = createProject(nextCanvasProjectTitle(), {
            agentConfig,
            pendingAgentRequest: { prompt: text, assets: pendingAssets.filter((asset) => referenceIds.includes(asset.nodeId)), skills: selectedSkills },
        });
        router.push(`/canvas/${projectId}`);
    };

    const applyStarter = (text: string) => {
        setPrompt((current) => current.trim() ? `${current}\n${text}` : text);
        window.requestAnimationFrame(() => {
            const editor = composerRef.current?.querySelector<HTMLElement>('[contenteditable="true"]');
            if (!editor) return;
            editor.focus();
            const range = document.createRange();
            range.selectNodeContents(editor);
            range.collapse(false);
            const selection = window.getSelection();
            selection?.removeAllRanges();
            selection?.addRange(range);
        });
    };

    const selectSkill = (skill: CanvasAgentSkillSelection) => {
        const existingIndex = selectedSkills.findIndex((selected) => selected.id === skill.id && selected.source === skill.source);
        if (existingIndex >= 0) return setSelectedSkills(selectedSkills.map((selected, index) => index === existingIndex ? skill : selected));
        if (selectedSkills.length >= MAX_CANVAS_AGENT_SKILLS) return void message.warning(`最多选择 ${MAX_CANVAS_AGENT_SKILLS} 个 Skill`);
        setSelectedSkills([...selectedSkills, skill]);
    };

    return (
        <main className="relative h-full overflow-x-hidden overflow-y-auto bg-transparent text-foreground">
            <link rel="preload" as="image" href="/banners/88-anim-480.webp" imageSrcSet="/banners/88-anim-480.webp 480w" imageSizes="(max-width: 639px) calc(100vw - 2rem), 460px" fetchPriority="high" />
            <div className="page-shell relative">
                <section className="relative isolate flex flex-col items-center justify-center py-10 sm:py-12" style={{ minHeight: "max(620px, calc(100dvh - var(--app-chrome-height)))" }} aria-labelledby="home-title">
                    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden [mask-image:radial-gradient(ellipse_82%_80%_at_50%_50%,#000_32%,transparent_92%)]">
                        <NeuralField className="absolute inset-0 h-full w-full opacity-[0.35]" origin={{ x: 0.5, y: 0.55 }} scale={1.15} />
                        <div className="absolute inset-x-0 top-0 h-[45%] bg-[linear-gradient(180deg,var(--background)_0%,color-mix(in_oklch,var(--background)_84%,transparent)_45%,transparent_100%)]" />
                    </div>
                    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_92%_82%_at_50%_38%,transparent_58%,color-mix(in_oklch,var(--background)_62%,transparent)_100%)]" />
                    <div className="hero-rise relative flex max-w-3xl flex-col items-center text-center" style={{ "--rise-delay": "80ms" } as CSSProperties}>
                        <span className="mb-4 inline-flex items-center gap-2.5 text-[11px] font-medium tracking-[0.3em] text-brand-ink/75">
                            <span aria-hidden className="h-px w-7 bg-gradient-to-r from-transparent to-brand/50" />
                            AI 画布创作工作台
                            <span aria-hidden className="h-px w-7 bg-gradient-to-l from-transparent to-brand/50" />
                        </span>
                        <HomeHeroTitle />
                        <p className="mt-5 max-w-xl text-sm leading-7 text-muted-foreground sm:text-[15px]">
                            描述故事、宣传片或现有素材，Agent 会与你沟通，并直接在当前画布上开始创作。
                        </p>
                    </div>
                    <div className="hero-rise relative isolate mt-10 w-full max-w-[960px] sm:mt-12" style={{ "--rise-delay": "220ms" } as CSSProperties}>
                        <div aria-hidden className="stage-halo pointer-events-none absolute -inset-10 -z-10 rounded-[40px] bg-[radial-gradient(ellipse_at_center,var(--brand-soft),transparent_70%)] blur-2xl" />
                        <div ref={composerRef} className="relative">
                            <CanvasAssistantComposer
                                prompt={prompt}
                                isRunning={false}
                                references={pendingAssets.map((asset) => asset.reference)}
                                selectedSkills={selectedSkills}
                                agentConfig={agentConfig}
                                homeMode
                                onAgentConfigChange={(patch) => setAgentConfig((current) => ({ ...current, ...patch }))}
                                onPromptChange={setPrompt}
                                onReferenceIdsChange={(ids) => setPendingAssets((current) => current.filter((asset) => ids.includes(asset.nodeId)))}
                                onSkillSelect={selectSkill}
                                onSkillRemove={(id, source) => setSelectedSkills((current) => current.filter((skill) => skill.id !== id || skill.source !== source))}
                                onSubmit={submit}
                                onOpenUpload={() => uploadInputRef.current?.click()}
                                onOpenAssets={() => setAssetPickerOpen(true)}
                                onPasteImage={(file) => void uploadFile(file)}
                            />
                        </div>
                    </div>
                    <div className="hero-rise mt-5 flex w-full max-w-[960px] flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground" style={{ "--rise-delay": "340ms" } as CSSProperties} role="group" aria-label="创作示例，点击填入输入框">
                        <span className="mr-1 text-muted-foreground/60">试试</span>
                        {HOME_STARTERS.map(({ label, prompt: starterPrompt }) => (
                            <button
                                key={label}
                                type="button"
                                disabled={submitting}
                                onClick={() => applyStarter(starterPrompt)}
                                className="rounded-full border border-border/70 px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-brand/40 hover:bg-brand/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                    {hydrated && recentProjects.length ? (
                        <div className="hero-rise mt-4 flex w-full max-w-[960px] min-w-0 items-center justify-center text-xs" style={{ "--rise-delay": "400ms" } as CSSProperties} role="group" aria-label="继续最近画布">
                            <Link href={`/canvas/${recentProjects[0].id}`} className="group inline-flex min-w-0 items-center gap-2 rounded-full border border-border/70 bg-card/25 px-3.5 py-1.5 transition-colors hover:border-brand/40 hover:bg-brand/5">
                                <History className="size-3.5 shrink-0 text-muted-foreground/60 transition-colors group-hover:text-brand-ink" aria-hidden />
                                <span className="shrink-0 text-muted-foreground/60">继续上次</span>
                                <span className="truncate text-[13px] font-medium text-foreground/85 transition-colors group-hover:text-brand-ink">{recentProjects[0].title || "未命名画布"}</span>
                                <span className="shrink-0 font-mono text-[10px] text-muted-foreground/45">{formatRecentTime(recentProjects[0].updatedAt)}</span>
                                <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground/45 transition-colors group-hover:text-brand-ink" aria-hidden />
                            </Link>
                        </div>
                    ) : null}
                    <input ref={uploadInputRef} hidden type="file" accept="image/*,video/*,audio/*" onChange={onUploadInputChange} />
                </section>

                <section className="relative mt-10 sm:mt-12" aria-labelledby="home-tools-title">
                    <div className="mb-7 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                        <div>
                            <span className="eyebrow">工作台</span>
                            <h2 id="home-tools-title" className="mt-4 text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-[28px]">从一个入口开始</h2>
                        </div>
                        <p className="max-w-sm text-xs leading-6 text-muted-foreground sm:text-right">画布组织灵感，生成工具完成产出，影视与资产让项目继续生长。</p>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-12">
                        <Link
                            href="/canvas"
                            onPointerMove={trackSpotlight}
                            style={{ "--tool": "var(--brand)", "--tool-ink": "var(--brand-ink)" } as CSSProperties}
                            className="card-spotlight group relative flex min-h-[210px] flex-col justify-between overflow-hidden rounded-xl border border-border bg-card/60 p-5 transition-[translate,border-color,background-color,box-shadow] duration-300 hover:-translate-y-[3px] hover:border-brand/40 hover:shadow-[0_16px_36px_-28px_rgba(28,25,23,0.4)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:col-span-2 lg:col-span-4 dark:hover:shadow-[0_20px_48px_rgba(0,0,0,0.35)]"
                        >
                            <span aria-hidden className="pointer-events-none absolute -right-14 -top-16 size-56 rounded-full bg-[radial-gradient(circle,var(--brand-soft),transparent_70%)] opacity-70 blur-2xl" />
                            <div className="relative">
                                <span className="tool-icon grid size-12 place-items-center rounded-lg border border-border/70 bg-background/45 text-foreground/80">
                                    <CanvasIcon className="size-5" />
                                </span>
                                <h3 className="mt-4 text-lg font-semibold text-foreground">我的画布</h3>
                                <p className="mt-2 max-w-[26ch] text-xs leading-6 text-muted-foreground">{HOME_TOOL_COPY.canvas}</p>
                            </div>
                            <div className="relative mt-6 flex items-center justify-between border-t border-border/60 pt-3 text-xs">
                                <span className="font-mono text-[10px] text-muted-foreground/60">{hydrated ? `${projects.length} 个画布` : "正在读取"}</span>
                                <span className="inline-flex items-center gap-1 font-medium text-brand-ink">进入画布 <ArrowUpRight className="size-3.5" aria-hidden /></span>
                            </div>
                        </Link>

                        <div className="rounded-xl border border-border/70 bg-card/40 p-4 sm:col-span-2 lg:col-span-8">
                            <div className="flex items-center gap-2">
                                <Sparkles className="size-4 text-muted-foreground" aria-hidden />
                                <h3 className="text-xs font-medium text-foreground">创作工具</h3>
                                <span className="ml-auto font-mono text-[10px] text-muted-foreground/50">04</span>
                            </div>
                            <div className="tool-spotlight-group mt-3 grid gap-2 sm:grid-cols-2">
                                {HOME_TOOL_GROUPS[0].slugs.map((slug) => {
                                    const tool = HOME_TOOL_BY_SLUG.get(slug);
                                    if (!tool) return null;
                                    const Icon = tool.icon;
                                    const tone = HOME_TOOL_TONES[slug];
                                    return (
                                        <Link
                                            key={slug}
                                            href={`/${slug}`}
                                            onPointerMove={trackSpotlight}
                                            className="card-spotlight group flex items-start gap-3 rounded-lg border border-border/60 bg-background/20 p-3 transition-colors hover:border-border hover:bg-background/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                            style={{ "--tool": tone.line, "--tool-ink": tone.ink } as CSSProperties}
                                        >
                                            <span className="tool-icon grid size-8 shrink-0 place-items-center rounded-md border border-border/70 bg-background/40" style={{ color: tone.ink }}>
                                                <Icon className="size-4" />
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="flex items-center gap-1 text-[13px] font-medium text-foreground transition-colors group-hover:text-[var(--tool-ink)]">
                                                    {tool.label}
                                                    <ArrowUpRight className="size-3 -translate-y-px text-muted-foreground/0 transition group-hover:translate-x-0.5 group-hover:text-[var(--tool-ink)]" aria-hidden />
                                                </span>
                                                <span className="mt-1 block line-clamp-1 text-[11px] leading-5 text-muted-foreground">{HOME_TOOL_COPY[slug]}</span>
                                            </span>
                                        </Link>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="flex h-full flex-col rounded-xl border border-border/70 bg-card/40 p-4 lg:col-span-6">
                            <div className="flex items-center gap-2">
                                <Clapperboard className="size-4 text-muted-foreground" aria-hidden />
                                <h3 className="text-xs font-medium text-foreground">影视创作</h3>
                                <span className="ml-auto font-mono text-[10px] text-muted-foreground/50">02</span>
                            </div>
                            <div className="mt-3 grid gap-1.5">
                                {HOME_TOOL_GROUPS[1].slugs.map((slug) => {
                                    const tool = HOME_TOOL_BY_SLUG.get(slug);
                                    if (!tool) return null;
                                    const Icon = tool.icon;
                                    const tone = HOME_TOOL_TONES[slug];
                                    return (
                                        <Link
                                            key={slug}
                                            href={`/${slug}`}
                                            onPointerMove={trackSpotlight}
                                            className="card-spotlight group flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-foreground/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                            style={{ "--tool": tone.line, "--tool-ink": tone.ink } as CSSProperties}
                                        >
                                            <span className="tool-icon grid size-8 shrink-0 place-items-center rounded-md border border-border/70 bg-background/40" style={{ color: tone.ink }}>
                                                <Icon className="size-4" />
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="block text-[13px] font-medium text-foreground transition-colors group-hover:text-[var(--tool-ink)]">{tool.label}</span>
                                                <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{HOME_TOOL_COPY[slug]}</span>
                                            </span>
                                            <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground/25 transition group-hover:translate-x-0.5 group-hover:text-[var(--tool-ink)]" aria-hidden />
                                        </Link>
                                    );
                                })}
                            </div>
                            <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3 font-mono text-[10px] text-muted-foreground/55">
                                <span>剧本</span><span aria-hidden>→</span><span>角色</span><span aria-hidden>→</span><span>分镜</span><span aria-hidden>→</span><span>成片</span>
                            </div>
                        </div>

                        <div className="self-start rounded-xl border border-border/70 bg-card/40 p-4 lg:col-span-6">
                            <div className="flex items-center gap-2">
                                <Images className="size-4 text-muted-foreground" aria-hidden />
                                <h3 className="text-xs font-medium text-foreground">资产与资料</h3>
                                <span className="ml-auto font-mono text-[10px] text-muted-foreground/50">03</span>
                            </div>
                            <div className="mt-3 grid gap-1.5">
                                {HOME_TOOL_GROUPS[2].slugs.map((slug) => {
                                    const tool = HOME_TOOL_BY_SLUG.get(slug);
                                    if (!tool) return null;
                                    const Icon = tool.icon;
                                    const tone = HOME_TOOL_TONES[slug];
                                    return (
                                        <Link
                                            key={slug}
                                            href={`/${slug}`}
                                            onPointerMove={trackSpotlight}
                                            className="card-spotlight group flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-foreground/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                            style={{ "--tool": tone.line, "--tool-ink": tone.ink } as CSSProperties}
                                        >
                                            <span className="tool-icon grid size-8 shrink-0 place-items-center rounded-md border border-border/70 bg-background/40" style={{ color: tone.ink }}>
                                                <Icon className="size-4" />
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="block text-[13px] font-medium text-foreground transition-colors group-hover:text-[var(--tool-ink)]">{tool.label}</span>
                                                <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">{HOME_TOOL_COPY[slug]}</span>
                                            </span>
                                            <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground/25 transition group-hover:translate-x-0.5 group-hover:text-[var(--tool-ink)]" aria-hidden />
                                        </Link>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                </section>

                <section className="relative mt-16 sm:mt-20" aria-label="精选案例">
                    <div className="mb-5 flex items-center justify-between gap-4">
                        <span className="eyebrow">精选案例</span>
                        <span className="hidden font-mono text-[10px] tracking-[0.18em] text-muted-foreground/60 uppercase sm:block">拖拽切换 / 点击播放</span>
                    </div>
                    <div className="relative left-1/2 w-screen -translate-x-1/2">
                        <HomeBannerCarousel banners={HOME_BANNERS} />
                    </div>
                </section>

                <section className="relative mt-16 mb-16 sm:mt-20" aria-labelledby="home-showcase-title">
                    <div className="brand-rule mb-9" />
                    <div className="mb-7 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
                        <div className="max-w-xl">
                            <span className="eyebrow">灵感沉淀</span>
                            <h2 id="home-showcase-title" className="mt-4 text-2xl font-semibold tracking-[-0.02em] text-foreground sm:text-[28px]">收藏每一次好结果</h2>
                            <p className="mt-3 text-sm leading-6 text-muted-foreground">收藏喜欢的风格与提示词，让下一次创作有迹可循。</p>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                            <Button type="text" href="https://prompts.tdeh.top/" target="_blank" rel="noopener noreferrer" icon={<ExternalLink className="size-3.5" />} iconPlacement="end">外部提示词仓库</Button>
                            <Button href="/prompts" icon={<ArrowRight className="size-4" />} iconPlacement="end">浏览提示词库</Button>
                        </div>
                    </div>
                    {promptShowcaseStatus === "loading" ? (
                        <div aria-hidden className="grid auto-rows-[240px] grid-cols-1 gap-3 sm:auto-rows-[210px] sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
                            {[0, 1, 2, 3].map((index) => (
                                <div key={index} className="h-full rounded-xl border border-border bg-muted motion-safe:animate-pulse" />
                            ))}
                        </div>
                    ) : promptShowcaseStatus === "success" && promptShowcase.length ? (
                        <div className="grid auto-rows-[240px] grid-cols-1 gap-3 sm:auto-rows-[210px] sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
                            {promptShowcase.map((item, index) => (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => {
                                        setPreviewIndex(index);
                                        setPreviewOpen(true);
                                    }}
                                    aria-label={`预览：${item.title}`}
                                    className={cn(
                                        "surface-card surface-card-loud enter-up group relative cursor-pointer overflow-hidden rounded-xl border border-border bg-muted text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none",
                                        index === 0 && "lg:col-span-2 lg:row-span-2",
                                        index === 3 && "lg:col-span-2",
                                    )}
                                    style={{ "--enter-index": Math.min(index + 2, 8) } as CSSProperties}
                                >
                                    <img src={item.coverUrl} alt={item.title} loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03] motion-reduce:transform-none motion-reduce:transition-none" />
                                    <span aria-hidden className="absolute left-3 top-3 z-10 inline-flex h-5 items-center rounded-[4px] border border-brand/30 bg-[var(--brand-contrast)]/75 px-1.5 font-mono text-[10px] tracking-[0.1em] text-brand-strong backdrop-blur">
                                        #{String(index + 1).padStart(2, "0")}
                                    </span>
                                    <span aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[color-mix(in_oklch,var(--brand-contrast)_90%,transparent)] via-[color-mix(in_oklch,var(--brand-contrast)_45%,transparent)] to-transparent opacity-90" />
                                    <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px origin-left scale-x-0 bg-brand/60 transition-transform duration-500 group-hover:scale-x-100" />
                                    <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-brand/50 opacity-0 transition-opacity group-hover:opacity-100" />
                                    <div className="absolute inset-x-0 bottom-0 p-4 pt-12 text-white sm:p-5 sm:pt-14">
                                        <div className="mb-2 flex flex-wrap gap-1.5">
                                            {item.tags.slice(0, 2).map((tag) => (
                                                <Tag key={tag} variant="filled" className="!m-0 !max-w-full !truncate !rounded-[3px] !border-0 !bg-white/12 !text-[11px] !text-white backdrop-blur">
                                                    {tag}
                                                </Tag>
                                            ))}
                                        </div>
                                        <h3 className={cn("line-clamp-2 font-medium leading-snug", index === 0 ? "text-base lg:text-xl" : "text-sm")}>{item.title}</h3>
                                        <p className="mt-1.5 line-clamp-2 text-xs leading-5 text-white/75">{item.prompt}</p>
                                    </div>
                                </button>
                            ))}
                        </div>
                    ) : promptShowcaseStatus === "success" ? (
                        <EmptyState
                            className="rounded-xl border border-dashed border-border bg-card/40 py-14"
                            title="提示词库正在整理"
                            description="去提示词库挑几条灵感，收藏后就会出现在这里。"
                            action={<Button href="/prompts">浏览提示词库</Button>}
                        />
                    ) : (
                        <ErrorState className="rounded-xl border border-dashed border-border bg-card/40 py-14" description="提示词加载失败，请稍后重试。" onRetry={loadPromptShowcase} />
                    )}
                </section>
            </div>
            <div aria-hidden className="home-grain" />
            <AssetPickerModal
                open={assetPickerOpen}
                defaultTab="my-assets"
                onInsert={(payload) => {
                    addPendingAsset(payload);
                    setAssetPickerOpen(false);
                }}
                onClose={() => setAssetPickerOpen(false)}
            />
            <Image.PreviewGroup
                items={promptShowcase.map((item) => ({
                    src: item.coverUrl,
                    alt: item.title,
                }))}
                preview={{
                    open: previewOpen,
                    current: previewIndex,
                    onOpenChange: setPreviewOpen,
                    onChange: setPreviewIndex,
                }}
            />
        </main>
    );
}

function formatRecentTime(value: string) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
}

const HOME_HERO_PHRASES = ["从一个想法开始创作", "把灵感变成画面", "让 Agent 直接动手"];

function HomeHeroTitle() {
    const [reduced, setReduced] = useState(false);
    const [entryDone, setEntryDone] = useState(false);
    const [phraseIndex, setPhraseIndex] = useState(0);
    const [count, setCount] = useState(HOME_HERO_PHRASES[0].length);

    useEffect(() => {
        const media = window.matchMedia("(prefers-reduced-motion: reduce)");
        const sync = () => setReduced(media.matches);
        sync();
        media.addEventListener("change", sync);
        return () => media.removeEventListener("change", sync);
    }, []);

    // 首屏保留一次逐字入场（CSS），结束后交给循环打字，交接时两帧都是整句。
    useEffect(() => {
        if (reduced) return;
        const timer = window.setTimeout(() => setEntryDone(true), 1900);
        return () => window.clearTimeout(timer);
    }, [reduced]);

    useEffect(() => {
        if (!entryDone || reduced) return;
        let cancelled = false;
        let timer = 0;
        const sleep = (ms: number) => new Promise<void>((resolve) => {
            timer = window.setTimeout(resolve, ms);
        });
        const between = (min: number, max: number) => min + Math.random() * (max - min);
        void (async () => {
            let index = 0;
            let length = HOME_HERO_PHRASES[0].length;
            await sleep(2600);
            while (!cancelled) {
                while (length > 0 && !cancelled) {
                    length -= 1;
                    setCount(length);
                    await sleep(between(45, 80));
                }
                if (cancelled) return;
                await sleep(550);
                if (cancelled) return;
                index = (index + 1) % HOME_HERO_PHRASES.length;
                setPhraseIndex(index);
                length = 0;
                setCount(0);
                await sleep(260);
                const text = HOME_HERO_PHRASES[index];
                for (let i = 1; i <= text.length && !cancelled; i += 1) {
                    length = i;
                    setCount(i);
                    await sleep(Math.random() < 0.15 ? between(190, 270) : between(75, 160));
                }
                if (cancelled) return;
                await sleep(2600);
            }
        })();
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [entryDone, reduced]);

    return (
        <h1 id="home-title" className="home-hero-title relative text-4xl font-semibold leading-[1.14] sm:text-6xl">
            <span className="sr-only">{HOME_HERO_PHRASES[0]}</span>
            <span aria-hidden className="invisible block">{HOME_HERO_PHRASES[phraseIndex]}</span>
            {reduced ? (
                <span aria-hidden className="hero-title absolute inset-0 block overflow-hidden whitespace-nowrap">{HOME_HERO_PHRASES[0]}</span>
            ) : !entryDone ? (
                <span className="hero-title-type absolute inset-0 block overflow-hidden whitespace-nowrap">
                    <span aria-hidden className="hero-title">{HOME_HERO_PHRASES[0]}</span>
                    <span aria-hidden className="hero-title-caret-shell"><span className="hero-title-caret" /></span>
                </span>
            ) : (
                <span aria-hidden className="absolute inset-0 block overflow-hidden whitespace-nowrap">
                    <span className="hero-title [animation:none]">{HOME_HERO_PHRASES[phraseIndex].slice(0, count)}</span>
                    <span className="hero-caret" />
                </span>
            )}
        </h1>
    );
}
