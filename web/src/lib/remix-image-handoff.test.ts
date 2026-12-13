import assert from "node:assert/strict";
import test from "node:test";
import { currentAccountId } from "./account-storage";
import { localForageStorage } from "./localforage-storage";
import * as handoffs from "./remix-image-handoff";
const { createRemixImageHandoff, readRemixImageHandoff, selectRemixImageReturn } = handoffs;
import { useUserStore } from "@/stores/use-user-store";

test("one explicit selection per token; a different account cannot read or return it", async () => {
    const original = { ...localForageStorage };
    const originalUser = useUserStore.getState().user;
    const data = new Map<string, string>();
    localForageStorage.getItem = key => data.get(key) ?? null;
    localForageStorage.setItem = (key, value) => { data.set(key, value); };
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
        const href = await selectRemixImageReturn(handoff.id, selected);
        assert.equal(href, `/canvas/project?imageReturn=${handoff.id}`);
        await assert.rejects(selectRemixImageReturn(handoff.id, { content: "https://example.test/third.png" }));
        assert.deepEqual((await readRemixImageHandoff(handoff.id))?.selected, selected);
        assert.equal(await handoffs.consumeRemixImageReturn(handoff.id, "other-project"), null);
        const claims = await Promise.all([
            handoffs.consumeRemixImageReturn(handoff.id, "project"),
            handoffs.consumeRemixImageReturn(handoff.id, "project"),
        ]);
        assert.equal(claims.filter(Boolean).length, 1);
        assert.deepEqual(claims.find(Boolean)?.selected, selected);
        assert.equal(await readRemixImageHandoff(handoff.id), null);
        await assert.rejects(selectRemixImageReturn(handoff.id, media));
    } finally {
        Object.assign(localForageStorage, original);
        useUserStore.setState({ user: originalUser });
    }
});
