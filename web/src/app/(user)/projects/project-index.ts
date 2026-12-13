import type { CanvasProjectDomain } from "../canvas/types";

export const projectKinds = {
    canvas: { label: "自由画布", base: "/canvas" },
    film: { label: "影视", base: "/film/studio" },
    comic: { label: "漫画", base: "/comic/studio" },
    script: { label: "剧本", base: "/script" },
};

type Summary = { id: string; title: string; updatedAt: string };

export function projectIndex<T extends Summary & { domain?: CanvasProjectDomain }>(projects: T[], scripts: Summary[]) {
    const entry = (item: Summary, kind: keyof typeof projectKinds, canvas?: T) => ({
        kind, canvas, title: item.title, updatedAt: item.updatedAt, href: `${projectKinds[kind].base}/${item.id}`,
    });
    return [...projects.map(p => entry(p, p.domain ?? "canvas", p)), ...scripts.map(p => entry(p, "script"))]
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}
