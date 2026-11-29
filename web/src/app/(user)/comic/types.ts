export type ComicProjectUpdater = ComicProject | ((current: ComicProject) => ComicProject);

export type ComicFormat = "page" | "strip";
export type ComicDirection = "rtl" | "ltr";
export type ComicStage = "concept" | "cast" | "script" | "layout" | "review";

export type ComicPanelLayout = {
    x: number;
    y: number;
    w: number;
    h: number;
};
export type ComicReviewStatus = "draft" | "pending" | "approved" | "changes";

export type ComicImageRef = {
    url: string;
    storageKey?: string;
    width?: number;
    height?: number;
};

export type ComicSlotImage = ComicImageRef & {
    id: string;
    rating?: number;
    label?: string;
    createdAt?: string;
};

export type ComicImageSlot = {
    images: ComicSlotImage[];
    activeImageId?: string;
    locked?: boolean;
};

export type ComicCharacterReference = {
    id: string;
    revision: number;
    slot: ComicImageSlot;
};

export type ComicCharacterVariant = {
    id: string;
    name: string;
    description: string;
    identityOverrides?: Partial<ComicCharacter["visualIdentity"]>;
    outfitOverride?: string;
    paletteOverride?: string;
    propChanges?: string;
    stateDescription?: string;
    referenceImage?: ComicCharacterReference;
    createdAt: string;
    updatedAt: string;
};

export type ComicCharacter = {
    id: string;
    name: string;
    aliases: string[];
    role: string;
    visualIdentity: {
        description: string;
        ageRange: string;
        bodyProportions: string;
        face: string;
        hairstyle: string;
        skinTone: string;
        signatureFeatures: string;
    };
    defaultLook: {
        outfit: string;
        palette: string;
        fixedProps: string;
    };
    behavior: {
        personality: string;
        speechStyle: string;
        expressionBaseline: string;
    };
    constraints: {
        mustKeep: string[];
        forbidden: string[];
    };
    notes: string;
    references: {
        primary?: ComicCharacterReference;
        face?: ComicCharacterReference;
        fullBody?: ComicCharacterReference;
    };
    variants: ComicCharacterVariant[];
    isMain?: boolean;
    portraitPrompt?: string;
    planKey?: string;
    sourceLibraryCharacterId?: string;
    sourceLibraryUpdatedAt?: string;
};

export type ComicLocation = {
    id: string;
    name: string;
    description: string;
    atmosphere: string;
    notes: string;
    image?: ComicImageSlot;
    planKey?: string;
    sourceLibraryLocationId?: string;
    sourceLibraryUpdatedAt?: string;
};

export type ComicLibraryCharacter = ComicCharacter & { createdAt: string; updatedAt?: string };
export type ComicLibraryLocation = ComicLocation & { createdAt: string; updatedAt?: string };

export type ComicPanelCharacterBinding = {
    characterId: string;
    variantId?: string;
    source: "manual" | "ai";
    characterNameSnapshot: string;
    variantNameSnapshot?: string;
};

export type ComicPanelCharacterSuggestion = {
    characterName: string;
    variantName?: string;
    reason: "unknown-character" | "ambiguous-character" | "unknown-variant" | "variant-owner-mismatch";
};

export type ComicGenerationReference = {
    id: string;
    revision: string;
    role: "character-primary" | "character-face" | "character-full-body" | "character-variant" | "location" | "panel-anchor";
    imageKey?: string;
};

export type ComicGenerationContext = {
    inputSignature: string;
    compilerVersion: string;
    prompt: string;
    references: ComicGenerationReference[];
    missingReferenceIds: string[];
    model?: string;
    size?: string;
    createdAt: string;
};

export type ComicGeneratedPanelImage = ComicImageRef & {
    generationContext?: ComicGenerationContext;
};

export type ComicPanel = {
    id: string;
    description: string;
    dialogue: string;
    caption: string;
    sfx: string;
    layout?: ComicPanelLayout;
    characterBindings: ComicPanelCharacterBinding[];
    characterSuggestions?: ComicPanelCharacterSuggestion[];
    image?: ComicGeneratedPanelImage;
    imageError?: string;
    task?: ComicPanelTask;
};

export type ComicPage = {
    id: string;
    title: string;
    summary: string;
    panels: ComicPanel[];
    letters?: ComicLetterElement[];
    reviewStatus: ComicReviewStatus;
    reviewNotes: string;
    pageImage?: ComicImageRef;
    compositionContext?: {
        stalePanelIds: string[];
        unrecordedPanelIds: string[];
        incompletePanelIds: string[];
        confirmedAt?: string;
    };
    pendingPanelTask?: {
        panelIds: string[];
        startedAt: number;
    };
};

export type ComicChapter = {
    id: string;
    title: string;
    summary: string;
    pages: ComicPage[];
};

export type ComicProject = {
    id: string;
    title: string;
    status: "draft" | "completed";
    stage: ComicStage;
    genre: string;
    audience: string;
    format: ComicFormat;
    direction: ComicDirection;
    targetPages?: number;
    logline: string;
    synopsis: string;
    styleGuide: string;
    chapters: ComicChapter[];
    pageOrder: string[];
    characters: ComicCharacter[];
    locations: ComicLocation[];
    pipeline?: ComicPipelineState;
    createdAt: string;
    updatedAt: string;
};

export type ComicLetterKind = "speech" | "thought" | "caption" | "sfx";
export type ComicLetterTemplate = "oval" | "rounded" | "boxed" | "cloud" | "caption";

export type ComicLetterElement = {
    id: string;
    kind: ComicLetterKind;
    text: string;
    x: number;
    y: number;
    width: number;
    fontSize: number;
    align: "left" | "center" | "right";
    tail: "none" | "left" | "right";
    template?: ComicLetterTemplate;
    tailX?: number;
    panelId?: string;
    source?: "ai" | "manual";
};

export type ComicPipelinePhase = "idle" | "planning" | "plan_review" | "producing" | "page_review" | "completed" | "paused" | "failed";
export type ComicPipelineStage = "portrait" | "layout" | "panel" | "lettering" | "compose";
export type ComicPipelinePauseReason = "user" | "budget" | "error";
export type ComicPanelTaskStatus = "queued" | "running" | "completed" | "failed" | "stopped";

export type ComicPipelineBrief = {
    idea: string;
    genre: string;
    style: string;
    format: ComicFormat;
    direction: ComicDirection;
    targetPages: number;
    autoCharacterPortraits: boolean;
    sourceScript?: string;
};
export type ComicPipelineImageConfig = { model: string; size?: string; quality?: string };
export type ComicPipelineBudget = { estimatedImages: number; maxImages: number; usedImages: number };
export type ComicPipelineState = {
    phase: ComicPipelinePhase;
    stage?: ComicPipelineStage;
    cursor?: { pageId?: string; panelId?: string };
    pauseReason?: ComicPipelinePauseReason;
    brief?: ComicPipelineBrief;
    budget?: ComicPipelineBudget;
    imageConfig?: ComicPipelineImageConfig;
    portraitAttempts?: Record<string, number>;
    warnings?: string[];
    lastError?: string;
    updatedAt: string;
};
export type ComicPanelTask = {
    clientTaskId: string;
    taskId?: string;
    status: ComicPanelTaskStatus;
    attempts: number;
    error?: string;
    startedAt?: string;
    finishedAt?: string;
};
