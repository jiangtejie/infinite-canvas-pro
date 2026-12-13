import { CanvasNodeType, type CanvasNodeData } from "../types";

export const GROUP_PADDING = 24;

export function getNodeBounds(nodes: CanvasNodeData[]) {
    return nodes.reduce(
        (bounds, node) => ({
            left: Math.min(bounds.left, node.position.x),
            top: Math.min(bounds.top, node.position.y),
            right: Math.max(bounds.right, node.position.x + node.width),
            bottom: Math.max(bounds.bottom, node.position.y + node.height),
        }),
        { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
    );
}

export type CanvasDropTargetContext = {
    groups: CanvasNodeData[];
    movingNodes: CanvasNodeData[];
    includesGroup: boolean;
};

export function createCanvasDropTargetContext(movedIds: Set<string>, nodes: CanvasNodeData[]): CanvasDropTargetContext {
    const groups: CanvasNodeData[] = [];
    const movingNodes: CanvasNodeData[] = [];
    let includesGroup = false;
    for (const node of nodes) {
        if (node.type === CanvasNodeType.Group) {
            groups.push(node);
            if (movedIds.has(node.id)) includesGroup = true;
        } else if (movedIds.has(node.id)) {
            movingNodes.push(node);
        }
    }
    return { groups, movingNodes, includesGroup };
}

export function findGroupDropTarget(
    movedIds: Set<string>,
    nodes: CanvasNodeData[],
    positionOverrides?: Map<string, { x: number; y: number }>,
    context?: CanvasDropTargetContext,
) {
    const dropContext = context ?? createCanvasDropTargetContext(movedIds, nodes);
    if (dropContext.includesGroup) return null;

    for (let index = dropContext.groups.length - 1; index >= 0; index -= 1) {
        const group = dropContext.groups[index];
        if (movedIds.has(group.id)) continue;
        const containsMovingNode = dropContext.movingNodes.some((node) => {
            const position = positionOverrides?.get(node.id) ?? node.position;
            const centerX = position.x + node.width / 2;
            const centerY = position.y + node.height / 2;
            return centerX >= group.position.x && centerX <= group.position.x + group.width && centerY >= group.position.y && centerY <= group.position.y + group.height;
        });
        if (containsMovingNode) return group;
    }
    return null;
}

export function snapNodesIntoGroup(movedIds: Set<string>, nodes: CanvasNodeData[], group: CanvasNodeData) {
    const movingNodes = nodes.filter((node) => movedIds.has(node.id) && node.type !== CanvasNodeType.Group);
    if (!movingNodes.length) return nodes;

    const bounds = getNodeBounds(movingNodes);
    const left = group.position.x + GROUP_PADDING;
    const top = group.position.y + GROUP_PADDING;
    const right = group.position.x + group.width - GROUP_PADDING;
    const bottom = group.position.y + group.height - GROUP_PADDING;
    const dx = bounds.left < left ? left - bounds.left : bounds.right > right ? right - bounds.right : 0;
    const dy = bounds.top < top ? top - bounds.top : bounds.bottom > bottom ? bottom - bounds.bottom : 0;

    return nodes.map((node) => {
        if (!movedIds.has(node.id) || node.type === CanvasNodeType.Group) return node;
        return {
            ...node,
            position: { x: node.position.x + dx, y: node.position.y + dy },
            metadata: { ...node.metadata, groupId: group.id },
        };
    });
}

export function findContainingGroupId(node: CanvasNodeData, nodes: CanvasNodeData[]) {
    const centerX = node.position.x + node.width / 2;
    const centerY = node.position.y + node.height / 2;
    return [...nodes].reverse().find((group) => group.type === CanvasNodeType.Group && centerX >= group.position.x && centerX <= group.position.x + group.width && centerY >= group.position.y && centerY <= group.position.y + group.height)?.id;
}
