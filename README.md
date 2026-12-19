# Fork-Cast v2.1.0

> 不做选择题，输入大白话直接拍板 · 零标签随性就餐决策机

## 架构概览

- **`server/`**：Go 静态单二进制后端（`net/http` + 纯 Go SQLite WAL `modernc.org/sqlite` + `embed` 内嵌 Web 静态资源），常驻约 10–20MB，非 root 只读容器运行。
- **`packages/shared/`**：React 19 + TypeScript 共享核心（决策 API 客户端、统一中英文文案字典、`machine.css`、QRCode、海报 Canvas 渲染、热敏餐券、盲盒、双雄决斗、设置与欢迎弹窗）。
- **`apps/web/`**：薄 Vite Web 壳（`localStorage`、`fetch`、`X-Client: web`、安全 React 分享横幅），构建产物直接内嵌进 Go 二进制，生产零 Node 运行时。
- **`apps/orahako-plugin/`**：薄 Orahako API v1 插件壳（`2.1.0`，`storage.local` / `storage.secure`、`http.send`、`X-Client: orahako-plugin`）。

## 双端口隔离

- **公网端口 `:8000`**（仅挂 Caddy / Cloudflare）：`/`、`/api/health`、`/api/quota`、`/api/decide`；**不注册 `/stats` 或 `/api/stats`**。
- **独立管理端口 `:8001`**（建议仅绑 Tailscale IP 如 `100.64.0.35:8001:8001`，本地默认 `127.0.0.1:8001:8001`）：`/stats`、`/api/stats`（默认免密码依赖 Tailscale 隔离；如需多人共享 Tailnet，可配可选 `STATS_TOKEN`）。

## API 契约（v2.1.0 · 纯无状态）

- `GET /api/health`
- `GET /api/quota?device_id=...`
- `POST /api/decide`（强制字段长度/数量上限；BYOK 失败直接透传 `401/403/429/502`，不静默降级、不写假历史；公共池预占额度并在短路/失败时自动退回）

已移除旧的无鉴权死接口：`/api/candidates*`、`/api/history*`、`/api/blind-box`、`/api/copy`。

## 本地开发与验证

```bash
# 前端：安装、类型检查、构建 Web、打包插件
pnpm install
pnpm typecheck
pnpm build:web
pnpm pack:plugin:strict

# 后端：测试与构建
cd server
go vet ./...
go test ./...
MOCK_MODE=true ADMIN_ADDR=127.0.0.1:8001 go run ./cmd/fork-cast
```

## 安全特性

- **SSRF 防护**：仅允许 `https://` 与 `443` 端口；禁止 userinfo、`localhost`、`.ts.net`、自指域名；拨号前解析并拦截私网、回环、链路本地/云元数据（`169.254.169.254`）、CGNAT/Tailscale（`100.64.0.0/10`）、IPv6 映射地址；禁用重定向。
- **XSS 清零**：Web 端全量 React JSX 渲染；`/stats` 看板仅使用 DOM API + `textContent` 并带 CSP。
- **CORS**：公开接口返回 `Access-Control-Allow-Origin: *`，不开启 `Allow-Credentials`。
- **双层限流**：仅信任 `TRUSTED_PROXIES` 传入的 `CF-Connecting-IP` / 最右非可信 `X-Forwarded-For`；SQLite 事务内原子校验 `(ip, device_id) <= DAILY_FREE_LIMIT` 且 `ip <= DAILY_IP_LIMIT`。

## 许可证

CC BY-NC 4.0，仅供个人学习、研究与非商业自用。
