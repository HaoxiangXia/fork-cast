# 吃了么 (Fork-Cast) · Orahako API v1 插件

基于 [Orahako API v1](https://github.com/Youwenqwq/orahako) 的「吃了么」外部功能插件（`providerIndependent: true`，不依赖教务系统）。

## 功能特性

- **决策冰室点单机拟物 UI & 物理触觉反馈**：绿白餐牌纸垫、立体 3D 月/日/时/分/秒翻页钟、热敏锯齿餐券与分享海报生成；支持 `native.haptics@1` 原生马达震动反馈。
- **首次打开插件简介与候选池引导**：首次进入插件页面自动弹出简介弹窗，内含 10 款大学生高频菜品多选预设、自定义新增及“插件简介”手动重开入口。
- **大白话拍板决策 & 严格二选一决斗**：直连后端（默认 `https://eat.march7th.codes`，支持自建地址），提供每天 10 次免费额度与四种裁决形态（含严格双雄二选一 Canvas 转盘与盲盒）。
- **防腻自定义窗口 & 5 种网关预设**：支持 `24H / 48H / 72H / 168H` 及自定义整数 `hour` 窗口；高级设置提供默认（`eat.march7th.codes`）、`Jev`、`Gemini`、`D1` 与自定义网关 URL。
- **本地存储与密钥隔离**：常吃清单（上限 36 项）、就餐历史保存在插件隔离的 `storage.local`；个人 BYOK API Key 与模型网关保存在 `storage.secure`。
- **双语词典与设置页集成**：完整中/英文词典支持，兼容页面内弹窗设置及酸橙盒全局设置分类。

## 构建与打包

```bash
pnpm install
pnpm run typecheck
pnpm run pack:strict
```

执行后会在当前目录生成 `codes.march7th.fork-cast-1.0.2.zip`。

## 安装方式

1. 打开 **酸橙盒 Orahako** → **插件** → **安装 ZIP**。
2. 选择生成的 `codes.march7th.fork-cast-1.0.2.zip` 完成侧载安装。
3. 在侧边栏「更多工具」中找到 **吃了么**（或访问 `/?route=fork-cast`）。
