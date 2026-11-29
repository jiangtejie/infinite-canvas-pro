"use client";

import { useEffect, useState } from "react";
import { Button, Input, InputNumber, Modal } from "antd";
import { AlertTriangle, PencilLine, Sparkles, UserRound, Wand2 } from "lucide-react";

import { useConfirm } from "@/components/ui/confirm-dialog";
import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import { ComicImage } from "../../components/comic-image";
import type { ComicImageRef, ComicProject } from "../../types";
import { activeComicSlotImage } from "../../utils/comic-image-slot";
import { comicPlanPageCount } from "../comic-plan-ai";

type ComicPlanGateProps = {
    project: ComicProject;
    onPatch: (patch: Partial<ComicProject>) => void;
    onApprove: () => void;
    onRewrite: (instruction: string) => void;
    onOpenAdvanced: () => void;
    onBudgetChange: (maxImages: number) => void;
    onGeneratePortraits: (characterIds?: string[]) => Promise<void>;
};

type ConceptField = "title" | "genre" | "audience" | "logline" | "synopsis" | "styleGuide";

function conceptFieldPatch(field: ConceptField, value: string): Partial<ComicProject> {
    switch (field) {
        case "title": return { title: value };
        case "genre": return { genre: value };
        case "audience": return { audience: value };
        case "logline": return { logline: value };
        case "synopsis": return { synopsis: value };
        case "styleGuide": return { styleGuide: value };
    }
}

function conceptDraft(project: ComicProject) {
    return {
        title: project.title,
        genre: project.genre,
        audience: project.audience,
        logline: project.logline,
        synopsis: project.synopsis,
        styleGuide: project.styleGuide,
    };
}

export function ComicPlanGate({ project, onPatch, onApprove, onRewrite, onOpenAdvanced, onBudgetChange, onGeneratePortraits }: ComicPlanGateProps) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const confirm = useConfirm();
    const [concept, setConcept] = useState(() => conceptDraft(project));
    const [rewriteOpen, setRewriteOpen] = useState(false);
    const [instruction, setInstruction] = useState("");
    const [budgetDraft, setBudgetDraft] = useState<number | null>(null);
    const [preview, setPreview] = useState<ComicImageRef | null>(null);
    const [portraitGenerating, setPortraitGenerating] = useState(false);
    const autoPortraits = project.pipeline?.brief?.autoCharacterPortraits !== false;
    const portraitTargets = project.characters.filter((character) => character.portraitPrompt && !activeComicSlotImage(character.references.primary?.slot));
    const missingPortraits = portraitTargets.length;
    const missingMainPortraits = portraitTargets.filter((character) => character.isMain).length;
    const pageCount = comicPlanPageCount(project);
    const targetPages = project.pipeline?.brief?.targetPages;
    const deviation = targetPages ? pageCount - targetPages : 0;
    const deviates = Boolean(targetPages) && Math.abs(deviation) > 2;
    const budget = project.pipeline?.budget;
    const estimated = budget?.estimatedImages ?? 0;
    const maxImages = budget?.maxImages ?? 0;
    const budgetRemaining = budget ? Math.max(0, budget.maxImages - budget.usedImages) : 0;
    const canGeneratePortraits = autoPortraits && budgetRemaining > 0;
    const pages = project.chapters.flatMap((chapter) => chapter.pages);

    // 高级编辑抽屉会直接改项目，企划字段需要跟随最新项目刷新。
    useEffect(() => {
        setConcept(conceptDraft(project));
    }, [project]);

    const commitField = (field: ConceptField) => {
        const value = concept[field];
        if (value === project[field]) return;
        if (field === "title" && !value.trim()) return;
        onPatch(conceptFieldPatch(field, value));
    };
    const setField = (field: ConceptField, value: string) => setConcept((current) => ({ ...current, [field]: value }));

    const approve = async () => {
        if (deviates) {
            const accepted = await confirm({
                title: "页数与简报不一致，仍然通过？",
                description: `简报目标 ${targetPages} 页，当前方案 ${pageCount} 页，相差 ${Math.abs(deviation)} 页（允许 ±2 页）。通过后会按当前方案开始排版与出图。`,
                confirmText: "仍然通过",
                tone: "warning",
            });
            if (!accepted) return;
        }
        onApprove();
    };

    // 输入过程中只改本地草稿，失焦或回车时才落库一次。
    const commitBudget = () => {
        if (budgetDraft === null || budgetDraft === maxImages) {
            setBudgetDraft(null);
            return;
        }
        onBudgetChange(budgetDraft);
        setBudgetDraft(null);
    };

    const submitRewrite = () => {
        const value = instruction.trim();
        if (!value) return;
        setRewriteOpen(false);
        setInstruction("");
        onRewrite(value);
    };

    const generatePortraits = async (characterIds?: string[]) => {
        if (portraitGenerating) return;
        setPortraitGenerating(true);
        try {
            await onGeneratePortraits(characterIds);
        } finally {
            setPortraitGenerating(false);
        }
    };

    return (
        <div className="space-y-4">
            <section className="rounded-xl border border-border/70 bg-card/40 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                        <p className="eyebrow">Plan / 方案审核</p>
                        <h2 className="mt-2 text-lg font-semibold tracking-tight">方案审核</h2>
                        <p className="mt-1 text-xs leading-5 text-muted-foreground">
                            {project.chapters.length} 章 · {pageCount} 页 · {pages.reduce((total, page) => total + page.panels.length, 0)} 格 · {project.characters.length} 角色
                            {estimated ? ` · 预计 ${estimated} 张 / 上限 ${maxImages} 张` : ""}
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <Button icon={<PencilLine className="size-3.5" />} onClick={onOpenAdvanced}>高级编辑</Button>
                        <Button icon={<Wand2 className="size-3.5" />} disabled={portraitGenerating} onClick={() => setRewriteOpen(true)}>让 AI 重写</Button>
                        <Button type="primary" icon={<Sparkles className="size-3.5" />} disabled={portraitGenerating} onClick={() => void approve()}>通过并开始制作</Button>
                    </div>
                </div>
                {deviates ? (
                    <div className="mt-3 flex items-start gap-2 rounded-lg border border-brand/40 bg-brand/5 px-3 py-2 text-[11px] leading-5">
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-brand-ink" />
                        <span>
                            方案共 {pageCount} 页，与简报目标 {targetPages} 页相差 {Math.abs(deviation)} 页（允许 ±2 页）。通过前需要再确认一次；也可以在「让 AI 重写」里要求压缩页数，或到高级编辑的剧本阶段删减页面。
                        </span>
                    </div>
                ) : null}
            </section>

            <section className="space-y-4 rounded-xl border border-border/70 bg-card/40 p-5">
                <div>
                    <p className="eyebrow">Concept / 企划</p>
                    <h3 className="mt-2 text-base font-semibold tracking-tight">企划与画风</h3>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">离开输入框即保存；画风与成品形态变化会让已有成品页变为待更新。</p>
                </div>
                <label className="block space-y-2 text-sm"><span>作品名</span><Input value={concept.title} maxLength={100} onChange={(event) => setField("title", event.target.value)} onBlur={() => commitField("title")} /></label>
                <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block space-y-2 text-sm"><span>题材 / 类型</span><Input value={concept.genre} maxLength={100} onChange={(event) => setField("genre", event.target.value)} onBlur={() => commitField("genre")} /></label>
                    <label className="block space-y-2 text-sm"><span>目标读者</span><Input value={concept.audience} maxLength={100} onChange={(event) => setField("audience", event.target.value)} onBlur={() => commitField("audience")} /></label>
                </div>
                <label className="block space-y-2 text-sm"><span>一句话 logline</span><Input.TextArea rows={2} value={concept.logline} maxLength={300} onChange={(event) => setField("logline", event.target.value)} onBlur={() => commitField("logline")} /></label>
                <label className="block space-y-2 text-sm"><span>故事梗概</span><Input.TextArea rows={5} value={concept.synopsis} maxLength={8000} onChange={(event) => setField("synopsis", event.target.value)} onBlur={() => commitField("synopsis")} /></label>
                <label className="block space-y-2 text-sm"><span>画风与表达指南</span><Input.TextArea rows={4} value={concept.styleGuide} maxLength={5000} onChange={(event) => setField("styleGuide", event.target.value)} onBlur={() => commitField("styleGuide")} /></label>
            </section>

            <section className="rounded-xl border border-border/70 bg-card/40 p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                        <p className="eyebrow">Cast / 角色</p>
                        <h3 className="mt-2 text-base font-semibold tracking-tight">角色与定妆图</h3>
                        <p className="mt-1 text-xs leading-5 text-muted-foreground">定妆图按需生成，每张计入图片额度；不生成也能通过，制作时会按外观描述出图。</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[10px] text-muted-foreground">{project.characters.length} 个角色{missingPortraits ? ` · ${missingPortraits} 个缺定妆图` : ""}</span>
                        {canGeneratePortraits && missingMainPortraits ? <Button size="small" loading={portraitGenerating} icon={<Sparkles className="size-3.5" />} onClick={() => void generatePortraits(portraitTargets.filter((character) => character.isMain).map((character) => character.id))}>生成主角定妆图</Button> : null}
                    </div>
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {project.characters.map((character) => {
                        const image = activeComicSlotImage(character.references.primary?.slot);
                        return (
                            <article key={character.id} className="flex gap-3 rounded-lg border border-border/60 bg-background/30 p-3">
                                {image ? (
                                    <button type="button" className="h-24 w-20 shrink-0 overflow-hidden rounded-md border" style={{ borderColor: theme.node.stroke, background: theme.node.panel }} onClick={() => setPreview(image)} title="查看定妆图">
                                        <ComicImage image={image} className="size-full object-cover" />
                                    </button>
                                ) : canGeneratePortraits && character.portraitPrompt ? (
                                    <button type="button" disabled={portraitGenerating} className="grid h-24 w-20 shrink-0 place-items-center gap-1 rounded-md border border-dashed text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-60" style={{ borderColor: theme.node.stroke, background: theme.node.fill }} onClick={() => void generatePortraits([character.id])} title="生成定妆图">
                                        <UserRound className="size-5" />
                                        <span className="text-[10px]">生成定妆图</span>
                                    </button>
                                ) : (
                                    <span className="grid h-24 w-20 shrink-0 place-items-center rounded-md border border-dashed text-muted-foreground" style={{ borderColor: theme.node.stroke, background: theme.node.fill }}><UserRound className="size-5" /></span>
                                )}
                                <div className="min-w-0 flex-1 text-xs">
                                    <div className="flex items-center gap-1.5"><span className="truncate font-medium">{character.name}</span><span className="shrink-0 rounded-full border border-border/60 px-1.5 py-0.5 text-[9px] text-muted-foreground">{character.role || "配角"}</span></div>
                                    <p className="mt-1 line-clamp-4 leading-5 text-muted-foreground">{character.visualIdentity.description || character.defaultLook.outfit || "未填写外观"}</p>
                                </div>
                            </article>
                        );
                    })}
                    {!project.characters.length ? <p className="col-span-full rounded-lg border border-dashed border-border/70 px-4 py-8 text-center text-xs text-muted-foreground">方案里还没有角色，可在高级编辑里补充。</p> : null}
                </div>
            </section>

            <section className="rounded-xl border border-border/70 bg-card/40 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <p className="eyebrow">Story / 分镜</p>
                        <h3 className="mt-2 text-base font-semibold tracking-tight">章节与页格大纲</h3>
                    </div>
                    <span className="text-[10px] text-muted-foreground">只读预览；页格细节去高级编辑</span>
                </div>
                <div className="mt-4 space-y-3">
                    {project.chapters.map((chapter) => (
                        <div key={chapter.id} className="rounded-lg border border-border/60 bg-background/30 p-3">
                            <div className="flex items-center justify-between gap-2 text-xs font-medium">
                                <span className="truncate">{chapter.title}</span>
                                <span className="shrink-0 text-[10px] text-muted-foreground">{chapter.pages.length} 页</span>
                            </div>
                            <div className="mt-2 space-y-1.5">
                                {chapter.pages.map((page) => (
                                    <div key={page.id} className="rounded-md border border-border/50 bg-background/40 px-2.5 py-2">
                                        <div className="flex items-center justify-between gap-2 text-[11px]">
                                            <span className="truncate font-medium">{page.title}</span>
                                            <span className="shrink-0 text-muted-foreground">{page.panels.length} 格</span>
                                        </div>
                                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-5 text-muted-foreground">{page.panels[0]?.description || "空页"}</p>
                                    </div>
                                ))}
                                {!chapter.pages.length ? <p className="px-1 py-3 text-center text-[11px] text-muted-foreground">本章还没有页面</p> : null}
                            </div>
                        </div>
                    ))}
                    {!project.chapters.length ? <p className="rounded-lg border border-dashed border-border/70 px-4 py-8 text-center text-xs text-muted-foreground">方案里还没有章节。</p> : null}
                </div>
            </section>

            <section className="rounded-xl border border-border/70 bg-card/40 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <p className="eyebrow">Budget / 图片额度</p>
                        <h3 className="mt-2 text-base font-semibold tracking-tight">出图张数上限</h3>
                        <p className="mt-1 text-xs leading-5 text-muted-foreground">按当前页格与定妆图预计 {estimated} 张；制作到上限会暂停，可随时调高后继续。</p>
                    </div>
                    <InputNumber min={1} max={500} precision={0} value={budgetDraft ?? (maxImages || undefined)} suffix="张" onChange={(value) => setBudgetDraft(typeof value === "number" ? value : null)} onBlur={commitBudget} onPressEnter={commitBudget} className="w-40" />
                </div>
                {estimated > 0 && maxImages > 0 && maxImages < estimated ? (
                    <p className="mt-3 text-[11px] leading-5 text-red-ink">上限低于预计张数，制作会在 {maxImages} 张处暂停；不会阻止进入制作。</p>
                ) : null}
            </section>

            <Modal open={rewriteOpen} title="让 AI 整案重写" okText="整案重写" cancelText="取消" okButtonProps={{ disabled: !instruction.trim() }} onOk={submitRewrite} onCancel={() => { setRewriteOpen(false); setInstruction(""); }} destroyOnHidden>
                <p className="m-0 text-xs leading-5 text-muted-foreground">修改意见会连同原简报提交，AI 会整案重新生成并替换当前企划、角色、分镜与页格；生成期间不可编辑。</p>
                <Input.TextArea className="mt-3" rows={5} maxLength={1000} value={instruction} placeholder="例如：主角改成双人搭档，第一页要更强的悬念钩子；每章结尾留下反转" onChange={(event) => setInstruction(event.target.value)} />
            </Modal>

            <Modal open={Boolean(preview)} title="定妆图预览" footer={null} width="min(760px, 94vw)" centered destroyOnHidden onCancel={() => setPreview(null)}>
                {preview ? <div className="rounded-lg border p-2" style={{ borderColor: theme.node.stroke, background: theme.node.panel }}><ComicImage image={preview} className="mx-auto max-h-[72vh] max-w-full object-contain" /></div> : null}
            </Modal>
        </div>
    );
}
