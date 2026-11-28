import type { ThemeConfig } from "antd";
import { theme as antdTheme } from "antd";
import { appFontFamily } from "@/lib/app-font";

/* antd 算法色需要具体色值；这里保持与 globals.css 石墨香槟配色一致的固定适配色。 */
const neutral = {
    light: {
        primary: "#7d5f2a",
        primaryHover: "#6b5022",
        primaryText: "#f7f6f2",
        link: "#7d5f2a",
        linkHover: "#5f471d",
        menuBg: "#f4f2ec",
        menuText: "#1c1b18",
        selectActiveBg: "#f4f2ec",
        selectSelectedBg: "#efece4",
        selectText: "#1c1b18",
        tableSelectedBg: "rgba(201, 164, 95, 0.16)",
        tableSelectedHoverBg: "rgba(201, 164, 95, 0.22)",
    },
    dark: {
        primary: "#e6cf98",
        primaryHover: "#f2e3bd",
        primaryText: "#161716",
        link: "#e6cf98",
        linkHover: "#f2e3bd",
        menuBg: "#222321",
        menuText: "#ecece9",
        selectActiveBg: "#222321",
        selectSelectedBg: "#2a2b27",
        selectText: "#ecece9",
        tableSelectedBg: "rgba(230, 207, 152, 0.12)",
        tableSelectedHoverBg: "rgba(230, 207, 152, 0.18)",
    },
};

export function getAntThemeConfig(dark: boolean): ThemeConfig {
    const color = dark ? neutral.dark : neutral.light;

    return {
        algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        cssVar: { key: dark ? "infinite-canvas-dark" : "infinite-canvas-light" },
        token: {
            colorPrimary: color.primary,
            colorPrimaryHover: color.primaryHover,
            colorInfo: color.primary,
            colorLink: color.link,
            colorLinkHover: color.linkHover,
            colorLinkActive: color.link,
            colorTextLightSolid: color.primaryText,
            colorBgElevated: dark ? "#171818" : "#fbfaf7",
            ...(dark ? { colorTextSecondary: "#b3b3b3", colorTextTertiary: "#9e9e9e", colorTextPlaceholder: "#9a9a9a" } : {}),
            fontFamily: appFontFamily,
            borderRadius: 10,
            borderRadiusLG: 14,
            borderRadiusSM: 6,
            controlHeight: 34,
        },
        components: {
            Button: {
                primaryColor: color.primaryText,
                primaryShadow: "none",
                defaultShadow: "none",
                fontWeight: 500,
                borderRadius: 10,
            },
            Modal: {
                borderRadiusLG: 18,
            },
            Drawer: {
                borderRadiusLG: 18,
            },
            Input: {
                borderRadius: 10,
            },
            Tag: {
                borderRadiusSM: 6,
                defaultBg: dark ? "rgba(236, 236, 233, 0.06)" : "rgba(28, 27, 24, 0.04)",
                defaultColor: dark ? "#d6d3d1" : "#57534e",
            },
            Menu: {
                itemActiveBg: color.menuBg,
                itemHoverBg: color.menuBg,
                itemSelectedBg: color.menuBg,
                itemSelectedColor: color.menuText,
                darkItemHoverBg: neutral.dark.menuBg,
                darkItemSelectedBg: neutral.dark.menuBg,
                darkItemSelectedColor: neutral.dark.menuText,
            },
            Select: {
                borderRadius: 10,
                optionActiveBg: color.selectActiveBg,
                optionSelectedBg: color.selectSelectedBg,
                optionSelectedColor: color.selectText,
            },
            Table: {
                rowSelectedBg: color.tableSelectedBg,
                rowSelectedHoverBg: color.tableSelectedHoverBg,
            },
        },
    };
}
