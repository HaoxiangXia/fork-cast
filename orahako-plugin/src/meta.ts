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
export const GATEWAY_URL_DEFAULT_DISPLAY = "https://eat.march7th.codes"
export const GATEWAY_URL_JEV = "https://api.typesafe.ai"
export const GATEWAY_URL_GEMINI = "https://generativelanguage.googleapis.com/v1beta/decisions"
export const GATEWAY_URL_D1 = "https://api.liquid.ai/decisions"
export const CANDIDATE_POOL_CAP = 36
export const MAX_HISTORY_ENTRIES = 120

export const DEFAULT_PRESET_CANDIDATES: readonly string[] = [
  "食堂自选快餐",
  "黄焖鸡米饭",
  "麻辣烫",
  "隆江猪脚饭",
  "兰州牛肉面",
  "肯德基",
  "沙县小吃",
  "麻辣香锅",
  "麦当劳",
  "减脂轻食沙拉",
]

export const HISTORY_WINDOW_OPTIONS = [24, 48, 72, 168] as const

export type GatewayPresetId = "default" | "jev" | "gemini" | "d1" | "custom"

export const GATEWAY_PRESET_URLS: Record<Exclude<GatewayPresetId, "custom">, string> = {
  default: GATEWAY_URL_DEFAULT_DISPLAY,
  jev: GATEWAY_URL_JEV,
  gemini: GATEWAY_URL_GEMINI,
  d1: GATEWAY_URL_D1,
}

export function detectGatewayPreset(rawUrl: string): GatewayPresetId {
  const normalized = rawUrl.trim().replace(/\/+$/, "").toLowerCase()
  if (!normalized || normalized === GATEWAY_URL_DEFAULT_DISPLAY.toLowerCase()) {
    return "default"
  }
  if (normalized === GATEWAY_URL_JEV.toLowerCase()) return "jev"
  if (normalized === GATEWAY_URL_GEMINI.toLowerCase()) return "gemini"
  if (normalized === GATEWAY_URL_D1.toLowerCase()) return "d1"
  return "custom"
}

export function toStoredGatewayUrl(rawUrl: string, preset?: GatewayPresetId): string {
  const cleaned = rawUrl.trim().replace(/\/+$/, "")
  if (
    preset === "default" ||
    !cleaned ||
    cleaned.toLowerCase() === GATEWAY_URL_DEFAULT_DISPLAY.toLowerCase()
  ) {
    return ""
  }
  return cleaned
}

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
  name: "吃了么",
  version: "1.0.2",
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
  title: "吃了么",
  titleKey: "nav.title",
  page: "index",
  icon: UtensilsCrossed,
  group: "extras",
  order: 20,
}
