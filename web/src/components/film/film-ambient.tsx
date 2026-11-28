"use client";

import { BrandAura } from "@/components/ui/brand-aura";
import { cn } from "@/lib/utils";

/** 影视模块的环境层：CSS 品牌光场 + 移动高光。内容需压在它上面。 */
export function FilmAmbient({ className }: { className?: string }) {
    return (
        <div aria-hidden className={cn("pointer-events-none absolute inset-0 overflow-hidden", className)}>
            <BrandAura className="brand-aura opacity-50" />
            <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand/25 to-transparent" />
            <div className="absolute -right-24 top-[-20%] size-80 rounded-full bg-brand/[0.045] blur-3xl" />
            <div className="absolute inset-0" style={{ backgroundImage: "radial-gradient(ellipse at 50% 0%, color-mix(in oklch, var(--brand) 5%, transparent), transparent 60%)" }} />
        </div>
    );
}
