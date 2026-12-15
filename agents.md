# Agent Interaction & Engineering Rules

## 1. 交互与交流原则
- **默认语言**：默认使用中文与用户交流，除非用户明确输入了使用其他语言对话。
- **工程师品味**：事实、结论与决策先行；拒绝任何空洞套话、客套寒暄与过度包装；给出最直接、可落地的技术方案。

---

## 2. 产品与前端设计规范
- **产品命名**：中文正式命名为 **“吃了么”**，英文工程标识为 `fork-cast`。
- **优先保证移动端体验（Mobile-First 最高优先级）**：
  - **移动端体验优先级高于桌面端**：Web 前端（`src/fork_cast/static/`）与 Orahako 插件（`orahako-plugin/`）的一切界面改动，必须优先保证手机竖屏（尤其是 **360px ~ 430px** 窄屏单手操作）排版正确、呼吸感合理且零横向溢出，再向上兼容平板与桌面端。
  - **窄屏防挤压与折行规则**：禁止在窄屏单行内强行并排过多刚性元素或无约束 `white-space: nowrap`；在 `<= 480px` 断点下，顶栏铭牌与按钮、翻页钟与配额、底部操作按钮、弹窗工具栏与网关选项须自动降级为紧凑排版或换行/纵向重排，确保无截断、无重叠、无水平滚动条。
  - **触控热区（Tap Targets）**：主要操作按钮（Buttons/Chips）触控热区高度原则上不低于 44px–48px，并留足防误触间距；单屏/弹窗纵向高度受限时优先保证内容区可顺畅滚动且底栏按钮不被遮挡。
  - **防缩放输入**：输入框字号维持 16px，严禁引起 iOS Safari 唤起软键盘时的自动放大与页面抖动。
- **彻底去 AI 模板病（Anti-AI Slop）**：
  - 坚持复古近代大众食堂/餐券机的物理实体质感（Celadon Tile `#D1DCD6` + 铸铁边框 `#1E2721` + 拍板朱印 `#D73318`）。
  - 严禁加入背景氛围渐变斑点（Tell 06）、毛玻璃模糊（Tell 19）、空洞的大写副标（Tell 10）、装饰性 Emoji 堆砌（Tell 15）及泛滥的等宽字体（Tell 34）。
- **文案外部集中管理**：
  - 所有 UI 文本、按钮标签、提示语及决策输出模板统一在 `data/copy.json` 中配置，禁止在 Python 或 HTML/JS 代码中硬编码展示性文案。
  - 代码中必须保留深层合并（Deep Merge）兜底，确保即便用户在编辑 JSON 时漏掉键名，系统也绝不崩溃（由 `copy_manager.py` 实现）。
  - **文案各节点职责划分（Section Responsibilities）**：
    - `brand`：品牌与全局元信息，包含主标题（`name`）、副标题（`subtitle`）与页脚版权声明（`footer`）。
    - `nav`：顶部导航栏快捷入口按钮文本（`blind_box`, `settings`）。
    - `input`：诉求投币口区域文案，包含输入框标签（`label`）、占位符（`placeholder`）、灵感垫片快捷标签列表（`quick_label`, `quick_tags`）、拍板按钮（`slap_button`）、多内核裁决等待文案（`slap_loading_jev`, `slap_loading_d1`）、出票导槽标识（`dispenser_slot`）与临时排除名单前缀（`exclusion_prefix`）。
    - `ticket`：餐券票据核心要素：
      - `header_brand`：餐券抬头专属品牌；
      - `stamps`：物理印章印记，包含拍板落定（`decisive`）、倾向建议（`soft`）、神仙难救（`impasse`）、盲盒邀约（`indifference`）及势均力敌（`duel`）；
      - `labels`：多模型校准置信度标签（`confidence_jev`, `confidence_d1`）、候选分布前缀（`distribution`）与备选前缀（`alternatives_prefix`）；
      - `actions`：票据底部操作按钮文案（`eat`, `revoke`, `refocus`, `draw_blind_box`, `accept_duel`, `view_duel`）。
    - `engine_messages`：后端决策引擎输出文案模板（采用 Python `str.format` 插值语法，支持 `{primary}`, `{alternative}`, `{contenders}`, `{winner}`, `{lone}` 等变量），覆盖 `impasse`, `indifference`, `decisive`, `duel`, `soft`, `lone`, `empty`。
    - `modals`：独立模态弹窗系统规范：
      - `welcome`：首次访问欢迎弹窗，说明产品理念、核心亮点（公共免费算力、BYOK 算力、个性化候选池）及跳转入口；
      - `settings`：机箱侧板配置弹窗，包含算力凭据（`group_credentials`）、防腻回溯窗口（`group_history_window`）、候选池与就餐历史分组及就绪按钮；
      - `pool`：个人常吃清单弹窗，包含说明、添加输入框占位符及恢复默认菜单按钮；
      - `blind_box`：盲盒摇号抽签弹窗，强调随性之选、随时重抽与不计入历史原则；
      - `duel`：双雄终局对决弹窗，包含毫厘决胜标语、终局胜出印章及不可复掷决斗启动与接受按钮。
    - `toasts`：前端即时轻量交互反馈通知消息（涵盖选定、撤销、恢复、增删、输入校验、网络故障、额度耗尽提示 `quota_exhausted`、防腻窗口变更 `history_hours_set`、模型切换 `model_switched` 等）。
  - **文案标准契约定义（Canonical Reference Contract）**：
    以下为 `data/copy.json` 的完整基准配置结构，作为后续 Agent 开发与配置维护的强制契约：
```json
{
  "brand": {
    "name": "吃了么",
    "subtitle": "解决每日人生难题：今天吃什么？",
    "footer": "吃了么 · 随性就餐决策 · SYSTEM 1 MODEL"
  },
  "nav": {
    "blind_box": "盲盒",
    "settings": "设置"
  },
  "input": {
    "label": "诉求投币口",
    "placeholder": "“胃口平淡想喝碗清汤”、“刚健身完需要高蛋白低脂”、“下雨天想吃点重口味辣的”...",
    "quick_label": "灵感垫片:",
    "quick_tags": [
      { "label": "热汤碳水", "text": "今天好累，想吃热汤碳水炸弹" },
      { "label": "清淡易消化", "text": "胃有点不适，吃点清淡好消化的，拒绝油炸和辣" },
      { "label": "来顿好的犒劳", "text": "辛苦了来顿好的硬菜犒劳自己，预算充足有肉就行" },
      { "label": "随便都行", "text": "随便来个，吃啥都行无所谓" }
    ],
    "slap_button": "拍 板 决 策",
    "slap_loading_jev": "正在调动 JEV 裁决...",
    "slap_loading_d1": "正在调动 D1 裁决...",
    "dispenser_slot": "▼ 出票导槽 ▼",
    "exclusion_prefix": "临时排除:"
  },
  "ticket": {
    "header_brand": "吃了么 · 专属餐券",
    "stamps": {
      "decisive": "拍板落定",
      "soft": "倾向建议",
      "impasse": "神仙难救",
      "indifference": "盲盒邀约",
      "duel": "势均力敌"
    },
    "labels": {
      "confidence_jev": "JEV 校准置信度",
      "confidence_d1": "D1 校准置信度",
      "distribution": "候选分布:",
      "alternatives_prefix": "备选:"
    },
    "actions": {
      "eat": "去吃！",
      "revoke": "撤销并排除",
      "refocus": "重新整理需求",
      "draw_blind_box": "直接抽个盲盒",
      "accept_duel": "接受对决，去吃！",
      "view_duel": "查看对决轮盘"
    }
  },
  "engine_messages": {
    "impasse": "你的要求神仙也做不到，现实中无此类菜品，先喝杯温水重新整理思路吧。",
    "indifference": "检测到你今天毫无特定偏好，建议启动均等分布盲盒摇号！",
    "decisive": "不用纠结了，今天就是【{primary}】！",
    "duel": "双雄难分伯仲，终局落定【{winner}】！天意单次裁决，拒绝反复掷骰，去吃吧！",
    "soft": "为你推荐【{primary}】，如果今天不顺路也可以选【{alternative}】。",
    "lone": "候选池中仅剩唯一选择，不用纠结了，今天就是【{lone}】！",
    "empty": "没有可用的候选就餐选项（所有候选均已被排除或候选池为空）。"
  },
  "modals": {
    "welcome": {
      "title": "欢迎使用 · 吃了么",
      "subtitle": "零标签随性决策",
      "desc": "基于 System 1 概率决策模型，直接输入大白话快速拍板吃什么。",
      "points": {
        "quota_title": "每天 10 次公共免费算力",
        "quota_desc": "系统默认提供每日 10 次免费决策额度（北京时间每日零点自动刷新）。",
        "byok_title": "支持自备个人 Key（无限制）",
        "byok_desc": "可在设置中填入你的 TypeSafe 或 Liquid API Key，直连私有算力，无限制极速调用。",
        "pool_title": "个性化常吃候选池",
        "pool_desc": "在设置中增删你平时常吃的菜品或店名，模型会自动常识推导，越用越顺手。"
      },
      "btn_dismiss": "知道了，开始拍板",
      "btn_settings": "先配置常吃清单与 Key"
    },
    "settings": {
      "title": "个人设置与菜单",
      "group_credentials": "决策内核与算力凭据",
      "group_credentials_desc": "支持 Jev 与 D1 决策模型。系统默认提供每日 10 次公共免费算力；填入个人 Key 无限制极速调用。",
      "group_history_window": "防腻回溯窗口",
      "group_history_window_desc": "此时间段内吃过的菜品会被自动降权防腻，避免连续几天重复吃同一样。",
      "group_pool": "个人候选池 (常吃清单)",
      "group_history": "本机就餐历史",
      "btn_save": "完成并就绪"
    },
    "pool": {
      "title": "个人候选池 (常吃清单)",
      "desc": "维护平时常吃常买的菜品清单。Jev / D1 大模型常识会自动解析属性，无需给菜品打标签。",
      "placeholder": "新增菜品 / 餐馆名",
      "btn_add": "添加",
      "btn_reset": "恢复默认 8 款推荐菜单"
    },
    "blind_box": {
      "title": "LUCKY DRAW · 盲盒神签",
      "tag": "不计入历史",
      "desc": "从当前有效常吃候选池中均等随机摇号，彻底打消选择疲劳。",
      "drum_idle": "点击摇号",
      "settle_badge": "天 意 已 决 · 绝 不 反 悔",
      "hint": "随性之选 · 随时可重新抽签",
      "btn_roll": "抽取盲盒",
      "btn_accept": "去吃这道菜！",
      "btn_close": "收起关闭"
    },
    "duel": {
      "title": "DILEMMA DUEL · 双雄终局对决",
      "tagline": "势均力敌 · 毫厘决胜 · 单次终局绝不复掷",
      "winner_stamp": "终 局 胜 出",
      "btn_spin": "启动双雄决战轮盘",
      "btn_accept": "遵从决斗结果，去吃！"
    }
  },
  "toasts": {
    "accepted": "已选定：【{candidate}】",
    "revoked": "已撤销【{candidate}】，本次已临时排除",
    "restored": "已恢复【{candidate}】",
    "added": "已添加【{candidate}】到候选池",
    "removed": "已移除【{candidate}】",
    "input_empty": "请先输入几句就餐想法",
    "network_error": "网络错误，请检查服务",
    "blind_box_failed": "盲盒抽取失败",
    "revoke_failed": "撤销失败",
    "quota_exhausted": "今日 10 次免费额度已用尽（北京时间次日重置）。请在设置中配置个人 API Key 继续使用！",
    "history_hours_set": "已将防腻回溯窗口设为 {hours} 小时",
    "model_switched": "已切换至 {model} 决策内核"
  }
}
```
- **前端物理模块化架构（Scheme A · 原生 ESM 分离体系）**：
  - **零构建与极速交付（Zero-build & Python-only Deploy）**：
    - 前端严格保持纯原生架构，严禁引入 Node.js、npm/pnpm 或打包转译工具链，维持单 Python 容器（uv）秒级构建部署。
    - 服务端在 `fork_cast/app.py` 中通过 `app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")` 对外暴露静态资源。
  - **静态资源目录与职责分离**：
    - `src/fork_cast/static/index.html`：纯结构骨架（~350 行），在 `<head>` 中引入外链样式与原生 ESM 入口。
    - `src/fork_cast/static/css/style.css`：集中维护原生 CSS Reset、Design Tokens、物理票据纹理与微动效。
    - `src/fork_cast/static/js/`：基于原生浏览器 `<script type="module">` 的高内聚子模块体系：
      - `audio.js`：Web Audio API 物理拟真按键与盖章音效合成（纯代码振荡器与增益节点合成，零外部音效文件依赖）；
      - `storage.js`：单机状态中心，封装 `localStorage` 持久化、候选池预设、防腻回溯窗口计算、备份导入导出及 `device_id` 管理；
      - `api.js`：FastAPI 接口通信客户端，封装 `/api/copy`、`/api/quota` 及 `/api/decide` 统一调用；
      - `duel.js`：双雄终局对决转盘，封装 Canvas 原生绘制与三次贝塞尔减速缓动物理模型；
      - `blindbox.js`：机械滚筒盲盒，封装非固定频率逐帧抽号阻尼动画与不入用餐历史的随性抽取；
      - `ticket.js`：热敏撕纸小票生成器，负责动态印章（`.stamp-seal`）、菜品名、置信度分解条、操作按钮与评语区（`.ticket-quote`）装配及撤销/选定逻辑；
      - `ui.js`：DOM 状态同步中心，管理顶部状态胶囊、时钟脉冲、侧边设置抽屉、排除标签区及 Toast 通知；
      - `app.js`：前端 ESM 主入口总线，负责装配各子模块、完成全局事件监听绑定及 `window` 兼容桥接（向 `window` 显式挂载内联与动态模板函数）。
  - **餐券评语区样式契约（`.ticket-quote`）**：
    - 充当小票上的机器裁决陈述区（Verdict Rationale），展示 `data.message`。
    - 采用浅灰纯平底色（`#F9FAFB`）、4px 圆角与 12px 炭灰色字，保持极简纸质感，无任何侧边粗色条等装饰物。

---

## 3. 核心决策模型与业务逻辑
- **决策底座：System 1 概率决策模型（TypeSafe Jev & Liquid AI D1）**：
  - 架构上抽象为统一协议的 System 1 非生成式概率决策内核（非传统文本生成 LLM），支持 **TypeSafe Jev**（`jev-latest`）与 **Liquid AI D1**（`d1:free`）双模型。
  - 通过 `typesafe-sdk` 统一底层传输通道（支持 Base URL 与 API Key 动态解析规范化），前端可随时无缝切换决策模型。
  - 单次单请求并发评估三个原子原语（Parallel Primitives）：
    1. `candidate_choice` (`Choice`): 候选池单选，输出置信度（confidence）与全量概率分布（probabilities）；
    2. `is_achievable` (`Noul`): 诉求是否现实可行，低于 0.20 判定为 `Impasse`（驳回吐槽，不入历史）；
    3. `is_indifferent` (`Noul`): 用户是否完全无所谓/不挑，高于 0.80 判定为 `Indifference`（引导抽盲盒，不入历史）。
- **防腻降权窗口（Suppression Window）**：
  - **用户自定义时域**：用户可在设置中自由配置防腻回溯窗口时限（默认 48 小时，支持前端与请求级动态设定小时数），后端将时域内的就餐记录动态组装为 `State Context` 注入评估状态。
  - **累加疲劳惩罚（Cumulative Fatigue Penalties）**：在防腻窗口期内，同一候选选项被选中的频次越高，施加的累加衰减降权（compounded suppression penalty）越严苛；仅单次出现的候选执行常规避让，模型自适应倾斜推荐窗口期内未曾食用的品类。
  - **全池饱和软着陆（Graceful Degradation）**：当候选池全部选项在当前防腻窗口中均存在就餐记录（全池饱和）时，防腻机制执行柔性平滑衰减，**绝不因历史饱和触发 Impasse 误拒**，保障在任意饱和度下系统依然能稳定产出相对最优推荐。
- **公共免费算力与 BYOK 隔离（Free Quota & BYOK Isolation · Option C）**：
  - **每日免费配额（Option C）**：服务端针对未配置个人 Key 的请求提供每日 **10 次公共免费算力**（`Free Quota`）。该配额为跨模型统一池（跨 Jev 与 D1 共享），防止通过切换模型规避限流。
  - **双因子绑定与重置机制**：配额严格绑定至 **客户端公网 IP + 客户端设备 UUID（`device_id`）** 联合标识，按**北京时间（UTC+8）每日零点（00:00）**自动重置。`device_id` 严格保持物理浏览器实例单机本地化（Node-Local），禁止纳入配置备份导出与跨机导入，彻底封死多设备池化滥用。
  - **BYOK 豁免与无限制通道**：用户在设置中填入自备的个人 API Key（TypeSafe 或 Liquid AI Key）即激活 BYOK 模式。BYOK 请求全量直连私有算力，无条件绕过公共免费额度扣减，享有无限制极速调用。
  - **BYOK 严格故障隔离（Strict Failure Isolation）**：用户自备 Key 鉴权失败、额度用尽或触发上游限流时，系统必须立即报错熔断（Fail Fast），**严禁静默回退降级为消耗公共服务器免费配额**，确保公共算力开销安全与凭据故障责任完全透明隔离。
- **博弈与门控状态机**：
  - **Decisive Pick（拍板落定）**：Top-1 优势悬殊（confidence >= 0.70 & Margin >= 0.20），直接出票并隐式记入用餐历史；
  - **Dilemma Duel（终局对决）**：前 2 名概率咬紧（Margin < 0.12），启动 Canvas 轮盘对决，**单次终态，严禁复摇**，胜出者自动记入历史；
  - **Soft Pick（倾向建议）**：中间态，主推胜出者 + 推荐备选；
  - **Blind Box（盲盒摇骰）**：全池均匀随机，**永远不记入用餐历史，支持随时重抽**。
- **撤销闭环（Revocation）**：
  - 用户点击撤销，后端立即从 `History` 仅弹出刚才写入的最后一条记录（保留窗口内更早的历史记录）；
  - 界面退回并保留原输入文本，同时将该菜品加入临时 `Session Exclusion`（临时排除名单），不再参与当轮决策。

---

## 4. 服务器运维与部署红线（Critical Guardrails）
- **服务器属性**：云端主机为 Azure 共享业务服务器，SSH 别名为 `azure`（`azureuser@100.64.0.35`，`MyUbuntuVM`）。
- **绝对隔离红线**：
  - **严禁对宿主机上正在运行的其他既有服务（包括 `sub-store` 容器、`MailBrief`、以及由同个 Caddy 容器托管的 `ysuwuxie.march7th.codes` 静态站点）产生任何影响、网络冲突或端口侵占**。
- **部署目录与容器结构**：
  - 线上运行目录为 **`/home/azureuser/fork-cast/`**，包含 `docker-compose.yml`、`Dockerfile`（基于 `ghcr.io/haoxiangxia/fork-cast:latest` 的安全加固镜像 `fork-cast-local:hardened`）、`.env`、`Caddyfile`、`data/`（持久化挂载至 `/app/data`）与 `update.sh`。
  - 容器编排同时运行 `fork-cast`（仅暴露 `127.0.0.1:8000->8000`）与 `fork-cast-caddy`（`caddy-local:hardened`，暴露 `80/443` 并将 `eat.march7th.codes` 反代至 `fork-cast:8000`）。
- **标准上线流程（Docker + GHCR + `update.sh`）**：
  - 先推送代码到 GitHub `main` 分支，再打 `v*` Tag（或触发 `docker-publish.yml` Workflow）构建最新 `ghcr.io/haoxiangxia/fork-cast:latest` 镜像。
  - 若 `data/candidates.json` 有变更，需单独同步至 `/home/azureuser/fork-cast/data/candidates.json`（注意**严禁覆盖**线上的 `history.json`、`quota.json`、`.env` 与 `Caddyfile`）。
  - 执行 `/home/azureuser/fork-cast/update.sh` 自动完成：`main` 分支 `data/copy.json` 校验同步 -> 拉取最新 `ghcr.io/haoxiangxia/fork-cast:latest` -> 本地构建 `fork-cast-local:hardened` -> `docker compose up -d --remove-orphans` -> `/api/health` 健康探测验证。
- **域名与反向代理（Caddy）**：
  - 独立子域名 **`eat.march7th.codes`** 通过 Cloudflare 解析至 Azure 服务器。
  - 严禁未经核查随意改动 `/home/azureuser/fork-cast/Caddyfile` 中 `ysuwuxie.march7th.codes` 的配置块。
