import assert from "node:assert/strict";
import test from "node:test";
import { currentAccountId } from "./account-storage";
import { localForageStorage } from "./localforage-storage";
import { consumeSeriesImageReturn, createSeriesImageHandoff, readSeriesImageHandoff, selectSeriesImageReturn } from "./series-image-handoff";
import { imageStore } from "@/services/image-storage";
import { useUserStore } from "@/stores/use-user-store";

test("series returns stay account and draft scoped, and one explicit selection is consumed once", async () => {
    const original = { ...localForageStorage };
    const { user: originalUser } = useUserStore.getState();
    const originalLocks = Object.getOwnPropertyDescriptor(navigator, "locks");
    const lockQueue = new Map<string, Promise<unknown>>();
    Object.defineProperty(navigator, "locks", { configurable: true, value: {
        request<T>(name: string, callback: () => Promise<T>) {
            const task = (lockQueue.get(name) || Promise.resolve()).catch(() => undefined).then(callback);
            lockQueue.set(name, task);
            return task;
        },
    } });
    const data = new Map<string, string>();
    const blobs = new Map<string, unknown>();
    const { getItem, setItem } = imageStore;
    imageStore.getItem = async <T>(key: string) => (blobs.get(key) as T | undefined) ?? null;
    imageStore.setItem = async <T>(key: string, value: T) => { blobs.set(key, value); return value; };
    localForageStorage.getItem = key => data.get(key) ?? null;
    localForageStorage.setItem = (key, value) => { data.set(key, value); };
    localForageStorage.removeItem = key => { data.delete(key); };
    const requests: string[] = [];
    const networkFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        requests.push(String(input));
        return networkFetch(input, init);
    }) as typeof fetch;
    try {
        const ownerId = currentAccountId();
        const target = { ownerId, workflowId: "flow-1", runCreatedAt: 1760000000000, draftId: "draft-1", itemIdentity: JSON.stringify({ adoptedId: "a1", taskId: "t1", resultIds: ["r1", "r2"] }) };
        const media = { content: "https://example.test/series-1.png", width: 1024, height: 1024 };
        const handoff = await createSeriesImageHandoff({ target, media });
        assert.equal(handoff.id.length, 21);
        assert.deepEqual((await readSeriesImageHandoff(handoff.id))?.target, target);
        assert.equal((await readSeriesImageHandoff(handoff.id))?.selected, undefined);
        assert.equal(await readSeriesImageHandoff("not-a-nanoid"), null);
        assert.equal(await consumeSeriesImageReturn(handoff.id, "flow-1", "draft-1"), null);
        assert.deepEqual(requests, []);

        useUserStore.setState({ user: { ...originalUser, id: `${ownerId}-other` } as NonNullable<typeof originalUser> });
        assert.equal(await readSeriesImageHandoff(handoff.id), null);
        await assert.rejects(selectSeriesImageReturn(handoff.id, media));
        assert.equal(await consumeSeriesImageReturn(handoff.id, "flow-1", "draft-1"), null);
        useUserStore.setState({ user: originalUser });
        assert.equal((await readSeriesImageHandoff(handoff.id))?.id, handoff.id);

        const selected = { content: "https://example.test/series-pick.png", resultId: "img-pick" };
        const picks = await Promise.allSettled([
            selectSeriesImageReturn(handoff.id, selected),
            selectSeriesImageReturn(handoff.id, media),
        ]);
        assert.deepEqual(picks[0], { status: "fulfilled", value: `/workflows?seriesReturn=${handoff.id}` });
        assert.equal(picks[1].status, "rejected");
        await assert.rejects(selectSeriesImageReturn(handoff.id, { content: "https://example.test/series-third.png" }));
        assert.deepEqual((await readSeriesImageHandoff(handoff.id))?.selected, selected);

        assert.equal(await consumeSeriesImageReturn(handoff.id, "other-flow", "draft-1"), null);
        assert.equal(await consumeSeriesImageReturn(handoff.id, "flow-1", "other-draft"), null);
        const claims = await Promise.all([
            consumeSeriesImageReturn(handoff.id, "flow-1", "draft-1"),
            consumeSeriesImageReturn(handoff.id, "flow-1", "draft-1"),
        ]);
        assert.equal(claims.filter(Boolean).length, 1);
        assert.deepEqual(claims.find(Boolean)?.selected, selected);
        assert.equal(await readSeriesImageHandoff(handoff.id), null);
        assert.equal(await consumeSeriesImageReturn(handoff.id, "flow-1", "draft-1"), null);
        assert.deepEqual(requests, []);

        const inline = { content: "data:image/png;base64,YQ==", width: 1, height: 1 };
        const a = await createSeriesImageHandoff({ target, media: inline });
        const b = await createSeriesImageHandoff({ target, media: inline });
        assert.match(a.media.storageKey || "", /^image:/);
        assert.equal(a.media.storageKey, b.media.storageKey);
        assert.equal(a.media.content, undefined);
        assert.equal((blobs.get(a.media.storageKey!) as Blob).size, 1);
        assert.deepEqual(requests, [inline.content, inline.content]);
        assert.equal(await selectSeriesImageReturn(a.id, { content: "data:image/png;base64,Yg==", resultId: "img-inline" }), `/workflows?seriesReturn=${a.id}`);
        const picked = (await readSeriesImageHandoff(a.id))?.selected;
        assert.match(picked?.storageKey || "", /^image:/);
        assert.notEqual(picked?.storageKey, a.media.storageKey);
        assert.equal(picked?.resultId, "img-inline");
        assert.equal((blobs.get(picked!.storageKey!) as Blob).size, 1);
        assert.deepEqual(requests, [inline.content, inline.content, "data:image/png;base64,Yg=="]);
    } finally {
        Object.assign(localForageStorage, original);
        Object.assign(imageStore, { getItem, setItem });
        useUserStore.setState({ user: originalUser });
        globalThis.fetch = networkFetch;
        if (originalLocks) Object.defineProperty(navigator, "locks", originalLocks);
        else Reflect.deleteProperty(navigator, "locks");
    }
});
