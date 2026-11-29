# TeamoRouter 视频 API 完整适配设计规格

**日期：** 2026-11-29  
**状态：** 待用户审阅  
**范围：** TeamoRouter 视频 API（本地直连、账号代理、管理员模型目录、视频工作台）

## 1. 目标

将当前 TeamoRouter 视频接入从有限的 Seedance/MiniMax payload 分支，升级为按官方模型目录驱动的完整视频 API 适配：

- 支持官方 `teamorouter.com` 与现有 `teamorouter.ai` hostname，精准识别并统一 URL、Bearer 认证和代理路由。
- 使用每模型 `model_spec.constraints` 驱动参数可用性、UI 选项和提交校验，避免静默降级或发送模型不支持的参数。
- 适配 `/videos` 生成、报价、任务列表/查询/内容/删除、请求恢复、会话和公开视频目录端点。
- 在现有视频任务、日志、媒体存储和结果工作台基础上扩展，不建立第二套生成任务系统，不新增数据库表。
- 先报价再确认：quote 可用时，用户确认报价前不得创建任务；无法报价的模型可以直接生成。

## 2. 现状与证据

当前实现已有 TeamoRouter OpenAI Videos 基础路径、Seedance/MiniMax 基础 payload、任务轮询和 `/content` 缓存，但存在以下缺口：

- `isTeamorouterBaseUrl` 与 `service.IsTeamorouterBaseURL` 仅识别 `teamorouter.ai`，官方 OpenAPI server 为 `https://api.teamorouter.com/v1`。
- TeamoRouter 模型发现只保存 model ID 与 offline 标记，渠道模型发现 API 返回 `string[]`，`model_spec.constraints` 未传到视频设置和 serializer。
- 非 MiniMax 时长统一限制到 30 秒，尺寸仅映射 480p/720p/1080p，不能遵守各模型目录限制；Seedance 2.0 的 4K、15 秒上限与 Fast/Mini 的 720p 上限不能准确表达。
- 当前 TeamoRouter serializer 只处理单张图片；尾帧、多图片/视频/音频参考及生成音频开关等输入会被丢弃。
- 官方 quote、幂等键、consent、任务列表/读取/删除、请求恢复和 conversations 尚无完整产品链路。
- 账号代理已提供本地视频任务记录、停止和删除；这套账号任务能力与 TeamoRouter 上游任务/会话 API 属于不同资源，须保持明确区分。

官方契约基准：

- API server：`https://api.teamorouter.com/v1`；认证为 Bearer。
- `GET /models?type=video` 返回视频 model ID 与参数目录；`GET /videos/catalog` 提供公开模型目录。
- `POST /videos` 支持 JSON 与 multipart，`model`、`prompt` 为核心必填字段；标准 `seconds`/`size` 与模型 native controls 冲突时不能同时发送。
- `/videos/quote` 的 quote 有效期为 10 分钟，提交时以 `quote_id` 绑定相同设置。
- 视频内容保留 7 天；content 返回 409 表示未就绪，404 表示资源不可用。
- 官方模型目录当前声明 `durations`、`resolutions`、`aspect_ratios`、`model_type`、图片/视频/音频输入、音频生成、尾帧及多参考能力；这些值按模型变化。
- 额外生成字段包括 `negative_prompt`、`duration`、`aspect_ratio`、`omni_reference_task_type`、`resolution`、`audio`、`camera_trajectory`、图片/音频/视频引用、elements、scene images、keyframes、Seedance `consents`，以及仅增强模型使用的增强字段。
- 官方工作台端点还包括 `/videos` 列表、`/videos/{video_id}` 查询/删除、`/videos/{video_id}/request` 参数恢复、`/videos/conversations` 和 `/videos/conversations/{id}`，以及 `/videos/catalog`。

## 3. 架构边界

### 3.1 专用 API 适配层

新增 Teamorouter 专用视频 client/payload 层，负责：

- 精确判断官方 `teamorouter.com` 与既有 `teamorouter.ai` hostname；只检查解析后的 hostname 与允许的根域/子域，不用宽松字符串包含匹配。
- 清理用户 Base URL 上已存在的 `/v1` 或 `/v1beta`，按具体 API 路径构造唯一规范 URL。
- Bearer 认证、请求/响应 schema、标准字段/native 字段选择、错误解析、quote、幂等、任务、内容和会话端点。
- 统一转换远端任务响应，不让 UI 直接理解 Teamorouter 的原始 response 差异。

现有统一视频任务层继续负责本项目的视频任务记录、进度轮询调度、AI 日志、媒体缓存/上传、结果历史和账号代理状态。适配层不得复制这些职责。

### 3.2 模型能力类型

将官方 `model_spec.constraints` 受控解析为前后端一致的 `TeamorouterVideoModelSpec`。至少包含：

- `id`、展示名、`offline`。
- `durations: string[]`、`resolutions: string[]`、`aspectRatios: string[]`、`promptCharacterLimit`。
- `modelType`：文生、图生或参考视频类模型。
- `imageInput`、`videoInput`、`audioInput`、`audioGeneration`、`audioConfigurable`、`endImageInput`、`referenceImages`。
- 可从能力目录确定的扩展开关和已声明限制；未提供的字段保持未知，不推断为支持。

不把供应商、pricing 或其他无关内部元数据保存到用户配置。完整 raw `model_spec` 不直接下发给浏览器。

### 3.3 元数据数据流

- 管理端 `POST /api/admin/settings/channel-models` 的 TeamoRouter 返回从 `string[]` 扩展为结构化结果，携带 models 与受控视频 specs。
- 本地渠道模型刷新由前端 TeamoRouter 视频目录读取函数取得同一受控结构，不丢弃 `model_spec`。
- 管理端只把已启用模型的 specs 保存于现有 channel JSON 配置。
- `PublicModelChannelInfo` 只投影已启用模型的 specs；不泄露 API key、pricing 或私有渠道配置。
- `AiConfig` 的 public/local channel 类型承载 specs；手工模型可加入模型名单，但没有 spec 时只使用已有安全基础项，不自动赋予参考输入、音频或高级参数能力。
- 不新增数据库表。设置 JSON 增加可选字段即可，不做历史数据迁移；没有 spec 的已有配置使用安全基础行为。

### 3.4 两种视频 API host 的语义

host 识别负责路由与认证，不应单凭 host 将普通 OpenAI compatible channel 的所有图片/文本请求都强行切换协议。TeamoRouter Gemini 兼容渠道的图像/文本行为保持现有协议；仅其视频操作使用 Videos API adapter。已有 OpenAI protocol 的 TeamoRouter channel 按相同 Videos API adapter 处理视频。

## 4. 生成参数与 serializer

### 4.1 单一参数序列化

创建一个纯能力驱动 serializer，并由请求入口唯一调用。serializer 输入为配置、spec、提示词、参考素材和已确认的 quote/consent/session 上下文；输出为可测试的 JSON body 或 multipart body。

- 先按模型 spec 确定字段方言；不可同时发送语义冲突的字段组。
- 标准方言发送目录支持的 `seconds` 和/或 `size`；native 方言按模型能力发送 `duration`、`aspect_ratio`、`resolution` 等字段。
- `seconds`、`duration` 的格式和可选值必须来自模型 spec/API 契约；`-1`/`auto` 只有接口字段与模型能力均支持时才发送，不得转换为 4 秒。
- `size` 必须从模型支持的分辨率 × 比例组合导出；保留官方 MiniMax 分辨率标签原始大小写。不得将不支持值静默映射到较低规格。若模型目录只有分别的 resolutions/aspect_ratios 而没有组合矩阵，则用 API quote/validation 作最终约束，UI 只允许各自目录选项，不自行发明上游组合。
- `promptCharacterLimit` 用于前端提交前提示与校验；不截断用户原文。
- 未声明能力时省略参数；显式用户输入不被静默丢弃，提交校验应返回指出不支持项的错误。

### 4.2 素材字段映射

只对目录声明支持的模型启用相应输入：

- 单张图生首帧：兼容 `input_reference: { image_url }`；必要时使用模型声明的 `image_url` 形式，确定每个 wire profile 的唯一字段，不重复发送。
- 尾帧：`end_image_url`，仅 `endImageInput=true` 时接受。
- 多图参考：`reference_image_urls`，仅 `referenceImages=true` 时接受，并按接口最大数量和模型限制校验。
- 视频参考/编辑输入：按模型语义使用 `reference_video_urls` 或 `video_url`；二者的用途不能混淆。参考视频长度、格式、体积、总时长按 API schema/spec 校验。
- 音频参考：`reference_audio_urls` 或模型声明的 `audio_url`；校验音频格式、时长和大小，并检查是否必须伴随图像/视频输入。
- `elements`、`scene_image_urls`、`keyframes`、`camera_trajectory` 只在对应模型/工作流启用；保留其原生结构和索引含义。
- 用户本地素材需转为公开 HTTPS 或 data URL。私有 `blob:`、localhost 或不可达 storage URL 不能直接发送；转换失败需在提交前报错。

### 4.3 高级参数

- `negative_prompt` 映射现有负面提示词配置，仅在模型/API profile 支持时发送。
- `audio` 映射现有视频生成音频开关；spec 标记 `audioConfigurable=false` 时 UI 不显示开关且不发送；若 `audio=true` 是上游固定默认值则保持上游默认，不伪装为可切换设置。
- `omni_reference_task_type`、`camera_trajectory`、图像强度等需要对应能力证据后才开放。
- Topaz/upscale、插帧、降噪、HDR 等增强字段属于官方完整 API 覆盖范围；模型没有相应约束时不在普通文生/图生面板显示。专用增强 UI 只在增强模型选中时出现。
- watermark 只有官方模型/API schema 明确支持时才发送；现有通用 UI 的水印开关不得错误映射成不存在的 `video_watermark` 字段。
- Seedance consent 是用户确认状态，不是模型静态 capability。只对收到 `needs_consent` 的响应显示服务端当前文本与对应勾选项。

## 5. 报价、创建与幂等

### 5.1 报价

- quote 能力不从当前 `model_spec.constraints` 推断，因为官方能力目录未声明 quote 支持标志。
- 对所选模型调用 `POST /videos/quote`。quote 成功则必须显示 USD 金额、`estimated` 状态并等待用户明确确认；quote 请求失败时，不静默绕过报价创建任务。
- 明确识别官方返回的“该模型/设置不支持 quote”错误后，该模型进入本次会话的直接生成路径并清楚告知未提供报价；其他网络/服务/鉴权错误阻断创建。
- quote id 有效期为 10 分钟并绑定设置与渠道。任何生成设置/素材变化都会使 quote 失效并重新报价；确认时若 quote 已过期，重新报价、再次要求确认。
- quote 请求只发送 quote endpoint schema 接受的字段；媒体与 duration 相关的 quote 字段按官方要求计算，不假装把生成 body 原样复制即可。
- 当前 OpenAPI 的 quote request schema 未列出 `prompt`、`negative_prompt`、`audio_url`/`reference_audio_urls`、`camera_trajectory` 等部分生成字段，但文字描述称 quote 绑定生成设置。P3 必须以官方补充说明或真实上游契约测试确认这些字段是否影响报价及如何参与绑定；确认前不得自行添加 schema 未声明字段，也不得声称 quote_id 覆盖了未验证的参数。

### 5.2 创建、consent 与结果不明

- create body 加入确认过的 `quote_id`、可选 `conversation_id`/`parent_queue_id` 与 consent attestations。
- 为每次逻辑生成创建稳定的 `Idempotency-Key`；客户端重试同一逻辑任务必须复用 key 与 quote。key 不写入用户可见文本日志或泄露到不相关请求。
- `needs_consent` 响应不记为普通失败并自动重试；工作台保存待确认状态与必要上游 consent 文本。用户逐项确认政策、媒体权利和审核知情后，重新报价（若原 quote 绑定设置仍有效则遵循 API 语义），再以用户确认的新请求体发起任务。
- 如果创建 POST 因网络中断没有明确 response，保持“提交结果待确认”状态，只用相同幂等键重试或按官方 request/list/conversation 接口对账；禁止以新 key 盲目重发。
- 429 使用上游 `Retry-After`（若存在）并有最大重试次数/总等待时长；401 不重试；模型/参数 400 直接呈现结构化错误。

## 6. 远端任务与会话工作台

### 6.1 资源隔离

- 当前“全部结果”继续展示本地浏览器/账号历史和统一业务状态。
- 新增 TeamoRouter 远端任务/会话视图，独立分页与排序，不与本地记录直接拼接排序。
- 远端 ID、账号代理内部 VideoTask ID、浏览器历史 ID 为不同标识，类型和调用参数中不得混用。
- 不因关闭一个远端 conversation 而删除该 conversation 下的视频；不将官方远端 DELETE 当作取消生成。

### 6.2 官方工作台操作

适配层覆盖：

- `GET /videos`：`limit` 1–100、`order` asc/desc、`after` cursor 分页。
- `GET /videos/{video_id}`：远端状态与完成信息。
- `GET /videos/{video_id}/content?variant=video`：鉴权下载；409 仍未就绪，404 为过期/删除/不可访问。
- `DELETE /videos/{video_id}`：只有 completed/failed 时显示删除操作；二次确认明确说明删除上游任务和媒体，不提供取消生成语义。
- `GET /videos/{id}/request`：恢复提示词、媒体和设置；恢复到现有生成表单，用户可编辑，不自动重放。
- `GET/POST /videos/conversations`：会话列表/创建。
- `PATCH/DELETE /videos/conversations/{id}`：重命名/归档删除。归档删除不删除视频，UI 明确说明。
- `GET /videos/catalog`：公开目录刷新与目录对比；目录不作为凭据授权边界，账号可调用模型集合仍以认证模型列表为准。

### 6.3 内容下载与保留

- TeamoRouter completed response 仍按任务 ID 调用官方 content API，使用当前正确渠道凭据，不盲目跟随任意响应 URL。
- `expires_at` 临近或已过期时在远端任务列表显示可读状态；404 后不无限重试。
- 通过现有媒体存储流程把下载字节缓存/上传，供本地结果预览和跨设备读取；若媒体已过期，只保留任务元数据与恢复入口，不伪造本地视频地址。
- 下载 409 允许短暂有上限等待/重新读取任务状态；状态失败或已过期立即结束。

## 7. HTTP 错误与状态映射

| HTTP/业务状态 | 处理 |
| --- | --- |
| 400 / 模型参数错误 | 显示 `error.code` 与 `error.message`，附相关设置字段，不自动改参数 |
| 401 | 显示渠道鉴权错误；不重试 |
| 404 content/task | 标注过期、删除或不可访问；不无限重试 |
| 409 content | 若任务仍运行则继续轮询；已完成但 content 仍 409 时做有限状态复查后显示可重试错误 |
| 429 | 尊重 Retry-After，使用有限指数退避；超上限后交由用户重试 |
| 5xx/网络中断 create | 幂等状态不明；以原 key 对账/重试，不生成新任务 key |
| `needs_consent` | 暂停并要求用户确认；不当作普通失败，不自动同意 |
| `queued` / `in_progress` | 保持现有视频任务轮询与进度回调 |
| `failed` | 使用上游错误信息落本地历史与 AI 日志；不再轮询 |

## 8. 实施批次与排期

估算为工程人日区间，不含真实付费上游人工验收；批次顺序有依赖，不代表必须由不同开发者并行。

| 批次 | 范围 | 主要边界 | 估算 | 验收出口 |
| --- | --- | --- | ---: | --- |
| P0 路由与认证 | 双官方 host、Base URL 规范化、直连/代理视频路由、Bearer、路径和 body 透传 | 前端/后端 host helpers、video dispatcher、代理协议测试 | 1–2 人日 | 两组域名命中视频分支；伪造相似 host 不命中；Google Gemini 与普通 OpenAI 回归保持 |
| P1 目录与能力 | 结构化目录发现、spec 持久化/公开投影、offline 过滤、按 spec 约束模型选择 | model channel、admin discovery API、public settings、local model discovery、selector/store | 4–6 人日 | Seedance 2.0 4–15 秒与 4K；Fast/Mini 720p；2.5 到 30 秒；MiniMax 标签大小写保留 |
| P2 参数与素材 | serializer、时长/尺寸方言、文本/图/尾帧/多参考/音频/视频/元素/关键帧及高级参数 | `video/payload/teamo`、video settings、validation/types、协议测试 | 5–8 人日 | spec 驱动字段精确；unsupported 显示阻断信息；无输入静默丢弃；不发送冲突字段 |
| P3 Quote 与创建可靠性 | quote 确认、失效、幂等、consent、创建结果对账、429 retry | Teamorouter client、generation flow、待确认 UI 状态、错误测试 | 3–5 人日 | 未确认/quote 失败/过期不创建；consent 不自动勾选；重试复用 idempotency key |
| P4 远端任务工作区 | 列表/分页/状态/content/delete/request restore | Teamorouter remote task API、视频结果区远端视图、缓存流程 | 4–6 人日 | cursor 稳定；下载带 variant；过期和 409 正确；运行任务不出现远端删除取消语义 |
| P5 会话与版本 | conversation list/create/rename/archive、恢复编辑、新版本关系 | API client、工作台会话视图、任务编辑恢复 | 3–5 人日 | 归档不删视频；恢复不自动重放；新版本携带正确 parent/conversation |
| P6 回归与交付 | 全端点契约、表驱动模型能力、完整 mock 生命周期、浏览器验证、文档同步 | Go/TS tests、工作台验收、todo/pending-test/features/CHANGELOG | 3–5 人日 | 测试矩阵通过；桌面/移动端路径实测；真实付费与跨设备未测项明确记录 |

**总估算：23–37 工程人日。** P0/P1 完成后可先进行基础文生/图生 smoke，再继续扩展，不改变后续批次的 spec 驱动方向。

## 9. 测试与验收矩阵

### 9.1 Unit/contract tests

- Host allowlist：两个根域及其正式 API 子域；拒绝 `teamorouter.ai.example.com`、`teamorouter.com.attacker.test`、不合法 URL。
- URL builder：输入 base URL 无 `/v1`、`/v1`、`/v1beta` 均只生成一个版本前缀；Gemini 原生路径不改变。
- Model parser：字段缺失/离线/未知字段/错误响应；constraint 大小写、枚举和空目录；不会把 pricing 或 raw model_spec 下发给浏览器。
- Serializer：标准/native 字段互斥；seedance/minimax spec fixture；时长、尺寸、比例、prompt 长度；首尾帧、多参考、视频音频、elements/keyframes/consents；本地 URL 转 data/public URL 失败时阻断。
- Quote：quote request schema、报价确认门、10 分钟失效、设置变化失效、模型无报价明确错误与网络错误区分。
- Idempotency：同一逻辑请求重试 key 稳定；新生成任务 key 新建；创建响应丢失不会二次扣费。
- Tasks/sessions：分页 cursor、状态、远端删除限制、request restore、会话归档不删除任务。
- Content：Bearer、`variant=video`、409/404/expired、空响应/JSON/HTML 错误媒体识别及已有工作区媒体下载防护回归。
- Other providers：Gemini、MiniMax 原生渠道、OpenAI 兼容、ARK/TokenDance/KIE/AutoDL 等当前测试矩阵不回归。

### 9.2 Browser/manual acceptance

- 官方两域名的本地直连和账号代理渠道都能创建/查询/下载。
- 从模型目录选择 Seedance 文生、图生、R2V、MiniMax 图生；UI 选项随模型变化，模型切换后不保留无效参数。
- 能报价时确认金额后才创建；编辑任一设置会使 quote 过期并重新确认。
- 多素材提交前可清晰识别模型支持/不支持项；不支持项不会被静默忽略。
- consent 用户确认、网络中断待对账、429、任务失败和视频过期均有可恢复且不重复扣费的交互。
- 远端会话与本地历史分开浏览；恢复请求可编辑；删除上游任务和归档会话的影响范围有明确确认文案。
- 桌面与移动视口检查弹层、参考素材和报价/consent 工作流；真实付费上游的生成质量、计费与跨设备媒体由用户在凭据环境下验收，不用 mock 结果宣称已验证。

## 10. 项目文档同步

每批完成时依据项目规范检查：

- todo 中已完成事项迁入 pending-test；未实现批次留在 todo。
- `pending-test.md` 记录实际改动和人工待测状态；真实上游/费用/跨设备事项明确标“未实测”。
- 用户验收通过后再更新 `features.md`。
- `CHANGELOG.md` 的 Unreleased 仅做版本级归纳，不照抄逐条实现细节。
- 若请求/存储合同变化，检查后端配置/API 文档，但本方案不新增数据库表。

## 11. 不在本次范围

- 不把本次工作扩成所有视频渠道的通用能力重构。
- 不迁移或删除现有本地视频历史、账号代理 VideoTask、媒体数据。
- 不将远端 DELETE 当成取消生成；官方端点语义明确其不取消任务。
- 不自动同意 consent、不静默降级时长/分辨率、不自动忽略 unsupported media。
- 不把模型 pricing 当作最终扣费承诺；quote 的 estimated 标记必须展示。
- 不承诺真实模型生成效果、扣费、生产网络和跨设备行为已通过测试，除非在对应凭据/环境中实际验收。
