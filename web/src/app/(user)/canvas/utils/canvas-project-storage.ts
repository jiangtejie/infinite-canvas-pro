import localforage from "localforage";

import { currentAccountId, waitForUserStoreHydration } from "@/lib/account-storage";
import { localForageStorage } from "@/lib/localforage-storage";
import { CANVAS_STORE_KEY } from "@/lib/storage-keys";
import type { CanvasProject } from "../stores/use-canvas-store";

// 每个画布单独一个 IndexedDB 键，任一改动只写变化的那份，不再序列化整个画布库。
export const canvasProjectStorage = localforage.createInstance({ name: "infinite-canvas", storeName: "canvas_projects" });
const store = canvasProjectStorage;
const persistedProjects = new Map<string, CanvasProject>();
let persistedOwner = "";

function accountPrefix(accountId: string) {
    return `${encodeURIComponent(accountId)}:`;
}

function legacyKey(accountId: string) {
    return `${CANVAS_STORE_KEY}:${encodeURIComponent(accountId)}`;
}

function resetOwner(accountId: string) {
    if (persistedOwner === accountId) return;
    persistedOwner = accountId;
    persistedProjects.clear();
}

export function diffCanvasProjectWrites(previous: ReadonlyMap<string, CanvasProject>, projects: CanvasProject[]) {
    const nextIds = new Set(projects.map((project) => project.id));
    return {
        changed: projects.filter((project) => previous.get(project.id) !== project),
        removed: Array.from(previous.keys()).filter((id) => !nextIds.has(id)),
    };
}

export function seedCanvasProjectRefs(projects: CanvasProject[]) {
    resetOwner(currentAccountId());
    persistedProjects.clear();
    projects.forEach((project) => persistedProjects.set(project.id, project));
}

async function readAccountProjects(accountId: string) {
    const prefix = accountPrefix(accountId);
    const keys = (await store.keys()).filter((key) => key.startsWith(prefix));
    const values = await Promise.all(keys.map((key) => store.getItem<CanvasProject>(key).catch(() => null)));
    return values.filter((value): value is CanvasProject => Boolean(value));
}

async function writeRawProjects(accountId: string, projects: CanvasProject[]) {
    const prefix = accountPrefix(accountId);
    await Promise.all(projects.map((project) => store.setItem(prefix + project.id, project)));
}

async function removeRawProjects(accountId: string) {
    const prefix = accountPrefix(accountId);
    const keys = (await store.keys()).filter((key) => key.startsWith(prefix));
    await Promise.all(keys.map((key) => store.removeItem(key)));
}

async function readLegacyProjects(accountId: string) {
    const raw = await Promise.resolve(localForageStorage.getItem(legacyKey(accountId))).catch(() => null);
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw) as { state?: { projects?: CanvasProject[] } };
        return Array.isArray(parsed.state?.projects) ? parsed.state.projects : [];
    } catch {
        return [];
    }
}

async function removeLegacyProjects(accountId: string) {
    await Promise.resolve(localForageStorage.removeItem(legacyKey(accountId))).catch(() => undefined);
}

/** 读取当前账号的画布；兼容旧版整体 blob，并在登录后接管游客分区。 */
export async function loadCanvasProjectState(): Promise<CanvasProject[] | null> {
    try {
        await waitForUserStoreHydration();
        const accountId = currentAccountId();
        resetOwner(accountId);
        let projects = await readAccountProjects(accountId);

        // 旧版整库 blob 一次性拆成单项目键；写成功后再删旧 blob，避免迁移失败丢数据。
        const legacy = await readLegacyProjects(accountId);
        if (legacy.length) {
            const known = new Set(projects.map((project) => project.id));
            const missing = legacy.filter((project) => !known.has(project.id));
            if (missing.length) {
                try {
                    await writeRawProjects(accountId, missing);
                    projects = [...projects, ...missing];
                } catch {
                    // 迁移失败时保留旧 blob，下次启动再试。
                }
            }
            const migrated = new Set(projects.map((project) => project.id));
            if (legacy.every((project) => migrated.has(project.id))) {
                await removeLegacyProjects(accountId);
            }
        }

        if (!projects.length && accountId !== "guest") {
            const guest = await readAccountProjects("guest");
            if (guest.length) {
                try {
                    await writeRawProjects(accountId, guest);
                    await removeRawProjects("guest");
                    projects = guest;
                } catch {
                    // 游客数据保留在 guest 分区，下次登录再接管。
                }
            } else {
                const guestLegacy = await readLegacyProjects("guest");
                if (guestLegacy.length) {
                    try {
                        await writeRawProjects(accountId, guestLegacy);
                        await removeLegacyProjects("guest");
                        projects = guestLegacy;
                    } catch {
                        // 同上，保留游客分区。
                    }
                }
            }
        }

        seedCanvasProjectRefs(projects);
        return projects.length ? projects : null;
    } catch {
        // IndexedDB 不可用时退回空列表，远端同步仍可工作。
        return null;
    }
}

let writeQueue: Promise<void> = Promise.resolve();

export function readStoredCanvasProject(accountId: string, projectId: string) {
    return store.getItem<CanvasProject>(accountPrefix(accountId) + projectId);
}

/** 只写引用发生变化的画布；入队时绑定分区，不在队列中重新读取账号。 */
export function writeCanvasProjects(projects: CanvasProject[], accountId = currentAccountId()) {
    const task = writeQueue.then(() => writeCanvasProjectsNow(accountId, projects));
    writeQueue = task.catch(() => undefined);
    return task;
}

async function writeCanvasProjectsNow(accountId: string, projects: CanvasProject[]) {
    resetOwner(accountId);
    const prefix = accountPrefix(accountId);
    const { changed, removed } = diffCanvasProjectWrites(persistedProjects, projects);
    if (!changed.length && !removed.length) return;
    await Promise.all([
        ...changed.map((project) => store.setItem(prefix + project.id, project)),
        ...removed.map((id) => store.removeItem(prefix + id)),
    ]);
    // 写入成功后才更新引用表，失败的项目下次还会被重试。
    changed.forEach((project) => persistedProjects.set(project.id, project));
    removed.forEach((id) => persistedProjects.delete(id));
}

export async function removeCanvasProjectStorage() {
    await waitForUserStoreHydration();
    const accountId = currentAccountId();
    resetOwner(accountId);
    await Promise.all([removeRawProjects(accountId), removeLegacyProjects(accountId)]);
    persistedProjects.clear();
}

/** 媒体清理需要其他账号分区里仍被引用的画布；同时扫描尚未迁移的旧 blob。 */
export async function readOtherAccountCanvasProjects(): Promise<CanvasProject[]> {
    await waitForUserStoreHydration();
    const currentPrefix = accountPrefix(currentAccountId());
    const keys = (await store.keys()).filter((key) => !key.startsWith(currentPrefix));
    const projects = (await Promise.all(keys.map((key) => store.getItem<CanvasProject>(key).catch(() => null))))
        .filter((value): value is CanvasProject => Boolean(value));

    const legacyPrefix = `${CANVAS_STORE_KEY}:`;
    const legacyKeys = (await localforage.keys()).filter((key) => key.startsWith(legacyPrefix) && !key.startsWith(legacyKey(currentAccountId())));
    for (const key of legacyKeys) {
        const raw = await localforage.getItem<string>(key).catch(() => null);
        if (!raw) continue;
        try {
            const parsed = JSON.parse(raw) as { state?: { projects?: CanvasProject[] } };
            if (Array.isArray(parsed.state?.projects)) projects.push(...parsed.state.projects);
        } catch {
            // 损坏的旧 blob 忽略，避免阻塞清理。
        }
    }
    return projects;
}
