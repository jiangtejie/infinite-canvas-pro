"use client";

import { useEffect, useRef, useState } from "react";

export function CountUp({ value, className, suffix = "" }: { value: number; className?: string; suffix?: string }) {
    const [display, setDisplay] = useState(0);
    const previous = useRef(0);
    const displayRef = useRef(0);

    useEffect(() => {
        const target = Number.isFinite(value) ? value : 0;
        const from = previous.current;
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || from === target) {
            displayRef.current = target;
            previous.current = target;
            setDisplay(target);
            return;
        }
        let raf = 0;
        const start = performance.now();
        const run = (now: number) => {
            const progress = Math.min(1, (now - start) / 1000);
            const eased = 1 - Math.pow(1 - progress, 3);
            const next = from + (target - from) * eased;
            displayRef.current = next;
            setDisplay(next);
            if (progress < 1) raf = requestAnimationFrame(run);
            else previous.current = target;
        };
        raf = requestAnimationFrame(run);
        return () => {
            cancelAnimationFrame(raf);
            previous.current = displayRef.current;
        };
    }, [value]);

    return (
        <>
            <span className={className} aria-hidden="true">
                {Math.round(display).toLocaleString("zh-CN")}
                {suffix}
            </span>
            <span className="sr-only">{Math.round(Number.isFinite(value) ? value : 0).toLocaleString("zh-CN")}{suffix}</span>
        </>
    );
}
