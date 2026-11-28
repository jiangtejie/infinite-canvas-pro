"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Copy, Minus, Square, X } from "lucide-react";

import { cn } from "@/lib/utils";

/** 桌面版无边框窗口的最小化 / 最大化 / 关闭；普通浏览器里没有 window.desktopWindow，不渲染。 */
export function DesktopWindowControls({ className, style }: { className?: string; style?: CSSProperties }) {
    const [bridge, setBridge] = useState<DesktopWindowBridge | null>(null);
    const [maximized, setMaximized] = useState(false);

    useEffect(() => {
        const api = window.desktopWindow;
        if (!api) return;
        setBridge(api);
        let active = true;
        void api.isMaximized()
            .then((value) => {
                if (active) setMaximized(value);
            })
            .catch(() => undefined);
        const dispose = api.onMaximizedChange((value) => {
            if (active) setMaximized(value);
        });
        return () => {
            active = false;
            dispose?.();
        };
    }, []);

    if (!bridge) return null;

    return (
        <div data-no-drag className={cn("flex shrink-0 items-center gap-0.5", className)} style={style}>
            <WindowButton label="最小化" onClick={() => bridge.minimize()}><Minus className="size-4" /></WindowButton>
            <WindowButton label={maximized ? "还原" : "最大化"} onClick={() => bridge.toggleMaximize()}>{maximized ? <Copy className="size-3.5" /> : <Square className="size-3.5" />}</WindowButton>
            <WindowButton label="关闭" danger onClick={() => bridge.close()}><X className="size-4" /></WindowButton>
        </div>
    );
}

function WindowButton({ label, danger = false, onClick, children }: { label: string; danger?: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            className={cn(
                "grid size-8 place-items-center rounded-md text-current opacity-70 transition hover:bg-black/5 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 dark:hover:bg-white/10",
                danger && "hover:bg-red-500! hover:text-white!",
            )}
            onClick={() => onClick()}
        >
            {children}
        </button>
    );
}
