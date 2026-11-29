export type CanvasAssistantLayout = {
    mode: "floating" | "docked";
    width: number;
    height: number;
    /** 悬浮面板距画布窗口右侧 / 底部的距离。 */
    right: number;
    bottom: number;
};

export const DEFAULT_CANVAS_ASSISTANT_LAYOUT: CanvasAssistantLayout = {
    mode: "floating",
    width: 380,
    height: 700,
    right: 20,
    bottom: 80,
};
