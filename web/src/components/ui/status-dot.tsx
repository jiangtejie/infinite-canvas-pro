import { cn } from "@/lib/utils";

const TONES = {
    brand: "bg-brand shadow-[0_0_8px_var(--brand)]",
    green: "bg-green shadow-[0_0_8px_var(--green)]",
    red: "bg-red shadow-[0_0_8px_var(--red)]",
    cyan: "bg-cyan shadow-[0_0_8px_var(--cyan)]",
    rose: "bg-rose shadow-[0_0_8px_var(--rose)]",
    muted: "bg-muted-foreground/50",
} as const;

export type StatusTone = keyof typeof TONES;

export function StatusDot({ tone = "muted", pulse = false, className }: { tone?: StatusTone; pulse?: boolean; className?: string }) {
    return <span aria-hidden className={cn("inline-block size-1.5 shrink-0 rounded-full", TONES[tone], pulse && "motion-safe:animate-pulse", className)} />;
}
