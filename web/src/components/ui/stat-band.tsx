"use client";

import { CountUp } from "@/components/ui/count-up";
import { cn } from "@/lib/utils";

export type StatBandItem = { label: string; value: number; pending?: boolean; accent?: boolean };

export function StatBand({ items, className }: { items: StatBandItem[]; className?: string }) {
    return (
        <section className={cn("grid grid-cols-2 border-y border-border/60 sm:grid-cols-4", className)} aria-label="统计概览">
            {items.map((item, index) => (
                <div
                    key={item.label}
                    className={cn(
                        "px-4 py-5 text-center",
                        index > 0 && "border-l border-border/60",
                        index === 2 && "max-sm:border-l-0 max-sm:border-t",
                        index === 3 && "max-sm:border-t",
                    )}
                >
                    <p className={cn("text-[clamp(20px,2.8vw,32px)] font-semibold tabular-nums", item.accent ? "text-brand-ink" : "text-foreground")}>
                        {item.pending ? "—" : <CountUp value={item.value} />}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">{item.label}</p>
                </div>
            ))}
        </section>
    );
}
