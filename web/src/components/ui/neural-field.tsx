"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

const FALLBACK = ["#e6cf98", "#e3b3c4", "#ace0cf", "#c3bcf2", "#acd6e8", "#a8a29e"];
const INTRO_TOTAL = 1.6;
const INTRO_START = 0.12;
const INTRO_STAGGER = 0.15;
const INTRO_FADE = 0.6;
const introPlayed = new Set<string>();

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const easeOut = (value: number) => 1 - Math.pow(1 - value, 3);
const withAlpha = (color: string, alpha: string) => /^#[0-9a-f]{6}$/i.test(color) ? `${color}${alpha}` : color;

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

const makeOrbSprite = (center: string, middle: string, outer: string) => {
    const sprite = document.createElement("canvas");
    sprite.width = 256;
    sprite.height = 256;
    const context = sprite.getContext("2d");
    if (context) {
        const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 128);
        gradient.addColorStop(0, center);
        gradient.addColorStop(0.12, center);
        gradient.addColorStop(0.38, middle);
        gradient.addColorStop(0.66, outer);
        gradient.addColorStop(1, "transparent");
        context.fillStyle = gradient;
        context.fillRect(0, 0, 256, 256);
    }
    return sprite;
};

type FocalNode = {
    angle: number;
    orbit: number;
    radius: number;
    color: string;
    sprite: HTMLCanvasElement;
    seed: number;
    depth: number;
    speed: number;
    tier: "hub" | "mid";
    hub: number;
};

type FocalLink = {
    from: number;
    to: number;
    kind: "core" | "hub" | "resonance";
    bend: number;
    phase: number;
    speed: number;
};

type Spark = { angle: number; length: number; width: number; color: string };
type DustParticle = { angle: number; speed: number; offset: number; wobble: number; size: number; brightness: number; colorIndex: number };
type NodePosition = readonly [number, number, number];

export function NeuralField({ className, density = 28, interactive = false, dust = false, dustCount = 48, intro = false, introKey = "default", origin }: {
    className?: string;
    density?: number;
    interactive?: boolean;
    dust?: boolean;
    dustCount?: number;
    intro?: boolean;
    introKey?: string;
    origin?: { x: number; y: number };
}) {
    const originX = origin?.x ?? 0.5;
    const originY = origin?.y ?? 0.46;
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
        let inkPalette: string[] = [];
        let inkSprites: HTMLCanvasElement[] = [];
        let linkColor = "";
        let coreRingColor = "";
        let coreLinkColor = "";
        let coreSprite: HTMLCanvasElement | null = null;
        let haloSprite: HTMLCanvasElement | null = null;
        let darkStage = false;
        const readPalette = () => {
            darkStage = Boolean(canvas.closest(".dark")) || document.documentElement.classList.contains("dark");
            palette = [
                read("--brand", FALLBACK[0]),
                read("--rose", FALLBACK[1]),
                read("--mint", FALLBACK[2]),
                read("--lavender", FALLBACK[3]),
                read("--cyan", FALLBACK[4]),
                read("--silver", FALLBACK[5]),
            ];
            sprites = palette.map(makeGlowSprite);
            inkPalette = [
                read("--brand-ink", "#7d5f2a"),
                read("--rose-ink", "#96465c"),
                read("--mint-ink", "#2f6b55"),
                read("--lavender-ink", "#5a5396"),
                read("--cyan-ink", "#3d6f85"),
                read("--silver-ink", "#44403c"),
            ];
            inkSprites = inkPalette.map(makeGlowSprite);
            linkColor = read("--muted-foreground", "#a5a6a1");
            coreRingColor = darkStage ? read("--brand", FALLBACK[0]) : read("--brand-ink", "#7d5f2a");
            coreLinkColor = darkStage ? palette[0] : coreRingColor;
            const brand = read("--brand", FALLBACK[0]);
            coreSprite = darkStage
                ? makeOrbSprite("rgba(255, 252, 245, .98)", read("--brand-strong", FALLBACK[0]), read("--brand", FALLBACK[0]))
                : makeOrbSprite("rgba(255, 255, 255, .9)", withAlpha(brand, "66"), withAlpha(brand, "1f"));
            haloSprite = makeGlowSprite(darkStage ? read("--brand", FALLBACK[0]) : withAlpha(brand, "4d"));
        };
        readPalette();

        let width = 0;
        let height = 0;
        let raf = 0;
        let running = false;
        let onScreen = true;
        let clock = 0;
        let driftTime = 0;
        let last = 0;
        let pointerX = 0;
        let pointerY = 0;
        let offsetX = 0;
        let offsetY = 0;
        let focalCoreSize = 120;
        let focalNodes: FocalNode[] = [];
        let focalLinks: FocalLink[] = [];
        let focalSparks: Spark[] = [];
        let dustParticles: DustParticle[] = [];
        let introRunning = intro && !introPlayed.has(introKey) && !reduced.matches && !mobile.matches;

        const buildScene = () => {
            const base = Math.min(width, height);
            focalCoreSize = clamp(base * 0.26, 120, 190);
            const hubOrbit = base * 0.2;
            const midOrbit = base * 0.36;
            const hubCount = 7;
            const midCount = Math.max(10, Math.min(18, Math.round(density * 0.55)));
            const random = seeded(41);
            const hubColors = [0, 1, 5];
            const midColors = [2, 3, 4, 5];
            const colors = darkStage ? palette : inkPalette;
            const colorSprites = darkStage ? sprites : inkSprites;

            focalNodes = Array.from({ length: hubCount }, (_, index): FocalNode => {
                const colorIndex = hubColors[index % hubColors.length];
                return {
                    angle: -Math.PI / 2 + index * Math.PI * 2 / hubCount + (random() - 0.5) * 0.16,
                    orbit: hubOrbit * (0.94 + random() * 0.12),
                    radius: 3.2 + random() * 1.6,
                    color: colors[colorIndex],
                    sprite: colorSprites[colorIndex],
                    seed: random() * Math.PI * 2,
                    depth: 0,
                    speed: 0.006 + random() * 0.004,
                    tier: "hub",
                    hub: index,
                };
            });
            focalNodes.push(...Array.from({ length: midCount }, (_, index): FocalNode => {
                const hub = index % hubCount;
                const colorIndex = midColors[index % midColors.length];
                return {
                    angle: focalNodes[hub].angle + (index % 3 - 1) * 0.2 + (random() - 0.5) * 0.12,
                    orbit: midOrbit * (0.9 + random() * 0.18),
                    radius: 1.8 + random() * 1.2,
                    color: colors[colorIndex],
                    sprite: colorSprites[colorIndex],
                    seed: random() * Math.PI * 2,
                    depth: 1 + (index % 3) * 0.18,
                    speed: 0.009 + random() * 0.005,
                    tier: "mid",
                    hub,
                };
            }));

            focalLinks = [
                ...Array.from({ length: hubCount }, (_, index) => ({
                    from: -1,
                    to: index,
                    kind: "core" as const,
                    bend: (index % 2 ? 1 : -1) * 0.12,
                    phase: random(),
                    speed: 0.18 + random() * 0.06,
                })),
                ...Array.from({ length: midCount }, (_, index) => ({
                    from: focalNodes[hubCount + index].hub,
                    to: hubCount + index,
                    kind: "hub" as const,
                    bend: (index % 2 ? 1 : -1) * 0.1,
                    phase: random(),
                    speed: 0.14 + random() * 0.05,
                })),
            ];
            for (let index = 0; index < 4 && index * 2 + 1 < midCount; index++) {
                focalLinks.push({
                    from: hubCount + index * 2,
                    to: hubCount + index * 2 + 1,
                    kind: "resonance",
                    bend: (index % 2 ? 1 : -1) * 0.18,
                    phase: 0,
                    speed: 0,
                });
            }

            focalSparks = Array.from({ length: 48 }, (_, index) => ({
                angle: index * 2.39996 + (random() - 0.5) * 0.3,
                length: 0.04 + random() * 0.06,
                width: 1 + random() * 1.4,
                color: colors[[0, 5, 1][index % 3]],
            }));
        };

        const buildDust = () => {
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
        };

        const resize = () => {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            width = canvas.clientWidth;
            height = canvas.clientHeight;
            canvas.width = Math.max(1, Math.round(width * dpr));
            canvas.height = Math.max(1, Math.round(height * dpr));
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            buildScene();
            buildDust();
            draw(clock * 1000);
        };

        const draw = (time: number) => {
            if (!width || !height) return;
            ctx.clearRect(0, 0, width, height);
            const t = time / 1000;
            const animated = !reduced.matches && !mobile.matches;
            const introActive = introRunning && animated;
            const pulseReveal = introActive ? clamp((t - 1.05) / 0.55, 0, 1) : 1;
            const blend = darkStage ? "lighter" : "source-over";
            const base = Math.min(width, height);
            const originPX = originX * width + offsetX * 0.6;
            const originPY = originY * height + offsetY * 0.6;
            const positions: NodePosition[] = focalNodes.map((node) => {
                const start = INTRO_START + node.depth * INTRO_STAGGER + node.seed * 0.04;
                const progress = introActive ? clamp((t - start) / INTRO_FADE, 0, 1) : 1;
                const angle = node.angle + driftTime * node.speed;
                const orbit = node.orbit * (1 + Math.sin(clock * 0.35 + node.seed) * 0.012);
                const finalX = originPX + Math.cos(angle) * orbit;
                const finalY = originPY + Math.sin(angle) * orbit * 0.92;
                const startRadius = focalCoreSize * 0.42 + node.seed * 2.5;
                const startX = originPX + Math.cos(node.angle) * startRadius;
                const startY = originPY + Math.sin(node.angle) * startRadius * 0.92;
                const eased = easeOut(progress);
                return [startX + (finalX - startX) * eased, startY + (finalY - startY) * eased, progress] as const;
            });

            if (dustParticles.length) {
                const cx = originX * width + offsetX * 0.45;
                const cy = originY * height + offsetY * 0.45;
                const dustSprites = darkStage ? sprites : inkSprites;
                ctx.globalCompositeOperation = blend;
                for (const particle of dustParticles) {
                    const phase = animated ? ((t * particle.speed + particle.offset) % 1 + 1) % 1 : particle.offset;
                    const angle = particle.angle + phase * particle.wobble;
                    const radius = base * (0.16 + phase * 0.34);
                    const x = cx + Math.cos(angle) * radius;
                    const y = cy + Math.sin(angle) * radius * 0.92;
                    const alpha = Math.pow(Math.max(0, Math.sin(phase * Math.PI)), 1.3) * particle.brightness * 0.42;
                    if (alpha <= 0.01) continue;
                    const size = 4 + particle.size * 4 + phase * 10;
                    const sprite = dustSprites[particle.colorIndex];
                    if (!sprite) continue;
                    ctx.globalAlpha = alpha;
                    ctx.drawImage(sprite, x - size / 2, y - size / 2, size, size);
                }
                ctx.globalCompositeOperation = "source-over";
            }

            const coreAppear = introActive ? clamp(t / 0.2, 0, 1) : 1;
            const breathe = animated && !introActive ? 1 + Math.sin(clock * 1.4) * 0.03 : 1;
            const coreScale = (0.4 + 0.6 * easeOut(coreAppear)) * breathe;
            const coreSize = focalCoreSize * coreScale;
            if (coreSprite && haloSprite) {
                const haloSize = coreSize * 2.6;
                ctx.globalCompositeOperation = blend;
                ctx.globalAlpha = (darkStage ? 0.85 : 0.9) * coreAppear;
                ctx.drawImage(coreSprite, originPX - coreSize / 2, originPY - coreSize / 2, coreSize, coreSize);
                ctx.globalAlpha = (darkStage ? 0.45 : 0.38) * coreAppear;
                ctx.drawImage(haloSprite, originPX - haloSize / 2, originPY - haloSize / 2, haloSize, haloSize);
                ctx.globalCompositeOperation = "source-over";
                ctx.globalAlpha = 0.35 * coreAppear;
                ctx.strokeStyle = coreRingColor;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.arc(originPX, originPY, coreSize * 0.575, 0, Math.PI * 2);
                ctx.stroke();
            }

            if (animated && introActive && t >= 0.45) {
                const progress = clamp((t - 0.45) / 0.9, 0, 1);
                if (progress < 1) {
                    const out = easeOut(progress);
                    const reveal = clamp((t - 0.45) / 0.12, 0, 1);
                    ctx.globalCompositeOperation = blend;
                    ctx.lineCap = "round";
                    for (const spark of focalSparks) {
                        const from = focalCoreSize * 0.5;
                        const to = from + spark.length * base + 24;
                        const start = from + (to - from) * out * 0.15;
                        const end = from + (to - from) * out;
                        ctx.globalAlpha = Math.pow(1 - progress, 1.5) * reveal * (darkStage ? 0.55 : 0.32);
                        ctx.strokeStyle = spark.color;
                        ctx.lineWidth = spark.width;
                        ctx.beginPath();
                        ctx.moveTo(originPX + Math.cos(spark.angle) * start, originPY + Math.sin(spark.angle) * start * 0.92);
                        ctx.lineTo(originPX + Math.cos(spark.angle) * end, originPY + Math.sin(spark.angle) * end * 0.92);
                        ctx.stroke();
                    }
                    ctx.lineCap = "butt";
                    ctx.globalCompositeOperation = "source-over";
                }
            }

            const linkGeometry = (link: FocalLink) => {
                const from = link.from < 0 ? [originPX, originPY, 1] as const : positions[link.from];
                const to = positions[link.to];
                const fromRadius = link.from < 0 ? focalCoreSize * 0.42 : focalNodes[link.from].radius * 1.7;
                const toRadius = focalNodes[link.to].radius * 1.7;
                const dx = to[0] - from[0];
                const dy = to[1] - from[1];
                const length = Math.hypot(dx, dy) || 1;
                const ux = dx / length;
                const uy = dy / length;
                const sx = from[0] + ux * fromRadius;
                const sy = from[1] + uy * fromRadius;
                const ex = to[0] - ux * toRadius;
                const ey = to[1] - uy * toRadius;
                const bend = link.bend * length;
                const mx = (sx + ex) / 2 - uy * bend;
                const my = (sy + ey) / 2 + ux * bend;
                return { sx, sy, ex, ey, mx, my, reveal: Math.min(from[2], to[2]) };
            };

            for (const link of focalLinks) {
                const geometry = linkGeometry(link);
                if (geometry.reveal <= 0.02) continue;
                const coreLink = link.kind === "core";
                ctx.globalCompositeOperation = "source-over";
                ctx.strokeStyle = coreLink ? coreLinkColor : linkColor;
                ctx.globalAlpha = (coreLink ? 0.45 : link.kind === "hub" ? 0.26 : 0.12) * geometry.reveal * geometry.reveal;
                ctx.lineWidth = coreLink ? 1.2 : link.kind === "hub" ? 0.8 : 0.7;
                ctx.beginPath();
                ctx.moveTo(geometry.sx, geometry.sy);
                ctx.quadraticCurveTo(geometry.mx, geometry.my, geometry.ex, geometry.ey);
                ctx.stroke();
            }

            if (animated && pulseReveal > 0.02) {
                const pulseSprite = (darkStage ? sprites : inkSprites)[0];
                ctx.globalCompositeOperation = blend;
                for (const link of focalLinks) {
                    if (link.kind === "resonance") continue;
                    const geometry = linkGeometry(link);
                    if (geometry.reveal <= 0.1 || !pulseSprite) continue;
                    const u = (t * link.speed + link.phase) % 1;
                    const inv = 1 - u;
                    const x = inv * inv * geometry.sx + 2 * inv * u * geometry.mx + u * u * geometry.ex;
                    const y = inv * inv * geometry.sy + 2 * inv * u * geometry.my + u * u * geometry.ey;
                    const alpha = Math.sin(u * Math.PI) * pulseReveal * (link.kind === "core" ? 0.85 : 0.5) * Math.min(1, geometry.reveal * 1.5);
                    if (alpha <= 0.01) continue;
                    ctx.globalAlpha = alpha;
                    ctx.drawImage(pulseSprite, x - 6, y - 6, 12, 12);
                }
                ctx.globalCompositeOperation = "source-over";
            }

            ctx.globalCompositeOperation = blend;
            positions.forEach(([x, y, progress], index) => {
                if (progress <= 0.05) return;
                const node = focalNodes[index];
                const fade = progress * progress;
                const radius = node.radius * (0.6 + 0.4 * progress);
                if (node.tier === "hub") {
                    ctx.globalAlpha = 0.3 * fade;
                    ctx.drawImage(node.sprite, x - radius * 4.5, y - radius * 4.5, radius * 9, radius * 9);
                    ctx.globalAlpha = 0.35 * fade;
                    ctx.strokeStyle = node.color;
                    ctx.lineWidth = 0.7;
                    ctx.beginPath();
                    ctx.arc(x, y, radius + 3, 0, Math.PI * 2);
                    ctx.stroke();
                }
                ctx.globalAlpha = (node.tier === "hub" ? 0.75 : 0.55) * fade;
                ctx.fillStyle = node.color;
                ctx.beginPath();
                ctx.arc(x, y, radius, 0, Math.PI * 2);
                ctx.fill();
            });

            if (introActive && t > 0.05) introPlayed.add(introKey);
            if (introRunning && t >= INTRO_TOTAL) introRunning = false;
            ctx.globalCompositeOperation = "source-over";
            ctx.globalAlpha = 1;
        };

        const frame = (time: number) => {
            if (!running) return;
            if (!last) last = time;
            const delta = Math.max(0, Math.min(0.05, (time - last) / 1000));
            last = time;
            clock += delta;
            if (!introRunning) driftTime += delta;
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
            if (reduced.matches || mobile.matches) introRunning = false;
            draw(clock * 1000);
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
    }, [density, interactive, dust, dustCount, intro, introKey, originX, originY]);

    return <canvas ref={ref} className={cn("pointer-events-none", className)} aria-hidden="true" />;
}
