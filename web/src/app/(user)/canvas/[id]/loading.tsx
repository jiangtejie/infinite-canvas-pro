import { DesktopWindowFallback } from "@/components/layout/desktop-window-fallback";
import { LoadingState } from "@/components/ui/state-panel";

export default function IdLoading() {
    return (
        <>
            <DesktopWindowFallback />
            <LoadingState className="h-full" label="正在加载画布..." />
        </>
    );
}
