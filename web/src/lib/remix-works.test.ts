import assert from "node:assert/strict";
import test from "node:test";
import localforage from "localforage";

// 只接管作品库实例，其余 localforage 实例保持测试预置行为。
const data = new Map<string, unknown>();
const store = {
    getItem: async (key: string) => data.get(key) ?? null,
    setItem: async (key: string, value: unknown) => { data.set(key, value); return value; },
    removeItem: async (key: string) => { data.delete(key); },
    iterate: async (callback: (value: unknown, key: string, index: number) => void) => {
        let index = 0;
        for (const [key, value] of [...data]) callback(value, key, index++);
    },
    keys: async () => [...data.keys()],
    clear: async () => data.clear(),
};
const originalCreateInstance = localforage.createInstance;
let module: typeof import("./remix-works") | undefined;
async function loadWorks() {
    if (module) return module;
    localforage.createInstance = ((options: { name?: string } = {}) =>
        options.name === "infinite-canvas-works" ? store : originalCreateInstance.call(localforage, options)) as unknown as typeof localforage.createInstance;
    try {
        module = await import("./remix-works");
    } finally {
        localforage.createInstance = originalCreateInstance;
    }
    return module;
}

const sources = [{ content: "data:image/png,first" }, { content: "data:image/png,second" }];
const noop = () => {};
const input = (patch: { lineageId?: string; title?: string } = {}) => ({
    kind: "graphic" as const,
    scene: "remix" as const,
    lineageId: "lineage-a",
    source: { type: "canvas" as const, id: "canvas-a", title: "画布 A" },
    projectId: "canvas-a",
    projectTitle: "画布 A",
    title: "标题",
    body: "正文",
    tags: ["标签"],
    ...patch,
});

test("定稿归档幂等，配图按定稿顺序保存", async () => {
    const { archiveWork, listWorks, workId } = await loadWorks();
    const first = await archiveWork("archive-owner", "final-a", input(), sources, noop);
    assert.equal(first.id, await workId("lineage-a", "final-a"));
    assert.equal(first.kind, "graphic");
    assert.equal(first.version, 1);
    assert.deepEqual(await Promise.all(first.images.map(blob => blob.text())), ["first", "second"]);
    const again = await archiveWork("archive-owner", "final-a", input({ title: "被忽略的标题" }), [...sources].reverse(), noop);
    assert.equal(again.id, first.id);
    assert.equal(again.title, "标题");
    assert.deepEqual(await Promise.all(again.images.map(blob => blob.text())), ["first", "second"]);
    assert.equal((await listWorks("archive-owner")).length, 1);
});

test("同一来源的版本号逐个递增，不同来源互不影响", async () => {
    const { archiveWork, listVersions } = await loadWorks();
    const first = await archiveWork("version-owner", "final-a", input(), sources, noop);
    assert.equal(first.version, 1);
    const second = await archiveWork("version-owner", "final-b", input(), sources, noop);
    assert.equal(second.version, 2);
    const other = await archiveWork("version-owner", "final-a", input({ lineageId: "lineage-b" }), sources, noop);
    assert.equal(other.version, 1);
    assert.deepEqual((await listVersions("version-owner", "lineage-a")).map(work => work.version), [1, 2]);
});

test("另存新版本复制原作品且不改动原记录，同一补丁重复保存返回同一版本", async () => {
    const { archiveWork, listWorks, readWork, saveWorkVariant } = await loadWorks();
    const origin = await archiveWork("variant-owner", "final-a", input(), sources, noop);
    const patch = { title: "新标题", body: "新正文", tags: ["新标签"] };
    const variant = await saveWorkVariant("variant-owner", origin.id, patch);
    assert.notEqual(variant.id, origin.id);
    assert.equal(variant.parentId, origin.id);
    assert.equal(variant.lineageId, origin.lineageId);
    assert.equal(variant.version, origin.version + 1);
    assert.equal(variant.createdAt >= origin.createdAt, true);
    assert.deepEqual(await Promise.all(variant.images.map(blob => blob.text())), ["first", "second"]);
    const stored = await readWork("variant-owner", origin.id);
    assert.equal(stored?.title, "标题");
    assert.equal(stored?.version, origin.version);
    const repeat = await saveWorkVariant("variant-owner", origin.id, patch);
    assert.equal(repeat.id, variant.id);
    assert.equal((await listWorks("variant-owner")).length, 2);
    const next = await archiveWork("variant-owner", "final-c", input(), sources, noop);
    assert.equal(next.version, variant.version + 1);
});

test("另存新版本可按有序 sources 替换图片，顺序或图片不同视为新版本且原作品不变", async () => {
    const { archiveWork, listWorks, readWork, saveWorkVariant } = await loadWorks();
    const origin = await archiveWork("variant-source-owner", "final-a", input(), sources, noop);
    const patch = { title: "新标题", body: "新正文", tags: ["新标签"] };
    const ordered = [{ content: "data:image/png,second" }, { content: "data:image/png,first" }];
    const variant = await saveWorkVariant("variant-source-owner", origin.id, patch, ordered);
    assert.equal(variant.parentId, origin.id);
    assert.equal(variant.version, origin.version + 1);
    assert.deepEqual(await Promise.all(variant.images.map(blob => blob.text())), ["second", "first"]);
    const repeat = await saveWorkVariant("variant-source-owner", origin.id, patch, ordered);
    assert.equal(repeat.id, variant.id);
    const reordered = await saveWorkVariant("variant-source-owner", origin.id, patch, [...ordered].reverse());
    assert.notEqual(reordered.id, variant.id);
    assert.equal(reordered.version, variant.version + 1);
    assert.deepEqual(await Promise.all(reordered.images.map(blob => blob.text())), ["first", "second"]);
    const different = await saveWorkVariant("variant-source-owner", origin.id, patch, [{ content: "data:image/png,third" }]);
    assert.equal(different.version, reordered.version + 1);
    const stored = await readWork("variant-source-owner", origin.id);
    assert.equal(stored?.title, "标题");
    assert.equal(stored?.version, origin.version);
    assert.deepEqual(await Promise.all(stored!.images.map(blob => blob.text())), ["first", "second"]);
    assert.equal((await listWorks("variant-source-owner")).length, 4);
});

test("作品按账号隔离，不能跨账号读取或另存", async () => {
    const { archiveWork, listWorks, readWork, saveWorkVariant } = await loadWorks();
    const own = await archiveWork("owner-one", "final-a", input(), sources, noop);
    assert.equal((await listWorks("owner-two")).length, 0);
    assert.equal(await readWork("owner-two", own.id), null);
    await assert.rejects(saveWorkVariant("owner-two", own.id, { title: "越权", body: "", tags: [] }));
    assert.equal((await listWorks("owner-one")).length, 1);
});

test("单图保存为作品幂等，来源与提示词保留", async () => {
    const { listWorks, saveImageWork } = await loadWorks();
    const save = () => saveImageWork("image-owner", {
        title: "一只橘猫",
        prompt: "一只橘猫趴在窗台上",
        image: { id: "image-1", content: "data:image/png,cat" },
        source: { type: "image", id: "image-1" },
    });
    const work = await save();
    assert.equal(work.kind, "image");
    assert.equal(work.lineageId, "image:image-1");
    assert.equal(work.version, 1);
    assert.equal(work.prompt, "一只橘猫趴在窗台上");
    assert.equal(await work.images[0].text(), "cat");
    assert.equal((await save()).id, work.id);
    assert.equal((await listWorks("image-owner")).length, 1);
});

test("只剩 blob: 地址的配图直接读取，不经过图片代理", async () => {
    const { saveImageWork } = await loadWorks();
    const originalFetch = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
        calls.push(String(input));
        return new Response(new Blob(["blob-image"], { type: "image/webp" }), { status: 200 });
    }) as typeof fetch;
    try {
        const work = await saveImageWork("blob-owner", { title: "会话图", prompt: "", image: { id: "image-blob", content: "blob:https://example.test/first" } });
        assert.equal(await work.images[0].text(), "blob-image");
        assert.equal(work.images[0].type, "image/webp");
        assert.deepEqual(calls, ["blob:https://example.test/first"]);
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test("blob: 地址读到的不是图片时保存失败且不写入作品", async () => {
    const { listWorks, saveImageWork } = await loadWorks();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(new Blob(["nope"], { type: "text/plain" }), { status: 200 })) as typeof fetch;
    try {
        await assert.rejects(
            saveImageWork("blob-bad-owner", { title: "坏图", prompt: "", image: { id: "image-blob-bad", content: "blob:https://example.test/bad" } }),
            /配图读取失败/,
        );
    } finally {
        globalThis.fetch = originalFetch;
    }
    assert.equal((await listWorks("blob-bad-owner")).length, 0);
});

test("同一来源并发保存按 Web Locks 串行，两个标签页不会拿到同一版本号", async () => {
    const { archiveWork } = await loadWorks();
    const original = globalThis.navigator;
    const names: string[] = [];
    let tail: Promise<unknown> = Promise.resolve();
    const locks = {
        request: <T>(name: string, run: () => Promise<T>) => {
            names.push(name);
            const result = tail.then(run);
            tail = result.catch(() => undefined);
            return result;
        },
    };
    Object.defineProperty(globalThis, "navigator", { value: { locks }, configurable: true });
    try {
        const results = await Promise.all([
            archiveWork("lock-owner", "final-a", input({ lineageId: "lineage-lock" }), sources, noop),
            archiveWork("lock-owner", "final-b", input({ lineageId: "lineage-lock" }), sources, noop),
        ]);
        assert.deepEqual(results.map(work => work.version).sort(), [1, 2]);
        assert.deepEqual(names, ["infinite-canvas-works:lineage-lock", "infinite-canvas-works:lineage-lock"]);
    } finally {
        Object.defineProperty(globalThis, "navigator", { value: original, configurable: true });
    }
});

test("没有 Web Locks 时同来源并发保存仍在页面内排队，版本号不重复", async () => {
    const { archiveWork } = await loadWorks();
    assert.equal(globalThis.navigator?.locks, undefined);
    const results = await Promise.all([
        archiveWork("fallback-owner", "final-a", input({ lineageId: "lineage-fallback" }), sources, noop),
        archiveWork("fallback-owner", "final-b", input({ lineageId: "lineage-fallback" }), sources, noop),
    ]);
    assert.deepEqual(results.map(work => work.version).sort(), [1, 2]);
});
