import type { CanvasNodeType } from "../types";

/** 画布语义色：使用全局语义 token，随浅/深主题自动切换。 */
export const canvasStatusColors = {
    success: "var(--green-ink)",
    loading: "var(--brand-ink)",
    error: "var(--red-ink)",
} as const;

export const canvasNodeTypeColors = {
    image: "#8f86c8",
    panorama: "#8f86c8",
    video: "#6fa8bf",
    audio: "#b5718a",
    config: "#b08d4f",
    text: "#4f9a82",
    source: "#4f9a82",
    publish: "#3f8f6d",
    group: "#8a857d",
    director: "#c9a45f",
    comic: "#b5718a",
    comicPage: "#b5718a",
    filmScript: "#4f9a82",
    filmScene: "#4f9a82",
    filmShot: "#c9a45f",
    filmCharacter: "#b5718a",
    filmLocation: "#6fa8bf",
    filmProp: "#8f86c8",
    filmStyle: "#c9a45f",
    filmBeat: "#b5718a",
} as const satisfies Record<CanvasNodeType, string>;
