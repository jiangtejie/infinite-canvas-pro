"use client";

import { LockOutlined, UserOutlined } from "@ant-design/icons";
import { App, Button, Form, Input, Segmented } from "antd";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { NeuralField } from "@/components/ui/neural-field";
import { useConfigStore } from "@/stores/use-config-store";
import { useUserStore } from "@/stores/use-user-store";
import { errorMessage, safeInternalRedirect } from "@/lib/utils";

type LoginFormValues = {
    username: string;
    password: string;
    confirmPassword?: string;
};

export default function LoginPage() {
    return (
        <Suspense fallback={null}>
            <LoginContent />
        </Suspense>
    );
}

function LoginContent() {
    const { message } = App.useApp();
    const router = useRouter();
    const searchParams = useSearchParams();
    const login = useUserStore((state) => state.login);
    const register = useUserStore((state) => state.register);
    const isLoading = useUserStore((state) => state.isLoading);
    const token = useUserStore((state) => state.token);
    const isReady = useUserStore((state) => state.isReady);
    const allowRegister = useConfigStore((state) => state.publicSettings?.auth?.allowRegister !== false);
    const [mode, setMode] = useState<"login" | "register">("login");
    const redirect = safeInternalRedirect(searchParams.get("redirect"));

    useEffect(() => {
        if (!allowRegister && mode === "register") setMode("login");
    }, [allowRegister, mode]);

    // 已登录还停在登录页没有意义，直接送回目标页。
    useEffect(() => {
        if (isReady && token) router.replace(redirect);
    }, [isReady, redirect, router, token]);

    const submit = async (values: LoginFormValues) => {
        try {
            if (mode === "register" && !allowRegister) {
                message.error("当前未开放注册");
                return;
            }
            if (mode === "register" && values.password !== values.confirmPassword) {
                message.error("两次输入的密码不一致");
                return;
            }
            const action = mode === "register" ? register : login;
            await action({ username: values.username, password: values.password });
            // 整页跳转：本地业务数据按账号分区，登录后所有 store 与 localforage 实例都要按新分区重新初始化。
            window.location.replace(redirect);
        } catch (error) {
            message.error(errorMessage(error, "登录失败"));
        }
    };

    return (
        <main className="flex h-full min-h-0 flex-col items-center overflow-y-auto bg-[radial-gradient(ellipse_at_30%_40%,var(--brand-soft),transparent_65%)] px-4 py-6 sm:px-6 sm:py-10">
            <div className="relative my-auto grid w-full max-w-[480px] shrink-0 overflow-hidden rounded-3xl border border-border bg-card/80 shadow-[0_40px_90px_-60px_var(--foreground)] backdrop-blur-xl lg:max-w-[980px] lg:grid-cols-[1.08fr_1fr]">
                <aside className="dark relative isolate hidden flex-col justify-between overflow-hidden border-r border-border/70 bg-background p-10 lg:flex">
                    <NeuralField className="absolute inset-0 h-full w-full opacity-[.65] [mask-image:linear-gradient(90deg,transparent_0%,#000_24%,#000_86%,transparent_100%)]" origin={{ x: 0.5, y: 0.5 }} scale={0.78} />
                    <div aria-hidden className="stage-halo pointer-events-none absolute left-1/2 top-1/2 size-[460px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,var(--brand-soft),transparent_70%)] blur-2xl" />
                    <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,var(--background)_0%,color-mix(in_oklch,var(--background)_82%,transparent)_38%,transparent_72%)]" />
                    <span className="eyebrow relative flex items-center gap-3 before:h-px before:w-8 before:bg-brand/60">矩灵画布</span>
                    <h2 className="home-hero-title relative bg-gradient-to-br from-foreground via-silver to-brand bg-clip-text text-[2.8rem] font-semibold leading-[1.45] text-transparent">
                        把灵感<br />变成画面
                    </h2>
                    <p className="relative text-sm leading-6 text-muted-foreground">登录后，跨设备继续编辑画布与素材。</p>
                </aside>

                <section className="relative p-6 sm:p-9">
                    <div className="mb-7 flex items-center gap-2.5">
                        <span className="grid size-8 place-items-center rounded-lg bg-brand">
                            <span
                                className="size-[18px] bg-[var(--brand-contrast)]"
                                style={{ mask: "url(/logo.svg) center / contain no-repeat", WebkitMask: "url(/logo.svg) center / contain no-repeat" }}
                                role="img"
                                aria-label="矩灵画布"
                            />
                        </span>
                        <span className="text-[15px] font-semibold tracking-tight">矩灵画布</span>
                    </div>

                    <div className="mb-6">
                        <p className="font-mono text-[10px] tracking-[0.2em] text-muted-foreground/70 uppercase">{mode === "register" ? "CREATE ACCOUNT" : "SIGN IN"}</p>
                        <h1 className="mt-2.5 text-2xl font-semibold tracking-[-0.02em] text-foreground">{mode === "register" ? "创建账号" : "账号登录"}</h1>
                    </div>

                    <Form<LoginFormValues> layout="vertical" size="large" requiredMark={false} onFinish={submit}>
                        <Form.Item>
                            <Segmented
                                block
                                value={mode}
                                onChange={(value) => setMode(value as "login" | "register")}
                                options={allowRegister ? [{ label: "登录", value: "login" }, { label: "注册", value: "register" }] : [{ label: "登录", value: "login" }]}
                            />
                        </Form.Item>
                        <Form.Item name="username" label={<span className="text-xs font-medium tracking-wide text-muted-foreground">用户名</span>} rules={[{ required: true, message: "请输入用户名" }]}>
                            <Input prefix={<UserOutlined />} autoComplete="username" placeholder="请输入用户名" />
                        </Form.Item>
                        <Form.Item name="password" label={<span className="text-xs font-medium tracking-wide text-muted-foreground">密码</span>} rules={[{ required: true, message: "请输入密码" }]}>
                            <Input.Password prefix={<LockOutlined />} autoComplete={mode === "register" ? "new-password" : "current-password"} placeholder="请输入密码" />
                        </Form.Item>
                        {mode === "register" ? (
                            <Form.Item name="confirmPassword" label={<span className="text-xs font-medium tracking-wide text-muted-foreground">确认密码</span>} rules={[{ required: true, message: "请再次输入密码" }]}>
                                <Input.Password prefix={<LockOutlined />} autoComplete="new-password" placeholder="请再次输入密码" />
                            </Form.Item>
                        ) : null}
                        <Button block type="primary" htmlType="submit" loading={isLoading} className="!mt-2">
                            {mode === "register" ? "注册并进入" : "登录"}
                        </Button>
                    </Form>
                    <p className="mt-6 font-mono text-[10px] leading-5 tracking-[0.12em] text-muted-foreground/50 uppercase">本地创作无需登录 · 登录后同步至账号</p>
                </section>
            </div>
        </main>
    );
}
