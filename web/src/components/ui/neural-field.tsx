"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

const ORB_VIDEO = "/media/orb.mp4";
const ORB_POSTER = "/media/orb.jpg";

export function NeuralField({ className, origin, scale = 0.46, interactive = false }: {
    className?: string;
    origin?: { x: number; y: number };
    scale?: number;
    interactive?: boolean;
}) {
    const originX = origin?.x ?? 0.5;
    const originY = origin?.y ?? 0.46;
    const containerRef = useRef<HTMLDivElement>(null);
    const orbRef = useRef<HTMLDivElement>(null);
    const glowRef = useRef<HTMLDivElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const container = containerRef.current;
        const orb = orbRef.current;
        const glow = glowRef.current;
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!container || !orb || !video || !canvas) return;
        const context = canvas.getContext("2d");
        if (!context) return;

        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
        const poster = new Image();
        poster.src = ORB_POSTER;
        let raf = 0;
        let running = false;
        let width = 0;
        let height = 0;
        let glowX = 0;
        let glowY = 0;
        let targetX = 0;
        let targetY = 0;

        const draw = () => {
            const clientWidth = canvas.clientWidth;
            const clientHeight = canvas.clientHeight;
            if (!clientWidth || !clientHeight) return;
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const pixelWidth = Math.round(clientWidth * dpr);
            const pixelHeight = Math.round(clientHeight * dpr);
            if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
                canvas.width = pixelWidth;
                canvas.height = pixelHeight;
            }
            const videoReady = video.readyState >= 2 && video.videoWidth > 0;
            const source = videoReady ? video : poster;
            const sourceWidth = videoReady ? video.videoWidth : poster.naturalWidth;
            const sourceHeight = videoReady ? video.videoHeight : poster.naturalHeight;
            if (!sourceWidth || !sourceHeight) return;
            const scale = Math.max(pixelWidth / sourceWidth, pixelHeight / sourceHeight);
            const drawWidth = pixelWidth / scale;
            const drawHeight = pixelHeight / scale;
            context.clearRect(0, 0, pixelWidth, pixelHeight);
            context.drawImage(source, (sourceWidth - drawWidth) / 2, (sourceHeight - drawHeight) / 2, drawWidth, drawHeight, 0, 0, pixelWidth, pixelHeight);
        };

        const frame = () => {
            if (!running) return;
            draw();
            if (glow) {
                glowX += (targetX - glowX) * 0.08;
                glowY += (targetY - glowY) * 0.08;
                glow.style.transform = `translate3d(${(glowX - 320).toFixed(1)}px, ${(glowY - 320).toFixed(1)}px, 0)`;
                const nx = width ? Math.max(-1, Math.min(1, (glowX - width / 2) / (width / 2))) : 0;
                const ny = height ? Math.max(-1, Math.min(1, (glowY - height / 2) / (height / 2))) : 0;
                orb.style.setProperty("--orb-dx", `${(-nx * 16).toFixed(1)}px`);
                orb.style.setProperty("--orb-dy", `${(-ny * 12).toFixed(1)}px`);
            }
            raf = requestAnimationFrame(frame);
        };

        const onPointerMove = (event: PointerEvent) => {
            if (!glow || event.pointerType !== "mouse" || reduced.matches) return;
            const bounds = container.getBoundingClientRect();
            const inside = event.clientX >= bounds.left && event.clientX <= bounds.left + bounds.width
                && event.clientY >= bounds.top && event.clientY <= bounds.top + bounds.height;
            if (!inside) {
                glow.classList.remove("is-active");
                return;
            }
            glow.classList.add("is-active");
            targetX = event.clientX - bounds.left;
            targetY = event.clientY - bounds.top;
        };
        const trackPointer = interactive && window.matchMedia("(pointer: fine)").matches;
        if (trackPointer) window.addEventListener("pointermove", onPointerMove, { passive: true });

        const start = () => {
            if (running || reduced.matches || document.hidden || !width || !height) return;
            running = true;
            void video.play().catch(() => {});
            raf = requestAnimationFrame(frame);
        };

        const stop = () => {
            running = false;
            cancelAnimationFrame(raf);
            video.pause();
        };

        const measure = () => {
            width = container.clientWidth;
            height = container.clientHeight;
            if (!width || !height) return;
            const size = Math.max(200, Math.min(760, Math.min(width, height) * scale));
            orb.style.width = `${size}px`;
            orb.style.height = `${size}px`;
            orb.style.left = `${originX * width}px`;
            orb.style.top = `${originY * height}px`;
            if (glow && !glowX && !glowY) {
                glowX = targetX = width / 2;
                glowY = targetY = height / 2;
                glow.style.transform = `translate3d(${(glowX - 320).toFixed(1)}px, ${(glowY - 320).toFixed(1)}px, 0)`;
            }
            draw();
        };

        const onMedia = () => {
            stop();
            draw();
            if (!reduced.matches) start();
        };
        const onVisibility = () => {
            if (document.hidden) stop();
            else start();
        };

        poster.addEventListener("load", draw);
        video.addEventListener("loadeddata", draw);
        const resizeObserver = new ResizeObserver(measure);
        resizeObserver.observe(container);
        const screenObserver = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) start();
                else stop();
            },
            { threshold: 0 },
        );
        screenObserver.observe(container);
        document.addEventListener("visibilitychange", onVisibility);
        reduced.addEventListener("change", onMedia);
        measure();
        start();

        return () => {
            stop();
            if (trackPointer) window.removeEventListener("pointermove", onPointerMove);
            poster.removeEventListener("load", draw);
            video.removeEventListener("loadeddata", draw);
            resizeObserver.disconnect();
            screenObserver.disconnect();
            document.removeEventListener("visibilitychange", onVisibility);
            reduced.removeEventListener("change", onMedia);
        };
    }, [originX, originY, scale, interactive]);

    return (
        <div ref={containerRef} className={cn("pointer-events-none absolute inset-0 overflow-visible", className)} aria-hidden="true">
            {interactive ? <div ref={glowRef} className="neural-pointer-glow" /> : null}
            <div ref={orbRef} className="neural-video-orb">
                <div className="neural-video-orb-halo" />
                <video ref={videoRef} className="absolute inset-0 h-full w-full opacity-0" poster={ORB_POSTER} muted loop playsInline preload="auto">
                    <source src="/media/orb.webm" type="video/webm" />
                    <source src={ORB_VIDEO} type="video/mp4" />
                </video>
                <canvas ref={canvasRef} className="neural-video-orb-canvas" />
            </div>
        </div>
    );
}
