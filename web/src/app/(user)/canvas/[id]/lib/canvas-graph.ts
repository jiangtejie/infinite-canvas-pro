import type { CanvasImageAngleParams } from "../../components/canvas-node-angle-dialog";
import { CanvasNodeType, type CanvasConnection, type CanvasNodeData } from "../../types";
import { isCanvasImageNodeType } from "../../utils/canvas-panorama";

export function findRetrySourceNode(nodeId: string, nodes: CanvasNodeData[], connections: CanvasConnection[]) {
    const queue = connections.filter((connection) => connection.toNodeId === nodeId).map((connection) => connection.fromNodeId);
    const visited = new Set<string>();
    while (queue.length) {
        const id = queue.shift()!;
        if (visited.has(id)) continue;
        visited.add(id);
        const node = nodes.find((item) => item.id === id);
        if (node?.type === CanvasNodeType.Config) return node;
        connections.filter((connection) => connection.toNodeId === id).forEach((connection) => queue.push(connection.fromNodeId));
    }
    return null;
}

export function sourceNodeReferenceImages(node: CanvasNodeData | null) {
    if (!node || !isCanvasImageNodeType(node.type) || !node.metadata?.content) return [];
    return [
        {
            id: node.id,
            name: `image-${node.id}.png`,
            type: node.metadata.mimeType || "image/png",
            dataUrl: node.metadata.content,
            storageKey: node.metadata.storageKey,
        },
    ];
}

export function isAudioFile(file: File) {
    return file.type.startsWith("audio/") || /\.(mp3|wav)$/i.test(file.name);
}

/** 一次 O(N) 建索引：可见性判断在每帧里跑，不能再逐节点 find 退化成 O(N²)。 */
export function indexCanvasNodes(nodes: CanvasNodeData[]) {
    return new Map(nodes.map((node) => [node.id, node] as const));
}

export function isHiddenBatchChild(node: CanvasNodeData, nodeById: Map<string, CanvasNodeData>, collapsingBatchIds?: Set<string>) {
    const rootId = node.metadata?.batchRootId;
    if (!rootId) return false;
    const root = nodeById.get(rootId);
    if (root && collapsingBatchIds?.has(rootId)) return false;
    return Boolean(root && !root.metadata?.imageBatchExpanded);
}

/** 生成/解析/发布进行中时，连接线上显示激光流动。 */
export function isNodeFlowActive(node: CanvasNodeData) {
    return node.metadata?.status === "loading"
        || node.metadata?.status === "stopping"
        || node.metadata?.sourceParsing === true
        || node.metadata?.sourceStatus === "loading"
        || node.metadata?.publishStatus === "generating";
}

/** 数据流入正在生成的节点；素材源解析时出边也流动。 */
export function isConnectionFlowing(from: CanvasNodeData, to: CanvasNodeData) {
    return isNodeFlowActive(to) || (from.type === CanvasNodeType.Source && isNodeFlowActive(from));
}

/** 互为反向的一对连线：按节点 id 稳定分配到上下两条车道，避免两条边重合。 */
export function mutualConnectionLanes(connections: CanvasConnection[], nodeById?: Map<string, CanvasNodeData>) {
    const eligible = connections.filter((connection) => {
        if (connection.kind === "context" && connection.data.source === "ai") return false;
        return nodeById?.get(connection.fromNodeId)?.metadata?.remixRole !== "plan";
    });
    const directions = new Set(eligible.map((connection) => `${connection.fromNodeId}\u0000${connection.toNodeId}`));
    const lanes = new Map<string, -1 | 1>();
    for (const connection of eligible) {
        if (!directions.has(`${connection.toNodeId}\u0000${connection.fromNodeId}`)) continue;
        lanes.set(connection.id, connection.fromNodeId < connection.toNodeId ? -1 : 1);
    }
    return lanes;
}

export function isHiddenBatchConnectionEndpoint(node: CanvasNodeData, nodeById: Map<string, CanvasNodeData>) {
    const rootId = node.metadata?.batchRootId;
    if (!rootId) return false;
    const root = nodeById.get(rootId);
    return Boolean(root && !root.metadata?.imageBatchExpanded);
}

export function buildAngleLabel(params: CanvasImageAngleParams) {
    const horizontal = params.horizontalAngle === 0 ? "正面视角" : params.horizontalAngle > 0 ? `向右旋转 ${params.horizontalAngle} 度` : `向左旋转 ${Math.abs(params.horizontalAngle)} 度`;
    const pitch = params.pitchAngle === 0 ? "水平视角" : params.pitchAngle > 0 ? `俯视 ${params.pitchAngle} 度` : `仰视 ${Math.abs(params.pitchAngle)} 度`;
    return `AI 多角度：${horizontal}，${pitch}，镜头距离 ${params.cameraDistance.toFixed(1)}，${params.wideAngle ? "广角" : "标准"}镜头`;
}

export function buildAnglePrompt(params: CanvasImageAngleParams) {
    return `基于参考图重新生成同一主体的新视角，保持主体、颜色、材质和画面风格一致，不要只做透视变形。${buildAngleLabel(params)}。`;
}
