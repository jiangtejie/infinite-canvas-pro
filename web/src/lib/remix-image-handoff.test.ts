import assert from "node:assert/strict";
import test from "node:test";
import { currentAccountId } from "./account-storage";
import { localForageStorage } from "./localforage-storage";
import { consumeRemixImageReturn, createRemixImageHandoff, readRemixImageHandoff, resolveRemixImageMedia, selectRemixImageReturn } from "./remix-image-handoff";
import { imageStore } from "@/services/image-storage";
import { useUserStore } from "@/stores/use-user-store";

test("one explicit selection per token; a different account cannot read or return it", async () => {
    const original = { ...localForageStorage };
    const { user: originalUser, token: originalToken } = useUserStore.getState();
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
    try {
        const ownerId = currentAccountId();
        const target = { ownerId, projectId: "project", sourceId: "source", sourceSignature: "source-v1", lineageId: "source", runId: "run", approvalKey: "v1", nodeId: "slot", mediaIdentity: "media", taskIdentity: "task" };
        const media = { content: "https://example.test/source.png" };
        const handoff = await createRemixImageHandoff({ target, media });
        assert.equal((await readRemixImageHandoff(handoff.id))?.selected, undefined);
        useUserStore.setState({ user: { ...originalUser, id: `${ownerId}-other` } as NonNullable<typeof originalUser> });
        assert.equal(await readRemixImageHandoff(handoff.id), null);
        await assert.rejects(selectRemixImageReturn(handoff.id, media));
        useUserStore.setState({ user: originalUser });
        const selected = { content: "https://example.test/second.png" };
        const inline = { content: "data:image/png;base64,YQ==" };
        const a = await createRemixImageHandoff({ target, media: inline });
        const b = await createRemixImageHandoff({ target, media: inline });
        assert.match(a.media.storageKey || "", /^image:/);
        assert.equal(a.media.storageKey, b.media.storageKey);
        const restored = await resolveRemixImageMedia({ storageKey: a.media.storageKey }, ownerId);
        assert.equal(await (await fetch(restored.content)).text(), "a");
        const localKey = "image:handoff-existing";
        blobs.set(localKey, new Blob(["local"], { type: "image/png" }));
        const keyed = await createRemixImageHandoff({ target, media: { storageKey: localKey } });
        assert.equal(keyed.media.storageKey, localKey);
        assert.equal(await (await fetch((await resolveRemixImageMedia(keyed.media, ownerId)).content)).text(), "local");
        const picks = await Promise.allSettled([
            selectRemixImageReturn(handoff.id, selected),
            selectRemixImageReturn(handoff.id, media),
        ]);
        assert.deepEqual(picks[0], { status: "fulfilled", value: `/canvas/project?imageReturn=${handoff.id}` });
        assert.equal(picks[1].status, "rejected");
        await assert.rejects(selectRemixImageReturn(handoff.id, { content: "https://example.test/third.png" }));
        assert.deepEqual((await readRemixImageHandoff(handoff.id))?.selected, selected);
        assert.equal(await consumeRemixImageReturn(handoff.id, "other-project"), null);
        const claims = await Promise.all([
            consumeRemixImageReturn(handoff.id, "project"),
            consumeRemixImageReturn(handoff.id, "project"),
        ]);
        assert.equal(claims.filter(Boolean).length, 1);
        assert.deepEqual(claims.find(Boolean)?.selected, selected);
        assert.equal(await readRemixImageHandoff(handoff.id), null);
        await assert.rejects(selectRemixImageReturn(handoff.id, media));

        const queued = await createRemixImageHandoff({ target, media });
        let release!: () => void;
        const blocked = new Promise<void>(resolve => { release = resolve; });
        const queuedKey = [...data.keys()].find(key => key.endsWith(`:${queued.id}`))!;
        lockQueue.set(queuedKey, blocked);
        const selecting = selectRemixImageReturn(queued.id, selected);
        await Promise.resolve();
        useUserStore.setState({ token: `${originalToken}-changed` });
        release();
        await assert.rejects(selecting, /登录状态/);
        assert.equal((await readRemixImageHandoff(queued.id))?.selected, undefined);
    } finally {
        Object.assign(localForageStorage, original);
        Object.assign(imageStore, { getItem, setItem });
        useUserStore.setState({ user: originalUser, token: originalToken });
        if (originalLocks) Object.defineProperty(navigator, "locks", originalLocks);
        else Reflect.deleteProperty(navigator, "locks");
    }
});
