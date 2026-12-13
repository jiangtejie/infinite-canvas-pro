import { seriesSafeFilePart, seriesZipName } from "@/components/workflows/series-delivery";
import type { Work } from "@/lib/remix-works";
import type { ReferenceImage } from "@/types/image";

const kindLabels: Record<Work["kind"], string> = { graphic: "图文", series: "系列", image: "单图" };

export const workKindFilters = [
    { value: "all" as const, label: "全部" },
    ...(Object.entries(kindLabels) as [Work["kind"], string][]).map(([value, label]) => ({ value, label })),
];

export type WorkKindFilter = (typeof workKindFilters)[number]["value"];

export function workKindLabel(kind: Work["kind"]) {
    return kindLabels[kind];
}

const sourceLabels: Record<NonNullable<Work["source"]>["type"], string> = { canvas: "画布", workflow: "系列", image: "单图" };

/** 作品来源标题：优先定稿时的来源名称，其次项目名，最后按来源类型兜底。 */
export function workSourceLabel(work: Pick<Work, "source" | "projectTitle">) {
    return work.source?.title || work.projectTitle || (work.source ? `${sourceLabels[work.source.type]}来源` : "本机作品");
}

/** 定稿下载：补零序号 + 安全标题 + 实际图片扩展名，顺序与作品图片一致。 */
export function workImageFileName(index: number, title: string, mimeType = "image/png") {
    return seriesZipName(index, title, mimeType);
}

/** 单图作品下载：只用净化后的作品标题，不加补零序号，扩展名沿用定稿规则。 */
export function workSingleFileName(title: string, mimeType = "image/png") {
    return workImageFileName(0, title, mimeType).replace(/^\d{2}-/, "");
}

export function workZipFileName(title: string) {
    return `${seriesSafeFilePart(title || "作品")}.zip`;
}

export function workZipEntries(work: Pick<Work, "title" | "images">) {
    return work.images.map((data, index) => ({ name: workImageFileName(index, work.title, data.type), data }));
}

export function workVersionLabel(work: Pick<Work, "version">) {
    return `v${work.version}`;
}

export function workLineageSummary(versions: Pick<Work, "id" | "version">[], currentId: string) {
    const current = versions.find(work => work.id === currentId);
    return current && versions.length > 1 ? `共 ${versions.length} 个版本 · 当前 v${current.version}` : "";
}

export function workParentVersion(versions: Work[], work: Pick<Work, "parentId">) {
    return work.parentId ? versions.find(item => item.id === work.parentId) : undefined;
}

/** 仅图文作品支持现有发布流程；游客没有账号发布能力。 */
export function canPublishWork(work: Pick<Work, "kind">, loggedIn: boolean) {
    return loggedIn && work.kind === "graphic";
}

/**
 * 来源缺失提示：只看得到本机画布项目缓存和本机系列运行，云端或其他设备的来源不在判断范围内，
 * 因此只说明本机没找到，不断言已被删除。
 */
export function workMissingSourceText(work: Pick<Work, "kind">) {
    return work.kind === "series" ? "本机未找到系列模板，仍可下载" : "本机未找到原画布项目，仍可下载";
}

/** 系列运行每个模板只有一个运行槽：继续创作只会打开模板当前运行，不会恢复历史版本。 */
export function seriesOpensCurrentRun(work: Pick<Work, "kind" | "version">, versions: Pick<Work, "version">[]) {
    return work.kind === "series" && versions.some(version => version.version > work.version);
}

/** 继续创作入口：图文回画布项目，系列回运行器，单图回图片工作台继续修改。 */
export function continueTarget(work: Pick<Work, "kind" | "id" | "projectId" | "source">) {
    if (work.kind === "graphic") return `/canvas/${encodeURIComponent(work.projectId)}`;
    if (work.kind === "series") return `/workflows?seriesWorkflow=${encodeURIComponent(work.source?.id || work.projectId)}`;
    return `/image?work=${encodeURIComponent(work.id)}`;
}

/** 作品首图作为单图继续创作的参考图；dataUrl 由调用方从 Blob 转换。 */
export function workReferenceImage(work: Pick<Work, "id" | "title" | "images">, dataUrl: string): ReferenceImage {
    return { id: `work:${work.id}`, name: work.title || "作品图片", type: work.images[0]?.type || "image/png", dataUrl };
}
