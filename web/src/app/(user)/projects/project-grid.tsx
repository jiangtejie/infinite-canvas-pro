"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Pagination } from "antd";
import { SearchField } from "@/components/ui/search-field";
import { EmptyState, LoadingState, ProjectArt } from "@/components/ui/state-panel";
import { useUserStore } from "@/stores/use-user-store";
import { ProjectCover } from "../canvas/components/canvas-project-card";
import { useCanvasStore } from "../canvas/stores/use-canvas-store";
import { hydrateScriptIndex, useScriptStore } from "../script/stores/use-script-store";
import { projectIndex, projectKinds } from "./project-index";

const date = new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });

export function ProjectGrid({ recent = false }: { recent?: boolean }) {
    const user = useUserStore(s => s.user?.id || "guest");
    const projects = useCanvasStore(s => s.projects);
    const hydrated = useCanvasStore(s => s.hydrated);
    const scripts = useScriptStore(s => s.summaries);
    const [loaded, setLoaded] = useState("");
    const [kind, setKind] = useState("");
    const [query, setQuery] = useState("");
    const [page, setPage] = useState(1);
    useEffect(() => {
        let current = true;
        setLoaded("");
        void hydrateScriptIndex(user).then(() => { if (current) setLoaded(user); }, () => { if (current) setLoaded("error"); });
        return () => { current = false; };
    }, [user]);
    const items = useMemo(() => projectIndex(projects, loaded === user ? scripts : []), [projects, scripts, loaded, user]);
    const keyword = query.trim().toLowerCase();
    const filtered = items.filter(p => (!kind || p.kind === kind) && p.title.toLowerCase().includes(keyword));
    const current = Math.min(page, Math.ceil(filtered.length / 12) || 1);
    const visible = recent ? items.slice(0, 4) : filtered.slice((current - 1) * 12, current * 12);
    if (!hydrated || (!items.length && !loaded)) return <LoadingState layout="wide" label="正在加载项目" />;
    return <>
        {!recent && <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1" role="group" aria-label="项目类型">
                {Object.entries({ "": { label: "全部" }, ...projectKinds }).map(([key, { label }]) => (
                    <button key={key} type="button" aria-pressed={kind === key} className="rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-muted aria-pressed:bg-brand/10 aria-pressed:text-brand-ink" onClick={() => { setKind(key); setPage(1); }}>{label}</button>
                ))}
            </div>
            <SearchField value={query} onChange={v => { setQuery(v); setPage(1); }} placeholder="搜索项目名称" />
        </div>}
        {loaded === "error" && <p role="alert">剧本目录读取失败，请刷新重试。</p>}
        {visible.length ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {visible.map(p => <Link key={p.href} href={p.href} prefetch={false} className="surface-card group min-w-0 overflow-hidden rounded-xl border border-border bg-card hover:border-brand/50">
                <div className={`flex aspect-[2/1] items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_bottom,var(--brand-soft),transparent)] [&>img]:w-full ${p.kind === "comic" ? "[&>img]:object-contain" : ""}`}>
                    {p.canvas ? <ProjectCover project={p.canvas} /> : <ProjectArt kind="script" />}
                </div>
                <div className="p-4"><h3 className="truncate text-sm font-medium text-foreground">{p.title || "未命名项目"}</h3>
                    <div className="mt-2 flex justify-between text-xs text-muted-foreground"><span>{projectKinds[p.kind].label}</span><time dateTime={p.updatedAt}>{date.format(new Date(p.updatedAt))}</time></div>
                </div>
            </Link>)}
        </div> : !loaded ? <LoadingState label="正在读取剧本" /> : <EmptyState className="py-10" title={keyword ? "没有匹配的项目" : "还没有项目"} description={keyword ? "试试其他关键词或项目类型。" : recent ? "从上方输入需求或新建自由画布，最近编辑的项目会出现在这里。" : "点击新建项目开始创作。"} />}
        {!recent && filtered.length > 12 && <Pagination className="justify-center" current={current} total={filtered.length} pageSize={12} showSizeChanger={false} onChange={setPage} />}
    </>;
}
