const NORMALIZABLE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MIN_NORMALIZE_BYTES = 1.5 * 1024 * 1024;
export const IMAGE_NORMALIZE_MAX_EDGE = 4096;
const WEBP_QUALITY = 0.92;

/** 只对大图做等比缩放；返回 0-1 的缩放比例。 */
export function imageNormalizeScale(width: number, height: number) {
    const longEdge = Math.max(width, height);
    if (!Number.isFinite(longEdge) || longEdge <= 0) return 1;
    return Math.min(1, IMAGE_NORMALIZE_MAX_EDGE / longEdge);
}

/**
 * 大图上传前压成 WebP：限制长边、去掉 EXIF，并在结果反而更大时保留原图。
 * GIF/SVG 等可能依赖动画或矢量结构的格式不处理。
 */
export async function normalizeImageBlob(blob: Blob): Promise<Blob> {
    const type = (blob.type || "").toLowerCase();
    if (!NORMALIZABLE_TYPES.has(type) || blob.size < MIN_NORMALIZE_BYTES) return blob;
    if (typeof document === "undefined" || typeof createImageBitmap !== "function") return blob;
    try {
        const bitmap = await createImageBitmap(blob);
        try {
            const scale = imageNormalizeScale(bitmap.width, bitmap.height);
            const width = Math.max(1, Math.round(bitmap.width * scale));
            const height = Math.max(1, Math.round(bitmap.height * scale));
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const context = canvas.getContext("2d");
            if (!context) return blob;
            context.drawImage(bitmap, 0, 0, width, height);
            const encoded = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", WEBP_QUALITY));
            if (!encoded || encoded.size >= blob.size) return blob;
            return encoded;
        } finally {
            bitmap.close();
        }
    } catch {
        return blob;
    }
}
