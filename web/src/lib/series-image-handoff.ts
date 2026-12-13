import { nanoid } from "nanoid";
import { currentAccountId, waitForUserStoreHydration } from "@/lib/account-storage";
import { localForageStorage } from "@/lib/localforage-storage";
import { persistMedia, type RemixImageMedia } from "@/lib/remix-image-handoff";
import { useUserStore } from "@/stores/use-user-store";

/** 显式采用的图片带图片历史 id，用于回写系列制作项的 resultIds 与采用结果。 */
export type SeriesImageMedia = RemixImageMedia & { resultId?: string };

export type SeriesImageTarget = {
    ownerId: string;
    workflowId: string;
    runCreatedAt: number;
    draftId: string;
    itemIdentity: string;
};

export type SeriesImageHandoff = {
    id: string;
    target: SeriesImageTarget;
    media: SeriesImageMedia;
    selected?: SeriesImageMedia;
};

const keyFor = (ownerId: string, id: string) => `series-image-handoff:v1:${encodeURIComponent(ownerId)}:${id}`;
const validId = (id: string) => /^[\w-]{21}$/.test(id);

function requireOwner(ownerId: string) {
    if (currentAccountId() !== ownerId) throw new Error("账号已切换，无法读取或回写系列图片");
}

async function save(handoff: SeriesImageHandoff) {
    requireOwner(handoff.target.ownerId);
    await localForageStorage.setItem(keyFor(handoff.target.ownerId, handoff.id), JSON.stringify(handoff));
    requireOwner(handoff.target.ownerId);
}

/** persistMedia 只保留媒体本身；显式采用的图片历史 id 需要一起存进回传记录。 */
async function persistSeriesMedia(media: SeriesImageMedia, ownerId: string): Promise<SeriesImageMedia> {
    const persisted = await persistMedia(media, ownerId);
    return media.resultId ? { ...persisted, resultId: media.resultId } : persisted;
}

export async function createSeriesImageHandoff({ target, media }: Pick<SeriesImageHandoff, "target" | "media">): Promise<SeriesImageHandoff> {
    await waitForUserStoreHydration();
    const handoff = { id: nanoid(), target, media: await persistSeriesMedia(media, target.ownerId) };
    await save(handoff);
    return handoff;
}

/** Account namespace is checked before fetching the record; a token alone does not locate its payload. */
export async function readSeriesImageHandoff(id: string): Promise<SeriesImageHandoff | null> {
    if (!validId(id)) return null;
    await waitForUserStoreHydration();
    return readOwnedHandoff(currentAccountId(), id);
}

async function readOwnedHandoff(ownerId: string, id: string) {
    const raw = await localForageStorage.getItem(keyFor(ownerId, id));
    if (!raw || currentAccountId() !== ownerId) return null;
    try {
        const handoff = JSON.parse(raw) as SeriesImageHandoff | null;
        return handoff?.id === id && handoff.target?.ownerId === ownerId ? handoff : null;
    } catch {
        return null;
    }
}

const pending = new Map<string, Promise<unknown>>();
async function mutateHandoff<T>(id: string, mutate: (ownerId: string, checkSession: () => void) => Promise<T>): Promise<T> {
    await waitForUserStoreHydration();
    const ownerId = currentAccountId();
    const token = useUserStore.getState().token;
    const key = keyFor(ownerId, id);
    const checkSession = () => {
        requireOwner(ownerId);
        if (useUserStore.getState().token !== token) throw new Error("登录状态已变化，请重新打开系列工作台");
    };
    const run = () => {
        checkSession();
        return mutate(ownerId, checkSession);
    };
    if (globalThis.navigator?.locks) return navigator.locks.request(key, run);
    // 不支持 Web Locks 时，仅在当前页面串行。
    const task = (pending.get(key) || Promise.resolve()).catch(() => undefined).then(run);
    pending.set(key, task);
    try {
        return await task;
    } finally {
        if (pending.get(key) === task) pending.delete(key);
    }
}

/** Call only for an explicitly adopted existing candidate. Returns a workflow href; never generates. */
export async function selectSeriesImageReturn(id: string, selected: SeriesImageMedia): Promise<string> {
    if (!validId(id)) throw new Error("回传请求无效");
    return mutateHandoff(id, async (ownerId, checkSession) => {
        const handoff = await readOwnedHandoff(ownerId, id);
        if (!handoff || handoff.selected) throw new Error("回传请求不存在或已经选择，图片仍保留在候选列表");
        checkSession();
        const media = await persistSeriesMedia(selected, ownerId);
        checkSession();
        await save({ ...handoff, selected: media });
        checkSession();
        return `/workflows?seriesReturn=${id}`;
    });
}

/** Claims an already selected candidate once, after the series workflow confirms adoption. */
export async function consumeSeriesImageReturn(id: string, workflowId: string, draftId: string): Promise<SeriesImageHandoff | null> {
    if (!validId(id)) return null;
    return mutateHandoff(id, async (ownerId, checkSession) => {
        const handoff = await readOwnedHandoff(ownerId, id);
        if (!handoff?.selected || handoff.target.workflowId !== workflowId || handoff.target.draftId !== draftId) return null;
        checkSession();
        await localForageStorage.removeItem(keyFor(ownerId, id));
        checkSession();
        return handoff;
    });
}
