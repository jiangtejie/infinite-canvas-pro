export {};

declare global {
    /** desktop/preload.js 通过 contextBridge 暴露的窗口控制；普通浏览器中不存在。 */
    interface DesktopWindowBridge {
        minimize: () => void;
        toggleMaximize: () => void;
        close: () => void;
        isMaximized: () => Promise<boolean>;
        onMaximizedChange: (listener: (maximized: boolean) => void) => () => void;
    }

    interface Window {
        desktopWindow?: DesktopWindowBridge;
    }
}
