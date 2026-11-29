"use client";

import { useCallback, useEffect, useState } from "react";
import { App, Button, Drawer, Spin, Tag } from "antd";
import { Download, RefreshCw, RotateCcw, Trash2 } from "lucide-react";

import { useConfirm } from "@/components/ui/confirm-dialog";
import { deleteTeamorouterRemoteTask, downloadTeamorouterRemoteVideo, getTeamorouterRemoteRequest, listTeamorouterRemoteTasks, parseTeamorouterRemoteRequest, type TeamorouterRemoteRequest, type TeamorouterRemoteTask } from "@/services/api/video";
import type { AiConfig } from "@/stores/use-config-store";

const COMPLETED = ["completed", "complete", "done", "succeeded", "success"];
const FAILED = ["failed", "fail", "error", "cancelled", "canceled"];

export function TeamorouterRemoteTasksDrawer({ open, config, model, onClose, onRestore }: {
    open: boolean;
    config: AiConfig;
    model: string;
    onClose: () => void;
    onRestore: (request: TeamorouterRemoteRequest) => void | Promise<void>;
}) {
    const { message } = App.useApp();
    const confirm = useConfirm();
    const [tasks, setTasks] = useState<TeamorouterRemoteTask[]>([]);
    const [cursor, setCursor] = useState("");
    const [hasMore, setHasMore] = useState(false);
    const [loading, setLoading] = useState(false);
    const [actingId, setActingId] = useState("");
    const [error, setError] = useState("");

    const load = useCallback(async (after = "") => {
        setLoading(true);
        setError("");
        try {
            const page = await listTeamorouterRemoteTasks(config, model, after);
            setTasks((value) => after ? [...value, ...page.tasks] : page.tasks);
            setCursor(page.nextCursor);
            setHasMore(page.hasMore);
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "读取远端任务失败");
        } finally {
            setLoading(false);
        }
    }, [config, model]);

    useEffect(() => {
        if (open) void load();
    }, [load, open]);

    const action = async (task: TeamorouterRemoteTask, kind: "download" | "restore" | "delete") => {
        if (!task.id) return;
        setActingId(task.id);
        try {
            if (kind === "download") await downloadTeamorouterRemoteVideo(config, model, task.id);
            if (kind === "restore") {
                const payload = await getTeamorouterRemoteRequest(config, model, task.id);
                await onRestore(parseTeamorouterRemoteRequest(payload, task));
            }
            if (kind === "delete") {
                const ok = await confirm({ title: "删除远端任务", description: "将删除上游任务与其媒体，无法恢复；不会取消运行中的生成。", confirmText: "删除", tone: "danger" });
                if (!ok) return;
                await deleteTeamorouterRemoteTask(config, model, task.id);
                setTasks((value) => value.filter((item) => item.id !== task.id));
                message.success("远端任务已删除");
            }
        } catch (reason) {
            message.error(reason instanceof Error ? reason.message : "远端操作失败");
        } finally {
            setActingId("");
        }
    };

    return (
        <Drawer open={open} onClose={onClose} size="min(920px, 96vw)" title="TeamoRouter 远端任务" destroyOnHidden>
            <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">远端任务独立于本地历史；媒体保留 7 天。</span>
                    <Button size="small" icon={<RefreshCw className="size-3.5" />} loading={loading && !tasks.length} onClick={() => void load()}>刷新</Button>
                </div>
                {error ? <div className="rounded-lg border border-red-500/30 px-3 py-2 text-xs text-red-500">{error}</div> : null}
                {loading && !tasks.length ? <div className="grid min-h-40 place-items-center"><Spin /></div> : null}
                {!loading && !tasks.length && !error ? <div className="grid min-h-40 place-items-center text-sm text-muted-foreground">暂无远端任务</div> : null}
                {tasks.map((task) => {
                    const status = (task.status || "").toLowerCase();
                    const deletable = COMPLETED.includes(status) || FAILED.includes(status);
                    const downloadable = COMPLETED.includes(status);
                    const expiry = task.expires_at ? new Date(task.expires_at * 1000).toLocaleString() : "";
                    return (
                        <div key={task.id} className="rounded-xl border border-border/60 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0">
                                    <div className="truncate text-sm font-medium">{task.prompt || task.id}</div>
                                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                                        <Tag>{task.status || "unknown"}</Tag>
                                        <span>{task.model || model}</span>
                                        {task.seconds ? <span>{task.seconds}s</span> : null}
                                        {task.size ? <span>{task.size}</span> : null}
                                        {expiry ? <span>到期 {expiry}</span> : null}
                                    </div>
                                </div>
                                <div className="flex flex-wrap gap-1">
                                    <Button size="small" icon={<RotateCcw className="size-3.5" />} disabled={actingId === task.id} onClick={() => void action(task, "restore")}>恢复参数</Button>
                                    <Button size="small" icon={<Download className="size-3.5" />} disabled={actingId === task.id || !downloadable} onClick={() => void action(task, "download")}>下载</Button>
                                    <Button size="small" danger icon={<Trash2 className="size-3.5" />} disabled={actingId === task.id || !deletable} onClick={() => void action(task, "delete")}>删除</Button>
                                </div>
                            </div>
                            {task.error?.message ? <div className="mt-2 text-xs text-red-500">{task.error.message}</div> : null}
                        </div>
                    );
                })}
                {hasMore ? <div className="flex justify-center"><Button size="small" loading={loading} onClick={() => void load(cursor)}>加载更多</Button></div> : null}
            </div>
        </Drawer>
    );
}
