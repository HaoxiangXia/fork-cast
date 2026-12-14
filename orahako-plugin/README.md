# 吃什么 (Fork-Cast) · Orahako API v1 插件

基于 [Orahako API v1](https://github.com/Youwenqwq/orahako) 的「吃什么」外部功能插件（`providerIndependent: true`，不依赖教务系统）。

## 功能特性

- **大白话拍板决策**：直连 Fork-Cast 后端（默认 `https://eat.march7th.codes`，支持自建服务地址），保留每日 10 次免费额度与四种裁决形态（拍板落定 / 倾向建议 / 双雄对决 / 神仙难救 / 盲盒邀约）。
- **双雄终局转盘**：`dilemma_duel` 自动弹出 Canvas 物理惯性转盘单次决胜。
- **随缘盲盒神签**：从当前有效常吃清单中等概率随机摇号，不污染防腻历史。
- **本地存储与密钥隔离**：常吃清单（上限 36 项）、就餐历史、防腻回溯窗口（24h/48h/72h/1周）保存在插件隔离的 `storage.local`；个人 BYOK API Key 与模型网关保存在 `storage.secure`。
- **双语词典与原生触觉**：支持中/英文切换，并声明可选 `native.haptics@1` 触觉反馈。
- **设置页集成**：支持页面内快速配置，同时也注册到酸橙盒全局设置分类中。

## 构建与打包

```bash
pnpm install
pnpm run typecheck
pnpm run pack:strict
```

执行后会在当前目录生成 `codes.march7th.fork-cast-1.0.1.zip`。

## 安装方式

1. 打开 **酸橙盒 Orahako** → **插件** → **安装 ZIP**。
2. 选择生成的 `codes.march7th.fork-cast-1.0.1.zip` 完成侧载安装。
3. 在侧边栏「更多工具」中找到 **吃什么**（或访问 `/?route=fork-cast`）。
