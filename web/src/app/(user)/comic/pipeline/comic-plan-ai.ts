import { jsonrepair } from "jsonrepair";
import { nanoid } from "nanoid";

import { cleanAiJsonText } from "@/lib/ai-json";
import { requestCanvasAgentTurn } from "@/services/api/canvas-agent";
import type { AiConfig } from "@/stores/use-config-store";
import type { ComicCharacter, ComicPipelineBrief, ComicProject } from "../types";
import { createComicCharacter, createComicLocation, createComicPanel } from "../utils/comic-project";

export type ComicPlanDraft = {
    concept: { genre: string; audience: string; logline: string; synopsis: string; styleGuide: string };
    characters: Array<{ key: string; name: string; aliases: string[]; role: string; isMain: boolean; visualIdentity: ComicCharacter["visualIdentity"]; defaultLook: ComicCharacter["defaultLook"]; behavior: ComicCharacter["behavior"]; constraints: ComicCharacter["constraints"]; portraitPrompt: string }>;
    locations: Array<{ key: string; name: string; description: string; atmosphere: string }>;
    chapters: Array<{ title: string; summary: string; pages: Array<{ title: string; summary: string; panels: Array<{ description: string; dialogue: string; caption: string; sfx: string; characterKeys: string[]; locationKey?: string }> }> }>;
};

const PLAN_PROMPT = `你是一名资深漫画原作、分镜师和角色设计。根据用户简报生成一份可直接作画的完整漫画方案。
只输出一个 JSON 对象，不要 Markdown、不要解释。结构：
{"concept":{"genre":"","audience":"","logline":"","synopsis":"","styleGuide":""},
"characters":[{"key":"c1","name":"","aliases":[],"role":"","isMain":true,"visualIdentity":{"description":"","ageRange":"","bodyProportions":"","face":"","hairstyle":"","skinTone":"","signatureFeatures":""},"defaultLook":{"outfit":"","palette":"","fixedProps":""},"behavior":{"personality":"","speechStyle":"","expressionBaseline":""},"constraints":{"mustKeep":[],"forbidden":[]},"portraitPrompt":"角色定妆图提示词"}],
"locations":[{"key":"l1","name":"","description":"","atmosphere":""}],
"chapters":[{"title":"","summary":"","pages":[{"title":"","summary":"","panels":[{"description":"景别、机位、角色动作、背景、道具","dialogue":"角色：台词；多句换行","caption":"","sfx":"","characterKeys":["c1"],"locationKey":"l1"}]}]}]}
要求：
- 总页数必须等于 {targetPages} 页（允许 ±2 页），每页 2–6 格；
- 角色 key 与场景 key 唯一；页格 characterKeys/locationKey 只能引用已列出的 key；
- 对白写角色口吻；画面描述具体到构图与动作；
- 不写页格编号之外的解释，不确定内容用概括表达。`;

function text(value: unknown, max: number) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }
function record(value: unknown): value is Record<string, unknown> { return Boolean(value && typeof value === "object" && !Array.isArray(value)); }
function stringList(value: unknown, max = 20) { return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").slice(0, max) : []; }

/** 页数统计同时接受方案草稿与已落库的漫画项目，方案闸门用它对照简报目标页数。 */
export function comicPlanPageCount(plan: { chapters: Array<{ pages: unknown[] }> }) {
    return plan.chapters.reduce((total, chapter) => total + chapter.pages.length, 0);
}

export function parseComicPlanDraft(content: string, _targetPages: number): ComicPlanDraft {
    const value = JSON.parse(jsonrepair(cleanAiJsonText(content))) as Record<string, unknown>;
    const concept = record(value.concept) ? value.concept : {};
    const logline = text(concept.logline, 300);
    const synopsis = text(concept.synopsis, 8000);
    if (!logline || !synopsis) throw new Error("AI 方案缺少 logline 或梗概");
    const characters = (Array.isArray(value.characters) ? value.characters : []).flatMap((raw, index) => {
        const item = record(raw) ? raw : {};
        const key = text(item.key, 40) || `c${index + 1}`;
        const name = text(item.name, 100);
        if (!name) return [];
        const identity = record(item.visualIdentity) ? item.visualIdentity : {};
        const look = record(item.defaultLook) ? item.defaultLook : {};
        const behavior = record(item.behavior) ? item.behavior : {};
        const constraints = record(item.constraints) ? item.constraints : {};
        return [{
            key, name, aliases: stringList(item.aliases), role: text(item.role, 100), isMain: item.isMain !== false,
            visualIdentity: {
                description: text(identity.description, 1000), ageRange: text(identity.ageRange, 100), bodyProportions: text(identity.bodyProportions, 300),
                face: text(identity.face, 300), hairstyle: text(identity.hairstyle, 300), skinTone: text(identity.skinTone, 100), signatureFeatures: text(identity.signatureFeatures, 300),
            },
            defaultLook: { outfit: text(look.outfit, 500), palette: text(look.palette, 300), fixedProps: text(look.fixedProps, 300) },
            behavior: { personality: text(behavior.personality, 300), speechStyle: text(behavior.speechStyle, 300), expressionBaseline: text(behavior.expressionBaseline, 300) },
            constraints: { mustKeep: stringList(constraints.mustKeep), forbidden: stringList(constraints.forbidden) },
            portraitPrompt: text(item.portraitPrompt, 1000) || `${text(identity.description, 300)}，${text(look.outfit, 300)}，${text(concept.styleGuide, 500)}`,
        }];
    });
    const locations = (Array.isArray(value.locations) ? value.locations : []).flatMap((raw, index) => {
        const item = record(raw) ? raw : {};
        const name = text(item.name, 100);
        return name ? [{ key: text(item.key, 40) || `l${index + 1}`, name, description: text(item.description, 1000), atmosphere: text(item.atmosphere, 500) }] : [];
    });
    const chapters = (Array.isArray(value.chapters) ? value.chapters : []).flatMap((raw) => {
        const chapter = record(raw) ? raw : {};
        const pages = (Array.isArray(chapter.pages) ? chapter.pages : []).flatMap((rawPage) => {
            const page = record(rawPage) ? rawPage : {};
            const panels = (Array.isArray(page.panels) ? page.panels : []).flatMap((rawPanel) => {
                const panel = record(rawPanel) ? rawPanel : {};
                const description = text(panel.description, 2000);
                return description ? [{ description, dialogue: text(panel.dialogue, 2000), caption: text(panel.caption, 1000), sfx: text(panel.sfx, 200), characterKeys: stringList(panel.characterKeys), locationKey: text(panel.locationKey, 40) || undefined }] : [];
            });
            return panels.length ? [{ title: text(page.title, 100), summary: text(page.summary, 2000), panels }] : [];
        });
        return pages.length ? [{ title: text(chapter.title, 100), summary: text(chapter.summary, 2000), pages }] : [];
    });
    if (!chapters.length) throw new Error("AI 方案没有可用的章节/页格");
    const draft = {
        concept: { genre: text(concept.genre, 100), audience: text(concept.audience, 100), logline, synopsis, styleGuide: text(concept.styleGuide, 5000) },
        characters: characters.slice(0, 20), locations: locations.slice(0, 30), chapters,
    };
    if (comicPlanPageCount(draft) > 80) throw new Error("AI 方案页数过多");
    return draft;
}

export function applyComicPlanDraft(project: ComicProject, draft: ComicPlanDraft): ComicProject {
    const characterIds = new Map<string, ComicCharacter>();
    const characters = draft.characters.map((item, index) => {
        const character = createComicCharacter(index + 1);
        character.name = item.name;
        character.aliases = item.aliases;
        character.role = item.role;
        character.isMain = item.isMain;
        character.planKey = item.key;
        character.portraitPrompt = item.portraitPrompt;
        character.visualIdentity = { ...character.visualIdentity, ...item.visualIdentity };
        character.defaultLook = { ...character.defaultLook, ...item.defaultLook };
        character.behavior = { ...character.behavior, ...item.behavior };
        character.constraints = { ...character.constraints, ...item.constraints };
        characterIds.set(item.key, character);
        return character;
    });
    const locationIds = new Map<string, string>();
    const locations = draft.locations.map((item, index) => {
        const location = createComicLocation(index + 1);
        location.name = item.name;
        location.description = item.description;
        location.atmosphere = item.atmosphere;
        location.planKey = item.key;
        locationIds.set(item.key, location.id);
        return location;
    });
    const chapters = draft.chapters.map((chapter, chapterIndex) => ({
        id: nanoid(),
        title: chapter.title || `第 ${chapterIndex + 1} 章`,
        summary: chapter.summary,
        pages: chapter.pages.map((page, pageIndex) => ({
            id: nanoid(),
            title: page.title || `第 ${pageIndex + 1} 页`,
            summary: page.summary,
            reviewStatus: "draft" as const,
            reviewNotes: "",
            panels: page.panels.map((item) => {
                const panel = createComicPanel();
                const bindings = item.characterKeys.flatMap((key) => {
                    const character = characterIds.get(key);
                    return character ? [{ characterId: character.id, source: "ai" as const, characterNameSnapshot: character.name }] : [];
                });
                return { ...panel, description: item.description, dialogue: item.dialogue, caption: item.caption, sfx: item.sfx, characterBindings: bindings, characterSuggestions: [] };
            }),
        })),
    }));
    return {
        ...project,
        genre: draft.concept.genre,
        audience: draft.concept.audience,
        logline: draft.concept.logline,
        synopsis: draft.concept.synopsis,
        styleGuide: draft.concept.styleGuide,
        chapters,
        pageOrder: chapters.flatMap((chapter) => chapter.pages.map((page) => page.id)),
        characters,
        locations,
        stage: "script",
        updatedAt: new Date().toISOString(),
    };
}

export function comicPlanBriefContent(brief: ComicPipelineBrief, instruction = "") {
    return [
        `想法/标题：${brief.idea}`,
        `题材：${brief.genre || "由你决定"}；画风：${brief.style || "由你决定"}`,
        `成品形态：${brief.format === "strip" ? "条漫" : "页漫"}；阅读方向：${brief.direction === "rtl" ? "右→左" : "左→右"}`,
        `目标页数：${brief.targetPages}`,
        brief.sourceScript ? `已有剧本/大纲：\n${brief.sourceScript}` : "",
        instruction ? `修改要求：${instruction}` : "",
    ].filter(Boolean).join("\n");
}

export async function requestComicPlan(config: AiConfig, brief: ComicPipelineBrief, instruction = "", signal?: AbortSignal): Promise<ComicPlanDraft> {
    const systemPrompt = PLAN_PROMPT.replace("{targetPages}", String(brief.targetPages));
    const content = comicPlanBriefContent(brief, instruction);
    let lastError: unknown;
    let deviatingDraft: ComicPlanDraft | undefined;
    for (let attempt = 0; attempt < 2; attempt += 1) {
        const correction = !attempt ? "" : deviatingDraft
            ? `上次方案 ${comicPlanPageCount(deviatingDraft)} 页，与目标 ${brief.targetPages} 页偏差超过 2 页，请按目标页数重新输出。`
            : `上次输出不可用：${String(lastError)}。请严格按 JSON 结构重新输出。`;
        const turn = await requestCanvasAgentTurn({
            config,
            systemPrompt,
            messages: [{ role: "user", content: correction ? `${content}\n${correction}` : content }],
            tools: [],
            toolMode: "prompt-json",
            signal,
        });
        try {
            const draft = parseComicPlanDraft(turn.content, brief.targetPages);
            if (attempt === 1 || Math.abs(comicPlanPageCount(draft) - brief.targetPages) <= 2) return draft;
            deviatingDraft = draft;
        } catch (error) {
            lastError = error instanceof Error ? error.message : error;
        }
    }
    if (deviatingDraft) return deviatingDraft;
    throw new Error(`AI 方案生成失败：${String(lastError)}`);
}

export function comicCharacterPortraitPrompt(project: ComicProject, character: ComicCharacter) {
    return [
        "复古漫画角色定妆图，半身，正面，纯色背景",
        `画风：${project.styleGuide || "黑白网点，强对比"}`,
        `角色：${character.name}；${character.visualIdentity.description}`,
        character.visualIdentity.face ? `脸型：${character.visualIdentity.face}` : "",
        character.defaultLook.outfit ? `服装：${character.defaultLook.outfit}` : "",
        character.constraints.mustKeep.length ? `必须保留：${character.constraints.mustKeep.join("、")}` : "",
        character.portraitPrompt || "",
    ].filter(Boolean).join("；");
}
