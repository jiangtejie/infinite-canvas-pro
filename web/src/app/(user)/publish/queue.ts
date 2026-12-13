import type { PublishRecord } from "@/services/api/publish";
import type { RemixWork } from "@/lib/remix-works";

export function publishState(record: PublishRecord | undefined, now: number) {
    if (!record) return "待发布";
    if (record.status === "confirmed") return "已发布";
    return record.expired || Date.parse(record.expiresAt) <= now ? "已过期" : "待扫码";
}

export type PublishRow = { work?: RemixWork; record?: PublishRecord };

export function publishQueue(works: RemixWork[], records: PublishRecord[]) {
    const byId = new Map(works.map(work => [work.id, work]));
    const seen = new Set<string>();
    const rows: PublishRow[] = [];
    for (const record of records) {
        const id = record.source === "work" && record.sourceId;
        if (id && seen.has(id) && record.status !== "confirmed") continue;
        if (id) seen.add(id);
        rows.push({ work: id ? byId.get(id) : undefined, record });
    }
    return [...works.filter(work => !seen.has(work.id)).map(work => ({ work, record: undefined })), ...rows];
}
