---
title: 数据库说明
description: 当前后端主要数据表与字段说明
---

# 数据库说明

本文档只记录后端当前已经使用的主要数据表。

## 数据库

后端使用 GORM 管理数据库连接和表结构迁移。

支持的存储驱动：

- `sqlite`
- `mysql`
- `postgresql`

MySQL 建库默认使用 `utf8mb4 / utf8mb4_bin`，与 SQLite 的 BINARY 比较语义保持一致；后端启动时会检测目标库默认排序规则，与预期不一致时打印 WARNING。MySQL 与 SQLite 的完整差异见文末「MySQL 注意事项」。

当前启动时执行 `AutoMigrate`，自动维护以下表：

- `users`
- `credit_logs`
- `prompts`
- `agent_skills`
- `agent_skill_files`
- `assets`
- `settings`
- `video_tasks`
- `video_generation_logs`
- `image_generation_logs`
- `canvas_image_tasks`
- `canvas_audio_tasks`
- `comfy_bridges`
- `comfy_bridge_requests`
- `canvas_projects`
- `publish_records`
- `user_configs`
- `script_projects`
- `script_versions`
- `storage_objects`
- `recharge_packages`
- `recharge_orders`
- `invoice_requests`
- `creative_workflows`
- `marketing_workspaces`
- `marketing_brands`
- `marketing_locations`
- `marketing_offerings`
- `marketing_location_offerings`
- `marketing_asset_reference_records`
- `ai_call_logs`

后续新增表时再同步补充本文档，未实际使用的规划表不提前写入。

### users

系统用户表。用户基础信息、角色、算力点余额和第三方登录标识放在该表中。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键 |
| `username` | string | 用户名，唯一索引 |
| `password` | string | 密码哈希 |
| `email` | string | 邮箱 |
| `display_name` | string | 昵称 |
| `avatar_url` | string | 头像地址 |
| `role` | string | 角色：`user`、`admin` |
| `credits` | decimal(20,2) | 算力点余额 |
| `aff_code` | string | 用户自己的邀请码，唯一索引 |
| `aff_count` | number | 已邀请用户数量，冗余统计字段 |
| `inviter_id` | string | 邀请人用户 ID |
| `github_id` | string | GitHub 用户 ID |
| `wechat_id` | string | 微信用户 ID |
| `status` | string | 用户状态：`active`、`ban` |
| `last_login_at` | string | 最近登录时间，索引列 |
| `extra` | json | 扩展信息，第三方资料按平台命名空间保存 |
| `created_at` | string | 创建时间，索引列 |
| `updated_at` | string | 更新时间 |

索引：`idx_users_created_at`、`idx_users_last_login_at`；`username`、`aff_code` 为唯一索引。

### user_configs

用户级配置和同步数据表。每个用户一行，模型配置、用户存储配置及其他同步数据继续保存在原有 text 字段中。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `user_id` | string | 用户 ID，主键 |
| `model_config` | 大文本 | 模型与偏好配置 JSON，个人工作流的 `workflowChannels` 完整条目也暂存在这里；S3/R2 和 WebDAV 的自动同步开关分别为 `syncStorageConfig`、`syncWebDAVStorageConfig` |
| `storage_provider` | text | 用户存储配置 JSON，内部结构为 `{ "s3": {...}, "webdav": {...} }`，两类配置可保留但不能同时启用 |
| `image_history` | text | 用户图片历史同步数据 |
| `asset_data` | text | 用户素材同步数据 |
| `film_library_data` | 大文本 | 影视五类资产库同步数据，结构为 `{ "characters": [], "locations": [], "props": [], "costumes": [], "styles": [] }` |
| `comic_cast_data` | 大文本 | 漫画角色/场景库同步数据，结构为 `{ "characters": [], "locations": [] }` |
| `created_at` | string | 创建时间 |
| `updated_at` | string | 更新时间 |

`storage_provider.s3` 保存 Endpoint、Region、Bucket、Access Key、Secret、公开域名和路径前缀；`storage_provider.webdav` 保存 WebDAV 地址、远程目录、用户名和密码/应用密码。自动同步开关不重复写入 Provider；后端下载和删除旧媒体时仍会读取已保存但已停用的 Provider。

### script_projects

剧本当前项目表。完整可变项目文档保存在 `data`，列表查询只读取摘要列；`user_id + id` 组成复合主键，账号之间项目 ID 可以相同。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `user_id` | string | 所属用户，复合主键 |
| `id` | string | 项目 ID，复合主键 |
| `title` | string | 项目标题 |
| `format` | string | 剧本形式：电影、剧集或短剧 |
| `genre` | string | 类型 |
| `logline` | string | 一句话梗概 |
| `episode_count` | number | 剧集数 |
| `scene_count` | number | 总场次数 |
| `character_count` | number | 人物数 |
| `word_count` | number | 正文字数 |
| `locked_episode_count` | number | 已锁定剧集数 |
| `has_publication` | boolean | 是否已有影视发布记录 |
| `publication_stale` | boolean | 当前锁定稿是否已不同于发布来源 |
| `revision` | number | 服务端单调递增修订号，用于变更与删除校验 |
| `data` | 大文本 | 完整 `ScriptProjectDocument` JSON，包含剧集、场次、人物、锁定引用与发布记录 |
| `created_at` | string | 创建时间 |
| `updated_at` | string | 更新时间 |
| `deleted_at` | string | 删除墓碑；空字符串表示未删除，不物理删除项目及其版本 |

项目创建和变更请求上限为 8 MB；服务端序列化后的项目文档同样不能超过 8 MB。场次变更在事务中按 header 与场次内容分别三方合并，只有实际内容变化才递增 `revision`。

### script_versions

剧本不可变版本快照表。`user_id + project_id + id` 组成复合主键；`scope` 为 `project` 或 `episode`，`kind` 为 `manual`、`locked` 或服务端恢复前生成的 `safety`。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `user_id` | string | 所属用户，复合主键 |
| `project_id` | string | 所属项目，复合主键 |
| `id` | string | 版本 ID，复合主键 |
| `scope` | string | 全项目版本或单集版本 |
| `episode_id` | string | 单集版本对应的剧集 ID；全项目版本为空 |
| `label` | string | 版本显示名 |
| `kind` | string | `manual`、`locked` 或 `safety` |
| `hash` | string | 由完整版本文本计算的内容哈希 |
| `data` | 大文本 | 不可变 `ScriptContentSnapshot` JSON，保存版本创建时的完整内容 |
| `created_at` | string | 创建时间 |
| `deleted_at` | string | 删除墓碑；空字符串表示未删除 |

索引：`idx_script_versions_project_created (user_id, project_id, deleted_at, created_at)`，用于按项目列出未删除版本并按创建时间排序。

版本创建请求和快照上限为 16 MB；恢复参数请求上限为 1 MB。创建并激活锁定版本、恢复版本、清理多余安全稿都在同一项目事务中完成。手动命名版本不会被自动清理；当前项目/本集锁定版本和已发布来源版本不能显式删除。每个项目最多保留最近 3 份 `safety` 版本，更早的安全稿写入删除墓碑。

### storage_objects

S3/R2 与 WebDAV 共用的媒体文件索引表，不保存画布、素材列表或生成记录。同一用户在同一 provider 上传相同内容时复用已有对象；`sha256` 同时用于媒体响应的 ETag。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 文件 ID，前端存储 key 使用 `server:<id>` |
| `provider_id` | string | 创建文件时使用的 S3/R2 或 WebDAV Provider ID |
| `bucket` | string | S3/R2 Bucket；WebDAV 为空 |
| `object_key` | string | Provider 内相对对象路径，唯一索引 |
| `public_url` | string | S3/R2 可选公开地址；WebDAV 为空并通过 `/api/files/:id/content` 读取 |
| `mime_type` | string | 媒体 MIME 类型 |
| `bytes` | number | 文件字节数 |
| `width` | number | 预留字段，当前上传链路未写入，默认 `0` |
| `height` | number | 预留字段，当前上传链路未写入，默认 `0` |
| `sha256` | string | 文件内容摘要 |
| `direct` | boolean | 是否由登录用户的浏览器直接上传至 WebDAV |
| `created_by` | string | 创建用户 ID |
| `created_at` | string | 创建时间 |
| `deleted_at` | string | 预留字段；当前删除链路直接删除索引记录 |

索引：`idx_storage_objects_owner_sha (provider_id, created_by, sha256)`，用于上传内容去重；另有 `object_key` 唯一索引和 `provider_id`、`created_by` 单列索引。

### prompts

提示词表。用于保存公开提示词、内置 GitHub 系统提示词、分类和预览内容。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键 |
| `title` | string | 标题 |
| `cover_url` | string | 封面图 |
| `prompt` | string | 提示词内容 |
| `tags` | json | 标签列表 |
| `category` | string | 分类标识 |
| `preview` | text | Markdown 展示内容，可包含文本、图片、视频链接等 |
| `created_at` | string | 创建时间 |
| `updated_at` | string | 更新时间 |

`github_url` 仅用于接口返回，不写入数据库。

### agent_skills

画布 Agent 可选择 Skill 表。系统预设与登录用户上传的 Skill 使用同一张表，通过来源和所有者隔离；未登录用户的 Skill 只保存在浏览器 `localforage`，不写入该表。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键 |
| `owner_user_id` | string | 用户 Skill 的所有者 ID；系统预设为空 |
| `source` | string | 来源：`system`、`user` |
| `name` | string | Skill 名称 |
| `description` | string | Skill 简介 |
| `cover_url` | text | Skill 封面图片地址 |
| `cover_storage_key` | string | 现有图片存储系统中的对象标识；直接填写图片链接时为空 |
| `content` | text | 完整 Markdown 或文本内容，最多 20000 字 |
| `enabled` | boolean | 是否启用；停用的系统预设不向画布返回 |
| `sort` | number | 系统预设排序值 |
| `created_at` | string | 创建时间 |
| `updated_at` | string | 更新时间 |

用户接口只能读写和删除当前账号自己的 `source=user` 记录；管理员 Skill 页面只维护 `source=system` 记录。Skill 编辑后直接使用最新内容，不保存历史版本。

### agent_skill_files

系统预设 Skill 的附属目录和文本文件表。根 `SKILL.md` 不在本表重复保存，仍以 `agent_skills.content` 为唯一内容来源。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `skill_id` | string | 所属系统 Skill ID，与 `path` 组成联合主键 |
| `path` | string | Skill 包内安全相对路径 |
| `kind` | string | `folder` 或 `file` |
| `content` | text | 文件正文；文件夹为空，每个文件最多 20000 字 |
| `sort` | number | 同一目录内的显示顺序 |
| `created_at` | string | 创建时间 |
| `updated_at` | string | 更新时间 |

后台保存系统 Skill 时会在同一数据库事务中替换该 Skill 的附属目录记录；普通用户 Skill 仍然只允许单文件内容，不写入本表。Agent 只在当前激活的系统 Skill 明确引用附属文件时按路径读取，不会把整个目录每轮注入模型上下文。

### assets

素材表。当前用于后台素材库。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键 |
| `title` | string | 标题 |
| `type` | string | 素材类型：`text`、`image`、`video` 等 |
| `cover_url` | string | 封面图 |
| `tags` | json | 标签列表 |
| `category` | string | 分类标识 |
| `description` | string | 描述 |
| `content` | text | 文本或 Markdown 内容 |
| `url` | string | 图片、视频等媒体地址 |
| `created_at` | string | 创建时间 |
| `updated_at` | string | 更新时间 |

### video_tasks

视频生成任务表。后端创建视频任务后写入该表，后台轮询器每 5 秒统一查询未完成任务并更新进度、完成地址或失败详情；前端刷新、切换页面或关闭浏览器不会影响后端继续轮询。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键，本地任务 ID，优先使用上游 task ID |
| `user_id` | string | 用户 ID |
| `user_display_name` | string | 用户显示名 |
| `model` | string | 模型名称 |
| `channel_id` | string | 模型渠道 ID |
| `channel_name` | string | 模型渠道名称 |
| `source` | string | 任务来源：`video-workbench`、`canvas`、`workflow` |
| `source_id` | string | 来源内 ID，画布任务记录画布节点 ID，视频工作台为空 |
| `idempotency_key` | string | TeamoRouter 创建幂等键；同一用户重试同键时直接复用本地任务，不重复扣积分 |
| `upstream_task_id` | string | 上游任务 ID |
| `workflow_ref` | text | 仅新工作流任务使用的渠道/条目精确引用；旧视频任务为空 |
| `upstream_video_id` | string | 上游视频 ID，例如 Agnes 的 `video_...` |
| `status` | string | 状态：`queued`、`processing`、`completed`、`failed` |
| `progress` | number | 生成进度，0-100 |
| `seconds` | string | 视频秒数 |
| `size` | string | 视频尺寸 |
| `video_url` | text | 完成后的视频临时 URL |
| `error` | text | 失败摘要 |
| `error_detail` | text | 失败详情或最近一次轮询错误详情 |
| `request_body` | text | 创建任务时的请求摘要 |
| `parameter_translation_snapshot` | text | 自定义转译视频的规则原文、变量、任务 ID 和已完成结果快照；不保存渠道密钥，不通过 JSON 响应返回 |
| `response_body` | text | 创建任务时的响应摘要 |
| `last_response` | text | 最近一次状态响应摘要 |
| `credits` | decimal(20,2) | 创建任务时预扣算力点 |
| `created_at` | string | 创建时间 |
| `updated_at` | string | 更新时间 |
| `started_at` | string | 上游开始时间 |
| `completed_at` | string | 完成时间 |
| `last_polled_at` | string | 最近轮询时间 |

后台轮询器按 `status + created_at` 查询未完成任务；旧数据库中如果残留废弃列，不再参与代码查询。

### video_generation_logs

视频工作台成果历史表。该表保存用户视频生成成果卡片的完整 JSON，并用独立字段做多设备去重、软删除和查询；它不是运行态轮询表，运行态仍由 `video_tasks` 负责。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键，对应前端生成记录 ID |
| `user_id` | string | 用户 ID，多用户数据隔离 |
| `task_id` | string | 后端或上游视频任务 ID |
| `video_id` | string | 上游视频 ID 或生成结果 ID |
| `status` | string | 记录状态：`生成中`、`成功`、`失败` |
| `payload_json` | text | 完整成果卡片 JSON。删除记录会清空该字段 |
| `created_at` | string | 创建时间 |
| `updated_at` | string | 更新时间 |
| `deleted_at` | string | 软删除时间，空字符串表示未删除 |

删除成果记录时只软删除当前用户对应记录，并清空该行 `payload_json`；软删除记录保留 7 天用于阻止旧浏览器缓存把已删除记录恢复回来。

### image_generation_logs

生图工作台成果历史表。当前先提供后端表和接口，前端生图工作台后续再接入；字段设计和软删除策略与 `video_generation_logs` 一致。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键，对应前端生成记录 ID |
| `user_id` | string | 用户 ID，多用户数据隔离 |
| `task_id` | string | 图片任务 ID，可为空 |
| `image_id` | string | 图片结果 ID、存储 key 或 URL |
| `status` | string | 记录状态 |
| `payload_json` | text | 完整成果卡片 JSON。删除记录会清空该字段 |
| `created_at` | string | 创建时间 |
| `updated_at` | string | 更新时间 |
| `deleted_at` | string | 软删除时间，空字符串表示未删除 |

### canvas_image_tasks

画布图片生成任务表。普通画布任务由数据库队列领取并执行，工作流图片任务复用同一记录与计费链路但由工作流执行器处理；不影响生图工作台原接口。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键，服务端任务 ID |
| `user_id` | string | 用户 ID |
| `user_display_name` | string | 提交任务时的用户名快照 |
| `source` | string | 固定为 `canvas` |
| `source_id` | string | 画布或工作流来源 ID |
| `node_id` | string | 画布节点 ID |
| `client_task_id` | string | 客户端请求标识；与用户 ID 组成唯一键，网络重放返回原任务 |
| `request_hash` | string | 模型、最终提示词、完整请求载荷等参数的 SHA-256 摘要；同客户端 ID 但请求不同则拒绝 |
| `remix_approval` | string | 复刻审批信封 ID，可为空 |
| `remix_slot` | string | 复刻审批槽位 ID，可为空；消费与扣费、任务创建在同一事务完成 |
| `model` | string | 模型名称 |
| `channel_id` | string | 模型渠道 ID |
| `user_channel_id` | string | 用户自定义渠道 ID，可为空 |
| `channel_name` | string | 渠道名称快照 |
| `workflow_ref` | text | 工作流渠道/条目精确引用；非空时普通画布 worker 不领取 |
| `credits` | decimal(20,2) | 本次任务原子预扣的算力点 |
| `billing_state` | string | 计费状态：`free`、`charged`、`refunding`、`refunded`；成功保持 `charged`，失败/取消只退款一次 |
| `status` | string | `queued`、`processing`、`running`、`completed`、`failed`、`cancelled`、`unknown`；`unknown` 表示可能已向上游派发但结果丢失，不自动重发 |
| `progress` | number | 生成进度 |
| `prompt` | text | 最终提交给上游的提示词 |
| `generation_type` | string | `generation` 或 `edit` |
| `endpoint` | string | 实际请求的上游接口路径 |
| `content_type` | string | 请求体 Content-Type |
| `request_body` | 大文本 | 脱敏后的请求摘要，用于排查 |
| `payload` | blob | 完整 JSON 或 multipart 请求载荷，供进程重启后继续执行；不进入 API JSON |
| `response_body` | 大文本 | 上游响应体快照，可能包含 base64 图片 |
| `upstream_task_id` | string | 异步渠道的上游任务 ID，便于超时/重启后排查 |
| `error` | 大文本 | 失败摘要 |
| `error_detail` | 大文本 | 失败详情 |
| `image_url` | 大文本 | 完成后图片 URL 或第一张图片 URL，可能是 data URL |
| `image_urls` | JSON | 完成后全部图片 URL，第一项与 `image_url` 一致 |
| `storage_key` | string | 存储对象 key |
| `width` | number | 结果图片宽度 |
| `height` | number | 结果图片高度 |
| `mime_type` | string | 结果 MIME 类型 |
| `bytes` | number | 结果字节数 |
| `created_at` | string | 创建时间 |
| `updated_at` | string | 更新时间 |
| `started_at` | string | 开始时间 |
| `completed_at` | string | 完成时间 |
| `attempt` | number | 领取执行次数 |
| `dispatch_state` | string | 上游派发状态；已派发但租约过期的任务转为 `unknown` |
| `lease_owner` | string | 当前 worker 的进程级租约持有者 |
| `lease_until` | datetime | 当前执行租约到期时间 |

索引：`idx_canvas_image_tasks_user_source_node (user_id, source, source_id, node_id)`、`idx_canvas_image_tasks_user_client (user_id, client_task_id)` 唯一索引、`lease_owner` 与 `lease_until` 单列索引。

### canvas_remix_approvals

复刻审阅产生的服务端审批信封。审批按用户、运行、策划 key 与审阅请求 ID 确定身份，同一审阅的网络重放复用信封，重新审阅生成新信封；默认有效期 30 分钟。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键，审批信封 ID |
| `user_id` | string | 用户 ID |
| `run_id` | string | 复刻运行 ID |
| `approval_key` | text | 已审阅策划的 key |
| `source_signature` | string | 源素材签名 |
| `marketing_key` | string | 营销快照 key，可为空 |
| `core_version` | string | 复刻核心规则版本 |
| `skills` | text | 审阅时 Skill 快照 JSON |
| `created_at` | datetime | 创建时间 |
| `expires_at` | datetime | 过期时间 |

索引：`idx_canvas_remix_approvals_user_run (user_id, run_id)`、`expires_at` 单列索引。

### canvas_remix_approval_slots

审批信封下的配图槽位。每个节点只允许消费一次，请求哈希绑定节点、模型与最终提示词。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键，审批槽位 ID |
| `approval_id` | string | 所属审批信封 ID |
| `user_id` | string | 用户 ID |
| `run_id` | string | 复刻运行 ID |
| `node_id` | string | 配图节点 ID |
| `model` | string | 审阅时确定的模型或工作流稳定计费标识 |
| `prompt` | text | 审阅时确定的最终提示词 |
| `request_hash` | string | 节点、模型与最终提示词请求哈希 |
| `consumed_by_task` | string | 消费该槽位的服务端任务 ID；空字符串表示未消费 |
| `created_at` | datetime | 创建时间 |

索引：`idx_canvas_remix_approval_slots_approval_node (approval_id, node_id)` 唯一索引，以及 `user_id`、`run_id`、`request_hash`、`consumed_by_task` 单列索引。

### canvas_audio_tasks

画布音频生成任务表。只用于画布节点生成恢复，不影响原 `/audio/speech` 接口。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键，本地任务 ID |
| `user_id` | string | 用户 ID |
| `user_display_name` | string | 提交任务时的用户名快照 |
| `source` | string | 固定为 `canvas` |
| `source_id` | string | 画布来源 ID |
| `node_id` | string | 画布节点 ID |
| `model` | string | 模型名称 |
| `channel_id` | string | 模型渠道 ID |
| `user_channel_id` | string | 用户自定义渠道 ID，可为空 |
| `channel_name` | string | 渠道名称快照 |
| `workflow_ref` | text | 仅新工作流任务使用的渠道/条目精确引用；旧音频任务为空 |
| `credits` | decimal(20,2) | 本次任务预扣的算力点 |
| `status` | string | 状态：`queued`、`processing`、`completed`、`failed` |
| `progress` | number | 生成进度 |
| `prompt` | text | 提示词 |
| `endpoint` | string | 实际请求的上游接口路径 |
| `content_type` | string | 请求体 Content-Type |
| `request_body` | 大文本 | 发往上游的请求体快照，可能包含 base64 媒体 |
| `response_body` | 大文本 | 上游响应体快照，可能包含 base64 音频 |
| `error` | 大文本 | 失败摘要 |
| `error_detail` | 大文本 | 失败详情 |
| `audio_url` | 大文本 | 完成后音频 URL，可能是 data URL |
| `storage_key` | string | 存储对象 key |
| `mime_type` | string | 结果 MIME 类型 |
| `bytes` | number | 结果字节数 |
| `created_at` | string | 创建时间 |
| `updated_at` | string | 更新时间 |
| `started_at` | string | 开始时间 |
| `completed_at` | string | 完成时间 |

索引：`idx_canvas_audio_tasks_user_source_node (user_id, source, source_id, node_id)`

### comfy_bridges

ComfyUI Bridge 设备表。每台可访问一处 ComfyUI 的独立程序注册一条设备；工作流配置仍保存在系统设置或用户模型配置 JSON 中，不在此表重复保存。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | Bridge ID，主键 |
| `owner_scope` | string | `system` 或 `personal` |
| `owner_id` | string | 系统设备为 `system`，个人设备为用户 ID |
| `name` | string | 设备显示名称 |
| `token_hash` | string | 专用 Token 的 SHA-256 摘要，唯一索引；不保存明文 Token |
| `enabled` | boolean | Token 有效标记；删除设备时整行移除 |
| `last_seen_at` | datetime | 最近一次心跳时间，用于判断在线状态 |
| `capabilities_json` | 大文本 | ComfyUI 地址、工作流目录及发现的工作流 ID/标题清单 |
| `created_at` | datetime | 创建时间 |
| `updated_at` | datetime | 更新时间 |

索引：`idx_comfy_bridges_owner (owner_scope, owner_id)`。

### comfy_bridge_requests

Bridge 持久化请求队列表。普通执行请求由服务端按设备分配，Bridge 通过短租约领取和续租；ComfyUI 媒体只回传本机结果地址等小型元数据，服务端结算关联业务任务，删除设备或超过一小时硬截止的未完成请求标记失败，Bridge 确认不再需要重传后进入十分钟清理等待期。`inspect_workflow` 检查请求的硬截止为三十秒，调用方读取结果后立即删除；服务异常中断遗留的已完成检查请求由现有后台循环在三十秒后清理。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 请求 ID，主键 |
| `bridge_id` | string | 目标 Bridge ID |
| `owner_scope` | string | `system` 或 `personal` |
| `owner_id` | string | 系统或用户归属 ID |
| `task_id` | string | 对应图片、视频或音频任务 ID；检查请求为空 |
| `kind` | string | 输出用途：`image`、`video`、`audio`，或按需读取工作流的 `inspect_workflow` |
| `status` | string | `pending`、`claimed`、`succeeded`、`failed` |
| `payload_json` | 大文本 | 执行请求的工作流、字段覆盖及媒体输入，或检查请求的工作流 ID/JSON |
| `result_json` | 大文本 | Bridge 回传的本机结果地址、文件名、MIME 等小型媒体元数据，或按需检查得到的工作流 JSON、字段和拓扑 |
| `error` | text | 失败原因 |
| `claimed_at` | datetime | 领取或重新领取时间 |
| `lease_token` | string | 当前领取者的租约令牌；续租、检查点和结果回传必须匹配 |
| `lease_expires_at` | datetime | 短租约到期时间；到期的 `claimed` 请求可以重新领取 |
| `checkpoint_json` | text | Bridge 已持久化的执行检查点，包括提交中状态与 ComfyUI `prompt_id`；提交状态不明确时按失败退款处理，不重复提交 |
| `completed_at` | datetime | 完成或失败时间 |
| `cleanup_ready_at` | datetime | 普通执行请求在业务任务完成结算且 Bridge 已确认结果后写入，超过十分钟由后台循环物理删除；检查请求完成时写入，正常由调用方立即删除，服务异常中断遗留记录在三十秒后由后台循环清理 |
| `expires_at` | datetime | 普通执行请求为一小时硬截止，`inspect_workflow` 为三十秒硬截止，均不因续租延长 |
| `created_at` | datetime | 创建时间 |
| `updated_at` | datetime | 更新时间 |

索引：`idx_comfy_bridge_queue (bridge_id, status)`、`task_id`、`lease_expires_at`、`cleanup_ready_at`、`expires_at`。

### canvas_projects

画布项目表。一条画布项目对应一行，完整项目 JSON 保存在 `project_data`，包含节点、连线、聊天会话、画布设置和视口；不拆节点表。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `user_id` | string | 所属用户，与 `id` 组成主键 |
| `id` | string | 画布项目 ID |
| `project_data` | text | 完整 `CanvasProject` JSON |
| `created_at` | string | 项目创建时间 |
| `updated_at` | string | 项目更新时间 |
| `deleted_at` | string | 软删除时间，空字符串表示未删除；超过 7 天由启动时和每天定时任务物理清理 |

索引：`idx_canvas_projects_user_deleted_updated (user_id, deleted_at, updated_at)`、`idx_canvas_projects_deleted_at (deleted_at)`


### publish_records

抖音图文发布签发记录表。每次点击发布生成一条记录，保存发布内容快照、预检结果、H5 分享 schema 和用户确认结果；不保存抖音密钥。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键，格式 `pub_<随机 hex>` |
| `user_id` | string | 所属用户，按 JWT 过滤 |
| `channel` | string | 渠道，当前为 `douyin-h5` |
| `status` | string | `issued` 已签发 / `confirmed` 用户已确认发布 |
| `title` | string | 发布标题快照 |
| `package` | text | 归一化后的发布内容 JSON（标题、正文、话题、图片） |
| `preflight` | text | 预检结果 JSON |
| `qr_text` | text | 抖音 H5 分享 schema，二维码内容 |
| `mock` | bool | 是否 MOCK 模式签发 |
| `expires_at` | string | schema 过期时间，默认签发后 2 小时 |
| `published_url` | string | 用户回填的抖音作品链接 |
| `source` / `source_id` / `node_id` | string | 来源上下文（画布 / 项目 / 发布节点） |
| `created_at` / `updated_at` | string | 创建/更新时间 |

索引：`idx_publish_records_user_id (user_id)`、`idx_publish_records_status (status)`、`idx_publish_records_created_at (created_at)` 等。

发布图片不进入此表：图片按内容 hash 保存在服务器发布目录（`PUBLISH_MEDIA_DIR`），由 `/api/publish/media/:name` 公开访问；超过 72 小时的文件由每 6 小时一次的后台清理任务删除，上传时也会顺带清理。


### settings

系统配置表。`public` 放前端可读取的公开配置，`private` 放仅后端和管理员可读取的私有配置；`agent-skills-initialized` 是默认 Skill 首次初始化标记，避免管理员删除后被启动流程重新创建。配置值都用 JSON。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `key` | string | 主键：`public`、`private`、`agent-skills-initialized` |
| `value` | json | 配置内容 |
| `created_at` | string | 创建时间 |
| `updated_at` | string | 更新时间 |

`public.value` 常放前端展示和可公开读取的配置，例如模型列表、登录开关等。  
`private.value` 常放渠道密钥、登录密钥、后台内部开关等。
`private.value.storage.autoSyncAllAssets` 为“全部素材云端同步”开关，默认 `false`，控制前端新增媒体和生成结果的自动转存；使用现有配置 JSON 保存，不增加数据表。

当前系统设置接口会按后端结构体序列化和反序列化已知字段；数据库 JSON 中额外存在的旧字段会被忽略。

## 账户充值相关表

- `recharge_packages`：后台「充值套餐」页维护的充值套餐，价格使用 `amount_fen`（人民币分），到账算力为 `credits + bonus`，只有 `enabled=true` 的套餐可被购买。
- `recharge_orders`：用户充值订单，保存商户订单号、套餐快照、金额、二维码链接、15 分钟有效期、支付状态和微信交易号。创建请求结果不确定时订单保持待核验；用户列表查询始终按 JWT 当前用户过滤。
- `invoice_requests`：已支付订单的开票申请及抬头、税号、接收邮箱；`user_id + order_no` 唯一，防止同一用户重复开票。
- 订单结算会在事务内再次校验 `expires_at`，过期订单不得入账。
- `credit_logs`：充值成功时在同一数据库事务中写入一条 `recharge` 流水，并与用户余额更新保持原子性。订单从 `pending` 到 `paid` 使用条件更新；重复回调不会重复增加余额。

支付金额与算力由服务端根据 `packageId` 查询套餐得到，客户端不得提交金额、算力或用户 ID 作为可信依据。

`public.value` 当前字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `modelChannel` | object | 模型渠道公开配置组 |
| `auth` | object | 公开登录配置 |

`modelChannel` 当前字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `availableModels` | string[] | 系统可用模型列表 |
| `availableWorkflows` | string[] | 对用户开放的系统工作流标识列表；空列表表示开放全部已启用工作流，非空时只开放勾选项 |
| `modelCosts` | object[] | 模型算力点配置 |
| `defaultModel` | string | 默认模型 |
| `defaultImageModel` | string | 默认图片模型 |
| `defaultVideoModel` | string | 默认视频模型 |
| `defaultTextModel` | string | 默认文本模型 |
| `systemPrompt` | string | 系统提示词 |
| `allowCustomChannel` | bool | 是否允许用户自定义渠道，默认允许，关闭后前端只提供走后端渠道的模式 |

`modelCosts` 每项字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `model` | string | 模型名称 |
| `resolution` | string | 可选，视频分辨率覆盖价；未匹配时使用同模型未设置分辨率的默认单价 |
| `credits` | number | 图片每张、视频每秒、文本和音频每次调用预扣的算力点，最多保留两位小数；视频智能时长 `-1` 按 15 秒计算，未配置默认不扣除 |

`private.value` 当前字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `channels` | object[] | 模型渠道配置列表 |
| `promptSync` | object | GitHub 远程提示词定时同步配置 |

`channels` 每项字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `protocol` | string | 协议；原模型协议保持不变，另支持 `runninghub`、`comfyui` 工作流渠道 |
| `name` | string | 渠道名称 |
| `baseUrl` | string | 渠道接口地址 |
| `apiKey` | string | 渠道密钥 |
| `models` | string[] | 渠道可用模型列表 |
| `modelCapabilities` | object | 当前渠道手动修改过的模型分类，键为模型名称，值为 `image`、`video`、`text`、`audio`；未设置的模型沿用系统识别。公开渠道同时下发可用模型的分类，个人渠道随用户模型配置保存 |
| `weight` | number | 渠道权重，同一模型命中多个渠道时按权重随机 |
| `enabled` | bool | 是否启用 |
| `remark` | string | 备注 |
| `uploadApiKey` | string | RunningHub 企业级素材上传 Key，仅私有设置保存 |
| `bridgeId` | string | ComfyUI 渠道绑定的 Bridge 设备 ID |
| `comfyUrl` | string | 生成 Bridge 启动命令时使用的 ComfyUI 地址，仅在私有设置保存 |
| `workflowDir` | string | 生成 Bridge 启动命令时使用的工作流目录，仅在私有设置保存 |
| `workflows` | object[] | 工作流条目、逐条启停、字段映射及 API JSON；只在私有设置保存完整内容 |

`promptSync` 字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `enabled` | bool | 是否开启定时同步，默认开启 |
| `cron` | string | Cron 表达式，默认每天 0 点 |

后端请求模型时，先按模型名筛选启用且包含该模型的渠道，再按 `weight` 加权随机选择一个渠道。

RunningHub/ComfyUI 不加入上述普通模型筛选：系统工作流公开列表为空时下发全部已启用条目，非空时只下发已启用且已勾选条目的名称、ID 和用途；不会公开密钥、Bridge Token、字段映射或完整工作流 JSON。个人工作流在 `user_configs.model_config.workflowChannels` 中按账号隔离。

### credit_logs

用户算力点变更流水表。当前记录后台手动调整、模型调用预扣和模型调用失败返还。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键 |
| `user_id` | string | 关联用户 ID |
| `type` | string | 类型：`admin_adjust`、`ai_consume`、`ai_refund` |
| `amount` | decimal(20,2) | 本次变动数量，增加为正，扣减为负 |
| `balance` | decimal(20,2) | 变动后的用户算力点余额 |
| `related_id` | string | 关联业务 ID，可为空 |
| `remark` | string | 备注 |
| `extra` | json | 扩展信息 |
| `created_at` | string | 创建时间，索引列 |

索引：`idx_credit_logs_created_at`、`idx_credit_logs_user_id`。后台概览按天汇总与流水列表的日期筛选使用 `created_at` 前缀范围查询，命中该索引。

`type` 当前取值：

| 值 | 说明 |
| --- | --- |
| `admin_adjust` | 后台手动调整 |
| `ai_consume` | 调用后端模型接口消费 |
| `ai_refund` | 后端模型接口调用失败返还 |

### creative_workflows

创意工作流模板表。保存用户或系统沉淀的可复用工作流模板，`data` 为完整 JSON（变量与配置），前端按权限读取和编辑。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键 |
| `owner_user_id` | string | 所属用户 ID；系统模板为空 |
| `scope` | string | `private` 或 `public` |
| `name` | string | 工作流名称，索引列 |
| `category` | string | 分类，索引列 |
| `description` | string | 说明 |
| `data` | 大文本 | 工作流定义 JSON：变量、配置与节点数据 |
| `created_at` | string | 创建时间 |
| `updated_at` | string | 更新时间 |
| `last_run_at` | string | 上次运行时间 |

索引：`idx_creative_workflows_owner_user_id`、`idx_creative_workflows_scope`、`idx_creative_workflows_name`、`idx_creative_workflows_category`。

### ai_call_logs

AI 调用日志表。字段与文件日志一致，当前后端调用只写入 `AI_LOG_DIR` 下的文件日志，该表暂未写入实际数据，仅保留给后续统一入库。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键 |
| `user_id` | string | 关联用户 ID，索引列 |
| `endpoint` | string | 接口路径，索引列 |
| `method` | string | HTTP 方法 |
| `model` | string | 模型名称，索引列 |
| `channel_id` | string | 渠道 ID，索引列 |
| `channel_name` | string | 渠道名称 |
| `status` | number | 上游 HTTP 状态码，索引列 |
| `duration_ms` | number | 请求耗时（毫秒） |
| `credits` | decimal(20,2) | 本次调用算力点 |
| `request_body` | 大文本 | 请求体摘要 |
| `response_body` | 大文本 | 响应体摘要 |
| `error` | 大文本 | 失败原因 |
| `created_at` | string | 创建时间，索引列 |

索引：`idx_ai_call_logs_user_id`、`idx_ai_call_logs_endpoint`、`idx_ai_call_logs_model`、`idx_ai_call_logs_channel_id`、`idx_ai_call_logs_status`、`idx_ai_call_logs_created_at`。

### marketing_workspaces

账号级营销资料空间。保存企业经营、品牌、门店与商品的业务事实，不属于画布数据，也不写入 `user_configs.asset_data`。`owner_user_id` 隔离账号，`revision` 作为乐观锁版本；保存时事务内全量重建子表，失败整体回滚。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键，最大 48 字符 |
| `owner_user_id` | string | 所属用户 ID，索引列 |
| `name` | string | 资料空间名称 |
| `industry` | string | 行业 |
| `revision` | number | 乐观锁版本，每次保存递增 |
| `description` | 大文本 | 企业基本介绍 |
| `audience` | 大文本 | 目标受众 |
| `guidance` | 大文本 | 表达与风格指导 |
| `forbidden` | 大文本 | 禁用表述 JSON 数组 |
| `facts` | 大文本 | 可核对营销事实 JSON 数组 |
| `assets` | 大文本 | 图片引用 JSON 数组：`assetId`、`storageKey`、`role` |
| `created_at` | string | 创建时间 |
| `updated_at` | string | 更新时间 |

### marketing_brands

品牌表，按 `workspace_id + id` 复合主键。字段与企业空间一致：基本介绍、受众、风格指导、禁用表述、事实和图片引用。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `workspace_id` | string | 所属资料空间，复合主键 |
| `id` | string | 品牌 ID，复合主键，最大 48 字符 |
| `name` | string | 品牌名称 |
| `description` / `audience` / `guidance` | 大文本 | 品牌资料 |
| `forbidden` / `facts` / `assets` | 大文本 | JSON 数组，与企业空间同结构 |

### marketing_locations

门店或服务点表，按 `workspace_id + id` 复合主键；`brand_id` 必须属于同一资料空间。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `workspace_id` / `id` | string | 复合主键 |
| `brand_id` | string | 所属品牌 |
| `name` | string | 门店 / 服务点名称 |
| `kind` | string | `store`、`service` 或 `online` |
| `city` / `district` / `address` | string | 城市、区县与地址 |
| `local_context` | text | 本地客群与城市特点 |
| `description` / `audience` / `guidance` | 大文本 | 门店资料 |
| `forbidden` / `facts` / `assets` | 大文本 | JSON 数组，与品牌同结构 |

### marketing_offerings

商品或服务表，按 `workspace_id + id` 复合主键；`brand_id` 必须属于同一资料空间。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `workspace_id` / `id` | string | 复合主键 |
| `brand_id` | string | 所属品牌 |
| `name` | string | 商品 / 服务名称 |
| `kind` | string | `product` 或 `service` |
| `category` | string | 分类 |
| `description` / `audience` / `guidance` | 大文本 | 商品资料 |
| `forbidden` / `facts` / `assets` | 大文本 | JSON 数组，与品牌同结构 |

### marketing_location_offerings

门店与商品的多对多可售关系，按 `workspace_id + location_id + offering_id` 复合主键；门店与商品必须属于同一品牌。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `workspace_id` / `location_id` / `offering_id` | string | 复合主键 |
| `available` | boolean | 该门店当前是否提供 |
| `highlights` | text | 本店主推特点 |
| `facts` | 大文本 | 本店可核对事实 JSON 数组 |

### marketing_asset_reference_records

营销资料对“我的素材”图片的引用索引，保存时全量重建。用于在素材删除、素材数据同步时阻止移除仍被营销资料引用的图片；图片本体不复制，只保存素材 ID、存储键与用途。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 主键，UUID，最大 48 字符 |
| `owner_user_id` | string | 所属用户 ID，索引列 |
| `workspace_id` | string | 所属资料空间，索引列 |
| `entity_id` | string | 引用来源实体 ID（空间 / 品牌 / 门店 / 商品） |
| `asset_id` | string | 素材 ID，索引列 |
| `role` | string | 图片用途（Logo、门店环境、商品外观等） |

## MySQL 注意事项

- 模型里保存 AI 请求/响应、base64 媒体、生成历史等大字段不再声明 `type:text`：GORM 在 MySQL 下会建成 `longtext`，SQLite 下仍是 `text`，SQLite 结构不受影响。若显式写 `type:text`，MySQL 只有 65,535 字节上限。
- 带 `index`/`uniqueIndex`/`primaryKey`/默认值的 `string` 在 MySQL 下会建成 `varchar(191)`（按字符计）。`uniqueIndex` 必须显式 `size:191`，否则 GORM MySQL 方言会生成 `longtext`，建唯一索引时报 Error 1170。线上 SQLite 已有数据迁移前需确认这些列不超 191 字符。
- 后端启动时会自动补齐 MySQL DSN 的 `parseTime=true`；DSN 未显式提供 `loc` 时默认 `loc=Local`。连接字符集默认已是 utf8mb4，建议在 DSN 中显式声明 `charset=utf8mb4`。
- 建库时使用 `utf8mb4 / utf8mb4_bin`，等值比较、唯一索引与排序均为二进制/大小写敏感，与 SQLite 的 BINARY 语义一致；SQLite 的 `LIKE` 对 ASCII 默认不区分大小写，MySQL `utf8mb4_bin` 下 `LIKE` 会区分大小写，关键词搜索的 ASCII 大小写行为略有差异。
- 模型中的 `time.Time` 字段在 MySQL 下为 `datetime(3)`（毫秒精度），SQLite 下保存为带时区的文本；表示不同但指向同一瞬时，读取依赖 DSN 的 `parseTime`/`loc`。
- `longtext` 单条写入仍受 MySQL 服务端 `max_allowed_packet` 限制（默认 64MB），部署大文件场景时需按需调整。
- 若目标库是预先创建好的（不是由后端创建），其字符集与排序规则不会被自动修改；后端启动时会检测默认排序规则并打印 WARNING，建议按 `utf8mb4 / utf8mb4_bin` 重建或自行确认查询行为。

