import type { ComicLetterElement } from "@/app/(user)/comic/types";
import { comicLetterTailX, comicLetterTemplate } from "./comic-lettering";

export function drawComicLettering(context: CanvasRenderingContext2D, elements: ComicLetterElement[], width: number, height: number) {
    for (const element of elements) {
        const text = element.text.trim();
        if (!text) continue;
        const fontSize = Math.max(8, element.fontSize * width);
        const lineHeight = fontSize * 1.35;
        const template = comicLetterTemplate(element);
        const ovalLike = template === "oval" || template === "cloud";
        const paddingX = ovalLike ? fontSize : fontSize * 0.55;
        const paddingY = ovalLike ? fontSize * 0.8 : fontSize * 0.55;
        const maxWidth = Math.max(fontSize * 2, element.width * width);
        const x = element.x * width;
        const y = element.y * height;
        context.save();
        context.textBaseline = "top";
        context.font = `${element.kind === "sfx" ? 900 : 600} ${fontSize}px "Microsoft YaHei", "Noto Sans SC", sans-serif`;
        const lines = wrapComicCanvasText(context, text, maxWidth - paddingX * 2);
        if (element.kind === "sfx") {
            context.textAlign = "center";
            context.lineWidth = fontSize * 0.22;
            context.strokeStyle = "#ffffff";
            context.fillStyle = "#111111";
            lines.forEach((line, index) => {
                context.strokeText(line, x + maxWidth / 2, y + index * lineHeight);
                context.fillText(line, x + maxWidth / 2, y + index * lineHeight);
            });
            context.restore();
            continue;
        }
        const boxHeight = lines.length * lineHeight + paddingY * 2;
        const filled = element.kind === "caption" || template === "caption";
        const dashed = template === "cloud";
        const tailX = x + maxWidth * comicLetterTailX(element);
        context.fillStyle = filled ? "#fff8dc" : "#ffffff";
        context.strokeStyle = "#111111";
        context.lineWidth = Math.max(1.5, fontSize * 0.07);
        if (dashed) context.setLineDash([fontSize * 0.35, fontSize * 0.25]);
        const radius = ovalLike ? Math.min(maxWidth, boxHeight) / 2 : template === "rounded" ? Math.min(18, boxHeight / 2) : 2;
        context.beginPath();
        context.roundRect(x, y, maxWidth, boxHeight, radius);
        context.fill();
        context.stroke();
        context.setLineDash([]);
        const tailed = element.kind !== "caption" && template !== "caption" && element.tail !== "none";
        if (tailed && template === "cloud") {
            const direction = element.tail === "left" ? -1 : 1;
            context.setLineDash([fontSize * 0.18, fontSize * 0.15]);
            const circles: Array<[number, number, number]> = [
                [0, fontSize * 0.45, fontSize * 0.35],
                [direction * fontSize * 0.45, fontSize * 1.05, fontSize * 0.2],
            ];
            circles.forEach(([offsetX, offsetY, circleRadius]) => {
                context.beginPath();
                context.arc(tailX + offsetX, y + boxHeight + offsetY, circleRadius, 0, Math.PI * 2);
                context.fill();
                context.stroke();
            });
            context.setLineDash([]);
        } else if (tailed) {
            const direction = element.tail === "left" ? -1 : 1;
            context.beginPath();
            context.moveTo(tailX - fontSize * 0.35, y + boxHeight - 1);
            context.lineTo(tailX + fontSize * 0.35, y + boxHeight - 1);
            context.lineTo(tailX + direction * fontSize * 0.5, y + boxHeight + fontSize * 0.9);
            context.closePath();
            context.fill();
            context.stroke();
        }
        context.fillStyle = "#111111";
        context.textAlign = element.align;
        const textX = element.align === "center" ? x + maxWidth / 2 : element.align === "right" ? x + maxWidth - paddingX : x + paddingX;
        lines.forEach((line, index) => context.fillText(line, textX, y + paddingY + index * lineHeight));
        context.restore();
    }
}

export function wrapComicCanvasText(context: CanvasRenderingContext2D, text: string, maxWidth: number) {
    const lines: string[] = [];
    for (const paragraph of text.split("\n")) {
        let line = "";
        for (const char of [...paragraph]) {
            const next = line + char;
            if (line && context.measureText(next).width > maxWidth) {
                lines.push(line);
                line = char;
            } else {
                line = next;
            }
        }
        lines.push(line);
    }
    return lines.length ? lines : [""];
}
