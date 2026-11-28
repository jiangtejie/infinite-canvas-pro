import { DesktopWindowControls } from "@/components/layout/desktop-window-controls";

/** 404 / 错误 / 画布加载等没有顶栏的页面，给无边框窗口保留拖动区和三键。 */
export function DesktopWindowFallback() {
    return (
        <>
            <div data-desktop-drag="fallback" className="desktop-window-drag-strip" aria-hidden />
            <div className="desktop-window-fallback fixed right-2 top-14 z-[2000] text-foreground">
                <DesktopWindowControls />
            </div>
        </>
    );
}
