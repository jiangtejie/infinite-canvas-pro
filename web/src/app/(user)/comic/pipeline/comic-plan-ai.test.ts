import assert from "node:assert/strict";
import test from "node:test";

import { createComicProject } from "../utils/comic-project";
import { applyComicPlanDraft, comicPlanPageCount, parseComicPlanDraft } from "./comic-plan-ai";

const plan = {
    concept: { genre: "悬疑", audience: "青年", logline: "夜班保安追查失踪案", synopsis: "完整梗概", styleGuide: "黑白网点，强对比" },
    characters: [{ key: "c1", name: "沈迟", aliases: ["阿迟"], role: "主角", isMain: true, visualIdentity: { description: "风衣男", ageRange: "30", bodyProportions: "", face: "窄脸", hairstyle: "短发", skinTone: "", signatureFeatures: "左眉疤" }, defaultLook: { outfit: "黑风衣", palette: "黑白", fixedProps: "手电" }, behavior: { personality: "克制", speechStyle: "短句", expressionBaseline: "冷淡" }, constraints: { mustKeep: ["左眉疤"], forbidden: [] }, portraitPrompt: "黑白漫画风，风衣男半身定妆" }],
    locations: [{ key: "l1", name: "旧公寓", description: "六层老楼", atmosphere: "潮湿" }],
    chapters: [{ title: "第一章", summary: "失踪", pages: [{ title: "第 1 页", summary: "夜巡", panels: [{ description: "远景，楼道", dialogue: "沈迟：谁在那里？", caption: "", sfx: "咔", characterKeys: ["c1"], locationKey: "l1" }] }] }],
};

test("plan parser validates pages and bounds fields", () => {
    const parsed = parseComicPlanDraft(JSON.stringify(plan), 1);
    assert.equal(parsed.characters[0]?.key, "c1");
    assert.equal(parsed.chapters[0]?.pages[0]?.panels[0]?.characterKeys[0], "c1");
    assert.throws(() => parseComicPlanDraft(JSON.stringify({ ...plan, chapters: [] }), 1), /章节/);
    assert.throws(() => parseComicPlanDraft(JSON.stringify({ ...plan, concept: { ...plan.concept, logline: "" } }), 1), /logline/);
    const page = plan.chapters[0].pages[0];
    const manyPages = [{ ...plan.chapters[0], pages: Array.from({ length: 81 }, () => page) }];
    assert.throws(() => parseComicPlanDraft(JSON.stringify({ ...plan, chapters: manyPages }), 81), /页数过多/);
});

test("plan parser keeps deviating page counts for the plan gate", () => {
    const parsed = parseComicPlanDraft(JSON.stringify(plan), 30);
    assert.equal(comicPlanPageCount(parsed), 1);
});

test("comicPlanPageCount counts pages across chapters", () => {
    const page = plan.chapters[0].pages[0];
    const draft = parseComicPlanDraft(JSON.stringify({
        ...plan,
        chapters: [plan.chapters[0], { ...plan.chapters[0], title: "第二章", pages: [page, page] }],
    }), 3);
    assert.equal(comicPlanPageCount(draft), 3);
});

test("applying a plan writes ids, bindings and plan keys", () => {
    const project = applyComicPlanDraft(createComicProject({ title: "夜巡" }), parseComicPlanDraft(JSON.stringify(plan), 1));
    assert.equal(project.characters[0]?.name, "沈迟");
    assert.equal(project.characters[0]?.planKey, "c1");
    assert.equal(project.characters[0]?.isMain, true);
    assert.equal(project.locations[0]?.name, "旧公寓");
    assert.equal(project.chapters.length, 1);
    assert.equal(project.chapters[0]?.pages[0]?.panels[0]?.dialogue, "沈迟：谁在那里？");
    assert.equal(project.chapters[0]?.pages[0]?.panels[0]?.characterBindings[0]?.characterId, project.characters[0]?.id);
    assert.equal(project.chapters[0]?.pages[0]?.panels[0]?.characterBindings[0]?.source, "ai");
    assert.equal(project.stage, "script");
});
