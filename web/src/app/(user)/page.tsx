"use client";

import { ArrowRight, ExternalLink, Plus } from "lucide-react";
import Link from "next/link";
import { type CSSProperties, type ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { App, Button, Image, Tag } from "antd";
import { nanoid } from "nanoid";
import { useRouter } from "next/navigation";

import { quickTools } from "@/constant/navigation-tools";
import { ProjectGrid } from "./projects/project-grid";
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
import {
    MAX_CANVAS_AGENT_SKILLS,
    CanvasNodeType,
    type CanvasAgentConfig,
    type CanvasAgentSkillSelection,
    type CanvasAssistantReference,
    type InsertAssetPayload,
    type PendingAgentAsset,
} from "./canvas/types";


const HOME_STARTERS = [
    { label: "设计一张封面", prompt: "帮我设计一张自媒体封面，先和我确认主题、标题与视觉风格，再整理画面方案。" },
    { label: "策划视频分镜", prompt: "帮我策划一条 30 秒短视频，先确认主题和受众，再整理脚本、镜头与画面提示词。" },
    { label: "梳理创作灵感", prompt: "帮我梳理一个内容选题，先询问我的创作方向，再给出三个不同角度的创意方案。" },
];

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
    const [promptShowcase, setPromptShowcase] = useState<Prompt[]>([]);
    const [promptShowcaseStatus, setPromptShowcaseStatus] = useState<"loading" | "success" | "error">("loading");
    const [previewIndex, setPreviewIndex] = useState(0);
    const [previewOpen, setPreviewOpen] = useState(false);
    const [prompt, setPrompt] = useState("");
    const [composing, setComposing] = useState(false);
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
            <div className="page-shell relative">
                <section className="relative isolate flex flex-col items-center justify-center py-10 sm:py-12" style={{ minHeight: "max(620px, calc(100dvh - var(--app-chrome-height)))" }} aria-labelledby="home-title">
                    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden [mask-image:radial-gradient(ellipse_82%_80%_at_50%_50%,#000_32%,transparent_92%)]">
                        <NeuralField className={`absolute inset-0 h-full w-full motion-safe:transition-[opacity,scale] motion-safe:duration-700 ${composing ? "opacity-20 motion-safe:scale-95" : "opacity-45"}`} origin={{ x: 0.5, y: 0.55 }} scale={1.15} />
                        <div className="absolute inset-0 bg-[radial-gradient(ellipse_48%_35%_at_50%_39%,var(--background)_0%,transparent_95%)] opacity-60" />
                        <div className="absolute inset-x-0 top-0 h-[45%] bg-[linear-gradient(180deg,var(--background)_0%,color-mix(in_oklch,var(--background)_84%,transparent)_45%,transparent_100%)]" />
                    </div>
                    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_92%_82%_at_50%_38%,transparent_58%,color-mix(in_oklch,var(--background)_62%,transparent)_100%)]" />
                    <div className="hero-rise relative flex max-w-3xl flex-col items-center text-center" style={{ "--rise-delay": "80ms" } as CSSProperties}>
                        <span className="mb-4 inline-flex items-center gap-2.5 text-[11px] font-medium tracking-[0.3em] text-brand-ink/75">
                            <span aria-hidden className="h-px w-7 bg-gradient-to-r from-transparent to-brand/50" />
                            AI 画布创作工作台
                            <span aria-hidden className="h-px w-7 bg-gradient-to-l from-transparent to-brand/50" />
                        </span>
                        <HomeHeroTitle paused={composing} />
                        <p className="mt-5 max-w-xl text-sm leading-7 text-muted-foreground sm:text-[15px]">
                            描述故事、宣传片或现有素材，Agent 会与你沟通，并直接在当前画布上开始创作。
                        </p>
                    </div>
                    <div className="hero-rise relative isolate mt-10 w-full max-w-[960px] sm:mt-12" style={{ "--rise-delay": "220ms" } as CSSProperties}>
                        <div aria-hidden className="stage-halo pointer-events-none absolute -inset-10 -z-10 rounded-[40px] bg-[radial-gradient(ellipse_at_center,var(--brand-soft),transparent_70%)] blur-2xl" />
                        <div
                            ref={composerRef}
                            className="relative"
                            onFocus={() => setComposing(true)}
                            onBlur={(event) => {
                                if (!event.currentTarget.contains(event.relatedTarget)) setComposing(false);
                            }}
                        >
                            <div aria-hidden className={`pointer-events-none absolute inset-x-0 top-0 -z-10 h-px bg-[linear-gradient(90deg,transparent,var(--brand-ink),transparent)] motion-safe:transition-[opacity,scale] motion-safe:duration-700 ${composing ? "opacity-90" : "scale-x-125 opacity-30"}`} />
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
                    <div className="mt-6 flex flex-wrap justify-center gap-2">
                        <Button href="/remix" type="primary">爆款复刻</Button>
                        <Button disabled={!hydrated} icon={<Plus className="size-4" />} onClick={() => router.push(`/canvas/${createProject(nextCanvasProjectTitle())}`)}>新建自由画布</Button>
                        {quickTools.map(({ slug, icon: Icon, label }) => <Button key={slug} href={`/${slug}`} icon={<Icon className="size-4" />}>{label}</Button>)}
                    </div>
                    <input ref={uploadInputRef} hidden type="file" accept="image/*,video/*,audio/*" onChange={onUploadInputChange} />
                </section>

                <section className="mt-10 sm:mt-12">
                    <div className="mb-5 flex items-center justify-between">
                        <h2 className="text-xl font-semibold">继续创作</h2>
                        <Link className="inline-flex items-center gap-2 text-sm text-brand-ink" href="/projects">全部项目 <ArrowRight className="size-4" /></Link>
                    </div>
                    <ProjectGrid recent />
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

const HOME_HERO_PHRASES = ["从一个想法开始创作", "把灵感变成画面", "让 Agent 直接动手"];

function HomeHeroTitle({ paused }: { paused: boolean }) {
    const [reduced, setReduced] = useState(false);
    const [entryDone, setEntryDone] = useState(false);
    const [phraseIndex, setPhraseIndex] = useState(0);
    const [count, setCount] = useState(HOME_HERO_PHRASES[0].length);
    const [typing, setTyping] = useState(false);
    const phrase = HOME_HERO_PHRASES[phraseIndex];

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
        if (paused || reduced) {
            const frame = requestAnimationFrame(() => {
                setEntryDone(true);
                setCount(phrase.length);
                setTyping(false);
            });
            return () => cancelAnimationFrame(frame);
        }
        if (!entryDone) return;
        let timer: number;
        if (typing && count < phrase.length) {
            const delay = Math.random() < 0.15 ? 190 + Math.random() * 80 : 75 + Math.random() * 85;
            timer = window.setTimeout(() => setCount(count + 1), count ? delay : 260);
        } else if (count > 0) {
            timer = window.setTimeout(() => {
                setTyping(false);
                setCount(count - 1);
            }, count === phrase.length ? 2600 : 45 + Math.random() * 35);
        } else {
            timer = window.setTimeout(() => {
                setPhraseIndex((i) => (i + 1) % HOME_HERO_PHRASES.length);
                setTyping(true);
            }, 550);
        }
        return () => window.clearTimeout(timer);
    }, [entryDone, reduced, paused, phrase, typing, count]);

    return (
        <h1 id="home-title" className="home-hero-title relative text-4xl font-semibold leading-[1.14] sm:text-6xl">
            <span className="sr-only">{HOME_HERO_PHRASES[0]}</span>
            <span aria-hidden className="invisible block">{reduced ? HOME_HERO_PHRASES[0] : phrase}</span>
            {reduced || paused ? (
                <span aria-hidden className="hero-title absolute inset-0 block whitespace-nowrap [animation:none]">{reduced ? HOME_HERO_PHRASES[0] : phrase}</span>
            ) : !entryDone ? (
                <span className="hero-title-type absolute inset-0 block overflow-hidden whitespace-nowrap">
                    <span aria-hidden className="hero-title">{HOME_HERO_PHRASES[0]}</span>
                    <span aria-hidden className="hero-title-caret-shell"><span className="hero-title-caret" /></span>
                </span>
            ) : (
                <span aria-hidden className="absolute inset-0 block whitespace-nowrap">
                    <span className="hero-title [animation:none]">{HOME_HERO_PHRASES[phraseIndex].slice(0, count)}</span>
                    <span className="hero-caret" />
                </span>
            )}
        </h1>
    );
}
