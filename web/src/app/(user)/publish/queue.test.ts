import assert from "node:assert/strict";
import test from "node:test";
import { publishState, publishQueue } from "./queue";
import type { PublishRecord } from "@/services/api/publish";
import type { RemixWork } from "@/lib/remix-works";

const record = { id: "r", source: "work", sourceId: "a", status: "issued", expiresAt: "2026-01-01T00:00:00Z" } as PublishRecord;
test("二维码过期不代表已发布，手动确认优先", () => {
    assert.equal(publishState(undefined, 0), "待发布");
    assert.equal(publishState(record, 0), "待扫码");
    assert.equal(publishState(record, Date.parse(record.expiresAt)), "已过期");
    assert.equal(publishState({ ...record, status: "confirmed", expired: true }, 0), "已发布");
});
test("同作品重发不重复待办，保留其他画布和异地记录", () => {
    const rows = publishQueue([{ id: "a" }, { id: "b" }] as RemixWork[], [record, { ...record, id: "old" }, { ...record, id: "c", source: "canvas" }, { ...record, id: "d", sourceId: "other" }]);
    assert.deepEqual(rows.map(r => [r.work?.id, r.record?.id]), [["b", undefined], ["a", "r"], [undefined, "c"], [undefined, "d"]]);
});
