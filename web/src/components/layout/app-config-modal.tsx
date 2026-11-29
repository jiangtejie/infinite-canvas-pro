"use client";

import { App, Button, Form, Input, Modal, Segmented, Select, Switch } from "antd";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { FileImage, Terminal, Volume2, Waves } from "lucide-react";

import { ChannelModelSelectorModal } from "@/components/channel-model-selector-modal";
import { CreditSymbol } from "@/constant/credits";
import type { WorkflowChannelSettings } from "@/components/workflow/workflow-channel-pane";
import { TtsVoiceSelect } from "@/components/tts-voice-select";
import { ModelPicker } from "@/components/model-picker";
import { fetchImageModels } from "@/services/api/image";
import { fetchUserConfig, measureUserStorageProvider, syncUserModelConfig, syncUserStorageProvider } from "@/services/api/user-config";
import { defaultUserStorageProvider, defaultUserWebDAVStorageProvider, loadUserS3StorageProvider, loadUserWebDAVStorageProvider, saveUserStorageProvider, saveUserWebDAVStorageProvider, type UserStorageProvider } from "@/services/image-storage";
import { clearStorageConfigCache, loadStorageConfig } from "@/services/storage-config";
import { audioFormatOptions, audioVoiceOptions, glmTtsFormatOptions, glmTtsVoiceOptions, isGlmTtsModel, normalizeAudioSpeedValue, normalizeGlmTtsFormat, normalizeGlmTtsSpeed, normalizeGlmTtsVoice } from "@/lib/audio-generation";
import { grokTtsFormatOptions, grokTtsLanguageOptions, isGrok2APITtsConfig, normalizeGrokTtsFormat, normalizeGrokTtsLanguage, normalizeGrokTtsSpeed } from "@/lib/grok-tts";
import { isGeminiConfig, isGeminiTtsModel } from "@/lib/gemini";
import { formatBytes } from "@/lib/image-utils";
import { geminiTtsVoiceOptions, normalizeGeminiTtsVoice } from "@/lib/gemini-tts";
import { isMiniMaxTtsConfig, miniMaxTtsFormatOptions, normalizeMiniMaxTtsFormat, normalizeMiniMaxTtsSpeed, normalizeMiniMaxTtsVoice } from "@/lib/minimax-tts";
import { miniMaxTtsVoiceOptions } from "@/lib/minimax-tts-voices";
import { isMimoPresetTtsModel, isMimoTtsModel, isMimoVoiceCloneModel, isMimoVoiceDesignModel, mimoTtsFormatOptions, mimoTtsVoiceOptions } from "@/lib/mimo-tts";
import type { TeamorouterVideoModelSpecs } from "@/lib/teamorouter-video";
import { isWorkflowProtocol, modelChannelApiKeyUrls, modelChannelDefaultBaseUrls, modelChannelProtocolOptions } from "@/lib/model-channel";
import { startTokenDanceOAuth } from "@/lib/tokendance-oauth";
import { nowMs } from "@/lib/now";
import type { WorkflowChannelData, WorkflowEntry } from "@/lib/workflow-channel";
import { listWorkflowChannels, readWorkflowChannel, replaceWorkflowChannels, saveWorkflowChannel } from "@/services/workflow-channel-storage";
import { channelProtocolForConfig, filterChannelModelsByCapability, normalizeLocalChannels, useConfigStore, useEffectiveConfig, type AiConfig, type LocalModelChannel, type ModelCapabilities, type ModelCapability } from "@/stores/use-config-store";
import { useUserStore } from "@/stores/use-user-store";
import { useChannelTranslationStore } from "@/stores/use-channel-translation-store";
import { errorMessage } from "@/lib/utils";

type ModelGroup = {
    capability: ModelCapability;
    modelKey: "imageModel" | "videoModel" | "textModel" | "audioModel";
    workflowKey?: "imageWorkflowRef" | "videoWorkflowRef" | "audioWorkflowRef";
    channelKey: "imageChannelId" | "videoChannelId" | "textChannelId" | "audioChannelId";
    modelsKey: "imageModels" | "videoModels" | "textModels" | "audioModels";
    defaultLabel: string;
    optionsLabel: string;
};

const modelGroups: ModelGroup[] = [
    { capability: "image", modelKey: "imageModel", workflowKey: "imageWorkflowRef", channelKey: "imageChannelId", modelsKey: "imageModels", defaultLabel: "默认生图模型", optionsLabel: "生图模型可选项" },
    { capability: "video", modelKey: "videoModel", workflowKey: "videoWorkflowRef", channelKey: "videoChannelId", modelsKey: "videoModels", defaultLabel: "默认视频模型", optionsLabel: "视频模型可选项" },
    { capability: "text", modelKey: "textModel", channelKey: "textChannelId", modelsKey: "textModels", defaultLabel: "默认文本模型", optionsLabel: "文本模型可选项" },
    { capability: "audio", modelKey: "audioModel", workflowKey: "audioWorkflowRef", channelKey: "audioChannelId", modelsKey: "audioModels", defaultLabel: "默认音频模型", optionsLabel: "音频模型可选项" },
];

const WorkflowChannelPane = dynamic(() => import("@/components/workflow/workflow-channel-pane").then((module) => module.WorkflowChannelPane), { ssr: false });

const CONFIG_SECTIONS = [
    { id: "channel", label: "渠道与模型" },
    { id: "defaults", label: "生成默认" },
    { id: "storage", label: "存储与同步" },
    { id: "advanced", label: "高级" },
];

export function AppConfigModal() {
    const { message } = App.useApp();
    const [activeSection, setActiveSection] = useState(CONFIG_SECTIONS[0].id);
    const [loadingModels, setLoadingModels] = useState(false);
    const [savingConfig, setSavingConfig] = useState(false);
    const [modelSelectChannelId, setModelSelectChannelId] = useState("");
    const [localModelSpecs, setLocalModelSpecs] = useState<TeamorouterVideoModelSpecs>({});
    const [parameterTranslation, setParameterTranslation] = useState<string>();
    const [workflowEntries, setWorkflowEntries] = useState<WorkflowEntry[]>([]);
    const accountConfigRef = useRef<{ ready: boolean; workflowChannels?: WorkflowChannelData[] }>({ ready: false });
    const [remoteStorageSyncEnabled, setRemoteStorageSyncEnabled] = useState(false);
    const [remoteWebDAVStorageSyncEnabled, setRemoteWebDAVStorageSyncEnabled] = useState(false);
    const [allowUserStorageProvider, setAllowUserStorageProvider] = useState(false);
    const [userStorage, setUserStorage] = useState(() => defaultUserStorageProvider());
    const [userWebDAVStorage, setUserWebDAVStorage] = useState(() => defaultUserWebDAVStorageProvider());
    const [measuringStorageType, setMeasuringStorageType] = useState<"s3" | "webdav" | null>(null);
    const [storageUsageText, setStorageUsageText] = useState("");
    const [webDAVStorageUsageText, setWebDAVStorageUsageText] = useState("");
    const config = useConfigStore((state) => state.config);
    const updateConfig = useConfigStore((state) => state.updateConfig);
    const isConfigOpen = useConfigStore((state) => state.isConfigOpen);
    const shouldPromptContinue = useConfigStore((state) => state.shouldPromptContinue);
    const setConfigDialogOpen = useConfigStore((state) => state.setConfigDialogOpen);
    const clearPromptContinue = useConfigStore((state) => state.clearPromptContinue);
    const publicSettings = useConfigStore((state) => state.publicSettings);
    const token = useUserStore((state) => state.token);
    const user = useUserStore((state) => state.user);
    const effectiveConfig = useEffectiveConfig();
    const modelChannel = publicSettings?.modelChannel;
    const isLoggedIn = Boolean(token && user);
    const canUseRemoteChannel = isLoggedIn && (user?.role === "admin" || modelChannel?.allowUserRemoteChannel === true);
    const allowCustomChannel = isLoggedIn && modelChannel?.allowCustomChannel === true;
    const effectiveMode = canUseRemoteChannel ? (allowCustomChannel ? config.channelMode : "remote") : "local";
    const pathname = usePathname();
    const loginHref = "/login?redirect=" + encodeURIComponent(pathname || "/");
    const localModelConfig: AiConfig = effectiveMode === "local" && config.channelMode !== "local" ? { ...config, channelMode: "local" } : config;
    const modelConfig = effectiveMode === "remote" ? effectiveConfig : localModelConfig;
    const canUseUserStorageProvider = allowUserStorageProvider;
    const glmTts = isGlmTtsModel(config.audioModel);
    const audioConfig = { ...modelConfig, model: config.audioModel, audioModel: config.audioModel, activeChannelId: modelConfig.audioChannelId || modelConfig.activeChannelId };
    const grokTts = isGrok2APITtsConfig(audioConfig, config.audioModel);
    const geminiTts = isGeminiTtsModel(config.audioModel) && isGeminiConfig(audioConfig, config.audioModel);
    const miniMaxTts = isMiniMaxTtsConfig(audioConfig, config.audioModel);
    const officialMiniMaxTts = miniMaxTts && channelProtocolForConfig(audioConfig) === "minimax";
    const modelSelectChannel = normalizeLocalChannels(config).find((channel) => channel.id === modelSelectChannelId);
    const modelSelectProtocol = modelSelectChannel?.protocol;
    const modelSelectId = modelSelectChannel?.id;

    useEffect(() => {
        setParameterTranslation(undefined);
        if (!modelSelectChannelId) return;
        let canceled = false;
        void useChannelTranslationStore.getState().load(user?.id || "guest")
            .then((records) => { if (!canceled) setParameterTranslation(records[modelSelectChannelId] || ""); })
            .catch((error) => { if (!canceled) message.error(errorMessage(error, "读取传参配置失败")); });
        return () => { canceled = true; };
    }, [modelSelectChannelId, user?.id, message]);

    useEffect(() => {
        setWorkflowEntries([]);
        if (!modelSelectProtocol || !modelSelectId || !isWorkflowProtocol(modelSelectProtocol)) return;
        let canceled = false;
        void readWorkflowChannel(user?.id || "guest", modelSelectProtocol, modelSelectId)
            .then((items) => { if (!canceled) setWorkflowEntries(items); })
            .catch((error) => { if (!canceled) message.error(errorMessage(error, "读取工作流配置失败")); });
        return () => { canceled = true; };
    }, [message, modelSelectId, modelSelectProtocol, user?.id]);

    useEffect(() => {
        setUserStorage(loadUserS3StorageProvider() || defaultUserStorageProvider());
        setUserWebDAVStorage(loadUserWebDAVStorageProvider() || defaultUserWebDAVStorageProvider());
        accountConfigRef.current = { ready: false };
        if (!isConfigOpen || !token || !user?.id) return;
        const accountToken = token;
        const accountId = user.id;
        const translationRevision = useChannelTranslationStore.getState().revisions[accountId] || 0;
        let canceled = false;
        void fetchUserConfig(accountToken)
            .then(async (payload) => {
                if (canceled || useUserStore.getState().token !== accountToken || useUserStore.getState().user?.id !== accountId) return;
                const remoteConfig = payload.modelConfig;
                const remoteWorkflowChannels = remoteConfig?.workflowChannels;
                const syncS3 = remoteConfig?.syncStorageConfig === true;
                const syncWebDAV = remoteConfig?.syncWebDAVStorageConfig === true;
                setRemoteStorageSyncEnabled(syncS3);
                setRemoteWebDAVStorageSyncEnabled(syncWebDAV);
                if (remoteConfig) {
                    const { workflowChannels, channelTranslations, ...modelFields } = remoteConfig;
                    delete modelFields.workflowSyncTouched;
                    await useChannelTranslationStore.getState().replace(accountId, channelTranslations || [], translationRevision);
                    if (canceled || useUserStore.getState().token !== accountToken || useUserStore.getState().user?.id !== accountId) return;
                    if (workflowChannels !== undefined) {
                        try {
                            await replaceWorkflowChannels(accountId, workflowChannels);
                            if (canceled || useUserStore.getState().token !== accountToken || useUserStore.getState().user?.id !== accountId) return;
                            updateConfig("workflowSyncTouched", true);
                        } catch {
                            if (canceled || useUserStore.getState().token !== accountToken || useUserStore.getState().user?.id !== accountId) return;
                            updateConfig("workflowSyncTouched", false);
                        }
                    }
                    if (canceled || useUserStore.getState().token !== accountToken || useUserStore.getState().user?.id !== accountId) return;
                    Object.entries(modelFields)
                        .forEach(([key, value]) => updateConfig(key as keyof AiConfig, value as never));
                }
                accountConfigRef.current = { ready: true, workflowChannels: remoteWorkflowChannels };
                updateConfig("syncStorageConfig", syncS3);
                updateConfig("syncWebDAVStorageConfig", syncWebDAV);
                if (syncS3 && payload.storageProvider?.s3) {
                    const next = { ...defaultUserStorageProvider(), ...payload.storageProvider.s3, type: "s3" as const };
                    setUserStorage(next);
                    saveUserStorageProvider(next);
                }
                if (syncWebDAV && payload.storageProvider?.webdav) {
                    const next = { ...defaultUserWebDAVStorageProvider(), ...payload.storageProvider.webdav, type: "webdav" as const };
                    setUserWebDAVStorage(next);
                    saveUserWebDAVStorageProvider(next);
                }
            })
            .catch(() => { });
        return () => {
            canceled = true;
        };
    }, [isConfigOpen, token, updateConfig, user?.id]);

    useEffect(() => {
        if (!isConfigOpen) return;
        let canceled = false;
        void loadStorageConfig()
            .then((storage) => {
                if (!canceled) setAllowUserStorageProvider(storage.allowUserProvider === true);
            })
            .catch(() => {
                if (!canceled) setAllowUserStorageProvider(false);
            });
        return () => {
            canceled = true;
        };
    }, [isConfigOpen]);

    const finishConfig = async () => {
        const localIncomplete = effectiveMode === "local" && normalizeLocalChannels(config).filter((channel) => !isWorkflowProtocol(channel.protocol)).some((channel) => !channel.baseUrl.trim() || !channel.apiKey.trim());
        const modelIncomplete = !modelConfig.imageModel.trim() || !modelConfig.videoModel.trim() || !modelConfig.textModel.trim();
		if (userStorage.enabled && userWebDAVStorage.enabled) {
			message.error("S3/R2 与 WebDAV 不能同时启用");
			return;
		}
		if (token && !accountConfigRef.current.ready) {
			message.warning("账号配置仍在加载，请稍后再保存");
			return;
		}
        if (!canUseRemoteChannel && config.channelMode !== "local") updateConfig("channelMode", "local");
        else if (canUseRemoteChannel && !allowCustomChannel && config.channelMode !== "remote") updateConfig("channelMode", "remote");
        if (canUseUserStorageProvider) {
            saveUserStorageProvider(userStorage);
            saveUserWebDAVStorageProvider(userWebDAVStorage);
        }
        setSavingConfig(true);
		try {
			if (token) {
                const configToSave = effectiveMode === "local" && config.channelMode !== "local" ? { ...config, channelMode: "local" as const } : config;
                const workflowChannels = normalizeLocalChannels(config).filter((channel) => isWorkflowProtocol(channel.protocol));
                let workflowData = accountConfigRef.current.workflowChannels;
                if (config.workflowSyncTouched) {
                    const stored = user?.id ? await listWorkflowChannels(user.id) : [];
                    const activeKeys = new Set(workflowChannels.map((channel) => `${channel.protocol}:${channel.id}`));
                    workflowData = stored.filter((channel) => activeKeys.has(`${channel.protocol}:${channel.channelId}`));
                }
                const translations = user?.id && accountConfigRef.current.ready
                    ? await useChannelTranslationStore.getState().list(user.id, normalizeLocalChannels(configToSave).map((channel) => channel.id)) : undefined;
                await syncUserModelConfig(token, configToSave, workflowData, translations);
            }
            const providers = {
                ...(config.syncStorageConfig || remoteStorageSyncEnabled ? { s3: config.syncStorageConfig ? userStorage : { ...userStorage, enabled: false, endpoint: "", bucket: "", accessKeyId: "", secretAccessKey: "" } } : {}),
                ...(config.syncWebDAVStorageConfig || remoteWebDAVStorageSyncEnabled ? { webdav: config.syncWebDAVStorageConfig ? userWebDAVStorage : { ...userWebDAVStorage, enabled: false, endpoint: "", username: "", password: "" } } : {}),
            };
            if (token && canUseUserStorageProvider && Object.keys(providers).length) {
                await syncUserStorageProvider(token, providers);
                setRemoteStorageSyncEnabled(config.syncStorageConfig);
                setRemoteWebDAVStorageSyncEnabled(config.syncWebDAVStorageConfig);
            }
            clearStorageConfigCache();
            const continueAction = useConfigStore.getState().continueAction;
            setConfigDialogOpen(false);
            if ((config.syncStorageConfig || config.syncWebDAVStorageConfig) && !token) message.warning("请登录后再同步配置");
            else if (localIncomplete || modelIncomplete) message.warning("部分模型或本地渠道密钥尚未配置完整，配置已保存");
            else message.success(shouldPromptContinue ? "配置已保存，正在继续刚才的请求" : "配置已保存");
            clearPromptContinue();
            if (continueAction) window.setTimeout(continueAction, 0);
        } catch (error) {
            message.error(error instanceof Error ? "同步配置失败：" + error.message : "同步配置失败");
        } finally {
            setSavingConfig(false);
        }
    };

    const refreshModels = async () => {
        if (effectiveMode === "remote") return;
        const allChannels = normalizeLocalChannels(config);
        const channels = allChannels.filter((channel) => !isWorkflowProtocol(channel.protocol));
        if (channels.some((channel) => !channel.baseUrl.trim() || !channel.apiKey.trim())) {
            message.error("请先填写所有本地渠道的 Base URL 和 API Key");
            return;
        }
        setLoadingModels(true);
        try {
            const results = await Promise.allSettled(channels.map(async (channel) => fetchImageModels(configForLocalChannel(config, channel))));
            const updated = new Map(channels.map((channel, index) => [channel.id, results[index]] as const));
            updateLocalChannels(allChannels.map((channel) => {
                const result = updated.get(channel.id);
                return result?.status === "fulfilled" ? { ...channel, models: result.value.models, videoModelSpecs: result.value.videoModelSpecs || {} } : channel;
            }));
            const failedCount = results.filter((result) => result.status === "rejected").length;
            if (failedCount) message.warning(`${failedCount} 个渠道拉取失败，已保留原有模型，可在“选择”中手动增加模型`);
            else message.success("模型列表已更新");
        } finally {
            setLoadingModels(false);
        }
    };

	const updateLocalChannels = (channels: LocalModelChannel[]) => {
		const normalized = channels.length ? channels : normalizeLocalChannels({ baseUrl: config.baseUrl, apiKey: config.apiKey, models: config.models });
		const modelChannels = normalized.filter((channel) => !isWorkflowProtocol(channel.protocol));
        const models = uniqueModels(modelChannels.flatMap((channel) => channel.models));
        const nextImageModels = filterChannelModelsByCapability(modelChannels, "image");
        const nextVideoModels = filterChannelModelsByCapability(modelChannels, "video");
        const nextTextModels = filterChannelModelsByCapability(modelChannels, "text");
        const nextAudioModels = filterChannelModelsByCapability(modelChannels, "audio");
        const imageModel = nextImageModels.includes(config.imageModel) ? config.imageModel : nextImageModels[0] || "";
        const videoModel = nextVideoModels.includes(config.videoModel) ? config.videoModel : nextVideoModels[0] || "";
        const textModel = nextTextModels.includes(config.textModel) ? config.textModel : nextTextModels[0] || "";
        const audioModel = nextAudioModels.includes(config.audioModel) ? config.audioModel : nextAudioModels[0] || "";
        updateConfig("localChannels", normalized);
        updateConfig("models", models);
        updateConfig("imageModels", nextImageModels);
        updateConfig("videoModels", nextVideoModels);
        updateConfig("textModels", nextTextModels);
        updateConfig("audioModels", nextAudioModels);
        updateConfig("imageModel", imageModel);
        updateConfig("videoModel", videoModel);
        updateConfig("textModel", textModel);
        updateConfig("audioModel", audioModel);
        updateConfig("imageChannelId", channelIdForLocalModel(modelChannels, imageModel, config.imageChannelId, "image"));
        updateConfig("videoChannelId", channelIdForLocalModel(modelChannels, videoModel, config.videoChannelId, "video"));
        updateConfig("textChannelId", channelIdForLocalModel(modelChannels, textModel, config.textChannelId, "text"));
        updateConfig("audioChannelId", channelIdForLocalModel(modelChannels, audioModel, config.audioChannelId, "audio"));
        updateConfig("baseUrl", modelChannels[0]?.baseUrl || config.baseUrl);
        updateConfig("apiKey", modelChannels[0]?.apiKey || config.apiKey);
    };

    const patchLocalChannel = (id: string, patch: Partial<LocalModelChannel>) => {
        updateLocalChannels(normalizeLocalChannels(config).map((channel) => (channel.id === id ? { ...channel, ...patch } : channel)));
    };

    const addLocalChannel = () => {
        updateLocalChannels([...normalizeLocalChannels(config), { id: "local-" + nowMs(), protocol: "openai", name: "新渠道", baseUrl: modelChannelDefaultBaseUrls.openai, apiKey: "", models: [] }]);
    };

    const removeLocalChannel = (id: string) => {
        updateLocalChannels(normalizeLocalChannels(config).filter((channel) => channel.id !== id));
        void useChannelTranslationStore.getState().save(user?.id || "guest", id, "").catch((error) => message.error(errorMessage(error, "删除传参配置失败")));
    };

    const loginTokenDance = (channelId: string) => {
        void startTokenDanceOAuth({ target: "local", channelId })
            .catch((error) => message.error(errorMessage(error, "TokenDance 登录失败")));
    };

    const openLocalModelSelector = (channel: LocalModelChannel) => {
        setLocalModelSpecs(channel.videoModelSpecs || {});
        setModelSelectChannelId(channel.id);
    };

    const closeLocalModelSelector = () => {
        setModelSelectChannelId("");
        setLocalModelSpecs({});
    };

    const confirmLocalModelSelector = async (models: string[], modelCapabilities: ModelCapabilities, source: string) => {
        if (!modelSelectChannelId) return;
        const accountId = user?.id || "guest";
        if (parameterTranslation !== undefined && source !== parameterTranslation) {
            if (token && !accountConfigRef.current.ready) throw new Error("账号配置尚未加载成功，请重新打开设置后保存传参配置");
            const latest = (await useChannelTranslationStore.getState().load(accountId))[modelSelectChannelId] || "";
            if (latest !== parameterTranslation) throw new Error("渠道传参配置已更新，请重新打开模型设置后保存");
            await useChannelTranslationStore.getState().save(accountId, modelSelectChannelId, source);
            if ((useUserStore.getState().user?.id || "guest") !== accountId) throw new Error("登录状态已变化");
        }
        patchLocalChannel(modelSelectChannelId, { models, modelCapabilities, videoModelSpecs: Object.fromEntries(Object.entries(localModelSpecs).filter(([model]) => models.includes(model))) });
        closeLocalModelSelector();
    };

    const changePersonalWorkflows = (items: WorkflowEntry[]) => {
        if (!modelSelectChannel || !isWorkflowProtocol(modelSelectChannel.protocol)) return;
        const protocol = modelSelectChannel.protocol;
        setWorkflowEntries(items);
        patchLocalChannel(modelSelectChannel.id, { workflowSummaries: items.map(({ provider, kind, workflowId, title, capability, enabled }) => ({ provider, kind, workflowId, title, capability, enabled })) });
		void saveWorkflowChannel(user?.id || "guest", protocol, modelSelectChannel.id, items).catch((error) => {
			message.error(errorMessage(error, "保存工作流配置失败"));
        });
    };

    const syncPersonalWorkflows = async () => {
        if (!token || !user || !modelSelectChannel || !isWorkflowProtocol(modelSelectChannel.protocol)) {
            throw new Error("请先登录并选择工作流渠道");
        }
        const accountToken = token;
        const accountId = user.id;
        const channelId = modelSelectChannel.id;
        const protocol = modelSelectChannel.protocol;
        const entries = workflowEntries;
        if (useUserStore.getState().token !== accountToken || useUserStore.getState().user?.id !== accountId) {
            throw new Error("登录状态已变化");
		}
		const current = useConfigStore.getState().config;
		if (!current.workflowSyncTouched) throw new Error("账号配置仍在加载");
		await saveWorkflowChannel(accountId, protocol, channelId, entries);
        if (useUserStore.getState().token !== accountToken || useUserStore.getState().user?.id !== accountId) {
            throw new Error("登录状态已变化");
        }
        const channels = normalizeLocalChannels(current).filter((item) => isWorkflowProtocol(item.protocol));
        const keys = new Set(channels.map((item) => `${item.protocol}:${item.id}`));
        if (!keys.has(`${protocol}:${channelId}`)) throw new Error("工作流渠道已变化");
        const saved = (await listWorkflowChannels(accountId)).filter((item) => keys.has(`${item.protocol}:${item.channelId}`));
        if (useUserStore.getState().token !== accountToken || useUserStore.getState().user?.id !== accountId) {
            throw new Error("登录状态已变化");
        }
        const translations = await useChannelTranslationStore.getState().list(accountId, normalizeLocalChannels(current).map((channel) => channel.id));
        await syncUserModelConfig(accountToken, current, saved, translations);
        if (useUserStore.getState().token !== accountToken || useUserStore.getState().user?.id !== accountId) {
            throw new Error("登录状态已变化");
        }
        return channelId;
    };

    const finishWorkflowChannel = () => {
        if (!token || !user) {
            closeLocalModelSelector();
            return;
        }
        void syncPersonalWorkflows()
            .then(closeLocalModelSelector)
            .catch((error) => message.error(errorMessage(error, "同步工作流配置失败")));
    };

    const fetchLocalModelList = async () => {
        if (!modelSelectChannel) return;
        if (!modelSelectChannel.baseUrl.trim() || !modelSelectChannel.apiKey.trim()) {
            message.error("请先填写该渠道的 Base URL 和 API Key");
            return;
        }
        const result = await fetchImageModels(configForLocalChannel(config, modelSelectChannel));
        setLocalModelSpecs(result.videoModelSpecs || {});
        return uniqueModels(result.models);
    };


    const measureStorage = async (provider: UserStorageProvider) => {
        if (!token) {
            message.warning("请先登录后再统计容量");
            return;
        }
        setMeasuringStorageType(provider.type);
        try {
            const result = await measureUserStorageProvider(token, provider);
            const usageText = formatBytes(result.bytes) + " / " + formatBytes(result.limitBytes) + (result.overLimit ? "，已达到上限" : "");
            if (provider.type === "webdav") {
                setWebDAVStorageUsageText(usageText);
                if (result.overLimit) {
                    const next = { ...userWebDAVStorage, enabled: false };
                    setUserWebDAVStorage(next);
                    saveUserWebDAVStorageProvider(next);
                }
            } else {
                setStorageUsageText(usageText);
                if (result.overLimit) {
                    const next = { ...userStorage, enabled: false };
                    setUserStorage(next);
                    saveUserStorageProvider(next);
                }
            }
            message.success("容量统计完成");
        } catch (error) {
            message.error(errorMessage(error, "容量统计失败"));
        } finally {
            setMeasuringStorageType(null);
        }
    };

    const scrollToSection = (id: string) => {
        setActiveSection(id);
        document.getElementById("config-section-" + id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    return (
        <>
            <Modal
            title={
                <div>
                    <div className="text-lg font-semibold tracking-tight">设置</div>
                    <div className="mt-0.5 text-xs font-normal text-muted-foreground">模型、生成默认与高级选项</div>
                </div>
            }
            open={isConfigOpen}
            width={960}
            centered
            onCancel={() => {
                setConfigDialogOpen(false);
                clearPromptContinue();
            }}
            styles={{
                header: { borderBottom: "1px solid var(--ant-color-border-secondary)", paddingBottom: 14 },
                body: { maxHeight: "72vh", overflowY: "auto", paddingRight: 18 },
                footer: { borderTop: "1px solid var(--ant-color-border-secondary)" },
            }}
            footer={
                <Button type="primary" loading={savingConfig} onClick={() => void finishConfig()}>
                    保存
                </Button>
            }
        >
            <div className="pt-1">
                <Form layout="vertical" requiredMark={false}>
                    {shouldPromptContinue ? (
                        <div className="mb-4 border-l-2 border-brand/45 pl-3">
                            <div className="text-sm font-medium">还差一步即可生成</div>
                            <div className="mt-0.5 text-xs leading-5 text-muted-foreground">在「渠道与模型」填写 Base URL 与 API Key；保存后自动继续。</div>
                        </div>
                    ) : null}
                    {!isLoggedIn ? (
                        <div className="mb-4 border-l-2 border-border pl-3">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-[10px] tracking-[0.12em] text-muted-foreground">游客模式</span>
                                <span className="text-xs font-medium">本地直连 · 不消耗算力点</span>
                                <Button size="small" type="text" className="ml-auto !h-7 !px-2" href={loginHref}>登录</Button>
                            </div>
                            <p className="mt-1 text-[11px] leading-5 text-muted-foreground">配置保存在本机；登录后可使用云端渠道与同步。</p>
                        </div>
                    ) : null}
                    {isLoggedIn && publicSettings && !canUseRemoteChannel ? (
                        <div className="mb-4 border-l-2 border-amber-500/40 pl-3 text-xs leading-5 text-amber-700 dark:text-amber-300">
                            <div className="font-medium">当前账号仅支持本地直连</div>
                            <div className="mt-0.5 text-muted-foreground">联系管理员开启云端渠道。</div>
                        </div>
                    ) : null}
                    {isLoggedIn && publicSettings && canUseRemoteChannel && Number(user?.credits || 0) <= 0 ? (
                        <div className="mb-4 border-l-2 border-amber-500/40 pl-3 text-xs leading-5 text-amber-700 dark:text-amber-300">
                            <div className="font-medium">算力点不足</div>
                            <div className="mt-0.5 text-muted-foreground">云端渠道按量扣点，请先充值。</div>
                        </div>
                    ) : null}
                    {isLoggedIn && publicSettings && canUseRemoteChannel && allowCustomChannel && effectiveMode === "local" ? (
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-l-2 border-border pl-3 text-xs">
                            <span className="text-muted-foreground">当前为本地直连。</span>
                            <Button size="small" type="text" className="!h-7 !px-2" onClick={() => updateConfig("channelMode", "remote")}>切换云端</Button>
                        </div>
                    ) : null}
                    <div className="grid gap-6 lg:grid-cols-[148px_minmax(0,1fr)]">
                        <nav className="hidden lg:block" aria-label="设置目录">
                            <div className="sticky top-0 space-y-0.5">
                                {CONFIG_SECTIONS.map((item, index) => (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => scrollToSection(item.id)}
                                        className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors ${activeSection === item.id ? "bg-muted/60 text-foreground" : "text-muted-foreground hover:bg-muted/35 hover:text-foreground"}`}
                                        aria-current={activeSection === item.id ? "true" : undefined}
                                    >
                                        <span className={`font-mono text-[9px] tracking-[0.16em] ${activeSection === item.id ? "text-brand-ink" : "text-muted-foreground/45"}`}>{String(index + 1).padStart(2, "0")}</span>
                                        <span>{item.label}</span>
                                    </button>
                                ))}
                            </div>
                        </nav>
                        <div className="min-w-0">
                            <div className="sticky top-0 z-10 -mx-1 mb-5 flex gap-1 overflow-x-auto border-b border-border/50 pb-2 lg:hidden">
                                {CONFIG_SECTIONS.map((item) => (
                                    <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => scrollToSection(item.id)}
                                        className={`shrink-0 rounded-full px-3 py-1.5 text-xs transition-colors ${activeSection === item.id ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/35 hover:text-foreground"}`}
                                    >
                                        {item.label}
                                    </button>
                                ))}
                            </div>
                            <div id="config-section-channel" className="scroll-mt-16">
                                <SectionHeading index="01" title="渠道与模型" />
                    {allowCustomChannel && canUseRemoteChannel ? (
                        <Form.Item label="渠道模式" className="mb-5">
                            <Segmented
                                block
                                size="middle"
                                value={effectiveMode}
                                onChange={(value) => updateConfig("channelMode", value as AiConfig["channelMode"])}
                                options={[
                                    { label: "本地直连", value: "local" },
                                    { label: "云端渠道", value: "remote" },
                                ]}
                            />
                        </Form.Item>
                    ) : null}
                    {effectiveMode === "local" ? (
                        <>
                            <div className="mb-5 space-y-3 rounded-lg border border-border p-3">
                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <div className="text-sm font-medium">本地模型渠道</div>
                                        <div className="mt-1 text-xs text-muted-foreground">按能力选择不同渠道的模型。</div>
                                    </div>
                                    <Button size="small" onClick={addLocalChannel}>
                                        新增渠道
                                    </Button>
                                </div>
                                {normalizeLocalChannels(config).map((channel, index) => (
                                    <div key={channel.id} className="space-y-2 rounded-md bg-muted p-2">
                                        <div className="grid gap-2 md:grid-cols-[130px_150px_minmax(0,1fr)_minmax(0,1fr)_auto]">
                                            <Input value={channel.name} placeholder="渠道名称" onChange={(event) => patchLocalChannel(channel.id, { name: event.target.value })} />
                                            <Select
                                                value={channel.protocol}
                                                options={modelChannelProtocolOptions}
                                                onChange={(protocol: LocalModelChannel["protocol"]) => patchLocalChannel(channel.id, { protocol, baseUrl: modelChannelDefaultBaseUrls[protocol] })}
                                            />
                                            {isWorkflowProtocol(channel.protocol) ? <div className="flex h-8 items-center justify-center rounded-md border border-dashed border-[var(--ant-color-border)] px-3 text-xs text-[var(--ant-color-text-secondary)] md:col-span-2">连接信息和工作流在「选择」里配置</div> : <><Input value={channel.baseUrl} placeholder="Base URL" onChange={(event) => patchLocalChannel(channel.id, { baseUrl: event.target.value })} /><Input.Password value={channel.apiKey} placeholder="API Key" onChange={(event) => patchLocalChannel(channel.id, { apiKey: event.target.value })} /></>}
                                            <div className="relative flex flex-wrap gap-2 md:flex-nowrap">
                                                <Button size="small" onClick={() => openLocalModelSelector(channel)}>
                                                    选择
                                                </Button>
                                                <Button size="small" danger disabled={index === 0 && normalizeLocalChannels(config).length === 1} onClick={() => removeLocalChannel(channel.id)}>
                                                    删除
                                                </Button>
                                                {channel.protocol === "tokendance" || modelChannelApiKeyUrls[channel.protocol] ? (
                                                    <div className="w-full md:absolute md:left-0 md:top-8">
                                                        <Button
                                                            block
                                                            type="primary"
                                                            size="small"
                                                            href={channel.protocol === "tokendance" ? undefined : modelChannelApiKeyUrls[channel.protocol]}
                                                            target={channel.protocol === "tokendance" ? undefined : "_blank"}
                                                            onClick={channel.protocol === "tokendance" ? () => void loginTokenDance(channel.id) : undefined}
                                                        >
                                                            {channel.protocol === "tokendance" ? "登录" : "获取 API Key"}
                                                        </Button>
                                                    </div>
                                                ) : null}
                                            </div>
                                        </div>
                                        <div className="text-xs text-muted-foreground">{isWorkflowProtocol(channel.protocol) ? `已保存 ${channel.workflowSummaries?.length || 0} 条工作流` : `已保存 ${channel.models.length} 个模型`}</div>
                                    </div>
                                ))}
                            </div>
                            <div className="mb-5 flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
                                <div className="min-w-0">
                                    <div className="text-sm font-medium">模型列表</div>
                                    <div className="mt-1 text-xs text-muted-foreground">当前已保存 {config.models.length} 个模型</div>
                                </div>
                                <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                                    <Button size="small" loading={loadingModels} onClick={() => void refreshModels()}>
                                        拉取全部渠道
                                    </Button>
                                </div>
                            </div>
                        </>
                    ) : (
                        <div className="mb-5 rounded-lg border border-border p-3 text-sm text-muted-foreground">
                            <div className="font-medium text-foreground">云端渠道</div>
                            <div className="mt-1">后台转发请求，可用 {modelChannel?.availableModels.length || 0} 个模型。</div>
                            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                                <CreditSymbol className="text-brand-ink" />
                                <span>按模型单价扣点，余额 {user?.credits?.toLocaleString() ?? 0}。</span>
                                <a href="/account?tab=recharge" className="text-brand-ink underline-offset-2 hover:underline">充值</a>
                            </div>
                        </div>
                    )}
                    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                        {modelGroups.map((group) => (
                            <Form.Item key={group.modelKey} label={group.defaultLabel} className="mb-4">
                                <ModelPicker config={modelConfig} value={modelConfig[group.modelKey]} channelId={modelConfig[group.channelKey]} workflowRef={group.workflowKey ? modelConfig[group.workflowKey] : undefined} onWorkflowChange={group.workflowKey ? (ref) => updateConfig(group.workflowKey!, ref) : undefined} onChange={(model, channelId) => { updateConfig(group.modelKey, model); if (channelId) updateConfig(group.channelKey, channelId); }} capability={group.capability} fullWidth />
                            </Form.Item>
                        ))}
                    </div>
                    </div>
                    <div id="config-section-defaults" className="scroll-mt-16">
                    <SectionHeading index="02" title="生成默认" />
                    <div className="grid gap-4 md:grid-cols-4">
                        <Form.Item label="画布默认生图张数" extra="新建画布与生成节点默认使用，单节点可覆盖。" className="mb-4">
                            <Input
                                type="number"
                                min={1}
                                max={15}
                                value={config.canvasImageCount}
                                onChange={(event) => updateConfig("canvasImageCount", event.target.value)}
                                onBlur={(event) => updateConfig("canvasImageCount", normalizeImageCount(event.target.value))}
                            />
                        </Form.Item>
                        {geminiTts ? (
                            <Form.Item label="默认 Gemini 音色" className="mb-4">
                                <Select showSearch optionFilterProp="label" value={normalizeGeminiTtsVoice(config.geminiTtsVoice)} options={geminiTtsVoiceOptions} onChange={(value) => updateConfig("geminiTtsVoice", value)} />
                            </Form.Item>
                        ) : isMimoPresetTtsModel(config.audioModel) ? (
                            <Form.Item label="默认 MiMo 音色" className="mb-4">
                                <Select value={config.mimoTtsVoice} options={[...mimoTtsVoiceOptions]} onChange={(value) => updateConfig("mimoTtsVoice", value)} />
                            </Form.Item>
                        ) : isMimoVoiceDesignModel(config.audioModel) ? (
                            <Form.Item label="默认音色描述" className="mb-4">
                                <Input value={config.mimoVoiceDesignPrompt} placeholder="例如：年轻女性，声音清亮自然，有亲和力。" onChange={(event) => updateConfig("mimoVoiceDesignPrompt", event.target.value)} />
                            </Form.Item>
                        ) : isMimoTtsModel(config.audioModel) ? null : (
                            <Form.Item label="默认音频声音" className="mb-4">
                                {grokTts ? <TtsVoiceSelect provider="grok" config={audioConfig} model={config.audioModel} value={config.grokTtsVoice} enabled={isConfigOpen} onChange={(value) => updateConfig("grokTtsVoice", value)} /> : officialMiniMaxTts ? <TtsVoiceSelect provider="minimax" config={audioConfig} model={config.audioModel} value={normalizeMiniMaxTtsVoice(config.miniMaxTtsVoice)} enabled={isConfigOpen} onChange={(value) => updateConfig("miniMaxTtsVoice", value)} /> : <Select showSearch={miniMaxTts} optionFilterProp="label" value={glmTts ? normalizeGlmTtsVoice(config.glmTtsVoice) : miniMaxTts ? normalizeMiniMaxTtsVoice(config.miniMaxTtsVoice) : config.audioVoice} options={glmTts ? glmTtsVoiceOptions : miniMaxTts ? miniMaxTtsVoiceOptions : audioVoiceOptions} onChange={(value) => updateConfig(glmTts ? "glmTtsVoice" : miniMaxTts ? "miniMaxTtsVoice" : "audioVoice", value)} />}
                            </Form.Item>
                        )}
                        {grokTts ? (
                            <Form.Item label="默认音频语言" className="mb-4">
                                <Select value={normalizeGrokTtsLanguage(config.grokTtsLanguage)} options={grokTtsLanguageOptions} showSearch optionFilterProp="label" onChange={(value) => updateConfig("grokTtsLanguage", value)} />
                            </Form.Item>
                        ) : null}
                        {!geminiTts ? (
                            <Form.Item label="默认音频格式" className="mb-4">
                                <Select value={isMimoTtsModel(config.audioModel) ? config.mimoTtsFormat : glmTts ? normalizeGlmTtsFormat(config.glmTtsFormat) : miniMaxTts ? normalizeMiniMaxTtsFormat(config.miniMaxTtsFormat) : grokTts ? normalizeGrokTtsFormat(config.grokTtsFormat) : config.audioFormat} options={isMimoTtsModel(config.audioModel) ? [...mimoTtsFormatOptions] : glmTts ? glmTtsFormatOptions : miniMaxTts ? miniMaxTtsFormatOptions : grokTts ? grokTtsFormatOptions : audioFormatOptions} onChange={(value) => isMimoTtsModel(config.audioModel) ? updateConfig("mimoTtsFormat", value) : updateConfig(glmTts ? "glmTtsFormat" : miniMaxTts ? "miniMaxTtsFormat" : grokTts ? "grokTtsFormat" : "audioFormat", value)} />
                            </Form.Item>
                        ) : null}
                        {!geminiTts && !isMimoTtsModel(config.audioModel) ? (
                            <Form.Item label="默认音频语速" className="mb-4">
                                <Input
                                    type="number"
                                    min={glmTts || miniMaxTts ? 0.5 : grokTts ? 0.7 : 0.25}
                                    max={glmTts || miniMaxTts ? 2 : grokTts ? 1.5 : 4}
                                    step={0.05}
                                    value={glmTts ? config.glmTtsSpeed : miniMaxTts ? config.miniMaxTtsSpeed : grokTts ? config.grokTtsSpeed : config.audioSpeed}
                                    onChange={(event) => updateConfig(glmTts ? "glmTtsSpeed" : miniMaxTts ? "miniMaxTtsSpeed" : grokTts ? "grokTtsSpeed" : "audioSpeed", event.target.value)}
                                    onBlur={(event) => updateConfig(glmTts ? "glmTtsSpeed" : miniMaxTts ? "miniMaxTtsSpeed" : grokTts ? "grokTtsSpeed" : "audioSpeed", glmTts ? normalizeGlmTtsSpeed(event.target.value) : miniMaxTts ? normalizeMiniMaxTtsSpeed(event.target.value) : grokTts ? normalizeGrokTtsSpeed(event.target.value) : normalizeAudioSpeedValue(event.target.value))}
                                />
                            </Form.Item>
                        ) : null}
                    </div>
                    <div className="mb-5">
                        <div className="mb-2 text-sm font-medium">再次生成时</div>
                        <div role="radiogroup" aria-label="再次生成时" className="grid gap-2 sm:grid-cols-2">
                            {([
                                { value: "overwrite", title: "覆盖当前节点", description: "替换现有内容与参数。" },
                                { value: "new-node", title: "新建衍生节点", description: "保留原节点，结果写入新节点。" },
                            ] as const).map((option) => {
                                const active = config.nodeRegenerateBehavior === option.value;
                                return (
                                    <button
                                        key={option.value}
                                        type="button"
                                        role="radio"
                                        aria-checked={active}
                                        onClick={() => updateConfig("nodeRegenerateBehavior", option.value)}
                                        className={`group flex items-start gap-3 rounded-xl border p-3 text-left transition-colors ${active ? "border-brand/40 bg-brand/[0.04]" : "border-border/60 bg-muted/10 hover:bg-muted/25"}`}
                                    >
                                        <span className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border transition-colors ${active ? "border-brand" : "border-border"}`}>
                                            {active ? <span className="size-1.5 rounded-full bg-brand" /> : null}
                                        </span>
                                        <span className="min-w-0">
                                            <span className="block text-sm font-medium">{option.title}</span>
                                            <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{option.description}</span>
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                    <div className="mb-5 divide-y divide-border/50 overflow-hidden rounded-xl border border-border/60 bg-muted/10">
                        <FeatureSwitch icon={<Waves className="size-4" />} title="流式传输" description="请求追加 stream，边生成边返回。" checked={Boolean(config.streamImages)} onChange={(checked) => updateConfig("streamImages", checked ? "1" : "")} />
                        <FeatureSwitch icon={<FileImage className="size-4" />} title="Base64 图片" description="要求 API 返回 b64_json。" checked={Boolean(config.responseFormatB64Json)} onChange={(checked) => updateConfig("responseFormatB64Json", checked ? "1" : "")} />
                        <FeatureSwitch icon={<Terminal className="size-4" />} title="Codex CLI 兼容" description="减少不兼容参数，防止提示词被改写。" checked={Boolean(config.codexCli)} onChange={(checked) => updateConfig("codexCli", checked ? "1" : "")} />
                        <FeatureSwitch icon={<Volume2 className="size-4" />} title="视频附带音频" description="视频同时生成音频。" checked={config.videoGenerateAudio === "true"} onChange={(checked) => updateConfig("videoGenerateAudio", String(checked))} />
                    </div>
                    </div>
                    <div id="config-section-storage" className="scroll-mt-16">
                    <SectionHeading index="03" title="存储与同步" />
                    {canUseUserStorageProvider ? (
                        <>
                            <section className="mb-5 mt-4 rounded-xl border border-border/60 bg-muted/15 p-3.5">
                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <div className="text-sm font-medium">S3 / R2</div>
                                        <div className="mt-1 text-xs text-muted-foreground">
                                            新生成的图片与媒体优先保存到 S3/R2。
                                            {storageUsageText ? <> 当前容量：{storageUsageText}</> : null}
                                        </div>
                                    </div>
                                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                                        <Button size="small" loading={measuringStorageType === "s3"} onClick={() => void measureStorage(userStorage)}>
                                            容量
                                        </Button>
                                        <span className="text-xs text-muted-foreground">自动同步</span>
                                        <Switch size="small" checked={config.syncStorageConfig} onChange={(checked) => updateConfig("syncStorageConfig", checked)} />
                                        <Switch checked={userStorage.enabled} disabled={userWebDAVStorage.enabled} onChange={(enabled) => setUserStorage((value) => ({ ...value, enabled }))} />
                                    </div>
                                </div>
                                {userStorage.enabled ? (
                                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                                        <Input value={userStorage.name} placeholder="配置名称" onChange={(event) => setUserStorage((value) => ({ ...value, name: event.target.value }))} />
                                        <Input value={userStorage.endpoint} placeholder="Endpoint，例如 https://<account>.r2.cloudflarestorage.com" onChange={(event) => setUserStorage((value) => ({ ...value, endpoint: event.target.value }))} />
                                        <Input value={userStorage.region} placeholder="Region，R2 通常为 auto" onChange={(event) => setUserStorage((value) => ({ ...value, region: event.target.value }))} />
                                        <Input value={userStorage.bucket} placeholder="Bucket 名称" onChange={(event) => setUserStorage((value) => ({ ...value, bucket: event.target.value }))} />
                                        <Input value={userStorage.accessKeyId} placeholder="Access Key ID" onChange={(event) => setUserStorage((value) => ({ ...value, accessKeyId: event.target.value }))} />
                                        <Input.Password value={userStorage.secretAccessKey} placeholder="Secret Access Key" onChange={(event) => setUserStorage((value) => ({ ...value, secretAccessKey: event.target.value }))} />
                                        <Input value={userStorage.publicBaseUrl} placeholder="公开访问地址，例如 https://pub-xxx.r2.dev" onChange={(event) => setUserStorage((value) => ({ ...value, publicBaseUrl: event.target.value }))} />
                                        <Input value={userStorage.pathPrefix} placeholder="保存路径前缀，例如 images" onChange={(event) => setUserStorage((value) => ({ ...value, pathPrefix: event.target.value }))} />
                                    </div>
                                ) : null}
                            </section>
                            <section className="mb-5 mt-4 rounded-xl border border-border/60 bg-muted/15 p-3.5">
                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <div className="text-sm font-medium">WebDAV</div>
                                        <div className="mt-1 text-xs text-muted-foreground">
                                            新生成的图片与媒体优先保存到 WebDAV。
                                            {webDAVStorageUsageText ? <> 当前容量：{webDAVStorageUsageText}</> : null}
                                        </div>
                                    </div>
                                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                                        <Button size="small" loading={measuringStorageType === "webdav"} onClick={() => void measureStorage(userWebDAVStorage)}>
                                            容量
                                        </Button>
                                        <span className="text-xs text-muted-foreground">自动同步</span>
                                        <Switch size="small" checked={config.syncWebDAVStorageConfig} onChange={(checked) => updateConfig("syncWebDAVStorageConfig", checked)} />
                                        <Switch checked={userWebDAVStorage.enabled} disabled={userStorage.enabled} onChange={(enabled) => setUserWebDAVStorage((value) => ({ ...value, enabled }))} />
                                    </div>
                                </div>
                                {userWebDAVStorage.enabled ? (
                                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                                        <Input value={userWebDAVStorage.name} placeholder="配置名称" onChange={(event) => setUserWebDAVStorage((value) => ({ ...value, name: event.target.value }))} />
                                        <Input value={userWebDAVStorage.endpoint} placeholder="WebDAV 地址" onChange={(event) => setUserWebDAVStorage((value) => ({ ...value, endpoint: event.target.value }))} />
                                        <Input value={userWebDAVStorage.pathPrefix} placeholder="远程目录" onChange={(event) => setUserWebDAVStorage((value) => ({ ...value, pathPrefix: event.target.value }))} />
                                        <Input value={userWebDAVStorage.username} placeholder="用户名" onChange={(event) => setUserWebDAVStorage((value) => ({ ...value, username: event.target.value }))} />
                                        <Input.Password value={userWebDAVStorage.password} placeholder="密码 / 应用密码" onChange={(event) => setUserWebDAVStorage((value) => ({ ...value, password: event.target.value }))} />
                                    </div>
                                ) : null}
                            </section>
                        </>
                    ) : null}
                    </div>
                    <div id="config-section-advanced" className="scroll-mt-16">
                    <SectionHeading index="04" title="高级" />
                    {(!isMimoTtsModel(config.audioModel) || isMimoPresetTtsModel(config.audioModel) || isMimoVoiceCloneModel(config.audioModel)) && !glmTts && !grokTts && !miniMaxTts ? (
                        <Form.Item label="默认音频指令" className="mb-4">
                            <Input.TextArea rows={2} value={config.audioInstructions} placeholder="例如：自然、温暖、适合旁白。" onChange={(event) => updateConfig("audioInstructions", event.target.value)} />
                        </Form.Item>
                    ) : null}
                    {effectiveMode === "local" ? (
                        <Form.Item label="系统提示词" className="mb-0">
                            <Input.TextArea rows={3} value={config.systemPrompt} placeholder="例如：你是一位擅长电影感写实摄影的视觉导演。" onChange={(event) => updateConfig("systemPrompt", event.target.value)} />
                        </Form.Item>
                    ) : null}
                    </div>
                        </div>
                    </div>
                </Form>
            </div>
            </Modal>
            {modelSelectChannel && isWorkflowProtocol(modelSelectChannel.protocol) ? (
                <Modal title={`${modelSelectChannel.name || "工作流渠道"} · ${modelSelectChannel.protocol === "runninghub" ? "RunningHub" : "ComfyUI"} 工作流`} open width="75vw" centered onCancel={finishWorkflowChannel} footer={<Button type="primary" onClick={finishWorkflowChannel}>完成</Button>} styles={{ body: { maxHeight: "76vh", overflowY: "auto" } }}>
                    <WorkflowChannelPane key={`${user?.id || "guest"}:${modelSelectChannel.protocol}:${modelSelectChannel.id}`} channel={modelSelectChannel as WorkflowChannelSettings} workflows={workflowEntries} token={token || ""} onChannelChange={(patch) => patchLocalChannel(modelSelectChannel.id, patch)} onBridgeDeleted={(bridgeId) => {
                        const current = useConfigStore.getState().config;
                        updateLocalChannels(normalizeLocalChannels(current).map((channel) => channel.protocol === "comfyui" && channel.bridgeId === bridgeId ? { ...channel, bridgeId: "" } : channel));
                    }} onWorkflowsChange={changePersonalWorkflows} onBeforeTest={syncPersonalWorkflows} />
                </Modal>
            ) : modelSelectChannel ? (
                <ChannelModelSelectorModal
                    key={`${user?.id || "guest"}:${modelSelectChannel.id}`}
                    channel={modelSelectChannel}
                    parameterTranslation={parameterTranslation}
                    models={modelSelectChannel.models}
                    onCancel={closeLocalModelSelector}
                    onConfirm={confirmLocalModelSelector}
                    onFetchModels={fetchLocalModelList}
                />
            ) : null}
        </>
    );
}

function SectionHeading({ index, title }: { index: string; title: string }) {
    return (
        <div className="mb-4 flex items-center gap-3">
            <span className="font-mono text-[10px] tracking-[0.18em] text-muted-foreground/45">{index}</span>
            <h3 className="text-sm font-medium">{title}</h3>
            <span className="h-px flex-1 bg-border/50" />
        </div>
    );
}

function FeatureSwitch({ icon, title, description, checked, onChange }: { icon: ReactNode; title: string; description: string; checked: boolean; onChange: (checked: boolean) => void }) {
    return (
        <div className="group flex cursor-pointer items-start gap-3 px-3.5 py-3 transition-colors hover:bg-muted/25" onClick={() => onChange(!checked)}>
            <div className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg border transition-colors ${checked ? "border-brand/30 bg-brand/[0.06] text-brand-ink" : "border-border/60 bg-background/40 text-muted-foreground"}`}>
                {icon}
            </div>
            <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-3">
                    <div className="text-sm font-medium">{title}</div>
                    <span onClick={(event) => event.stopPropagation()}>
                        <Switch checked={checked} onChange={onChange} />
                    </span>
                </div>
                <div className="mt-0.5 text-xs leading-5 text-muted-foreground">{description}</div>
            </div>
        </div>
    );
}

function configForLocalChannel(config: AiConfig, channel: LocalModelChannel): AiConfig {
    return {
        ...config,
        channelMode: "local",
        baseUrl: channel.baseUrl,
        apiKey: channel.apiKey,
        localChannels: [{ ...channel }],
        imageChannelId: channel.id,
        videoChannelId: channel.id,
        textChannelId: channel.id,
        audioChannelId: channel.id,
        model: channel.models[0] || config.model,
    };
}

function channelIdForLocalModel(channels: LocalModelChannel[], model: string, currentId: string, capability: ModelCapability) {
    const matching = channels.filter((channel) => !model || filterChannelModelsByCapability([channel], capability).includes(model));
    return matching.find((channel) => channel.id === currentId)?.id || matching[0]?.id || "";
}

function normalizeImageCount(value: string) {
    return String(Math.max(1, Math.min(15, Math.floor(Math.abs(Number(value)) || 3))));
}


function uniqueModels(models: string[]) {
    return Array.from(new Set(models.map((model) => model.trim()).filter(Boolean)));
}

