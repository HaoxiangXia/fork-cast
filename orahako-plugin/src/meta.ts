import { UtensilsCrossed } from "lucide-react"
import {
  PLUGIN_API_VERSION,
  type PluginAppNavigationDefinition,
  type PluginManifest,
} from "@orahako/sdk"

export const FORK_CAST_PLUGIN_ID = "codes.march7th.fork-cast"
export const FORK_CAST_ROUTE = "fork-cast"
export const FORK_CAST_SETTINGS_CATEGORY_ID = "fork-cast"

export const DEFAULT_SERVER_URL = "https://eat.march7th.codes"
export const CANDIDATE_POOL_CAP = 36
export const MAX_HISTORY_ENTRIES = 120

export const DEFAULT_PRESET_CANDIDATES: readonly string[] = [
  "牛肉拉面",
  "麦当劳",
  "麻辣烫",
  "猪脚饭",
  "轻食沙拉",
  "关东煮",
  "黄焖鸡",
  "重庆小面",
]

export const HISTORY_WINDOW_OPTIONS = [24, 48, 72, 168] as const

export const FORK_CAST_INJECT = [
  "ui",
  "i18n",
  "storage",
  "http",
  "router",
  "settings",
] as const

export const FORK_CAST_OPTIONAL_INJECT = ["haptics", "assets", "native"] as const

export const forkCastManifest: PluginManifest = {
  id: FORK_CAST_PLUGIN_ID,
  name: "吃什么",
  version: "1.0.1",
  apiVersion: PLUGIN_API_VERSION,
  kind: "feature",
  entry: "dist/index.js",
  styles: ["dist/index.css"],
  minAppVersion: "0.15.0",
  description: "零标签随性就餐决策机 · 大白话直出拍板、双雄转盘对决与盲盒神签",
  author: "HaoxiangXia",
  homepage: "https://github.com/HaoxiangXia/fork-cast",
  icon: "assets/icon.png",
  categories: ["toybox"],
  providerIndependent: true,
  inject: [...FORK_CAST_INJECT],
  nativeCapabilities: ["native.haptics@1"],
  hosts: ["eat.march7th.codes"],
  customHosts: true,
}

export const forkCastNavSpec: PluginAppNavigationDefinition = {
  id: "fork-cast",
  title: "吃什么",
  titleKey: "nav.title",
  page: "index",
  icon: UtensilsCrossed,
  group: "extras",
  order: 20,
}
