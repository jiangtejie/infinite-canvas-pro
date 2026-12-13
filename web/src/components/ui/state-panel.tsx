"use client";

import type { ReactNode } from "react";
import { Spin } from "antd";
import { AlertCircle, Inbox, RotateCcw } from "lucide-react";

import { cn } from "@/lib/utils";

export function ProjectArt({ kind }: { kind: "film" | "comic" | "script" }) {
    return (
        <svg aria-hidden viewBox="0 0 180 104" className="h-24 w-auto text-brand-ink" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
            <ellipse cx="90" cy="92" rx="68" ry="5" fill="currentColor" opacity=".08" stroke="none" />
            <path d="M18 38h10m-5-5v10m126 21h8m-4-4v8M139 14v8m-4-4h8" opacity=".5" />
            {kind === "film" && <g transform="rotate(-5 90 57)">
                <rect x="43" y="36" width="94" height="53" rx="4" fill="var(--card)" />
                <path d="M43 48h94M51 68h78M77 68v15m26-15v15M51 58h41" opacity=".6" />
                <path d="M43 36v-11l92-15v11z" fill="var(--brand-soft)" />
                <path d="M57 25l7 5m15-9 7 5m15-8 7 5m12-8 7 5M57 45l6-6m16 6 6-6m16 6 6-6m14 6 6-6" strokeWidth="4" />
            </g>}
            {kind === "comic" && <g transform="rotate(6 90 52)">
                <rect x="56" y="13" width="63" height="79" rx="3" transform="rotate(-16 87 52)" fill="var(--card)" opacity=".65" />
                <rect x="61" y="9" width="63" height="79" rx="3" fill="var(--card)" />
                <path d="M67 15h51v24L67 49zM67 54l19-4v32H67zM91 49l27-5v38H91z" fill="var(--brand-soft)" />
                <path d="M68 42l14-15 9 8 8-6 12 10M96 72l13-21m-7 25 12-18M73 62h7m-7 5h4" />
                <circle cx="106" cy="23" r="4" fill="currentColor" />
            </g>}
            {kind === "script" && <g transform="rotate(-7 90 52)">
                <rect x="57" y="12" width="62" height="78" rx="3" fill="var(--brand-soft)" />
                <path d="M62 8h46l15 15v62H62zM108 8v15h15" fill="var(--card)" />
                <path d="M57 23h10m-10 13h10m-10 13h10m-10 13h10m-10 13h10M76 24h22M76 36h36M76 42h29m-29 12h36M76 60h24m-24 6h20" />
                <path d="M105 78l3-10 32-32 7 7-32 32zM108 68l7 7" fill="var(--card)" />
            </g>}
        </svg>
    );
}

export function EmptyState({ title, description, action, icon, illustration, className }: {
    illustration?: ReactNode;
    title: string;
    description?: string;
    action?: ReactNode;
    icon?: ReactNode;
    className?: string;
}) {
    return (
        <div className={cn("flex flex-col items-center justify-center px-6 py-20 text-center", className)}>
            {illustration ? <div className="mb-4">{illustration}</div> : (
                <div className="relative mb-6">
                    <div aria-hidden className="absolute -inset-3 rounded-[18px] border border-dashed border-border/70" />
                    <div className="relative grid size-14 place-items-center rounded-[10px] border border-border bg-card text-foreground/70 shadow-[inset_0_1px_0_var(--glass-highlight)]">
                        {icon ?? <Inbox className="size-6" />}
                    </div>
                </div>
            )}
            <div className="flex items-center justify-center gap-2">
                <span aria-hidden className="signal-dot" />
                <p className="text-sm font-medium tracking-tight text-foreground">{title}</p>
            </div>
            {description ? <p className="mt-2 max-w-sm text-xs leading-6 text-muted-foreground">{description}</p> : null}
            {action ? <div className="mt-6">{action}</div> : null}
        </div>
    );
}

export function LoadingState({ label = "正在加载...", className, layout }: { label?: string; className?: string; layout?: "wide" | "comic" | "script" }) {
    if (layout) {
        const script = layout === "script";
        return (
            <div role="status" className={cn("relative grid overflow-hidden xl:grid-cols-3", script ? "gap-3 md:grid-cols-2" : "gap-4 sm:grid-cols-2", className)}>
                <span className="sr-only">{label}</span>
                {[0, 1, 2].map((index) => (
                    <div key={index} aria-hidden className={cn("overflow-hidden rounded-xl border border-border bg-card", index === 2 && "hidden xl:block")}>
                        {!script && <div className={cn("bg-muted", layout === "comic" ? "aspect-[5/3]" : "aspect-[2/1]")} />}
                        <div className={script ? "space-y-4 border-l-4 border-brand/20 p-6" : "space-y-3 p-4"}>
                            <div className="h-3 w-1/2 rounded bg-foreground/10" />
                            {script && <div className="h-2 w-5/6 rounded bg-muted" />}
                            <div className="h-2 w-1/3 rounded bg-foreground/5" />
                        </div>
                    </div>
                ))}
                <span aria-hidden className="pending-sweep pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-brand/5 to-transparent motion-reduce:hidden" />
            </div>
        );
    }
    return (
        <div className={cn("flex min-h-40 flex-col items-center justify-center gap-4 text-xs tracking-[0.12em] text-muted-foreground uppercase", className)}>
            <Spin />
            <span className="font-mono">{label}</span>
        </div>
    );
}

export function ErrorState({ title = "加载失败", description, detail, onRetry, className }: {
    title?: string;
    description?: string;
    detail?: string;
    onRetry?: () => void;
    className?: string;
}) {
    return (
        <div role="alert" className={cn("flex flex-col items-center justify-center px-6 py-20 text-center", className)}>
            <div className="grid size-12 place-items-center rounded-[10px] border border-destructive/30 bg-destructive/8 text-destructive">
                <AlertCircle className="size-6" aria-hidden />
            </div>
            <p className="mt-4 text-sm font-medium text-foreground">{title}</p>
            {description ? <p className="mt-2 max-w-md text-xs leading-6 text-muted-foreground">{description}</p> : null}
            {detail && detail !== description ? (
                <details className="mt-3 w-full max-w-md text-left">
                    <summary className="cursor-pointer font-mono text-[11px] tracking-wide text-muted-foreground uppercase">查看详情</summary>
                    <pre className="thin-scrollbar mt-2 max-h-48 overflow-auto rounded-md border border-border bg-muted p-3 text-xs whitespace-pre-wrap text-foreground">{detail}</pre>
                </details>
            ) : null}
            {onRetry ? (
                <button type="button" className="mt-5 inline-flex h-9 items-center gap-2 rounded-md border border-border bg-card px-4 text-xs font-medium text-foreground transition hover:border-brand/60 hover:bg-accent" onClick={onRetry}>
                    <RotateCcw className="size-3.5" aria-hidden />
                    重试
                </button>
            ) : null}
        </div>
    );
}
