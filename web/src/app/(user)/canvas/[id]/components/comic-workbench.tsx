"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";

import { ComicAdvancedEditors } from "@/app/(user)/comic/pipeline/components/comic-advanced-editors";
import { ComicPipelineView } from "@/app/(user)/comic/pipeline/components/comic-pipeline-view";
import { useComicPipeline } from "@/app/(user)/comic/pipeline/use-comic-pipeline";
import type { ComicProject, ComicProjectUpdater } from "@/app/(user)/comic/types";
import { canvasThemes } from "@/lib/canvas-theme";
import { useThemeStore } from "@/stores/use-theme-store";
import type { CanvasProject } from "../../stores/use-canvas-store";
import { applyComicProject, applyComicProjectUpdate, selectComicProject } from "../lib/comic-canvas-projection";

type Commit = (next: ComicProjectUpdater) => ComicProject;

export function ComicWorkbench({ project, onChangeProject }: { project: CanvasProject; selectedPageId?: string; onChangeProject: (project: CanvasProject) => void }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const view = useMemo(() => selectComicProject(project), [project]);
    const projectRef = useRef(project);
    useLayoutEffect(() => {
        projectRef.current = project;
    }, [project]);
    if (!view) {
        return <div className="grid h-full place-items-center text-sm" style={{ color: theme.node.muted }}>漫画册节点缺失，无法打开漫画工作台。</div>;
    }
    const commit: Commit = (next) => {
        const current = projectRef.current;
        const updated = typeof next === "function"
            ? applyComicProjectUpdate(current, next)
            : applyComicProject(current, next);
        projectRef.current = updated;
        onChangeProject(updated);
        return selectComicProject(updated) || view;
    };

    return (
        <div className="absolute inset-x-0 bottom-0 top-[108px] overflow-y-auto max-sm:top-[116px]" style={{ background: theme.canvas.background, color: theme.node.text }}>
            <div className="page-shell py-6">
                <ComicPipelineShell project={view} commit={commit} />
            </div>
        </div>
    );
}

/** 流水线 hook 需要非空项目，单独一层承载，避免在视图判空前后破坏 hook 顺序。 */
function ComicPipelineShell({ project, commit }: { project: ComicProject; commit: Commit }) {
    const pipeline = useComicPipeline({ project, commit });
    const [advancedOpen, setAdvancedOpen] = useState(false);
    return (
        <>
            <ComicPipelineView project={project} pipeline={pipeline} onOpenAdvanced={() => setAdvancedOpen(true)} />
            <ComicAdvancedEditors open={advancedOpen} project={project} stage={project.stage === "review" ? "script" : project.stage} onChange={commit} onClose={() => setAdvancedOpen(false)} />
        </>
    );
}
