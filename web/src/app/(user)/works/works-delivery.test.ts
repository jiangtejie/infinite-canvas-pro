import assert from "node:assert/strict";
import test from "node:test";

import type { Work } from "@/lib/remix-works";
import { canPublishWork, continueTarget, seriesOpensCurrentRun, workImageFileName, workKindFilters, workKindLabel, workLineageSummary, workMissingSourceText, workParentVersion, workReferenceImage, workSingleFileName, workSourceLabel, workVersionLabel, workZipEntries, workZipFileName } from "./works-delivery";

const blob = (type: string, text = "") => new Blob([text], { type });

const work = (patch: Partial<Work> = {}): Work => ({
    id: "work-1",
    kind: "graphic",
    lineageId: "lineage-1",
    version: 1,
    projectId: "canvas-1",
    projectTitle: "画布项目",
    title: "标题",
    body: "",
    tags: [],
    createdAt: "2026-12-13T00:00:00.000Z",
    images: [blob("image/png")],
    ...patch,
});

test("作品类型标签固定为全部/图文/系列/单图", () => {
    assert.deepEqual(workKindFilters.map(item => item.value), ["all", "graphic", "series", "image"]);
    assert.deepEqual(workKindFilters.map(item => item.label), ["全部", "图文", "系列", "单图"]);
    assert.equal(workKindLabel("graphic"), "图文");
    assert.equal(workKindLabel("series"), "系列");
    assert.equal(workKindLabel("image"), "单图");
});

test("来源标题优先来源快照，其次项目名，最后按类型兜底", () => {
    assert.equal(workSourceLabel(work({ source: { type: "canvas", title: "来源画布" } })), "来源画布");
    assert.equal(workSourceLabel(work({ source: { type: "workflow" } })), "画布项目");
    assert.equal(workSourceLabel(work({ source: { type: "image" }, projectTitle: "" })), "单图来源");
    assert.equal(workSourceLabel(work({ source: undefined, projectTitle: "" })), "本机作品");
});

test("Zip 条目按作品图片顺序命名，标题净化且扩展名取自 Blob 类型", () => {
    const files = workZipEntries(work({
        title: "标题/非法:*?",
        images: [blob("image/webp"), blob("image/jpeg"), blob("image/png")],
    }));
    assert.deepEqual(files.map(file => file.name), ["01-标题-非法.webp", "02-标题-非法.jpg", "03-标题-非法.png"]);
    assert.equal(workImageFileName(9, "图", "image/unknown"), "10-图.png");
    assert.equal(workImageFileName(0, "", "image/png"), "01-未命名.png");
    assert.equal(workZipFileName("标题/非法:*?"), "标题-非法.zip");
});

test("单图作品下载用净化标题且不带补零序号，多图仍按序号打包", () => {
    assert.equal(workSingleFileName("标题/非法:*?", "image/webp"), "标题-非法.webp");
    assert.equal(workSingleFileName("2026 年计划.终稿", "image/jpeg"), "2026-年计划.终稿.jpg");
    assert.equal(workSingleFileName("", "image/png"), "未命名.png");
    assert.deepEqual(workZipEntries(work({ title: "作品", images: [blob("image/png"), blob("image/webp")] })).map(file => file.name), ["01-作品.png", "02-作品.webp"]);
});

test("来源缺失只说明本机没找到，系列历史版本继续创作指向模板当前运行", () => {
    assert.equal(workMissingSourceText(work()), "本机未找到原画布项目，仍可下载");
    assert.equal(workMissingSourceText(work({ kind: "series" })), "本机未找到系列模板，仍可下载");
    const versions = [work({ id: "v1", version: 1 }), work({ id: "v2", version: 2 })];
    assert.equal(seriesOpensCurrentRun(work({ kind: "series", version: 1 }), versions), true);
    assert.equal(seriesOpensCurrentRun(work({ kind: "series", version: 2 }), versions), false);
    assert.equal(seriesOpensCurrentRun(work({ kind: "graphic", version: 1 }), versions), false);
    assert.equal(seriesOpensCurrentRun(work({ kind: "series", version: 1 }), []), false);
});

test("只有登录后的图文作品可以发布", () => {
    assert.equal(canPublishWork(work(), true), true);
    assert.equal(canPublishWork(work({ kind: "series" }), true), false);
    assert.equal(canPublishWork(work({ kind: "image" }), true), false);
    assert.equal(canPublishWork(work(), false), false);
});

test("继续创作指向画布、系列运行器和图片工作台", () => {
    assert.equal(continueTarget(work({ projectId: "canvas 1" })), "/canvas/canvas%201");
    assert.equal(continueTarget(work({ kind: "series", projectId: "workflow-1", source: { type: "workflow", id: "workflow-2" } })), "/workflows?seriesWorkflow=workflow-2");
    assert.equal(continueTarget(work({ kind: "series", projectId: "workflow-1", source: { type: "workflow" } })), "/workflows?seriesWorkflow=workflow-1");
    assert.equal(continueTarget(work({ kind: "image", id: "work 9" })), "/image?work=work%209");
});

test("版本摘要与父版本按同来源版本解析", () => {
    const versions = [work({ id: "v1", version: 1 }), work({ id: "v2", version: 2, parentId: "v1" }), work({ id: "v3", version: 3 })];
    assert.equal(workVersionLabel(versions[1]), "v2");
    assert.equal(workLineageSummary(versions, "v2"), "共 3 个版本 · 当前 v2");
    assert.equal(workLineageSummary([versions[0]], "v1"), "");
    assert.equal(workParentVersion(versions, versions[1])?.id, "v1");
    assert.equal(workParentVersion(versions, versions[0]), undefined);
});

test("作品首图映射为带 work 前缀的参考图", () => {
    const reference = workReferenceImage(work({ title: "", images: [blob("image/webp")] }), "data:image/webp;base64,AA");
    assert.deepEqual(reference, { id: "work:work-1", name: "作品图片", type: "image/webp", dataUrl: "data:image/webp;base64,AA" });
    assert.equal(workReferenceImage(work({ title: "作品" }), "data:image/png;base64,AA").name, "作品");
    assert.equal(workReferenceImage(work({ images: [] }), "data:,").type, "image/png");
});
