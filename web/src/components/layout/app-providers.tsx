"use client";

import type { ReactNode } from "react";
import { useEffect } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App, ConfigProvider } from "antd";
import zhCN from "antd/locale/zh_CN";

import { ClientRootInit } from "@/components/layout/client-root-init";
import { VideoConfirmationHost } from "@/components/video-confirmation-host";
import { ConfirmProvider, PromptProvider } from "@/components/ui/confirm-dialog";
import { getAntThemeConfig } from "@/lib/app-theme";
import { useThemeStore } from "@/stores/use-theme-store";

const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            staleTime: 30_000,
            retry: false,
            refetchOnWindowFocus: false,
        },
    },
});

export function AppProviders({ children }: { children: ReactNode }) {
    const theme = useThemeStore((state) => state.theme);
    const dark = theme === "dark";

    useEffect(() => {
        document.documentElement.classList.toggle("dark", dark);
        document.documentElement.style.colorScheme = theme;
    }, [dark, theme]);

    return (
        <ConfigProvider locale={zhCN} theme={getAntThemeConfig(dark)} button={{ autoInsertSpace: false }}>
            <App>
                <ConfirmProvider>
                    <PromptProvider>
                        <QueryClientProvider client={queryClient}>
                            <ClientRootInit>{children}</ClientRootInit>
                            <VideoConfirmationHost />
                        </QueryClientProvider>
                    </PromptProvider>
                </ConfirmProvider>
            </App>
        </ConfigProvider>
    );
}
