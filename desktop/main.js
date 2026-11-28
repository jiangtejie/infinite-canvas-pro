const { app, BrowserWindow, Menu, dialog, ipcMain, screen, shell } = require("electron");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const WEB_PORT = Number(process.env.CANVAS_WEB_PORT || 32100);
const WEB_HOST = "127.0.0.1";
const APP_ORIGIN = `http://${WEB_HOST}:${WEB_PORT}`;
const APP_ID = "com.jiangtejie.infinitecanvas";
const LOG_MAX_BYTES = 10 * 1024 * 1024;
const SERVER_NAME = process.platform === "win32" ? "server.exe" : "server";
const IS_WINDOWS = process.platform === "win32";

let mainWindow = null;
let quitting = false;
let serverProcess = null;
let webProcess = null;
let logStream = null;
let firstRunAdmin = null;
let windowStatePath = "";
let showTimer = null;
let unresponsivePromptOpen = false;
let allowWindowClose = false;

app.setName("InfiniteCanvasDesktop");
if (IS_WINDOWS) app.setAppUserModelId(APP_ID);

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
    windowState: path.join(base, "window-state.json"),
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
  try {
    if (fs.existsSync(file) && fs.statSync(file).size > LOG_MAX_BYTES) {
      const rotated = file + ".1";
      try { fs.rmSync(rotated, { force: true }); } catch {}
      fs.renameSync(file, rotated);
    }
  } catch {}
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

function resolveWatchdogPath() {
  const packaged = path.join(process.resourcesPath || "", "watchdog.cjs");
  if (app.isPackaged && fs.existsSync(packaged)) return packaged;
  return path.join(__dirname, "watchdog.cjs");
}

function isAppUrl(url) {
  try {
    return new URL(url).origin === APP_ORIGIN;
  } catch {
    return false;
  }
}

function openExternal(url) {
  if (!/^https?:/i.test(url)) return;
  void shell.openExternal(url).catch((error) => log("openExternal failed: " + error.message));
}

function failApp(title, detail) {
  if (quitting) return;
  quitting = true;
  if (showTimer) {
    clearTimeout(showTimer);
    showTimer = null;
  }
  const message = detail + "\n日志：" + dataPaths().desktopLog;
  log(title + ": " + detail);
  stopAll();
  dialog.showErrorBox(title, message);
  app.quit();
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function readWindowState() {
  if (!windowStatePath) return null;
  try {
    const state = JSON.parse(fs.readFileSync(windowStatePath, "utf8"));
    if (![state.x, state.y, state.width, state.height].every((value) => Number.isFinite(value))) return null;
    if (state.width < 960 || state.height < 600) return null;
    const visible = screen.getAllDisplays().some((display) => {
      const area = display.workArea;
      return state.x < area.x + area.width && state.x + state.width > area.x && state.y < area.y + area.height && state.y + state.height > area.y;
    });
    return visible ? state : null;
  } catch {
    return null;
  }
}

function defaultWindowBounds() {
  const area = screen.getPrimaryDisplay().workArea;
  const width = Math.min(1440, Math.max(960, area.width - 64));
  const height = Math.min(920, Math.max(600, area.height - 64));
  return {
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    width,
    height,
    maximized: false,
  };
}

function saveWindowState() {
  if (!mainWindow || mainWindow.isDestroyed() || !windowStatePath) return;
  try {
    fs.writeFileSync(windowStatePath, JSON.stringify({ ...mainWindow.getNormalBounds(), maximized: mainWindow.isMaximized() }));
  } catch {}
}

function startServer(env) {
  const serverPath = resolveServerPath();
  if (!fs.existsSync(serverPath)) {
    throw new Error("找不到后端可执行文件：" + serverPath + "\n请先运行 node desktop/scripts/prepare.mjs");
  }
  const watchdogPath = resolveWatchdogPath();
  if (!fs.existsSync(watchdogPath)) throw new Error("找不到窗口看门狗脚本：" + watchdogPath);
  log("starting backend: " + serverPath);
  serverProcess = spawn(process.execPath, [watchdogPath, serverPath], {
    cwd: path.dirname(serverPath),
    env: { ...env, ELECTRON_RUN_AS_NODE: "1", DESKTOP_PARENT_PID: String(process.pid) },
    windowsHide: true,
  });
  pipeChild(serverProcess, "api");
  serverProcess.once("error", (error) => failApp("后端服务启动失败", error.message));
  serverProcess.once("exit", (code) => {
    if (!quitting) failApp("后端服务已退出", "退出码：" + code);
  });
}

function startWeb(env) {
  const webRoot = resolveWebRoot();
  // 开发态用 web/.next/standalone/server.js；打包后用 resources/web/server.js（extraResources 直接展开了 standalone 目录）。
  const standalone = [
    path.join(webRoot, "server.js"),
    path.join(webRoot, ".next", "standalone", "server.js"),
  ].find((candidate) => fs.existsSync(candidate));
  const watchdogPath = resolveWatchdogPath();
  if (!fs.existsSync(watchdogPath)) throw new Error("找不到窗口看门狗脚本：" + watchdogPath);
  const spawnWeb = (command, args, cwd) => {
    webProcess = spawn(process.execPath, [watchdogPath, command, ...args], {
      cwd,
      env: { ...env, ELECTRON_RUN_AS_NODE: "1", PORT: String(WEB_PORT), HOSTNAME: WEB_HOST, NODE_ENV: "production", DESKTOP_PARENT_PID: String(process.pid) },
      windowsHide: true,
    });
  };
  if (standalone) {
    log("starting Next standalone: " + standalone);
    spawnWeb(process.execPath, [standalone], path.dirname(standalone));
  } else {
    const nextBin = path.join(webRoot, "node_modules", "next", "dist", "bin", "next");
    if (!fs.existsSync(nextBin)) {
      throw new Error("没有找到 Next 构建或本地 next 依赖，请先在 web 下执行 bun run build");
    }
    log("starting next start fallback: " + nextBin);
    spawnWeb(process.execPath, [nextBin, "start", "-H", WEB_HOST, "-p", String(WEB_PORT)], webRoot);
  }
  pipeChild(webProcess, "web");
  webProcess.once("error", (error) => failApp("界面服务启动失败", error.message));
  webProcess.once("exit", (code) => {
    if (!quitting) failApp("界面服务已退出", "退出码：" + code);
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

function isTrustedSender(event) {
  const url = event.senderFrame?.url || event.sender.getURL();
  return isAppUrl(url);
}

function windowFromEvent(event) {
  if (!isTrustedSender(event)) return null;
  return BrowserWindow.fromWebContents(event.sender) || mainWindow;
}

ipcMain.on("desktop-window:minimize", (event) => windowFromEvent(event)?.minimize());
ipcMain.on("desktop-window:toggle-maximize", (event) => {
  const win = windowFromEvent(event);
  if (!win) return;
  if (win.isMaximized()) win.unmaximize();
  else win.maximize();
});
ipcMain.on("desktop-window:close", (event) => windowFromEvent(event)?.close());
ipcMain.handle("desktop-window:is-maximized", (event) => Boolean(windowFromEvent(event)?.isMaximized()));

function createWindow() {
  Menu.setApplicationMenu(null);
  const bounds = readWindowState() || defaultWindowBounds();
  mainWindow = new BrowserWindow({
    ...bounds,
    minWidth: 960,
    minHeight: 600,
    show: false,
    frame: false,
    backgroundColor: "#0b0b0c",
    autoHideMenuBar: true,
    title: "矩灵画布",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  if (bounds.maximized) mainWindow.maximize();

  mainWindow.once("ready-to-show", () => {
    if (showTimer) {
      clearTimeout(showTimer);
      showTimer = null;
    }
    showMainWindow();
  });
  showTimer = setTimeout(() => {
    showTimer = null;
    if (!mainWindow || mainWindow.isVisible()) return;
    log("window was not ready after 20s; showing it");
    showMainWindow();
    void dialog.showMessageBox(mainWindow, {
      type: "warning",
      title: "界面加载较慢",
      message: "界面仍在加载。如果长时间空白，可以退出后重试。",
      buttons: ["继续等待", "退出"],
      defaultId: 0,
      cancelId: 0,
    }).then(({ response }) => {
      if (response === 1) app.quit();
    }).catch(() => undefined);
  }, 20000);

  mainWindow.on("closed", () => { mainWindow = null; });
  mainWindow.on("close", (event) => {
    saveWindowState();
    if (quitting || allowWindowClose) return;
    event.preventDefault();
    allowWindowClose = true;
    const win = mainWindow;
    setTimeout(() => {
      if (win && !win.isDestroyed()) win.close();
    }, 600);
  });
  mainWindow.on("maximize", () => mainWindow?.webContents.send("desktop-window:maximized", true));
  mainWindow.on("unmaximize", () => mainWindow?.webContents.send("desktop-window:maximized", false));
  mainWindow.on("responsive", () => { unresponsivePromptOpen = false; });
  mainWindow.on("unresponsive", () => {
    if (quitting || unresponsivePromptOpen) return;
    unresponsivePromptOpen = true;
    void dialog.showMessageBox(mainWindow, {
      type: "warning",
      title: "界面无响应",
      message: "界面暂时没有响应，是否继续等待？",
      buttons: ["继续等待", "退出"],
      defaultId: 0,
      cancelId: 0,
    }).then(({ response }) => {
      unresponsivePromptOpen = false;
      if (response === 1) app.quit();
    }).catch(() => { unresponsivePromptOpen = false; });
  });

  mainWindow.webContents.on("did-fail-load", (_event, code, description, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    failApp("界面加载失败", `${description} (${code})\n${url}`);
  });
  mainWindow.webContents.on("render-process-gone", (_event, details) => failApp("界面进程异常退出", "原因：" + details.reason));
  mainWindow.webContents.on("preload-error", (_event, preloadPath, error) => failApp("桌面桥接加载失败", preloadPath + "\n" + error.message));
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    openExternal(url);
  });
  mainWindow.webContents.on("will-redirect", (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    openExternal(url);
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAppUrl(url)) {
      void mainWindow?.loadURL(url).catch((error) => log("same-origin window navigation failed: " + error.message));
      return { action: "deny" };
    }
    openExternal(url);
    return { action: "deny" };
  });
  void mainWindow.loadURL(APP_ORIGIN).catch((error) => failApp("界面加载失败", error.message));
}

async function boot() {
  const paths = dataPaths();
  windowStatePath = paths.windowState;
  ensureDirs(paths);
  openLogFile(paths.desktopLog);

  if (!(await portAvailable(WEB_PORT))) {
    failApp("端口被占用", `本地界面端口 ${WEB_PORT} 已被占用，请关闭占用该端口的程序后重试。`);
    return;
  }

  const serverPort = await freePort();
  const admin = ensureAdminPassword(paths.adminPassword);
  firstRunAdmin = admin.created ? admin : null;
  const baseEnv = { ...process.env };
  const serverEnv = {
    ...baseEnv,
    PORT: String(serverPort),
    BIND_HOST: WEB_HOST,
    STORAGE_DRIVER: "sqlite",
    DATABASE_DSN: paths.db,
    AI_LOG_DIR: paths.logs,
    PUBLISH_MEDIA_DIR: paths.publish,
    JWT_SECRET: ensureSecret(paths.secret),
    ADMIN_USERNAME: admin.username,
    ADMIN_PASSWORD: admin.password,
  };
  const webEnv = { ...baseEnv, API_BASE_URL: `http://${WEB_HOST}:${serverPort}`, NEXT_TELEMETRY_DISABLED: "1" };
  for (const key of ["JWT_SECRET", "ADMIN_PASSWORD", "ADMIN_USERNAME", "DATABASE_DSN", "AI_LOG_DIR", "PUBLISH_MEDIA_DIR", "STORAGE_DRIVER", "CANVAS_DESKTOP_ADMIN_PASSWORD", "CANVAS_DESKTOP_ADMIN_USERNAME"]) {
    delete webEnv[key];
  }

  log(`userData: ${paths.base}`);
  log(`api port: ${serverPort}, web port: ${WEB_PORT}`);
  startServer(serverEnv);
  startWeb(webEnv);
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
    showMainWindow();
  });

  app.whenReady().then(() => {
    boot().catch((error) => {
      if (quitting) return;
      failApp("启动失败", error && error.message ? error.message : String(error));
    });
  });
}

app.on("activate", () => {
  if (mainWindow) showMainWindow();
});

app.on("before-quit", () => {
  if (quitting) return;
  quitting = true;
  stopAll();
});

app.on("window-all-closed", () => {
  app.quit();
});
