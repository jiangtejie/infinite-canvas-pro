const { app, BrowserWindow, Menu, dialog, shell } = require("electron");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const WEB_PORT = Number(process.env.CANVAS_WEB_PORT || 32100);
const WEB_HOST = "127.0.0.1";
const SERVER_NAME = process.platform === "win32" ? "server.exe" : "server";
const IS_WINDOWS = process.platform === "win32";

let mainWindow = null;
let quitting = false;
let serverProcess = null;
let webProcess = null;
let logStream = null;
let firstRunAdmin = null;

app.setName("InfiniteCanvasDesktop");

// 从终端/后台任务启动时 stdout 可能随时关闭，不能让 EPIPE 打断主进程。
process.stdout.on("error", () => {});
process.stderr.on("error", () => {});

function dataPaths() {
  const base = app.getPath("userData");
  return {
    base,
    data: path.join(base, "data"),
    logs: path.join(base, "data", "logs", "ai-calls"),
    publish: path.join(base, "data", "publish-media"),
    db: path.join(base, "data", "infinite-canvas.db"),
    secret: path.join(base, "data", "jwt-secret"),
    adminPassword: path.join(base, "data", "admin-password.txt"),
    desktopLog: path.join(base, "desktop.log"),
  };
}

function ensureDirs(paths) {
  for (const dir of [paths.data, paths.logs, paths.publish]) fs.mkdirSync(dir, { recursive: true });
}

function ensureSecret(file) {
  try {
    const value = fs.readFileSync(file, "utf8").trim();
    if (value) return value;
  } catch {}
  const value = crypto.randomBytes(32).toString("base64url");
  fs.writeFileSync(file, value, { mode: 0o600 });
  return value;
}

function ensureAdminPassword(file) {
  if (process.env.CANVAS_DESKTOP_ADMIN_PASSWORD) {
    return { username: process.env.CANVAS_DESKTOP_ADMIN_USERNAME || "admin", password: process.env.CANVAS_DESKTOP_ADMIN_PASSWORD, created: false };
  }
  try {
    const value = fs.readFileSync(file, "utf8").trim();
    if (value) return { username: "admin", password: value, created: false };
  } catch {}
  const password = crypto.randomBytes(9).toString("base64url");
  fs.writeFileSync(file, password, { mode: 0o600 });
  return { username: "admin", password, created: true };
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, WEB_HOST, () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

function portAvailable(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen(port, WEB_HOST, () => server.close(() => resolve(true)));
  });
}

function openLogFile(file) {
  logStream = fs.createWriteStream(file, { flags: "a" });
  logStream.on("error", () => {});
}

function writeConsole(text) {
  try {
    if (!process.stdout.destroyed && process.stdout.writable) process.stdout.write(text);
  } catch {
    // 终端关闭后继续只写文件日志。
  }
}

function log(line) {
  const text = `[${new Date().toISOString()}] ${line}\n`;
  logStream?.write(text);
  writeConsole(text);
}

function pipeChild(child, name) {
  const write = (chunk) => {
    const text = String(chunk);
    logStream?.write(`[${name}] ${text}`);
    writeConsole(`[${name}] ${text}`);
  };
  child.stdout?.on("data", write);
  child.stderr?.on("data", write);
}

function waitForHttp(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const request = http.get(url, (response) => {
        response.resume();
        if (response.statusCode && response.statusCode < 500) return resolve();
        retry();
      });
      request.on("error", retry);
      request.setTimeout(2000, () => request.destroy());
    };
    const retry = () => {
      if (Date.now() > deadline) return reject(new Error("启动超时：" + url));
      setTimeout(attempt, 400);
    };
    attempt();
  });
}

function resolveServerPath() {
  const packaged = path.join(process.resourcesPath || "", SERVER_NAME);
  if (app.isPackaged && fs.existsSync(packaged)) return packaged;
  return path.join(__dirname, "bin", SERVER_NAME);
}

function resolveWebRoot() {
  const packaged = path.join(process.resourcesPath || "", "web");
  return app.isPackaged ? packaged : path.join(ROOT, "web");
}

function startServer(env) {
  const serverPath = resolveServerPath();
  if (!fs.existsSync(serverPath)) {
    throw new Error("找不到后端可执行文件：" + serverPath + "\n请先运行 node desktop/scripts/prepare.mjs");
  }
  log("starting backend: " + serverPath);
  serverProcess = spawn(serverPath, [], { cwd: path.dirname(serverPath), env, windowsHide: true });
  pipeChild(serverProcess, "api");
  serverProcess.once("exit", (code) => {
    if (quitting) return;
    log("backend exited with code " + code);
    dialog.showErrorBox("后端服务已退出", "本地画布服务意外停止，应用将关闭。日志：" + dataPaths().desktopLog);
    app.quit();
  });
}

function startWeb(env) {
  const webRoot = resolveWebRoot();
  const standalone = path.join(webRoot, ".next", "standalone", "server.js");
  if (fs.existsSync(standalone)) {
    log("starting Next standalone: " + standalone);
    webProcess = spawn(process.execPath, [standalone], {
      cwd: path.dirname(standalone),
      env: { ...env, ELECTRON_RUN_AS_NODE: "1", PORT: String(WEB_PORT), HOSTNAME: WEB_HOST, NODE_ENV: "production" },
      windowsHide: true,
    });
  } else {
    const nextBin = path.join(webRoot, "node_modules", "next", "dist", "bin", "next");
    if (!fs.existsSync(nextBin)) {
      throw new Error("没有找到 Next 构建或本地 next 依赖，请先在 web 下执行 bun run build");
    }
    log("starting next start fallback: " + nextBin);
    webProcess = spawn(process.execPath, [nextBin, "start", "-H", WEB_HOST, "-p", String(WEB_PORT)], {
      cwd: webRoot,
      env: { ...env, ELECTRON_RUN_AS_NODE: "1", NODE_ENV: "production" },
      windowsHide: true,
    });
  }
  pipeChild(webProcess, "web");
  webProcess.once("exit", (code) => {
    if (quitting) return;
    log("web exited with code " + code);
    dialog.showErrorBox("界面服务已退出", "本地界面服务意外停止，应用将关闭。日志：" + dataPaths().desktopLog);
    app.quit();
  });
}

function stopChild(child) {
  if (!child || child.killed || !child.pid) return;
  if (IS_WINDOWS) {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  } else {
    child.kill("SIGTERM");
  }
}

function stopAll() {
  stopChild(webProcess);
  stopChild(serverProcess);
  webProcess = null;
  serverProcess = null;
}

function createWindow() {
  Menu.setApplicationMenu(null);
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    backgroundColor: "#0b0b0c",
    autoHideMenuBar: true,
    title: "矩灵画布",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("closed", () => { mainWindow = null; });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`http://${WEB_HOST}:${WEB_PORT}`)) return { action: "allow" };
    if (url.startsWith("http://") || url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.loadURL(`http://${WEB_HOST}:${WEB_PORT}`);
}

async function boot() {
  const paths = dataPaths();
  ensureDirs(paths);
  openLogFile(paths.desktopLog);

  if (!(await portAvailable(WEB_PORT))) {
    dialog.showErrorBox("端口被占用", `本地界面端口 ${WEB_PORT} 已被占用，请关闭占用该端口的程序后重试。`);
    app.quit();
    return;
  }

  const serverPort = await freePort();
  const admin = ensureAdminPassword(paths.adminPassword);
  firstRunAdmin = admin.created ? admin : null;
  const env = {
    ...process.env,
    PORT: String(serverPort),
    BIND_HOST: WEB_HOST,
    STORAGE_DRIVER: "sqlite",
    DATABASE_DSN: paths.db,
    AI_LOG_DIR: paths.logs,
    PUBLISH_MEDIA_DIR: paths.publish,
    JWT_SECRET: ensureSecret(paths.secret),
    ADMIN_USERNAME: admin.username,
    ADMIN_PASSWORD: admin.password,
    API_BASE_URL: `http://${WEB_HOST}:${serverPort}`,
  };

  log(`userData: ${paths.base}`);
  log(`api port: ${serverPort}, web port: ${WEB_PORT}`);
  startServer(env);
  startWeb(env);
  await waitForHttp(`http://${WEB_HOST}:${serverPort}/api/health`, 60000);
  await waitForHttp(`http://${WEB_HOST}:${WEB_PORT}/`, 90000);
  log("services ready");

  createWindow();
  if (firstRunAdmin) {
    mainWindow?.webContents.once("did-finish-load", () => {
      dialog.showMessageBox(mainWindow, {
        type: "info",
        title: "桌面版已创建管理员",
        message: "用户名：" + firstRunAdmin.username + "\n密码：" + firstRunAdmin.password,
        detail: "密码同时保存在 " + paths.adminPassword + "，可在应用内修改。",
      });
    });
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    boot().catch((error) => {
      log("boot failed: " + (error && error.stack ? error.stack : error));
      dialog.showErrorBox("启动失败", String(error && error.message ? error.message : error) + "\n日志：" + dataPaths().desktopLog);
      stopAll();
      app.quit();
    });
  });
}

app.on("before-quit", () => {
  quitting = true;
  stopAll();
});

app.on("window-all-closed", () => {
  app.quit();
});
