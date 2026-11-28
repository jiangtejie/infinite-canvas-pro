import assert from "node:assert/strict";
import test from "node:test";

import type { CanvasProjectSummary } from "@/services/api/canvas-tasks";
import { CanvasNodeType, type CanvasNodeData } from "../types";
import { mergeCanvasProjectSummaries, type CanvasProject } from "./use-canvas-store";

const summary = (overrides: Partial<CanvasProjectSummary> = {}): CanvasProjectSummary => ({
    id: "p1",
    title: "画布",
    createdAt: "2026-11-28T00:00:00.000Z",
    updatedAt: "2026-11-28T01:00:00.000Z",
    nodeCount: 2,
    connectionCount: 1,
    ...overrides,
});

const node = (): CanvasNodeData => ({
    id: "n1",
    type: CanvasNodeType.Image,
    title: "",
    position: { x: 0, y: 0 },
    width: 10,
    height: 10,
    metadata: { content: "https://cdn.example.com/a.png" },
});

const project = (overrides: Partial<CanvasProject> = {}): CanvasProject => ({
    id: "p1",
    title: "画布",
    createdAt: "2026-11-28T00:00:00.000Z",
    updatedAt: "2026-11-28T01:00:00.000Z",
    nodes: [node()],
    connections: [],
    chatSessions: [],
    activeChatId: null,
    agentConfig: null,
    autoTitlePending: false,
    backgroundMode: "lines",
    showImageInfo: false,
    showConnections: true,
    viewport: { x: 0, y: 0, k: 1 },
    sidePanel: { open: true, width: 280 },
    agentPanel: { open: false, width: 464 },
    ...overrides,
});

test("keeps local full project when timestamps are equal or local is newer", () => {
    const merged = mergeCanvasProjectSummaries([summary()], [project()]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0].nodes.length, 1);
    assert.notEqual(merged[0].loaded, false);
    assert.equal(merged[0].summary?.nodeCount, 2);

    const newerLocal = project({ updatedAt: "2026-11-28T02:00:00.000Z" });
    const mergedNewer = mergeCanvasProjectSummaries([summary()], [newerLocal]);
    assert.equal(mergedNewer[0].nodes.length, 1);
    assert.equal(mergedNewer[0].updatedAt, "2026-11-28T02:00:00.000Z");
});

test("replaces stale local project with a summary stub", () => {
    const staleLocal = project({ updatedAt: "2026-11-28T00:30:00.000Z" });
    const merged = mergeCanvasProjectSummaries([summary()], [staleLocal]);
    assert.equal(merged[0].loaded, false);
    assert.deepEqual(merged[0].nodes, []);
    assert.equal(merged[0].summary?.nodeCount, 2);
    assert.equal(merged[0].updatedAt, "2026-11-28T01:00:00.000Z");
});

test("keeps local-only loaded projects and drops local-only stubs", () => {
    const localOnly = project({ id: "local-only", updatedAt: "2026-11-28T03:00:00.000Z" });
    const staleStub = project({ id: "stale-stub", loaded: false, nodes: [] });
    const merged = mergeCanvasProjectSummaries([summary()], [localOnly, staleStub]);
    assert.deepEqual(merged.map((item) => item.id), ["local-only", "p1"]);
    assert.equal(merged[0].nodes.length, 1);
});

test("sorts merged projects by updatedAt descending", () => {
    const merged = mergeCanvasProjectSummaries(
        [summary({ id: "older", updatedAt: "2026-11-28T00:10:00.000Z" }), summary({ id: "newer", updatedAt: "2026-11-28T05:00:00.000Z" })],
        [],
    );
    assert.deepEqual(merged.map((item) => item.id), ["newer", "older"]);
});
