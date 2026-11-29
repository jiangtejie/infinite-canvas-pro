"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

const ORB_VIDEO = "/media/orb.mp4";
const ORB_POSTER = "/media/orb.jpg";

export function NeuralField({ className, origin, scale = 0.46 }: {
    className?: string;
    origin?: { x: number; y: number };
    scale?: number;
}) {
    const originX = origin?.x ?? 0.5;
    const originY = origin?.y ?? 0.46;
    const containerRef = useRef<HTMLDivElement>(null);
    const orbRef = useRef<HTMLDivElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const container = containerRef.current;
        const orb = orbRef.current;
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!container || !orb || !video || !canvas) return;
        const context = canvas.getContext("2d");
        if (!context) return;

        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
        const poster = new Image();
        poster.src = ORB_POSTER;
        let raf = 0;
        let vfc = 0;
        let running = false;
        let width = 0;
        let height = 0;

        const draw = () => {
            const clientWidth = canvas.clientWidth;
            const clientHeight = canvas.clientHeight;
            if (!clientWidth || !clientHeight) return;
            const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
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

        const videoFrameCallbackSupported = typeof video.requestVideoFrameCallback === "function";
        const schedule = () => {
            if (!running) return;
            if (videoFrameCallbackSupported) {
                vfc = video.requestVideoFrameCallback(onVideoFrame);
                return;
            }
            raf = requestAnimationFrame(onVideoFrame);
        };
        const onVideoFrame = () => {
            if (!running) return;
            draw();
            schedule();
        };

        const start = () => {
            if (running || reduced.matches || document.hidden || !width || !height) return;
            running = true;
            void video.play().catch(() => {});
            schedule();
        };

        const stop = () => {
            running = false;
            cancelAnimationFrame(raf);
            raf = 0;
            if (vfc) video.cancelVideoFrameCallback(vfc);
            vfc = 0;
            video.pause();
        };

        const measure = () => {
            width = container.clientWidth;
            height = container.clientHeight;
            if (!width || !height) return;
            const size = Math.max(200, Math.min(1280, Math.min(width, height) * scale));
            orb.style.width = `${size}px`;
            orb.style.height = `${size}px`;
            orb.style.left = `${originX * width}px`;
            orb.style.top = `${originY * height}px`;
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
            poster.removeEventListener("load", draw);
            video.removeEventListener("loadeddata", draw);
            resizeObserver.disconnect();
            screenObserver.disconnect();
            document.removeEventListener("visibilitychange", onVisibility);
            reduced.removeEventListener("change", onMedia);
        };
    }, [originX, originY, scale]);

    return (
        <div ref={containerRef} className={cn("pointer-events-none absolute inset-0 overflow-visible", className)} aria-hidden="true">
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
