"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button } from "antd";
import { BookOpen, Library, Plus, Upload } from "lucide-react";
import { saveAs } from "file-saver";

import { PageHeader } from "@/components/ui/page-header";
import { StatBand } from "@/components/ui/stat-band";
import { EmptyState, LoadingState } from "@/components/ui/state-panel";
import { CanvasDeleteProjectsDialog } from "../canvas/components/canvas-delete-projects-dialog";
import { CanvasProjectCard } from "../canvas/components/canvas-project-card";
import { useCanvasStore, type CanvasProject } from "../canvas/stores/use-canvas-store";
import { comicCanvasProjects } from "../canvas/utils/canvas-project-domain";
import { comicProjectCardSummary } from "../canvas/utils/comic-book-state";
import { parseComicCanvasProjectBackup, serializeComicCanvasProject } from "../canvas/[id]/lib/comic-canvas-backup";
import { ComicCreateDialog } from "./components/comic-create-dialog";

export default function ComicListPage() {
    const router = useRouter();
    const { message } = App.useApp();
    const hydrated = useCanvasStore((state) => state.hydrated);
    const projects = useCanvasStore((state) => state.projects);
    const importProject = useCanvasStore((state) => state.importProject);
    const importInputRef = useRef<HTMLInputElement>(null);
    const [createOpen, setCreateOpen] = useState(false);
    const ordered = useMemo(() => [...comicCanvasProjects(projects)].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)), [projects]);
    const totals = useMemo(() => ordered.reduce((acc, project) => {
        const loaded = project.loaded !== false;
        const summary = project.summary?.comic;
        const local = loaded ? comicProjectCardSummary(project) : null;
        return {
            pages: acc.pages + (local ? local.pageCount : summary?.pages ?? 0),
            composed: acc.composed + (local ? local.composedCount : summary?.composed ?? 0),
            missing: acc.missing + (local ? local.missingCount : summary?.missing ?? 0),
        };
    }, { pages: 0, composed: 0, missing: 0 }), [ordered]);
    const create = () => setCreateOpen(true);
    const exportComic = async (project: CanvasProject) => {
        const full = project.loaded === false ? await useCanvasStore.getState().loadProject(project.id) : project;
        if (!full || full.loaded === false) {
            message.error("漫画项目加载失败，请重试");
            return;
        }
        saveAs(new Blob([serializeComicCanvasProject(full)], { type: "application/json" }), `${full.title || "漫画项目"}.json`);
        message.success("漫画项目备份已导出");
    };
    const importComic = async (file: File) => {
        try {
            const backup = parseComicCanvasProjectBackup(await file.text());
            const id = importProject(backup);
            message.success(`已导入「${backup.title}」`);
            router.push(`/comic/studio/${id}`);
        } catch (error) {
            message.error(error instanceof Error ? error.message : "导入失败");
        }
    };

    return (
        <main className="min-h-0 flex-1 overflow-y-auto bg-transparent text-foreground">
            <div className="page-shell flex flex-col gap-7 py-10 sm:py-12">
                <PageHeader
                    eyebrow="创作工作台"
                    title="漫画"
                    description="写一句想法，AI 生成企划、角色、分镜与成页；你只需要通过方案和成页两次审核。"
                    meta={<span className="chip chip-brand inline-flex items-center gap-1.5"><BookOpen className="size-3" />{ordered.length} 个项目</span>}
                    actions={
                        <>
                            <Button href="/comic/library" icon={<Library className="size-4" />}>角色与场景库</Button>
                            <Button icon={<Upload className="size-4" />} onClick={() => importInputRef.current?.click()}>导入备份</Button>
                            <input ref={importInputRef} type="file" accept="application/json,.json" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void importComic(file); }} />
                            <Button type="primary" icon={<Plus className="size-4" />} onClick={create}>新建漫画</Button>
                        </>
                    }
                />
                <StatBand
                    items={[
                        { label: "项目", value: ordered.length, pending: !hydrated },
                        { label: "页", value: totals.pages, pending: !hydrated },
                        { label: "已合成", value: totals.composed, pending: !hydrated },
                        { label: "缺页", value: totals.missing, accent: totals.missing > 0, pending: !hydrated },
                    ]}
                />
                {!hydrated ? <LoadingState label="正在加载漫画项目" /> : null}
                {hydrated && !ordered.length ? (
                    <EmptyState
                        title="还没有漫画项目"
                        description="写一句想法，AI 会先出整本方案；方案通过后自动排版、出图与贴字。"
                        icon={<BookOpen className="size-6" />}
                        action={<Button type="primary" icon={<Plus className="size-4" />} onClick={create}>新建漫画</Button>}
                    />
                ) : null}
                {hydrated && ordered.length ? (
                    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        {ordered.map((project, index) => <CanvasProjectCard key={project.id} project={project} index={index} basePath="/comic/studio" onExport={() => exportComic(project)} />)}
                    </section>
                ) : null}
            </div>
            <ComicCreateDialog open={createOpen} onClose={() => setCreateOpen(false)} />
            <CanvasDeleteProjectsDialog />
        </main>
    );
}
