# MOMO 群晖服务端

服务以单个 Node 24 进程运行，使用内置 SQLite、HTTP 和加密模块。生产容器、备份、证书和 DSM 反向代理配置见 [群晖部署手册](../../deploy/synology/README.md)。

## 启动与验收

将 `MOMO_DATA_DIR` 指向可写数据目录，`MOMO_STATIC_DIR` 指向线上前端构建产物，执行 `node server.mjs`。默认端口为 5096。首次可用 `MOMO_ADMIN_USER`、`MOMO_ADMIN_PASS` 初始化管理员，密码至少 8 字符。未提供密码时，首次启动在私有控制台打印一次性密码，登录后必须改密。更换密码会注销该账号所有会话。

默认 Cookie 仅经 HTTPS 发送。本地 HTTP 联调可使用 Bearer 或临时设置 `MOMO_SECURE_COOKIES=0`。主密钥接受 32 字节的十六进制或 Base64 编码；使用自动生成密钥时，随数据库完整备份 `db/.master.key`。升级时同一数据目录只运行一个服务实例。

在本目录运行 `node --test test/server.test.mjs`。测试启动临时 HTTP 服务，数据目录使用环境变量指定的临时位置。

## 账号与团队

请求和响应使用 JSON。登录请求示例为 `{"username":"admin","password":"…"}`，响应含 `token` 和 `user`，并设置会话 Cookie。其他调用可发送 `Authorization: Bearer <token>`。会话有效期一天。改密正文使用 `oldPassword` 和 `newPassword`。

| 管理操作 | 路径与参数 |
| --- | --- |
| 创建用户 | POST /api/admin/users，传 username、password、personalQuotaLimit；role 缺省为 user |
| 编辑或停用 | PATCH /api/admin/users/:id，传需更新的字段；disabled 为布尔值，resetUsage 为 true 时清零已用额度 |
| 创建或编辑团队 | POST /api/admin/teams 或 PATCH /api/admin/teams/:id，传 name、sharedQuotaLimit、sharedQuotaEnabled |
| 绑定或移除成员 | POST 或 DELETE /api/admin/teams/:teamId/members，正文传 userId |
| 查看空间归属 | GET /api/auth/me 返回当前用户与所属团队 |

工作区写入 JSON 状态时传 `{"value":…,"expectedRev":0}` 创建首版，之后使用读取到的 rev。409 响应中的 rev 表示当前服务端版本，客户端应重新读取并处理冲突。资产和 Blob 使用原始二进制请求体。Bridge 签发直传凭证时可指定 assetId 取得对应下载 URL，并通过 maxBytes 限制上传。上传 URL 单次有效，过期时间以 expiresAt 为准。

镜像上传使用 POST /api/admin/mirrors/upload?path=相对路径，传二进制正文及 X-File-Size、X-Content-SHA256 请求头。管理员应在发布前核对源文件摘要。客户端从 /api/mirrors/manifest 取得本地清单，在 NAS 镜像未命中时沿默认配置回退。

## 模型网关

管理员在 /api/admin/providers 登记渠道，再在 /api/admin/models 发布虚拟型号；普通用户从 /api/models/catalog 读取按类别分组的 managed 目录和自己的 user 目录。托管型号调用示例：

```json
{"model":"managed::writer","spaceId":"team:<团队ID>","input":{"messages":[{"role":"user","content":"写一段开场白"}]}}
```

将正文 POST 至 /api/ai/managed/invoke。即使指定团队空间，默认仍扣个人额度；需要使用已启用的团队池时加上 `"useTeamQuota":true`。管理员可按 userId、teamId、aliasId 查询 /api/admin/usage。服务重启时未完成的调用记为 unknown，其额度继续预留，核账时应单独检查。

用户在 /api/user/providers 登记公网渠道后，通过 /api/ai/user/invoke 调用自己的 `user::<配置ID>`。托管与自配模型使用相同的输入格式。openai 和 openai-compatible 协议以版本目录作为 baseUrl，服务按类别追加端点；json 协议直接使用指定端点，响应须符合本网关支持的结果结构。用户自配请求只连接经检查的公网 IPv4，且不跟随重定向。
