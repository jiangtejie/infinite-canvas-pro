"use client";

import { useEffect, useState } from "react";
import { Drawer, Segmented } from "antd";

import { ComicCastStage } from "../../components/comic-cast-stage";
import { ComicConceptStage } from "../../components/comic-concept-stage";
import { ComicLayoutStage } from "../../components/comic-layout-stage";
import { ComicScriptStage } from "../../components/comic-script-stage";
import type { ComicProject, ComicProjectUpdater, ComicStage } from "../../types";
import { invalidateComicPageCompositions } from "../../utils/comic-project";

type ComicAdvancedEditorsProps = {
    open: boolean;
    project: ComicProject;
    stage: ComicProject["stage"];
    onChange: (update: ComicProjectUpdater) => ComicProject;
    onClose: () => void;
};

type ComicProjectPatch = Partial<ComicProject> | ((current: ComicProject) => Partial<ComicProject>);

const STAGE_OPTIONS: Array<{ label: string; value: ComicStage }> = [
    { label: "企划", value: "concept" },
    { label: "设定", value: "cast" },
    { label: "剧本", value: "script" },
    { label: "页布局", value: "layout" },
];

export function ComicAdvancedEditors({ open, project, stage, onChange, onClose }: ComicAdvancedEditorsProps) {
    const [localStage, setLocalStage] = useState<ComicStage>(stage === "review" ? "script" : stage);

    useEffect(() => {
        if (open) setLocalStage(stage === "review" ? "script" : stage);
    }, [open, stage]);

    // 成品形态或画风变化会让页格图与成品页失效，沿用原工作台的失效逻辑。
    const patchConcept = (patch: ComicProjectPatch) => onChange((current) => {
        const resolved = typeof patch === "function" ? patch(current) : patch;
        const formatChanged = Boolean(resolved.format && resolved.format !== current.format);
        return formatChanged || resolved.styleGuide !== undefined
            ? invalidateComicPageCompositions({ ...current, ...resolved })
            : { ...current, ...resolved };
    });

    return (
        <Drawer open={open} onClose={onClose} size="min(1180px, 96vw)" title="高级编辑" styles={{ body: { overflow: "auto" } }} destroyOnHidden>
            <div className="space-y-4">
                <p className="m-0 rounded-lg border border-border/70 bg-card/40 px-3 py-2 text-[11px] leading-5 text-muted-foreground">改动会清空相关成品页并要求重新拼合；不会自动消耗图片额度。</p>
                <Segmented value={localStage} options={STAGE_OPTIONS} onChange={(value) => setLocalStage(value)} />
                {localStage === "concept" ? <ComicConceptStage project={project} onPatch={patchConcept} /> : null}
                {localStage === "cast" ? <ComicCastStage project={project} onChange={onChange} /> : null}
                {localStage === "script" ? <ComicScriptStage project={project} onChange={onChange} /> : null}
                {localStage === "layout" ? <ComicLayoutStage project={project} onChange={onChange} /> : null}
            </div>
        </Drawer>
    );
}
