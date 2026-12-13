import { BookOpen, Building2, Clapperboard, FileText, GitBranch, History, ImagePlus, Images, Library, Maximize2, PenLine, Sparkles, Video, type LucideIcon } from "lucide-react";

export type NavigationToolSlug = "projects" | "works" | "history" | "publish" | "remix" | "image" | "video" | "workflows" | "comic" | "prompts" | "film" | "film/library" | "script" | "assets" | "asset-library" | "marketing";
export type NavigationTool = { slug: NavigationToolSlug; label: string; icon: LucideIcon };
export type NavigationGroup = { label?: string; items: NavigationTool[] };
export type NavigationSection = NavigationTool | { label: string; icon: LucideIcon; groups: NavigationGroup[] };

export const quickTools: NavigationTool[] = [
    { slug: "image", label: "AI 生图", icon: ImagePlus },
    { slug: "video", label: "AI 视频", icon: Video },
];

export const navigationSections: NavigationSection[] = [
    {
        label: "创作空间", icon: Maximize2,
        groups: [{ items: [
            { slug: "projects", label: "我的项目", icon: Maximize2 },
            { slug: "works", label: "我的作品", icon: Images },
            { slug: "history", label: "生成历史", icon: History },
            { slug: "publish", label: "发布管理", icon: PenLine },
        ] }],
    },
    { slug: "remix", label: "营销创作", icon: Sparkles },
    {
        label: "影视创作", icon: Clapperboard,
        groups: [{ items: [
            { slug: "script", label: "剧本创作", icon: PenLine },
            { slug: "film", label: "影视制作", icon: Clapperboard },
            { slug: "comic", label: "漫画创作", icon: BookOpen },
        ] }],
    },
    {
        label: "AI 工具", icon: Sparkles,
        groups: [{ items: [...quickTools, { slug: "workflows", label: "工作流", icon: GitBranch }] }],
    },
    {
        label: "资产中心", icon: Images,
        groups: [
            { label: "客户资料", items: [{ slug: "marketing", label: "品牌知识库", icon: Building2 }] },
            { label: "创作资源", items: [
                { slug: "assets", label: "我的素材", icon: Images },
                { slug: "asset-library", label: "公共素材库", icon: Library },
                { slug: "prompts", label: "提示词库", icon: FileText },
            ] },
            { label: "专业资产", items: [{ slug: "film/library", label: "角色与场景库", icon: Library }] },
        ],
    },
];

export function navigationSectionTools(section: NavigationSection): NavigationTool[] {
    return "groups" in section ? section.groups.flatMap((group) => group.items) : [section];
}
