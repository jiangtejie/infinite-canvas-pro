const { contextBridge, ipcRenderer } = require("electron");

const maximizeListeners = new Set();

ipcRenderer.on("desktop-window:maximized", (_event, maximized) => {
  for (const listener of [...maximizeListeners]) {
    try { listener(Boolean(maximized)); } catch {}
  }
});

contextBridge.exposeInMainWorld("desktopWindow", {
  minimize: () => ipcRenderer.send("desktop-window:minimize"),
  toggleMaximize: () => ipcRenderer.send("desktop-window:toggle-maximize"),
  close: () => ipcRenderer.send("desktop-window:close"),
  isMaximized: () => ipcRenderer.invoke("desktop-window:is-maximized"),
  onMaximizedChange: (listener) => {
    if (typeof listener !== "function") return () => {};
    maximizeListeners.add(listener);
    return () => {
      maximizeListeners.delete(listener);
    };
  },
});

const markDesktopShell = () => {
  document.documentElement.dataset.desktopShell = "true";
};
if (document.readyState === "loading") window.addEventListener("DOMContentLoaded", markDesktopShell);
else markDesktopShell();
