import assert from "node:assert/strict";
import test from "node:test";
import { navigationSections, navigationSectionTools } from "@/constant/navigation-tools";
import { projectIndex } from "./project-index";

test("project space and professional tools share unique destinations", () => {
    assert.deepEqual(navigationSections.map(s => s.label), ["创作空间", "营销创作", "影视创作", "AI 工具", "资产中心"]);
    const routes = navigationSections.flatMap(navigationSectionTools).map(t => t.slug);
    assert.equal(new Set(routes).size, routes.length);
    assert.ok(routes.includes("film/library"));
    assert.deepEqual(navigationSectionTools(navigationSections[0]).map(t => t.slug), ["projects", "works", "history", "publish"]);
});

test("projects use their own editors even when script and canvas ids overlap", () => {
    const base = { id: "a", title: "作品", updatedAt: "2026-01-02" };
    const items = projectIndex([base, { ...base, domain: "film", id: "b", updatedAt: "2026-01-04" }, { ...base, domain: "comic", id: "c", updatedAt: "2026-01-01" }], [{ ...base, updatedAt: "2026-01-03" }]);
    assert.deepEqual(items.map(i => i.href), ["/film/studio/b", "/script/a", "/canvas/a", "/comic/studio/c"]);
});
