"use client";

import { useCallback, useEffect, useState } from "react";
import { App, Button, Drawer, Segmented, Spin, Tag } from "antd";
import { Download, GitBranch, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { nanoid } from "nanoid";

import { useConfirm, usePrompt } from "@/components/ui/confirm-dialog";
import { archiveTeamorouterConversation, createTeamorouterConversation, deleteTeamorouterRemoteTask, downloadTeamorouterRemoteVideo, getTeamorouterRemoteRequest, listTeamorouterConversations, listTeamorouterRemoteTasks, parseTeamorouterRemoteRequest, renameTeamorouterConversation, type TeamorouterConversation, type TeamorouterRemoteRequest, type TeamorouterRemoteTask } from "@/services/api/video";
import type { AiConfig } from "@/stores/use-config-store";

const COMPLETED = ["completed", "complete", "done", "succeeded", "success"];
const FAILED = ["failed", "fail", "error", "cancelled", "canceled"];

export function TeamorouterRemoteTasksDrawer({ open, config, model, onClose, onRestore, onNewVersion }: {
    open: boolean;
    config: AiConfig;
    model: string;
    onClose: () => void;
    onRestore: (request: TeamorouterRemoteRequest) => void | Promise<void>;
    onNewVersion: (request: TeamorouterRemoteRequest, lineage: { conversationId: string; parentQueueId: string }) => void | Promise<void>;
}) {
    const { message } = App.useApp();
    const confirm = useConfirm();
    const ask = usePrompt();
    const [view, setView] = useState<"tasks" | "conversations">("tasks");
    const [tasks, setTasks] = useState<TeamorouterRemoteTask[]>([]);
    const [cursor, setCursor] = useState("");
    const [hasMore, setHasMore] = useState(false);
    const [loading, setLoading] = useState(false);
    const [actingId, setActingId] = useState("");
    const [error, setError] = useState("");
    const [conversations, setConversations] = useState<TeamorouterConversation[]>([]);
    const [conversationCursor, setConversationCursor] = useState("");
    const [conversationHasMore, setConversationHasMore] = useState(false);
    const [conversationLoading, setConversationLoading] = useState(false);
    const [selectedConversationId, setSelectedConversationId] = useState("");
    const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
    const [now, setNow] = useState(0);

    const load = useCallback(async (after = "") => {
        setLoading(true);
        setError("");
        try {
            const page = await listTeamorouterRemoteTasks(config, model, after);
            setTasks((value) => after ? [...value, ...page.tasks] : page.tasks);
            setCursor(page.nextCursor);
            setHasMore(page.hasMore);
            setNow(Date.now());
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "读取远端任务失败");
        } finally {
            setLoading(false);
        }
    }, [config, model]);

    const loadConversations = useCallback(async (cursorValue = "") => {
        setConversationLoading(true);
        try {
            const page = await listTeamorouterConversations(config, model, cursorValue);
            setConversations((value) => cursorValue ? [...value, ...page.items] : page.items);
            setConversationCursor(page.nextCursor);
            setConversationHasMore(page.hasMore);
        } catch (reason) {
            message.error(reason instanceof Error ? reason.message : "读取会话失败");
        } finally {
            setConversationLoading(false);
        }
    }, [config, message, model]);

    useEffect(() => {
        if (!open) return;
        setView("tasks");
        setSelectedConversationId("");
        void load();
        void loadConversations();
    }, [load, loadConversations, open]);

    const selectedConversation = conversations.find((item) => item.id === selectedConversationId);
    const visibleTasks = selectedConversation ? tasks.filter((task) => selectedConversation.queueIds.includes(task.id)) : tasks;

    const createConversation = async (queueIds: string[] = []) => {
        const title = (await ask({ title: "新建会话", description: "用于组织同一创作线的远端任务。", placeholder: "会话名称" }))?.trim();
        if (!title) return "";
        if (title.length > 40) {
            message.error("会话名称最多 40 个字符");
            return "";
        }
        try {
            const created = await createTeamorouterConversation(config, model, { id: `conv_${nanoid()}`, title, queueIds });
            setConversations((value) => [created, ...value]);
            setSelectedConversationId(created.id);
            setView("tasks");
            message.success("会话已创建");
            return created.id;
        } catch (reason) {
            message.error(reason instanceof Error ? reason.message : "创建会话失败");
            return "";
        }
    };

    const renameConversation = async (item: TeamorouterConversation) => {
        const title = (await ask({ title: "重命名会话", defaultValue: item.title, placeholder: "会话名称" }))?.trim();
        if (!title || title === item.title) return;
        if (title.length > 40) {
            message.error("会话名称最多 40 个字符");
            return;
        }
        try {
            await renameTeamorouterConversation(config, model, item.id, title);
            setConversations((value) => value.map((current) => current.id === item.id ? { ...current, title } : current));
        } catch (reason) {
            message.error(reason instanceof Error ? reason.message : "重命名失败");
        }
    };

    const archiveConversation = async (item: TeamorouterConversation) => {
        const ok = await confirm({ title: "归档会话", description: "只删除会话组织关系，不会删除会话中的视频任务。", confirmText: "归档", tone: "danger" });
        if (!ok) return;
        try {
            await archiveTeamorouterConversation(config, model, item.id);
            setConversations((value) => value.filter((current) => current.id !== item.id));
            if (selectedConversationId === item.id) setSelectedConversationId("");
        } catch (reason) {
            message.error(reason instanceof Error ? reason.message : "归档会话失败");
        }
    };

    const action = async (task: TeamorouterRemoteTask, kind: "download" | "restore" | "delete") => {
        if (!task.id) return;
        setActingId(task.id);
        try {
            if (kind === "download") {
                const media = await downloadTeamorouterRemoteVideo(config, model, task.id);
                if (media) setMediaUrls((value) => ({ ...value, [task.id]: media.url }));
            }
            if (kind === "restore") {
                const payload = await getTeamorouterRemoteRequest(config, model, task.id);
                await onRestore(parseTeamorouterRemoteRequest(payload, task));
            }
            if (kind === "delete") {
                const ok = await confirm({ title: "删除远端任务", description: "将删除上游任务与其媒体，无法恢复；不会取消运行中的生成。", confirmText: "删除", tone: "danger" });
                if (!ok) return;
                await deleteTeamorouterRemoteTask(config, model, task.id);
                setTasks((value) => value.filter((item) => item.id !== task.id));
                setMediaUrls((value) => {
                    const next = { ...value };
                    delete next[task.id];
                    return next;
                });
                message.success("远端任务已删除");
            }
        } catch (reason) {
            message.error(reason instanceof Error ? reason.message : "远端操作失败");
        } finally {
            setActingId("");
        }
    };

    const newVersion = async (task: TeamorouterRemoteTask) => {
        setActingId(task.id);
        try {
            let conversationId = selectedConversationId;
            if (!conversationId) {
                const created = await createConversation([task.id]);
                if (!created) return;
                conversationId = created;
            }
            const payload = await getTeamorouterRemoteRequest(config, model, task.id);
            await onNewVersion(parseTeamorouterRemoteRequest(payload, task), { conversationId, parentQueueId: task.id });
        } catch (reason) {
            message.error(reason instanceof Error ? reason.message : "创建新版本失败");
        } finally {
            setActingId("");
        }
    };

    return (
        <Drawer open={open} onClose={onClose} size="min(920px, 96vw)" title="TeamoRouter 远端工作区" destroyOnHidden>
            <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <Segmented size="small" value={view} onChange={(value) => setView(value as "tasks" | "conversations")} options={[{ label: "任务", value: "tasks" }, { label: "会话", value: "conversations" }]} />
                    <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">{view === "tasks" ? "媒体保留 7 天" : "归档不会删除视频"}</span>
                        <Button size="small" icon={<RefreshCw className="size-3.5" />} loading={view === "tasks" ? loading && !tasks.length : conversationLoading && !conversations.length} onClick={() => void (view === "tasks" ? load() : loadConversations())}>刷新</Button>
                    </div>
                </div>
                {view === "tasks" ? (
                    <>
                        {selectedConversation ? (
                            <div className="flex items-center justify-between rounded-lg border border-border/60 px-3 py-2 text-xs">
                                <span>会话：{selectedConversation.title}</span>
                                <Button size="small" type="text" onClick={() => setSelectedConversationId("")}>显示全部</Button>
                            </div>
                        ) : null}
                        {error ? <div className="rounded-lg border border-red-500/30 px-3 py-2 text-xs text-red-500">{error}</div> : null}
                        {loading && !tasks.length ? <div className="grid min-h-40 place-items-center"><Spin /></div> : null}
                        {!loading && !visibleTasks.length && !error ? <div className="grid min-h-40 place-items-center text-sm text-muted-foreground">{selectedConversation ? "该会话暂无任务" : "暂无远端任务"}</div> : null}
                        {visibleTasks.map((task) => {
                            const status = (task.status || "").toLowerCase();
                            const deletable = COMPLETED.includes(status) || FAILED.includes(status);
                            const downloadable = COMPLETED.includes(status);
                            const expiry = task.expires_at ? new Date(task.expires_at * 1000).toLocaleString() : "";
                            const expired = Boolean(task.expires_at && now > 0 && task.expires_at * 1000 <= now);
                            return (
                                <div key={task.id} className="rounded-xl border border-border/60 p-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="min-w-0">
                                            <div className="truncate text-sm font-medium">{task.prompt || task.id}</div>
                                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                                                <Tag>{task.status || "unknown"}</Tag>
                                                {expired ? <Tag color="red">已过期</Tag> : null}
                                                <span>{task.model || model}</span>
                                                {task.seconds ? <span>{task.seconds}s</span> : null}
                                                {task.size ? <span>{task.size}</span> : null}
                                                {expiry ? <span>到期 {expiry}</span> : null}
                                            </div>
                                        </div>
                                        <div className="flex flex-wrap gap-1">
                                            <Button size="small" icon={<RotateCcw className="size-3.5" />} disabled={actingId === task.id} onClick={() => void action(task, "restore")}>恢复参数</Button>
                                            <Button size="small" icon={<GitBranch className="size-3.5" />} disabled={actingId === task.id} onClick={() => void newVersion(task)}>新版本</Button>
                                            <Button size="small" icon={<Download className="size-3.5" />} disabled={actingId === task.id || !downloadable} onClick={() => void action(task, "download")}>下载</Button>
                                            <Button size="small" danger icon={<Trash2 className="size-3.5" />} disabled={actingId === task.id || !deletable} onClick={() => void action(task, "delete")}>删除</Button>
                                        </div>
                                    </div>
                                    {task.error?.message ? <div className="mt-2 text-xs text-red-500">{task.error.message}</div> : null}
                                    {mediaUrls[task.id] ? <video src={mediaUrls[task.id]} controls className="mt-2 max-h-56 w-full rounded-lg bg-black" /> : null}
                                </div>
                            );
                        })}
                        {hasMore ? <div className="flex justify-center"><Button size="small" loading={loading} onClick={() => void load(cursor)}>加载更多</Button></div> : null}
                    </>
                ) : (
                    <div className="space-y-2">
                        <div className="flex justify-end"><Button size="small" onClick={() => void createConversation()}>新建会话</Button></div>
                        {conversationLoading && !conversations.length ? <div className="grid min-h-32 place-items-center"><Spin /></div> : null}
                        {!conversationLoading && !conversations.length ? <div className="grid min-h-32 place-items-center text-sm text-muted-foreground">暂无会话</div> : null}
                        {conversations.map((item) => (
                            <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 p-3">
                                <button type="button" className="min-w-0 text-left" onClick={() => { setSelectedConversationId(item.id); setView("tasks"); }}>
                                    <div className="truncate text-sm font-medium">{item.title}</div>
                                    <div className="mt-1 text-[11px] text-muted-foreground">{item.queueIds.length} 个任务</div>
                                </button>
                                <div className="flex gap-1">
                                    <Button size="small" onClick={() => void renameConversation(item)}>重命名</Button>
                                    <Button size="small" danger onClick={() => void archiveConversation(item)}>归档</Button>
                                </div>
                            </div>
                        ))}
                        {conversationHasMore ? <div className="flex justify-center"><Button size="small" loading={conversationLoading} onClick={() => void loadConversations(conversationCursor)}>加载更多</Button></div> : null}
                    </div>
                )}
            </div>
        </Drawer>
    );
}
