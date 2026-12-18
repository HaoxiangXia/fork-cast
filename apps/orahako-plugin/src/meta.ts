import { UtensilsCrossed } from "lucide-react"
import {
  PLUGIN_API_VERSION,
  type PluginAppNavigationDefinition,
  type PluginManifest,
} from "@orahako/sdk"
import { APP_VERSION } from "@fork-cast/shared"

export const FORK_CAST_PLUGIN_ID = "codes.march7th.fork-cast"
export const FORK_CAST_ROUTE = "fork-cast"
export const FORK_CAST_SETTINGS_CATEGORY_ID = "fork-cast"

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
  version: APP_VERSION,
  apiVersion: PLUGIN_API_VERSION,
  kind: "feature",
  entry: "dist/index.js",
  styles: ["dist/index.css"],
  minAppVersion: "0.15.0",
  description: "大白话随性就餐决策机 · 饿了么不能帮你的，我可以！",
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
