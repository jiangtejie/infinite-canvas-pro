"use client";

import { useId } from "react";
import { CountUp } from "@/components/ui/count-up";
import { cn } from "@/lib/utils";

export function RingProgress({ value, label, size = 112, className }: { value: number; label?: string; size?: number; className?: string }) {
    const gradientId = useId().replaceAll(":", "");
    const safe = Number.isFinite(value) ? value : 0;
    const clamped = Math.max(0, Math.min(100, safe));
    const radius = (size - 14) / 2;
    const circumference = 2 * Math.PI * radius;
    return (
        <div className={cn("relative grid place-items-center", className)} style={{ width: size, height: size }} role="img" aria-label={`${label ? `${label} ` : ""}${Math.round(clamped)}%`}>
            <svg width={size} height={size} className="-rotate-90">
                <defs>
                    <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
                        <stop stopColor="var(--brand)" />
                        <stop offset="1" stopColor="var(--brand-strong)" />
                    </linearGradient>
                </defs>
                <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--border)" strokeWidth={9} />
                <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={`url(#${gradientId})`} strokeWidth={9} strokeLinecap={clamped > 0 ? "round" : "butt"} strokeDasharray={circumference} strokeDashoffset={circumference * (1 - clamped / 100)} className="transition-[stroke-dashoffset] duration-[900ms] ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none" style={{ filter: "drop-shadow(0 0 6px color-mix(in oklch, var(--brand) 40%, transparent))" }} />
            </svg>
            <div className="absolute inset-0 grid place-content-center text-center">
                <span className="text-2xl font-semibold tabular-nums"><CountUp value={clamped} suffix="%" /></span>
                {label ? <span className="mt-0.5 text-[10px] text-muted-foreground">{label}</span> : null}
            </div>
        </div>
    );
}
