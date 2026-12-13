import assert from "node:assert/strict";
import test from "node:test";

import { CanvasNodeType, type CanvasNodeData } from "../types";
import { findGroupDropTarget } from "./canvas-group";

const node = (id: string, type: CanvasNodeType, position: { x: number; y: number }): CanvasNodeData => ({
    id,
    type,
    title: id,
    position,
    width: 100,
    height: 100,
});

test("finds the group containing a node at its preview position", () => {
    const nodes = [
        node("moving", CanvasNodeType.Image, { x: 0, y: 0 }),
        node("group", CanvasNodeType.Group, { x: 200, y: 200 }),
    ];

    assert.equal(
        findGroupDropTarget(new Set(["moving"]), nodes, new Map([["moving", { x: 250, y: 250 }]]))?.id,
        "group",
    );
});
