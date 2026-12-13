import assert from "node:assert/strict";
import test from "node:test";

import type { CanvasProject } from "../stores/use-canvas-store";
import { canvasProjectStorage, diffCanvasProjectWrites, writeCanvasProjects } from "./canvas-project-storage";
import { useUserStore } from "@/stores/use-user-store";

const project = (id: string): CanvasProject => ({
    id,
    title: id,
    createdAt: "2026-11-28T00:00:00.000Z",
    updatedAt: "2026-11-28T00:00:00.000Z",
    nodes: [],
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
});

test("writes only projects whose reference changed", () => {
    const kept = project("kept");
    const replaced = project("replaced");
    const next = { ...replaced, title: "更新后" };
    const diff = diffCanvasProjectWrites(new Map([["kept", kept], ["replaced", replaced]]), [kept, next]);
    assert.deepEqual(diff.changed, [next]);
    assert.deepEqual(diff.removed, []);
});

test("removes projects that disappeared from the list", () => {
    const first = project("first");
    const second = project("second");
    const diff = diffCanvasProjectWrites(new Map([["first", first], ["second", second]]), [first]);
    assert.deepEqual(diff.changed, []);
    assert.deepEqual(diff.removed, ["second"]);
});

test("queued local writes stay in the account captured before execution", async () => {
    const { user, token } = useUserStore.getState();
    const { setItem } = canvasProjectStorage;
    const writes = new Map<string, unknown>();
    canvasProjectStorage.setItem = async <T>(key: string, value: T) => { writes.set(key, value); return value; };
    try {
        const first = project("handoff-A");
        const second = project("handoff-B");
        useUserStore.setState({ user: { ...user, id: "queue-A" } as NonNullable<typeof user>, token: "token-A" });
        const pending = writeCanvasProjects([first]);
        useUserStore.setState({ user: { ...user, id: "queue-B" } as NonNullable<typeof user>, token: "token-B" });
        await Promise.all([pending, writeCanvasProjects([second])]);
        assert.deepEqual([...writes], [["queue-A:handoff-A", first], ["queue-B:handoff-B", second]]);
    } finally {
        canvasProjectStorage.setItem = setItem;
        useUserStore.setState({ user, token });
    }
});

test("returns no work when nothing changed", () => {
    const item = project("same");
    const diff = diffCanvasProjectWrites(new Map([["same", item]]), [item]);
    assert.deepEqual(diff.changed, []);
    assert.deepEqual(diff.removed, []);
});
