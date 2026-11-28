# 桌面版 POC

用 Electron 把现有的 Go 后端和 Next 前端包进一个桌面窗口。当前只验证启动、固定 origin 与本地数据持久化，未做安装包、签名和自动更新。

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

Windows 下 `<userData>` 默认是 `%APPDATA%\InfiniteCanvasDesktop`。

## 固定端口

- 界面固定 `127.0.0.1:32100`：IndexedDB / localStorage 绑定 origin，端口变化会看不到之前的画布，所以不做随机端口回退；被占用时直接提示。
- 后端每次启动用随机端口，通过 `API_BASE_URL` 注入 Next。
- 可用 `CANVAS_WEB_PORT` 覆盖界面端口（仅用于临时排查，切端口等于换存储分区）。

## 已知限制

- 抖音发布、TokenDance OAuth、微信支付回调、公开媒体地址依赖公网服务，桌面本机环境不可用或需要隧道。
- S3/WebDAV 直传的桶 CORS 需要把 `http://127.0.0.1:32100` 加入允许来源。
- Comfy 桥接以 `window.location.origin` 作为服务地址，固定端口对它很重要。
- 打包成安装包、签名、自动更新尚未实现。
