export type ComposerToolbarMode = "full" | "compact" | "expanded";

export function getComposerToolbarMode(homeMode: boolean, homeSettingsOpen: boolean): ComposerToolbarMode {
    if (!homeMode) return "full";
    return homeSettingsOpen ? "expanded" : "compact";
}
