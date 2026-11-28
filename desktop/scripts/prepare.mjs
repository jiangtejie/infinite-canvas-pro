#!/usr/bin/env node
// 准备桌面版运行所需的产物：Go 后端二进制 + Next standalone 的静态资源。
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktopDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const root = path.resolve(desktopDir, "..");
const webDir = path.join(root, "web");
const standaloneDir = path.join(webDir, ".next", "standalone");
const staticDir = path.join(webDir, ".next", "static");
const publicDir = path.join(webDir, "public");
const binDir = path.join(desktopDir, "bin");
const serverName = process.platform === "win32" ? "server.exe" : "server";
const serverPath = path.join(binDir, serverName);

if (!fs.existsSync(path.join(standaloneDir, "server.js"))) {
    console.error("未找到 Next standalone 构建，请先在 web 目录执行 bun run build");
    process.exit(1);
}
if (!fs.existsSync(staticDir)) {
    console.error("未找到 .next/static，请先在 web 目录执行 bun run build");
    process.exit(1);
}

fs.mkdirSync(binDir, { recursive: true });
console.log("构建 Go 后端 →", serverPath);
execFileSync("go", ["build", "-trimpath", "-ldflags", "-s -w", "-o", serverPath, "."], {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, CGO_ENABLED: "0" },
});

console.log("复制 Next 静态资源到 standalone");
const staticDest = path.join(standaloneDir, ".next", "static");
fs.rmSync(staticDest, { recursive: true, force: true });
fs.cpSync(staticDir, staticDest, { recursive: true });
if (fs.existsSync(publicDir)) {
    const publicDest = path.join(standaloneDir, "public");
    fs.rmSync(publicDest, { recursive: true, force: true });
    fs.cpSync(publicDir, publicDest, { recursive: true });
}

const sizeOf = (target) => {
    if (!fs.statSync(target).isDirectory()) return fs.statSync(target).size;
    let total = 0;
    const walk = (current) => {
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
            const full = path.join(current, entry.name);
            if (entry.isDirectory()) walk(full);
            else total += fs.statSync(full).size;
        }
    };
    walk(target);
    return total;
};
console.log("完成：后端 " + (sizeOf(serverPath) / 1024 / 1024).toFixed(1) + " MB，standalone " + (sizeOf(standaloneDir) / 1024 / 1024).toFixed(1) + " MB");
console.log("启动：cd desktop && bun start");
