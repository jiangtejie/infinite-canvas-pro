# 桌面版 POC

用 Electron 把现有的 Go 后端和 Next 前端包进一个桌面窗口。当前是 POC：已能产出 NSIS 安装包，未做代码签名、公证和自动更新。

## 运行

```powershell
# 1. 安装 Electron（首次）
cd desktop
bun install

# 2. 构建前端与后端产物（在仓库根目录）
cd web
bun run build
cd ..
node desktop/scripts/prepare.mjs

# 3. 启动
cd desktop
bun start
```

首次启动会在用户数据目录生成：

- SQLite：`<userData>/data/infinite-canvas.db`
- 日志：`<userData>/data/logs/ai-calls`
- 发布图片：`<userData>/data/publish-media`
- 管理员密码：`<userData>/data/admin-password.txt`
- 桌面日志：`<userData>/desktop.log`
- 窗口位置 / 尺寸：`<userData>/window-state.json`

Windows 下 `<userData>` 默认是 `%APPDATA%\InfiniteCanvasDesktop`。

## 无边框窗口

- 主窗口使用 `frame: false`，没有系统边框；前台、画布、后台顶栏的空白区域可拖动窗口，顶栏右侧是最小化 / 最大化 / 关闭。
- 窗口控制由 `desktop/preload.js` 通过 `contextBridge` 暴露成 `window.desktopWindow`；网页侧只有该桥接存在时才渲染按钮，普通浏览器访问不受影响。
- 画布沉浸模式（Z）仍会全屏并隐藏整个顶栏，窗口三键一起隐藏，按 Esc 退出。
- 404 / 错误 / 画布加载页有固定的拖动条和三键兜底，避免无边框窗口在这些状态无法关闭。
- 关闭窗口前会给渲染器约 600ms 完成在途保存；窗口位置和尺寸、最大化状态保存在 `window-state.json`，多显示器变化导致落点不可见时会回退到主屏工作区。
- Go / Next 子进程由 `watchdog.cjs` 托管：Electron 主进程崩溃或被强杀时，看门狗会结束子进程，避免残留占用固定端口。
- `desktop/package.json` 的 `build.files` 必须包含 `preload.js`，`build.extraResources` 必须包含 `watchdog.cjs`。
- 已知限制：自绘按钮不提供系统标题栏的右键菜单和 Snap 布局悬浮面板，Win + 方向键贴靠仍可用。

## 打包 Windows 安装包

```powershell
cd desktop
bun run build:win
```

产物在 `desktop/dist/矩灵画布 Setup <version>.exe`，版本号与 `desktop/package.json` 保持一致。

- electron-builder 的 `extraResources` 默认会漏掉 Next standalone 的 `node_modules`，由 `scripts/after-pack.cjs` 在打包后补齐；不要删掉这个钩子。
- 安装包未签名，Windows 会提示“未知发布者”；正式分发前需要配置代码签名证书。
- 图标由 `build/icon.png` / `build/icon.ico` 提供。
- 安装包只带当前平台的 Go 二进制和 `public` 资源；macOS/Linux 需要分别打包。

## 固定端口

- 界面固定 `127.0.0.1:32100`：IndexedDB / localStorage 绑定 origin，端口变化会看不到之前的画布，所以不做随机端口回退；被占用时直接提示。
- 后端每次启动用随机端口，通过 `API_BASE_URL` 注入 Next。
- 可用 `CANVAS_WEB_PORT` 覆盖界面端口（仅用于临时排查，切端口等于换存储分区）。

## 已知限制

- 抖音发布、微信支付回调、公开媒体地址依赖公网服务，桌面本机环境不可用或需要隧道。
- TokenDance 一键登录在桌面版禁用：顶层跳转会把整个应用窗口带到外部授权页，且回调依赖浏览器会话；请在浏览器完成授权后手动填入 API Key。
- S3/WebDAV 直传的桶 CORS 需要把 `http://127.0.0.1:32100` 加入允许来源。
- Comfy 桥接以 `window.location.origin` 作为服务地址，固定端口对它很重要。
- 代码签名、公证、自动更新尚未实现。
- 安装包体积约 170–230MB，主要是 Electron 运行时和 `public` 下的 Comfy 桥接二进制。
