import type { MarketingSnapshot } from "@/lib/marketing";

export type RemixPlacement = "natural" | "recommendation" | "promotion";
export const REMIX_PLACEMENTS: Record<RemixPlacement, string> = { natural: "自然植入", recommendation: "品牌推荐", promotion: "明确促销" };
export type RemixSkillSelection = { id: string; source: "system" | "user"; name: string };
export type RemixDirection = { title: string; audience: string; sellingPoint: string; visual: string };
export type RemixDirections = { analysis?: Record<string, string>; directions: RemixDirection[] };
export type RemixSettings = {
    direction?: RemixDirection;
    inspiration?: { count: number; aspects: string[]; analysis?: Record<string, string> };
    mode: "content" | "marketing";
    goal: string;
    placement: RemixPlacement;
    instruction: string;
    skills: RemixSkillSelection[];
};
export type RemixSkillSnapshot = RemixSkillSelection & { hash: string };
export type RemixSourceImage = { nodeId: string; title: string; url: string; storageKey?: string; width?: number; height?: number; mimeType?: string };
export type RemixInput = {
    original?: { goal: string; count: number };
    ownerId: string;
    sourceNodeId: string;
    sourceSignature: string;
    sourceText: string;
    sourceImages: RemixSourceImage[];
    settings: RemixSettings;
    marketing?: MarketingSnapshot;
    marketingKey?: string;
    skills: RemixSkillSnapshot[];
    coreVersion: string;
};
export type SourceRemixPlan = {
    schemaVersion: 1;
    sourcePattern: { type: string; preserve: string[] };
    copy: { title: string; body: string; tags: string[] };
    marketingPlacement: { mode: "content" | RemixPlacement; reason: string; cta: string };
    factsUsed: Array<{ factId: string; usedIn: string[] }>;
    visual: { sharedAnchors: string[]; images: Array<{ sourceImageId: string; role: string; prompt: string; referenceAssetIds: string[] }> };
};
export type RemixApprovalSlot = {
    id: string;
    nodeId: string;
    model: string;
    prompt: string;
    requestHash?: string;
    consumedByTask?: string;
};

export type RemixApproval = {
    id: string;
    requestId: string;
    ownerId: string;
    approvalKey: string;
    expiresAt: string;
    slots: RemixApprovalSlot[];
};

export type RemixBatchProgress = {
    id: string;
    runId: string;
    nodeIds: string[];
    cursor: number;
    completed: number;
    failed: number;
    failedNodeIds: string[];
    status: "running" | "paused" | "completed" | "failed";
};

export type RemixRun = {
    id: string;
    createdAt: string;
    lineageId?: string;
    input: RemixInput;
    binding: "active" | "detached";
    plan?: SourceRemixPlan;
    approvedKey?: string;
    finalKey?: string;
    approval?: RemixApproval;
    batch?: RemixBatchProgress;
    revision?: { dirtyNodeIds: string[]; baselineByNodeId?: Record<string, string | null>; reviewPending?: boolean };
    error?: string;
};
export type RemixNodeRole = "plan" | "copy" | "image" | "reference" | "publish";
