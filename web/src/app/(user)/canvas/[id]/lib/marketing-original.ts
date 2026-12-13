import type { RemixSetupResult } from "../../components/canvas-remix-setup";

type Original = { goal: string; count: number };
export type OriginalSetup = RemixSetupResult & { original: Original };

export function readOriginalSetup(raw: string | null, ownerId: string): OriginalSetup {
    if (!raw) throw new Error("未找到创作需求，请返回营销创作重新开始");
    const data = JSON.parse(raw);
    if (data?.ownerId !== ownerId) throw new Error("账号已切换，请重新创建营销项目");
    const result = data.result;
    const original = result?.original;
    if (typeof original?.goal !== "string" || !original.goal.trim() || !Number.isInteger(original.count) || original.count < 1 || original.count > 9) throw new Error("请输入推广目标，并选择 1 到 9 张配图");
    if (result.settings?.mode !== (result.selection ? "marketing" : "content") || !Array.isArray(result.settings.skills)) throw new Error("营销资料与策划范围不一致，请重新选择");
    return result;
}

export function originalSource({ goal, count }: Original) {
    const original = { goal: goal.trim(), count };
    return { original, sourceNodeId: "", sourceText: "", sourceImages: [], sourceSignature: `original:${JSON.stringify(original)}` };
}
