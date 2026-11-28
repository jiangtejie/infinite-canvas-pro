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

export function NeuralField({ className, density = 28, interactive = false, dust = false, dustCount = 56 }: { className?: string; density?: number; interactive?: boolean; dust?: boolean; dustCount?: number }) {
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
        const count = dust ? Math.max(0, Math.min(80, dustCount)) : 0;
        let palette: string[] = [];
        let sprites: HTMLCanvasElement[] = [];
        let linkColor = "";
        let darkStage = false;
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
            darkStage = Boolean(canvas.closest(".dark")) || document.documentElement.classList.contains("dark");
        };
        readPalette();

        let width = 0;
        let height = 0;
        let raf = 0;
        let running = false;
        let onScreen = true;
        let clock = 0;
        let last = 0;
        let pointerX = 0;
        let pointerY = 0;
        let offsetX = 0;
        let offsetY = 0;
        let nodes: { x: number; y: number; r: number; color: string; sprite: HTMLCanvasElement; seed: number }[] = [];
        let links: [number, number][] = [];
        let dustParticles: { angle: number; speed: number; offset: number; wobble: number; size: number; brightness: number; colorIndex: number }[] = [];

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
            const dustRandom = seeded(71);
            dustParticles = Array.from({ length: count }, (_, index) => ({
                angle: index * 2.39996 + dustRandom() * 0.5,
                speed: 0.035 + ((index * 37) % 100) / 100 * 0.06,
                offset: ((index * 0.618034) % 1 + dustRandom() * 0.1) % 1,
                wobble: (index % 2 ? 1 : -1) * (0.15 + (index % 7) * 0.05),
                size: 0.8 + (index % 5) * 0.35,
                brightness: 0.45 + (index % 3) * 0.25,
                colorIndex: [0, 1, 3][index % 3],
            }));
            draw(0);
        };

        const draw = (time: number) => {
            if (!width || !height) return;
            ctx.clearRect(0, 0, width, height);
            const t = time / 1000;
            const animated = !reduced.matches && !mobile.matches;
            const position = (node: { x: number; y: number }) => [node.x * width + offsetX, node.y * height + offsetY] as const;

            if (dustParticles.length) {
                const cx = width / 2 + offsetX * 0.45;
                const cy = height * 0.46 + offsetY * 0.45;
                const radiusBase = Math.min(width, height);
                ctx.globalCompositeOperation = darkStage ? "lighter" : "source-over";
                for (const particle of dustParticles) {
                    const phase = animated ? ((t * particle.speed + particle.offset) % 1 + 1) % 1 : particle.offset;
                    const angle = particle.angle + phase * particle.wobble;
                    const radius = radiusBase * (0.16 + phase * 0.34);
                    const x = cx + Math.cos(angle) * radius;
                    const y = cy + Math.sin(angle) * radius * 0.92;
                    const alpha = Math.pow(Math.max(0, Math.sin(phase * Math.PI)), 1.3) * particle.brightness * 0.42;
                    if (alpha <= 0.01) continue;
                    const size = 4 + particle.size * 4 + phase * 10;
                    const sprite = sprites[particle.colorIndex];
                    if (!sprite) continue;
                    ctx.globalAlpha = alpha;
                    ctx.drawImage(sprite, x - size / 2, y - size / 2, size, size);
                }
                ctx.globalCompositeOperation = "source-over";
            }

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
                const sway = animated ? Math.sin(t * 0.4 + node.seed) * 2 : 0;
                ctx.globalAlpha = 0.4;
                ctx.drawImage(node.sprite, x + sway - node.r * 4.5, y - node.r * 4.5, node.r * 9, node.r * 9);
                ctx.globalAlpha = 0.8;
                ctx.fillStyle = node.color;
                ctx.beginPath();
                ctx.arc(x + sway, y, node.r, 0, Math.PI * 2);
                ctx.fill();
            }

            if (animated) {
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
            if (!last) last = time;
            const delta = Math.max(0, Math.min(0.05, (time - last) / 1000));
            last = time;
            clock += delta;
            offsetX += ((interactive ? pointerX : 0) - offsetX) * 0.04;
            offsetY += ((interactive ? pointerY : 0) - offsetY) * 0.04;
            draw(clock * 1000);
            raf = requestAnimationFrame(frame);
        };

        const start = () => {
            if (running || !onScreen || reduced.matches || mobile.matches || document.hidden || canvas.clientWidth === 0 || canvas.clientHeight === 0) return;
            running = true;
            last = 0;
            raf = requestAnimationFrame(frame);
        };

        const stop = () => {
            running = false;
            last = 0;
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
            if (running) draw(clock * 1000);
        });
        observer.observe(canvas);
        const themeObserver = new MutationObserver(() => {
            readPalette();
            resize();
            if (running) draw(clock * 1000);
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
    }, [density, interactive, dust, dustCount]);

    return <canvas ref={ref} className={cn("pointer-events-none", className)} aria-hidden="true" />;
}
