"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

const FALLBACK = ["#e6cf98", "#e3b3c4", "#ace0cf", "#c3bcf2", "#acd6e8"];

function seeded(seed: number) {
    let state = seed >>> 0;
    return () => ((state = (state * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const makeGlowSprite = (color: string) => {
    const sprite = document.createElement("canvas");
    sprite.width = 64;
    sprite.height = 64;
    const context = sprite.getContext("2d");
    if (context) {
        const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
        gradient.addColorStop(0, color);
        gradient.addColorStop(1, "transparent");
        context.fillStyle = gradient;
        context.fillRect(0, 0, 64, 64);
    }
    return sprite;
};

export function NeuralField({ className, density = 28, interactive = false }: { className?: string; density?: number; interactive?: boolean }) {
    const ref = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
        const mobile = window.matchMedia("(max-width: 768px)");
        const style = getComputedStyle(canvas);
        const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
        let palette: string[] = [];
        let sprites: HTMLCanvasElement[] = [];
        let linkColor = "";
        const readPalette = () => {
            palette = [
                read("--brand", FALLBACK[0]),
                read("--rose", FALLBACK[1]),
                read("--mint", FALLBACK[2]),
                read("--lavender", FALLBACK[3]),
                read("--cyan", FALLBACK[4]),
            ];
            sprites = palette.map(makeGlowSprite);
            linkColor = read("--muted-foreground", "#a5a6a1");
        };
        readPalette();

        let width = 0;
        let height = 0;
        let raf = 0;
        let running = false;
        let onScreen = true;
        let pointerX = 0;
        let pointerY = 0;
        let offsetX = 0;
        let offsetY = 0;
        let nodes: { x: number; y: number; r: number; color: string; sprite: HTMLCanvasElement; seed: number }[] = [];
        let links: [number, number][] = [];

        const resize = () => {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            width = canvas.clientWidth;
            height = canvas.clientHeight;
            canvas.width = Math.max(1, Math.round(width * dpr));
            canvas.height = Math.max(1, Math.round(height * dpr));
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const random = seeded(19);
            nodes = Array.from({ length: density }, (_, index) => ({
                x: 0.08 + random() * 0.84,
                y: 0.1 + random() * 0.8,
                r: 1.2 + random() * 2.2,
                color: palette[index % palette.length],
                sprite: sprites[index % sprites.length],
                seed: random() * Math.PI * 2,
            }));
            links = [];
            for (let i = 0; i < nodes.length; i++) {
                for (let j = i + 1; j < nodes.length; j++) {
                    if (Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y) < 0.34 && links.length < density * 2) links.push([i, j]);
                }
            }
            draw(0);
        };

        const draw = (time: number) => {
            if (!width || !height) return;
            ctx.clearRect(0, 0, width, height);
            const t = time / 1000;
            const position = (node: { x: number; y: number }) => [node.x * width + offsetX, node.y * height + offsetY] as const;

            ctx.lineWidth = 1;
            for (const [a, b] of links) {
                const [x1, y1] = position(nodes[a]);
                const [x2, y2] = position(nodes[b]);
                const distance = Math.hypot(nodes[a].x - nodes[b].x, nodes[a].y - nodes[b].y);
                ctx.strokeStyle = linkColor;
                ctx.globalAlpha = 0.08 + Math.max(0, 1 - distance / 0.34) * 0.12;
                ctx.beginPath();
                ctx.moveTo(x1, y1);
                ctx.lineTo(x2, y2);
                ctx.stroke();
            }

            ctx.globalCompositeOperation = "lighter";
            for (const node of nodes) {
                const [x, y] = position(node);
                const sway = reduced.matches || mobile.matches ? 0 : Math.sin(t * 0.4 + node.seed) * 2;
                ctx.globalAlpha = 0.4;
                ctx.drawImage(node.sprite, x + sway - node.r * 4.5, y - node.r * 4.5, node.r * 9, node.r * 9);
                ctx.globalAlpha = 0.8;
                ctx.fillStyle = node.color;
                ctx.beginPath();
                ctx.arc(x + sway, y, node.r, 0, Math.PI * 2);
                ctx.fill();
            }

            if (!reduced.matches && !mobile.matches) {
                for (let index = 0; index < links.length; index += 3) {
                    const [a, b] = links[index];
                    const [x1, y1] = position(nodes[a]);
                    const [x2, y2] = position(nodes[b]);
                    const u = (t * 0.12 + index * 0.07) % 1;
                    const x = x1 + (x2 - x1) * u;
                    const y = y1 + (y2 - y1) * u;
                    ctx.globalAlpha = 0.75;
                    ctx.drawImage(sprites[0], x - 7, y - 7, 14, 14);
                }
            }

            ctx.globalCompositeOperation = "source-over";
            ctx.globalAlpha = 1;
        };

        const frame = (time: number) => {
            if (!running) return;
            offsetX += ((interactive ? pointerX : 0) - offsetX) * 0.04;
            offsetY += ((interactive ? pointerY : 0) - offsetY) * 0.04;
            draw(time);
            raf = requestAnimationFrame(frame);
        };

        const start = () => {
            if (running || !onScreen || reduced.matches || mobile.matches || document.hidden || canvas.clientWidth === 0 || canvas.clientHeight === 0) return;
            running = true;
            raf = requestAnimationFrame(frame);
        };

        const stop = () => {
            running = false;
            cancelAnimationFrame(raf);
        };

        const onPointer = (event: PointerEvent) => {
            if (!interactive || reduced.matches || mobile.matches) return;
            const rect = canvas.getBoundingClientRect();
            const inside = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
            pointerX = inside ? ((event.clientX - rect.left) / rect.width - 0.5) * 18 : 0;
            pointerY = inside ? ((event.clientY - rect.top) / rect.height - 0.5) * 12 : 0;
        };

        const onVisibility = () => {
            if (document.hidden) stop();
            else start();
        };

        const onMedia = () => {
            stop();
            draw(0);
            if (!reduced.matches && !mobile.matches) start();
        };

        resize();
        const observer = new ResizeObserver(() => {
            resize();
            if (canvas.clientWidth === 0 || canvas.clientHeight === 0) {
                stop();
                return;
            }
            start();
            if (running) draw(performance.now());
        });
        observer.observe(canvas);
        const themeObserver = new MutationObserver(() => {
            readPalette();
            resize();
            if (running) draw(performance.now());
        });
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
        const screenObserver = new IntersectionObserver(
            ([entry]) => {
                onScreen = entry.isIntersecting;
                if (!onScreen) stop();
                else start();
            },
            { threshold: 0 },
        );
        screenObserver.observe(canvas);
        window.addEventListener("pointermove", onPointer, { passive: true });
        document.addEventListener("visibilitychange", onVisibility);
        reduced.addEventListener("change", onMedia);
        mobile.addEventListener("change", onMedia);
        start();

        return () => {
            stop();
            observer.disconnect();
            themeObserver.disconnect();
            screenObserver.disconnect();
            window.removeEventListener("pointermove", onPointer);
            document.removeEventListener("visibilitychange", onVisibility);
            reduced.removeEventListener("change", onMedia);
            mobile.removeEventListener("change", onMedia);
        };
    }, [density, interactive]);

    return <canvas ref={ref} className={cn("pointer-events-none", className)} aria-hidden="true" />;
}
