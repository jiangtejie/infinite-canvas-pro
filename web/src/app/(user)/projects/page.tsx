"use client";

import { Button, Dropdown } from "antd";
import Link from "next/link";
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { nextCanvasProjectTitle, useCanvasStore } from "../canvas/stores/use-canvas-store";
import { ProjectGrid } from "./project-grid";

export default function ProjectsPage() {
    const router = useRouter();
    const hydrated = useCanvasStore(s => s.hydrated);
    const create = useCanvasStore(s => s.createProject);
    const createFilm = useCanvasStore(s => s.createFilmProject);
    return <main className="h-full overflow-auto text-foreground">
        <div className="page-shell project-list flex flex-col gap-7 py-10 sm:py-12">
            <PageHeader title="我的项目" description="按最近编辑时间排列" className="pb-0" actions={<>
                <Link className="text-sm text-muted-foreground hover:text-brand-ink" href="/canvas">管理自由画布</Link>
                <Dropdown trigger={["click"]} menu={{ items: [
                    { key: "canvas", label: "自由画布", onClick: () => router.push(`/canvas/${create(nextCanvasProjectTitle())}`) },
                    { key: "remix", label: <Link href="/remix">爆款复刻</Link> },
                    { key: "film", label: "影视制作", onClick: () => router.push(`/film/studio/${createFilm()}`) },
                    { key: "comic", label: <Link href="/comic#new">漫画创作</Link> },
                    { key: "script", label: <Link href="/script#new">剧本创作</Link> },
                ] }}><Button type="primary" disabled={!hydrated} icon={<Plus className="size-4" />}>新建项目</Button></Dropdown>
            </>} />
            <ProjectGrid />
        </div>
    </main>;
}
