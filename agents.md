# Agent Interaction & Engineering Rules (v2.0.0)

## 1. 交互与交流原则
- **默认语言**：默认使用中文与用户交流，除非用户明确输入了使用其他语言对话。
- **工程师品味**：事实、结论与决策先行；拒绝空洞套话、客套寒暄与过度包装；给出最直接、可落地的技术方案。

---

## 2. 产品与前端架构规范
- **产品命名**：中文正式命名为 **“吃了么”**，英文工程标识为 `fork-cast`，统一版本号为 **`2.0.0`**。
- **优先保证移动端体验（Mobile-First 最高优先级）**：
  - `packages/shared/`、`apps/web/` 与 `apps/orahako-plugin/` 的一切界面改动，必须优先保证手机竖屏（**360px ~ 430px** 窄屏单手操作）排版正确、零横向溢出，再向上兼容平板与桌面端。
  - 窄屏防挤压、触控热区不低于 44px–48px、输入框字号维持 16px 防止 iOS 自动缩放。
- **彻底去 AI 模板病（Anti-AI Slop）**：
  - 保持决策冰室/复古点单机的实体质感（墨绿珐琅 + 拉丝黄铜 + 奶油热敏纸 + 朱红印章，样式集中于 `packages/shared/src/machine.css`）。
- **单源共享架构（pnpm workspace）**：
  - `packages/shared/`：无 `@orahako/*` 依赖，集中维护类型、常数、API 客户端、中英文统一字典（`dictionary.ts`）、`machine.css`、QRCode、海报 Canvas 渲染及全部共享 React 组件。
  - `apps/web/`：薄 Vite 壳，适配 `localStorage`、原生 `fetch`（`X-Client: web`）、Web Audio 音效与安全 React 分享横幅；构建产物输出至 `server/web/dist/` 并内嵌进 Go 二进制，生产环境零 Node.js 运行时。
  - `apps/orahako-plugin/`：薄 Orahako API v1 插件壳（`2.0.0`），适配 `storage.local` / `storage.secure`、`http.send`（`X-Client: orahako-plugin`）、`haptics` 与 `router`。
- **XSS 安全红线**：
  - 严禁在前端使用未转义的 `innerHTML` 或内联 `onclick`；一切动态内容通过 React JSX 或 DOM API + `textContent` 渲染。

---

## 3. Go 后端、安全与业务逻辑
- **运行时与资源约束**：
  - 后端使用 **Go 1.27+**（`server/`），纯 Go SQLite WAL（`modernc.org/sqlite`，`CGO_ENABLED=0`），多阶段构建为非 root 只读容器（`mem_limit: 128m`），适配 2vCPU / 1GB VPS。
- **核心决策模型（System 1 Probability Engine）**：
  - 公共免费池默认使用 **Google Gemini Decision 1**（`gemini-decision-1`）；BYOK 模式支持 **Gemini**、**TypeSafe Jev**（`jev-latest`）与 **Liquid AI D1**（`d1:free`）。
  - 严格匹配模型前缀（禁止 `"d1" in m` 等宽松子串匹配）。
  - 并发评估 `is_achievable`、`is_indifferent`、`candidate_choice` 三个原子原语，按门控路由 `impasse` / `indifference` / `decisive_pick` / `dilemma_duel` / `soft_pick`。
- **纯无状态 API 契约（v2.0.0）**：
  - 公网端口 `:8000` 仅注册 `GET /api/health`、`GET /api/quota`、`POST /api/decide` 与内嵌 Web SPA；**严禁重新引入 `/api/candidates*`、`/api/history*`、`/api/blind-box`、`/api/copy` 或任何无鉴权服务端数据写入接口**。
  - `POST /api/decide` 严格限制请求体（64KB）及 `craving`/`candidates`/`exclusions`/`recent_history`/`model` 长度、数量与字符集。
- **SSRF 防护与严格失败隔离**：
  - 自定义 `base_url` 仅允许 `https://` 与 `443` 端口；禁止 userinfo、`localhost`、`.local`、`.internal`、`.ts.net`、自指域名；拨号前解析 IP 并拦截私网、回环、链路本地/云元数据（`169.254.169.254`）、CGNAT/Tailscale（`100.64.0.0/10`）、IPv6 映射地址；禁用重定向。
  - `MOCK_MODE=true` 仅限本地开发与测试；生产环境 BYOK 失败直接返回 `401/403/429/502`，公共池失败返回 `502/503` 并退还额度，**严禁静默降级为假决策或污染用户本地历史**。
- **配额原子性与代理 IP 信任**：
  - 仅当 `RemoteAddr` 属于 `TRUSTED_PROXIES` 时信任 `CF-Connecting-IP`（或最右非可信 `X-Forwarded-For`）。
  - SQLite 事务内同时执行 `(ip, device_id) <= DAILY_FREE_LIMIT (10)` 与 `ip <= DAILY_IP_LIMIT (30)` 的**原子预占**；命中短路路径（空池/单候选/随性触发）或上游失败时**自动退回**。
- **CORS 约束**：
  - 无 Cookie 业务接口设置 `Access-Control-Allow-Origin: *`，严禁同时开启 `Access-Control-Allow-Credentials: true`。

---

## 4. 服务器运维与双端口隔离红线
- **服务器属性**：Azure 共享业务服务器，SSH 别名为 `azure`（`azureuser@100.64.0.35`，`MyUbuntuVM`）。
- **绝对隔离红线**：严禁影响宿主机上既有服务（`sub-store`、`MailBrief`、同 Caddy 托管的 `ysuwuxie.march7th.codes` 等）。
- **双端口物理隔离**：
  - **公网端口 `:8000`**：宿主机仅绑 `127.0.0.1:8000:8000`，由 `fork-cast-caddy` 反代 `eat.march7th.codes`。
  - **独立管理端口 `:8001`**：仅挂载 `/stats` 与 `/api/stats`（纯聚合指标，无 IP/device_id/菜名明细），线上仅绑 Tailscale IP（`100.64.0.35:8001:8001`），依赖 Tailscale 隔离免密码访问；如需共享 Tailnet 可配可选 `STATS_TOKEN`。
- **标准上线流程**：
  1. 先推送代码到 `main`，确保 [ci.yml](.github/workflows/ci.yml) 通过（`go vet`、`go test -race`、`pnpm typecheck`、`pnpm build:web`）。
  2. 打 `v*` Tag 触发 [docker-publish.yml](.github/workflows/docker-publish.yml) 先测试再构建推送 `ghcr.io/haoxiangxia/fork-cast`。
  3. 同步发布新版 Orahako 插件 `2.0.0`。
  4. 在服务器执行 `scripts/update.sh` 拉取镜像、重启容器并探测 `/api/health`（**严禁覆盖**线上 `.env`、`Caddyfile` 与 `data/fork-cast.db`）。
