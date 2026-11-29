export type CanvasColorTheme = "light" | "dark";
export type CanvasBackgroundMode = "dots" | "lines" | "blank";

/* 画布与站点共用一套中性色：深色是石墨黑，浅色是纸白，选中强调为香槟。 */
export const canvasThemes = {
    light: {
        canvas: {
            background: "#f3f2ed",
            dot: "rgba(60,57,51,.22)",
            line: "rgba(60,57,51,.09)",
            guideStroke: "#1c1b18",
            selectionStroke: "#7d5f2a",
            selectionFill: "rgba(125,95,42,.08)",
            selectionSoft: "rgba(125,95,42,.18)",
            /** 视口四角压暗色，制造纵深。 */
            vignette: "rgba(60,57,51,.10)",
            /** 视口中心环境光色。 */
            ambient: "rgba(255,255,255,.5)",
            /** 静态噪点纹理透明度。 */
            grain: 0.02,
            /** 网格基础透明度（随缩放再衰减）。 */
            gridOpacity: 0.30,
        },
        node: {
            label: "#57534e",
            fill: "#eceae4",
            panel: "#fbfaf7",
            stroke: "#dcd9d1",
            activeStroke: "#7d5f2a",
            placeholder: "#8a8479",
            text: "#292524",
            muted: "#78716c",
            faint: "#a8a29e",
        },
        toolbar: {
            panel: "rgba(251,250,247,.96)",
            border: "#dcd9d1",
            item: "#57534e",
            itemHover: "#eceae4",
            activeBg: "#efece4",
            activeText: "#292524",
            /** 面板左上角香槟顶光。 */
            sheen: "radial-gradient(120% 70% at 0% 0%, rgba(125,95,42,.06), transparent 55%)",
            /** 内凹底（搜索框、分段器）。 */
            well: "rgba(60,57,51,.05)",
        },
        shadow: {
            /** 菜单等浮层投影。 */
            float: "0 12px 32px rgba(28,25,23,.24)",
            /** 底部工具条/缩放条投影（不含顶部高光）。 */
            panel: "0 16px 40px rgba(28,25,23,.12)",
            /** 节点 hover：贴地接触影 + 扩散环境影。 */
            nodeHover: "0 2px 6px rgba(28,25,23,.08), 0 16px 40px rgba(28,25,23,.14)",
            /** 关联节点环境影。 */
            nodeRelated: "0 18px 48px rgba(28,25,23,.14)",
        },
    },
    dark: {
        canvas: {
            background: "#0d0e0e",
            dot: "rgba(236,236,232,.16)",
            line: "rgba(236,236,232,.07)",
            guideStroke: "#ecece9",
            selectionStroke: "#e6cf98",
            selectionFill: "rgba(230,207,152,.10)",
            selectionSoft: "rgba(230,207,152,.24)",
            vignette: "rgba(0,0,0,.44)",
            ambient: "rgba(230,207,152,.05)",
            grain: 0.02,
            gridOpacity: 0.55,
        },
        node: {
            label: "#d6d3d1",
            fill: "#1b1c1b",
            panel: "#141515",
            stroke: "#3a3b37",
            activeStroke: "#e6cf98",
            placeholder: "#a8a29e",
            text: "#f5f4f0",
            muted: "#d6d3d1",
            faint: "#78716c",
        },
        toolbar: {
            panel: "rgba(20,21,20,.92)",
            border: "#34352f",
            item: "#d6d3d1",
            itemHover: "#1b1c1b",
            activeBg: "#2a2b26",
            activeText: "#f5f4f0",
            sheen: "radial-gradient(120% 70% at 0% 0%, rgba(230,207,152,.07), transparent 55%)",
            well: "rgba(0,0,0,.24)",
        },
        shadow: {
            float: "0 12px 32px rgba(0,0,0,.32)",
            panel: "0 18px 45px rgba(0,0,0,.36)",
            nodeHover: "0 2px 6px rgba(0,0,0,.5), 0 18px 44px rgba(0,0,0,.45)",
            nodeRelated: "0 18px 48px rgba(0,0,0,.4)",
        },
    },
} as const;

export type CanvasTheme = (typeof canvasThemes)[CanvasColorTheme];
