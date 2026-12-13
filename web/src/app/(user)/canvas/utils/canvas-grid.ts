import type { ViewportTransform } from "../types";

export function canvasGridOffset(viewport: ViewportTransform) {
    const size = 48 * viewport.k;
    return {
        x: ((viewport.x % size) + size) % size,
        y: ((viewport.y % size) + size) % size,
    };
}
