import { create } from "zustand";
import { persist, type PersistStorage, type StorageValue } from "zustand/middleware";

import type { ComicPipelineState } from "@/app/(user)/comic/types";
import { nanoid } from "nanoid";
import { buildFilmCanvasProject } from "../utils/film-canvas-project";
import { buildComicCanvasProject } from "../utils/comic-canvas-project";
import { buildImportedCanvasProject } from "../utils/canvas-project-import";
import { CANVAS_STORE_KEY } from "@/lib/storage-keys";
import { loadCanvasProjectState, readStoredCanvasProject, removeCanvasProjectStorage, seedCanvasProjectRefs, writeCanvasProjects } from "../utils/canvas-project-storage";
import { currentAccountId } from "@/lib/account-storage";
import { deleteImagePreviews } from "@/services/image-storage";
import { deleteCanvasPrefs } from "../utils/canvas-prefs";
import { getCanvasProject, listCanvasProjects, saveCanvasProject, syncCanvasProjects, type CanvasProjectSummary } from "@/services/api/canvas-tasks";
import { fetchUserConfig } from "@/services/api/user-config";
import { useUserStore } from "@/stores/use-user-store";
import type { CanvasBackgroundMode } from "@/lib/canvas-theme";
import type { CanvasAgentConfig, CanvasAssistantSession, CanvasComicMeta, CanvasConnection, CanvasFilmMeta, CanvasNodeData, CanvasPendingAgentRequest, CanvasProjectDomain, ViewportTransform } from "../types";

export type CanvasSidePanelState = {
    open: boolean;
    width: number;
};

export type CanvasSaveStatus = "idle" | "saving" | "saved" | "error";

export const DEFAULT_CANVAS_SIDE_PANEL: CanvasSidePanelState = { open: false, width: 280 };
export const DEFAULT_CANVAS_AGENT_PANEL: CanvasSidePanelState = { open: false, width: 464 };

export type CanvasProject = {
    projectBrand?: { workspaceId: string; brandId: string };
    id: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    nodes: CanvasNodeData[];
    connections: CanvasConnection[];
    chatSessions: CanvasAssistantSession[];
    activeChatId: string | null;
    agentConfig: CanvasAgentConfig | null;
    autoTitlePending: boolean;
    pendingAgentRequest?: CanvasPendingAgentRequest;
    backgroundMode: CanvasBackgroundMode;
    showImageInfo: boolean;
    /** 画布是否显示节点连线；只影响显示，不删除连线数据。 */
    showConnections: boolean;
    viewport: ViewportTransform;
    sidePanel: CanvasSidePanelState;
    agentPanel: CanvasSidePanelState;
    domain?: CanvasProjectDomain;
    film?: CanvasFilmMeta;
    comic?: CanvasComicMeta;
    /** 列表接口下发的摘要；打开画布后再加载完整 nodes。 */
    summary?: CanvasProjectSummary;
    /** false 表示当前只有摘要，nodes/chatSessions 尚未加载。 */
    loaded?: boolean;
};

type CanvasStore = {
    hydrated: boolean;
    saveStatus: CanvasSaveStatus;
    projects: CanvasProject[];
    createProject: (title?: string, options?: { agentConfig?: CanvasAgentConfig; pendingAgentRequest?: CanvasPendingAgentRequest }) => string;
    createFilmProject: (title?: string, options?: { id?: string; scriptPublicationId?: string }) => string;
    saveProjectNow: (id: string) => Promise<void>;
    readImageReturnProjects: (id: string, ownerId: string) => Promise<CanvasProject[]>;
    createComicProject: (title?: string, pipeline?: ComicPipelineState) => string;
    importProject: (project: Partial<CanvasProject>) => string;
    loadProject: (id: string, options?: { deferLocalSave?: boolean }) => Promise<CanvasProject | null>;
    renameProject: (id: string, title: string) => Promise<void>;
    deleteProjects: (ids: string[]) => void;
    updateProject: (id: string, patch: Partial<Pick<CanvasProject, "nodes" | "connections" | "chatSessions" | "activeChatId" | "agentConfig" | "autoTitlePending" | "backgroundMode" | "showImageInfo" | "showConnections" | "viewport" | "sidePanel" | "agentPanel" | "pendingAgentRequest" | "projectBrand" | "domain" | "film" | "comic">>) => void;
    syncWithRemote: (token: string, syncEnabled: boolean) => Promise<void>;
    setSyncEnabled: (enabled: boolean) => void;
    retrySave: () => void;
};

const initialViewport: ViewportTransform = { x: 0, y: 0, k: 1 };
type PersistedCanvasState = Pick<CanvasStore, "projects">;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saveSequence = 0;
let queuedPersistState: PersistedCanvasState | null = null;
let accountCanvasSyncEnabled = false;
const projectSaveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const pendingProjectSaves = new Map<string, { ownerId: string; token: string; project: CanvasProject }>();
const savingProjects = new Set<string>();
const projectSavePromises = new Map<string, Promise<void>>();
const cloudSaveFailures = new Set<string>();
// 本地比云端新的画布：等 store 初始化完成后补传，不能在 hydration 中直接调用 store。
const pendingLocalProjectUploads = new Map<string, CanvasProject>();
// 摘要加载失败的画布先记录，避免列表页每次渲染都重试同一个项目。
const failedProjectLoads = new Set<string>();
let cloudSaveInFlight = 0;
let syncFailed = false;
let localSaveStatus: CanvasSaveStatus = "idle";

function applySaveStatus() {
    const next: CanvasSaveStatus = cloudSaveFailures.size || syncFailed ? "error" : localSaveStatus === "error" ? "error" : cloudSaveInFlight > 0 ? "saving" : localSaveStatus;
    if (useCanvasStore.getState().saveStatus !== next) useCanvasStore.setState({ saveStatus: next });
}

function isLoadedProject(project: CanvasProject) {
    return project.loaded !== false;
}

function flushPendingLocalProjectUploads() {
    if (!pendingLocalProjectUploads.size) return;
    const projects = Array.from(pendingLocalProjectUploads.values());
    pendingLocalProjectUploads.clear();
    projects.forEach((project) => queueProjectSave(project));
}

function stubCanvasProject(summary: CanvasProjectSummary): CanvasProject {
    return {
        id: summary.id,
        title: summary.title,
        createdAt: summary.createdAt,
        updatedAt: summary.updatedAt,
        nodes: [],
        connections: [],
        chatSessions: [],
        activeChatId: null,
        agentConfig: null,
        autoTitlePending: false,
        backgroundMode: "lines",
        showImageInfo: false,
        showConnections: true,
        viewport: initialViewport,
        sidePanel: DEFAULT_CANVAS_SIDE_PANEL,
        agentPanel: DEFAULT_CANVAS_AGENT_PANEL,
        domain: summary.domain,
        summary,
        loaded: false,
    };
}

/**
 * 摘要列表与本地完整数据合并：本地更新时间不早于云端时保留完整项目；
 * 云端更新则退化为摘要，打开画布时再按 id 拉完整数据。
 */
export function mergeCanvasProjectSummaries(summaries: CanvasProjectSummary[], localProjects: CanvasProject[]): CanvasProject[] {
    const localById = new Map(localProjects.map((project) => [project.id, project]));
    const merged = summaries.map((summary) => {
        const local = localById.get(summary.id);
        localById.delete(summary.id);
        if (local && isLoadedProject(local)) {
            const localTime = Date.parse(local.updatedAt || "");
            const remoteTime = Date.parse(summary.updatedAt || "");
            if (localTime >= remoteTime) {
                // 本地有未同步的更新，等 hydration 结束后补传。
                if (localTime > remoteTime) pendingLocalProjectUploads.set(local.id, local);
                return { ...local, summary };
            }
        }
        return stubCanvasProject(summary);
    });
    // 云端还没有的本地画布保留完整数据；纯摘要不回填，避免把已删除画布带回来。
    merged.push(...Array.from(localById.values()).filter(isLoadedProject));
    return merged.sort((a, b) => Date.parse(b.updatedAt || "") - Date.parse(a.updatedAt || ""));
}

async function flushProjectSave(id: string) {
    if (savingProjects.has(id) || projectSaveTimers.has(id)) return;
    const pending = pendingProjectSaves.get(id);
    pendingProjectSaves.delete(id);
    if (!pending || !accountCanvasSyncEnabled || currentAccountId() !== pending.ownerId || useUserStore.getState().token !== pending.token) return;

    savingProjects.add(id);
    cloudSaveInFlight += 1;
    applySaveStatus();
    const operation = (async () => {
        try {
            await saveCanvasProject(pending.token, pending.project);
            cloudSaveFailures.delete(id);
        } catch {
            cloudSaveFailures.add(id);
        } finally {
            savingProjects.delete(id);
            cloudSaveInFlight = Math.max(0, cloudSaveInFlight - 1);
            applySaveStatus();
        }
    })();
    projectSavePromises.set(id, operation);
    try {
        await operation;
    } finally {
        projectSavePromises.delete(id);
    }
    void flushProjectSave(id);
}

function queueProjectSave(project: CanvasProject) {
    // 只有摘要的项目不能上传，否则会用空的 nodes 覆盖云端数据。
    if (!isLoadedProject(project)) return;
    const token = useUserStore.getState().token;
    const previous = projectSaveTimers.get(project.id);
    if (previous) clearTimeout(previous);
    projectSaveTimers.delete(project.id);
    if (!token || !accountCanvasSyncEnabled) {
        pendingProjectSaves.delete(project.id);
        if (!token) cloudSaveFailures.delete(project.id);
        applySaveStatus();
        return;
    }
    pendingProjectSaves.set(project.id, { ownerId: currentAccountId(), token, project });
    projectSaveTimers.set(
        project.id,
        setTimeout(() => {
            projectSaveTimers.delete(project.id);
            void flushProjectSave(project.id);
        }, 400),
    );
}

function cancelProjectSaves(ids: string[]) {
    ids.forEach((id) => {
        pendingProjectSaves.delete(id);
        cloudSaveFailures.delete(id);
        const timer = projectSaveTimers.get(id);
        if (!timer) return;
        clearTimeout(timer);
        projectSaveTimers.delete(id);
    });
    applySaveStatus();
}

function canvasState(projects: CanvasProject[]): StorageValue<CanvasStore> {
    return { state: { projects }, version: 0 } as StorageValue<CanvasStore>;
}

const canvasStorage: PersistStorage<CanvasStore> = {
    getItem: async () => {
        const localProjects = (await loadCanvasProjectState()) ?? [];
        const localHasData = localProjects.length > 0;
        const token = useUserStore.getState().token;

        if (token) {
            try {
                const [userConfig, remoteSummaries] = await Promise.all([
                    fetchUserConfig(token),
                    listCanvasProjects(token),
                ]);
                accountCanvasSyncEnabled =
                    userConfig.syncCapabilities?.userData === true;

                // 账号同步关闭且本地已有画布时保持现状，不能用摘要覆盖本地完整项目。
                if (!accountCanvasSyncEnabled && localHasData) {
                    queuedPersistState = { projects: localProjects };
                    return canvasState(localProjects);
                }

                const remoteIds = new Set(remoteSummaries.map((summary) => summary.id));
                const localOnly = localProjects.filter(
                    (project) => !remoteIds.has(project.id) && isLoadedProject(project),
                );
                if (localOnly.length && accountCanvasSyncEnabled) {
                    // 上传不阻塞 hydration：网络慢时先按本地数据进画布，后台补传。
                    void syncCanvasProjects(token, localOnly).catch(() => undefined);
                }

                const projects = remoteSummaries.length
                    ? mergeCanvasProjectSummaries(remoteSummaries, localProjects)
                    : localProjects;
                if (!projects.length) {
                    if (!localHasData) return null;
                    queuedPersistState = { projects: localProjects };
                    return canvasState(localProjects);
                }

                seedCanvasProjectRefs(localProjects);
                // 本地写入失败不应阻断远端摘要的加载。
                await writeCanvasProjects(projects).catch(() => undefined);
                queuedPersistState = { projects };
                return canvasState(projects);
            } catch (error) {
                console.error(
                    "Failed to hydrate canvas projects from remote",
                    error,
                );
            }
        }

        if (!localHasData) return null;
        queuedPersistState = { projects: localProjects };
        return canvasState(localProjects);
    },

    setItem: (_name, value) => {
        const nextState = value.state as PersistedCanvasState;
        if (
            queuedPersistState &&
            queuedPersistState.projects === nextState.projects
        ) {
            return;
        }
        queuedPersistState = nextState;
        const projects = nextState.projects;
        const sequence = ++saveSequence;
        const ownerId = currentAccountId();
        const token = useUserStore.getState().token;
        if (saveTimer) clearTimeout(saveTimer);
        localSaveStatus = "saving";
        applySaveStatus();
        saveTimer = setTimeout(() => {
            saveTimer = null;
            if (currentAccountId() !== ownerId || useUserStore.getState().token !== token) return;
            void writeCanvasProjects(projects, ownerId)
                .then(() => {
                    if (sequence !== saveSequence) return;
                    localSaveStatus = "saved";
                    applySaveStatus();
                })
                .catch(() => {
                    if (sequence !== saveSequence) return;
                    localSaveStatus = "error";
                    applySaveStatus();
                });
        }, 400);
    },
    removeItem: () => removeCanvasProjectStorage(),
};

export const useCanvasStore = create<CanvasStore>()(
    persist(
        (set, get) => ({
            hydrated: false,
            saveStatus: "idle",
            projects: [],
            createProject: (title = "未命名画布", options) => {
                const now = new Date().toISOString();
                const id = nanoid();
                const project: CanvasProject = {
                    id,
                    title,
                    createdAt: now,
                    updatedAt: now,
                    nodes: [],
                    connections: [],
                    chatSessions: [],
                    activeChatId: null,
                    agentConfig: options?.agentConfig || null,
                    autoTitlePending: true,
                    pendingAgentRequest: options?.pendingAgentRequest,
                    backgroundMode: "lines",
                    showImageInfo: false,
                    showConnections: true,
                    viewport: initialViewport,
                    sidePanel: DEFAULT_CANVAS_SIDE_PANEL,
                    agentPanel: options?.pendingAgentRequest ? { ...DEFAULT_CANVAS_AGENT_PANEL, open: true } : DEFAULT_CANVAS_AGENT_PANEL,
                };
                set((state) => ({
                    projects: [project, ...state.projects],
                }));
                queueProjectSave(project);
                return id;
            },
            createFilmProject: (title = "未命名影视画布", options) => {
                const project = buildFilmCanvasProject(title, {
                    id: options?.id || nanoid(),
                    now: new Date().toISOString(),
                    viewport: initialViewport,
                    sidePanel: DEFAULT_CANVAS_SIDE_PANEL,
                    agentPanel: DEFAULT_CANVAS_AGENT_PANEL,
                });
                if (options?.scriptPublicationId) project.film!.scriptPublicationId = options.scriptPublicationId;
                set((state) => ({ projects: [project, ...state.projects] }));
                queueProjectSave(project);
                return project.id;
            },
            readImageReturnProjects: async (id, ownerId) => {
                const token = useUserStore.getState().token;
                if (currentAccountId() !== ownerId) throw new Error("账号已切换");
                const readCloud = async () => {
                    if (!token) return null;
                    const enabled = accountCanvasSyncEnabled || (await fetchUserConfig(token)).syncCapabilities?.userData === true;
                    if (currentAccountId() !== ownerId || useUserStore.getState().token !== token) throw new Error("登录状态已变化");
                    return enabled ? getCanvasProject(token, id) : null;
                };
                const [local, cloud] = await Promise.all([readStoredCanvasProject(ownerId, id), readCloud()]);
                if (currentAccountId() !== ownerId || useUserStore.getState().token !== token) throw new Error("登录状态已变化");
                // 同步开启时以云端完整数据为准；本地摘要不是可编辑快照。
                const snapshots = [local, cloud].filter((project): project is CanvasProject => project != null && isLoadedProject(project));
                if (!snapshots.length) throw new Error("原画布项目已不可用");
                return snapshots;
            },
            saveProjectNow: async (id) => {
                const ownerId = currentAccountId();
                const token = useUserStore.getState().token;
                const checkSession = () => {
                    if (currentAccountId() !== ownerId || useUserStore.getState().token !== token) throw new Error("登录状态已变化");
                };
                const project = get().projects.find((item) => item.id === id);
                if (!project || !isLoadedProject(project)) throw new Error("画布项目尚未加载");
                const timer = projectSaveTimers.get(id);
                if (timer) clearTimeout(timer);
                projectSaveTimers.delete(id);
                pendingProjectSaves.delete(id);
                await projectSavePromises.get(id);
                checkSession();
                if (saveTimer) clearTimeout(saveTimer);
                saveTimer = null;
                const state: PersistedCanvasState = { projects: get().projects };
                const latest = state.projects.find(item => item.id === id);
                if (!latest || !isLoadedProject(latest)) throw new Error("画布项目尚未加载");
                queuedPersistState = state;
                const sequence = ++saveSequence;
                localSaveStatus = "saving";
                applySaveStatus();
                try {
                    await writeCanvasProjects(state.projects, ownerId);
                    if (sequence === saveSequence) localSaveStatus = "saved";
                } catch (error) {
                    if (sequence === saveSequence) localSaveStatus = "error";
                    throw error;
                } finally {
                    applySaveStatus();
                }
                checkSession();
                if (token && accountCanvasSyncEnabled) {
                    cloudSaveInFlight += 1;
                    applySaveStatus();
                    try {
                        await saveCanvasProject(token, latest);
                        checkSession();
                        cloudSaveFailures.delete(id);
                    } catch (error) {
                        cloudSaveFailures.add(id);
                        throw error;
                    } finally {
                        cloudSaveInFlight = Math.max(0, cloudSaveInFlight - 1);
                        applySaveStatus();
                    }
                }
            },
            createComicProject: (title = "未命名漫画", pipeline) => {
                const project = buildComicCanvasProject(title, {
                    id: nanoid(),
                    now: new Date().toISOString(),
                    viewport: initialViewport,
                    sidePanel: DEFAULT_CANVAS_SIDE_PANEL,
                    agentPanel: DEFAULT_CANVAS_AGENT_PANEL,
                }, pipeline);
                set((state) => ({ projects: [project, ...state.projects] }));
                queueProjectSave(project);
                return project.id;
            },
            importProject: (source) => {
                const project = buildImportedCanvasProject(source, {
                    id: nanoid(),
                    now: new Date().toISOString(),
                    viewport: initialViewport,
                    sidePanel: DEFAULT_CANVAS_SIDE_PANEL,
                    agentPanel: DEFAULT_CANVAS_AGENT_PANEL,
                });
                set((state) => ({
                    projects: [project, ...state.projects],
                }));
                queueProjectSave(project);
                return project.id;
            },
            loadProject: async (id, options) => {
                const existing = get().projects.find((item) => item.id === id) || null;
                if (existing && isLoadedProject(existing)) return existing;
                const token = useUserStore.getState().token;
                const ownerId = currentAccountId();
                if (!token || failedProjectLoads.has(id)) return existing;
                try {
                    const project = await getCanvasProject(token, id);
                    if (currentAccountId() !== ownerId || useUserStore.getState().token !== token) return null;
                    failedProjectLoads.delete(id);
                    const merged: CanvasProject = { ...project, summary: existing?.summary, loaded: true };
                    set((state) => {
                        const projects = state.projects.some((item) => item.id === id)
                            ? state.projects.map((item) => (item.id === id ? merged : item))
                            : [merged, ...state.projects];
                        if (options?.deferLocalSave) queuedPersistState = { projects };
                        return { projects };
                    });
                    return merged;
                } catch {
                    failedProjectLoads.add(id);
                    return existing;
                }
            },
            renameProject: async (id, title) => {
                const project = await get().loadProject(id);
                if (!project) return;
                const nextProject = {
                    ...project,
                    title: title.trim() || project.title,
                    autoTitlePending: false,
                    updatedAt: new Date().toISOString(),
                };
                set((state) => ({
                    projects: state.projects.map((item) =>
                        item.id === id ? nextProject : item,
                    ),
                }));
                queueProjectSave(nextProject);
            },
            deleteProjects: (ids) => {
                cancelProjectSaves(ids);
                void deleteCanvasPrefs(ids);
                void deleteImagePreviews(
                    get().projects
                        .filter((project) => ids.includes(project.id))
                        .flatMap((project) => project.nodes.map((node) => `canvas-node:${project.id}:${node.id}`)),
                );
                set((state) => ({
                    projects: state.projects.filter(
                        (project) => !ids.includes(project.id),
                    ),
                }));
            },
            updateProject: (id, patch) => {
                const project = get().projects.find(
                    (item) => item.id === id,
                );
                // 只有摘要的项目既没有可编辑内容，也不能覆盖云端数据。
                if (!project || !isLoadedProject(project)) return;
                const nextProject = {
                    ...project,
                    ...patch,
                    updatedAt: new Date().toISOString(),
                };
                set((state) => ({
                    projects: state.projects.map((item) =>
                        item.id === id ? nextProject : item,
                    ),
                }));
                queueProjectSave(nextProject);
            },
            syncWithRemote: async (token, syncEnabled) => {
                const ownerId = currentAccountId();
                const sameSession = () => currentAccountId() === ownerId && useUserStore.getState().token === token;
                if (!sameSession()) return;
                accountCanvasSyncEnabled = syncEnabled;
                if (!syncEnabled) {
                    syncFailed = false;
                    applySaveStatus();
                    return;
                }
                const localProjects = get().projects;
                const remoteSummaries = await listCanvasProjects(token).catch(
                    () => null,
                );
                if (!sameSession()) return;
                if (!remoteSummaries) {
                    syncFailed = true;
                    applySaveStatus();
                    return;
                }
                syncFailed = false;
                failedProjectLoads.clear();
                const remoteIds = new Set(remoteSummaries.map((summary) => summary.id));
                const localOnly = localProjects.filter(
                    (project) => !remoteIds.has(project.id) && isLoadedProject(project),
                );
                if (localOnly.length) {
                    await syncCanvasProjects(token, localOnly).catch(() => undefined);
                    if (!sameSession()) return;
                }
                const projects = remoteSummaries.length
                    ? mergeCanvasProjectSummaries(remoteSummaries, localProjects)
                    : localProjects;
                if (saveTimer) {
                    clearTimeout(saveTimer);
                    saveTimer = null;
                }
                const nextState = { projects };
                queuedPersistState = nextState;
                set(nextState);
                flushPendingLocalProjectUploads();
                try {
                    await writeCanvasProjects(projects);
                    localSaveStatus = "saved";
                } catch {
                    localSaveStatus = "error";
                }
                applySaveStatus();
            },
            setSyncEnabled: (enabled) => {
                accountCanvasSyncEnabled = enabled;
            },
            retrySave: () => {
                const state: PersistedCanvasState = { projects: get().projects };
                const sequence = ++saveSequence;
                if (saveTimer) {
                    clearTimeout(saveTimer);
                    saveTimer = null;
                }
                queuedPersistState = state;
                localSaveStatus = "saving";
                applySaveStatus();
                void writeCanvasProjects(state.projects)
                    .then(() => {
                        if (sequence !== saveSequence) return;
                        localSaveStatus = "saved";
                        applySaveStatus();
                    })
                    .catch(() => {
                        if (sequence !== saveSequence) return;
                        localSaveStatus = "error";
                        applySaveStatus();
                    });
                const token = useUserStore.getState().token;
                if (!token || !accountCanvasSyncEnabled) return;
                if (syncFailed) {
                    syncFailed = false;
                    applySaveStatus();
                    void get().syncWithRemote(token, true);
                }
                const failedIds = Array.from(cloudSaveFailures);
                failedIds.forEach((id) => {
                    const project = get().projects.find((item) => item.id === id);
                    if (!project) {
                        cloudSaveFailures.delete(id);
                        return;
                    }
                    pendingProjectSaves.set(id, { ownerId: currentAccountId(), token, project });
                    void flushProjectSave(id);
                });
                applySaveStatus();
            },
        }),
        {
            name: CANVAS_STORE_KEY,
            storage: canvasStorage,
            partialize: (state) =>
                ({
                    projects: state.projects,
                }) as StorageValue<CanvasStore>["state"],
            onRehydrateStorage: () => () => {
                useCanvasStore.setState({ hydrated: true });
                flushPendingLocalProjectUploads();
            },
        },
    ),
);

/** 生成不与现有项目撞名的默认标题；删除项目后新建也不会复用旧编号。 */
export function nextCanvasProjectTitle() {
    const titles = new Set(useCanvasStore.getState().projects.map((project) => project.title));
    let title = "矩灵画布";
    for (let i = 1; titles.has(title); i++) title = `矩灵画布 ${i}`;
    return title;
}
