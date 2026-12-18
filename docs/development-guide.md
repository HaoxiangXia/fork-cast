# 吃了么 (Fork-Cast) 开发与本地调试指南（v2.0.0）

本文档介绍如何在本地启动、开发、构建和验证 Fork-Cast v2.0.0（Go 单二进制后端 + `pnpm` workspace 共享 React 19/TS 前端架构）。

---

## 1. 架构概览

```text
fork-cast/
├── server/                 # Go 1.27+ 静态单二进制后端（net/http + modernc.org/sqlite WAL）
│   ├── cmd/fork-cast/      # 双端口服务入口（公网 :8000 / 独立管理 :8001）
│   ├── internal/config/    # 环境变量与网关规范化
│   ├── internal/netguard/  # SSRF 防护（HTTPS-only + 拨号前 IP 校验）+ 可信代理 IP 提取
│   ├── internal/store/     # SQLite 配额原子预占/退回 + 聚合统计
│   ├── internal/engine/    # 决策引擎（Gemini / Jev / D1 / Mock）与门控状态机
│   ├── internal/app/       # 公网/管理 HTTP 路由、严格参数校验、XSS-safe /stats 看板
│   └── web/                # go:embed 内嵌 apps/web 构建产物（server/web/dist）
├── packages/shared/        # Web 与 Orahako 插件共享 React 19 + TS 核心、CSS、QRCode、海报与字典
├── apps/web/               # 薄 Vite Web 壳（localStorage + fetch + 分享横幅）
└── apps/orahako-plugin/    # 薄 Orahako API v1 插件壳（2.0.0）
```

- **单二进制部署**：`apps/web` 构建产物输出到 `server/web/dist`，由 Go `embed` 直接打进可执行文件（约 11 MB，常驻 RSS 约 10–15 MB），生产容器零 Node.js 运行时。
- **双端口隔离**：
  - 公网 `:8000`：仅提供 `/`、`/api/health`、`/api/quota`、`/api/decide`，**不注册 `/stats` 或 `/api/stats`**。
  - 管理 `:8001`：仅提供 `/stats` 和 `/api/stats`，线上仅绑定 Tailscale IP（默认免密码，可选 `STATS_TOKEN`）。

---

## 2. 本地环境要求

- **Go 1.27+**
- **Node.js 22+** 与 **pnpm 10+**（或通过 `corepack` 启用）

---

## 3. 快速启动与开发预览

### 3.1 安装前端依赖并构建 Web 静态包

```bash
pnpm install
pnpm typecheck
pnpm build:web
```

`pnpm build:web` 会将产物输出到 `server/web/dist/`，供 Go 后端内嵌托管。

### 3.2 启动 Go 后端（本地 Mock 模式，免配 Key）

```bash
cd server
MOCK_MODE=true ADMIN_ADDR=127.0.0.1:8001 go run ./cmd/fork-cast
```

访问地址：
- Web 页面：`http://127.0.0.1:8000`
- 健康检查：`http://127.0.0.1:8000/api/health`
- 独立运维看板：`http://127.0.0.1:8001/stats`

### 3.3 前端热重载联调

另开终端启动 Vite 开发服务器（自动将 `/api` 代理到 `http://127.0.0.1:8000`）：

```bash
pnpm --filter @fork-cast/web dev
```

### 3.4 联调真实模型服务

```bash
cp .env.example .env
```

按需填入 `GEMINI_API_KEY`、`TYPESAFE_API_KEY` 或 `LIQUID_API_KEY`，并确保 `MOCK_MODE=false`。生产环境严禁开启 `MOCK_MODE=true`，且上游失败不会静默降级为模拟数据。

---

## 4. API 调试示例

```bash
# 健康检查
curl -s http://127.0.0.1:8000/api/health

# 发起一次无状态决策（公共池默认走 gemini-decision-1）
curl -X POST http://127.0.0.1:8000/api/decide \
  -H "Content-Type: application/json" \
  -H "X-Client: web" \
  -H "X-Device-Id: dev_local" \
  -d '{
    "craving": "下雨天想喝热腾腾的暖胃汤",
    "candidates": ["瓦罐汤", "牛肉拉面", "麦当劳"],
    "exclusions": [],
    "recent_history": [],
    "history_window_hours": 48
  }'

# 查询独立管理端口统计
curl -s "http://127.0.0.1:8001/api/stats?days=7"
```

---

## 5. 测试与打包验证

```bash
# Go 后端检查与测试
cd server && go vet ./... && go test -race ./... && cd ..

# 前端类型检查与 Web 构建
pnpm typecheck
pnpm build:web

# Orahako 插件严格打包（产出 apps/orahako-plugin/codes.march7th.fork-cast-2.0.0.zip）
pnpm pack:plugin:strict
```
