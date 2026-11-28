"use client";

import { Copy } from "lucide-react";
import type { ReactNode } from "react";
import { Button, Tag } from "antd";

import { RemoteImage } from "@/components/ui/remote-image";
import { formatPromptDate, type Prompt } from "@/services/api/prompts";

export function PromptCard({
    item,
    index,
    onOpen,
    onCopy,
    actionLabel = "复制",
    actionIcon = <Copy className="size-3.5" />,
    actionType = "text",
    extraAction,
}: {
    item: Prompt;
    index?: number;
    onOpen: () => void;
    onCopy: () => void;
    actionLabel?: string;
    actionIcon?: ReactNode;
    actionType?: "text" | "primary";
    extraAction?: ReactNode;
}) {
    return (
        <article className="surface-card group relative flex h-full flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground">
            <button type="button" className="relative block aspect-[4/3] w-full cursor-pointer overflow-hidden bg-muted/50 text-left" onClick={onOpen} aria-label={`查看 ${item.title}`}>
                <RemoteImage src={item.coverUrl} alt={item.title} className="size-full" imgClassName="transition-transform duration-500 group-hover:scale-[1.03]" />
                <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[color-mix(in_oklch,var(--brand-contrast)_75%,transparent)] to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
                {typeof index === "number" ? (
                    <span className="absolute left-2.5 top-2.5 z-10 rounded-[4px] border border-brand/30 bg-[var(--brand-contrast)]/75 px-1.5 font-mono text-[10px] leading-5 text-brand-strong backdrop-blur" aria-hidden>
                        #{String(index + 1).padStart(2, "0")}
                    </span>
                ) : null}
                <span className="absolute right-2.5 top-2.5 z-10 inline-flex h-5 max-w-[70%] items-center truncate rounded-[3px] border border-mint/35 bg-[var(--brand-contrast)]/70 px-1.5 font-mono text-[10px] tracking-[0.1em] text-mint uppercase backdrop-blur">
                    {item.category || "未分类"}
                </span>
                <span className="absolute bottom-2.5 right-2.5 rounded-[3px] bg-black/45 px-1 font-mono text-[10px] tracking-[0.1em] text-white/80 tabular-nums backdrop-blur">{formatPromptDate(item.updatedAt)}</span>
            </button>
            <div className="flex flex-1 flex-col gap-3 p-4">
                <button type="button" className="cursor-pointer text-left" onClick={onOpen}>
                    <h2 className="line-clamp-1 text-sm font-medium text-foreground">{item.title}</h2>
                    <p className="mt-1.5 line-clamp-2 text-[11px] leading-5 text-muted-foreground">{item.prompt}</p>
                </button>
                <div className="flex flex-wrap gap-1.5">
                    {item.tags.slice(0, 3).map((tag) => (
                        <Tag key={tag} className="!m-0 !rounded-[3px] !text-[10px]">
                            {tag}
                        </Tag>
                    ))}
                </div>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
                    <span className="font-mono text-[10px] tracking-[0.12em] text-muted-foreground/70 uppercase">{item.tags[0] || "PROMPT"}</span>
                    <div className="flex shrink-0 items-center gap-1">
                        {extraAction}
                        <Button type={actionType} size="small" icon={actionIcon} onClick={onCopy}>
                            {actionLabel}
                        </Button>
                    </div>
                </div>
            </div>
            <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-brand/50 opacity-0 transition-opacity group-hover:opacity-100" />
        </article>
    );
}
