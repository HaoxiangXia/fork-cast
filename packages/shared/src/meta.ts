import type { HistoryEntry } from "./types"

export const APP_VERSION = "2.1.0"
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

export function normalizeServerUrl(raw: string, fallback = DEFAULT_SERVER_URL): string {
  const trimmed = raw.trim().replace(/\/+$/, "")
  if (!trimmed) return fallback
  return trimmed
}

export function isValidServerUrl(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return true
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === "http:" || parsed.protocol === "https:"
  } catch {
    return false
  }
}

export function generateDeviceId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `dev_${crypto.randomUUID()}`
  }
  const randomPart = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
  return `dev_${randomPart}`
}

export function getRecentHistoryForApi(
  history: readonly HistoryEntry[],
  hours: number
): HistoryEntry[] {
  const cutoff = Date.now() - hours * 3600 * 1000
  return history.filter((entry) => {
    const ts = Date.parse(entry.timestamp)
    return Number.isNaN(ts) || ts >= cutoff
  })
}

export function normalizeDuelPair(
  alternatives: readonly string[],
  primary: string | null
): readonly [string, string] {
  const clean = alternatives.filter(Boolean)
  let pair = clean.slice(0, 2)
  if (pair.length === 2 && primary && !pair.includes(primary)) {
    pair = [pair[0]!, primary]
  } else if (pair.length < 2) {
    const first = primary || pair[0] || "选项 A"
    const second = pair.find((c) => c !== first) || "选项 B"
    pair = [first, second]
  }
  return [pair[0]!, pair[1]!]
}

export function buildTicketStampMeta(): { readonly serial: string; readonly timeStr: string } {
  const now = new Date()
  const yyyy = now.getFullYear()
  const mm = String(now.getMonth() + 1).padStart(2, "0")
  const dd = String(now.getDate()).padStart(2, "0")
  const hh = String(now.getHours()).padStart(2, "0")
  const min = String(now.getMinutes()).padStart(2, "0")
  const ss = String(now.getSeconds()).padStart(2, "0")
  const rand = Math.floor(1000 + Math.random() * 9000)
  return {
    serial: `FC-${yyyy}${mm}${dd}-${rand}`,
    timeStr: `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`,
  }
}

export function sanitizeShareUrl(baseUrl: string, dish: string, quote?: string): string {
  const base = baseUrl.replace(/\/+$/, "")
  const params = new URLSearchParams({ share: "1", dish })
  if (quote && quote.trim()) {
    params.set("quote", quote.trim().slice(0, 160))
  }
  return `${base}/?${params.toString()}`
}

const COMPACT_QR_URL_MAX_BYTES = 180

function utf8ByteLength(text: string): number {
  let bytes = 0
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (code < 0x80) {
      bytes += 1
    } else if (code < 0x800) {
      bytes += 2
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4
        i += 1
      } else {
        bytes += 3
      }
    } else {
      bytes += 3
    }
  }
  return bytes
}

export function buildCompactQrUrl(baseUrl: string, dish: string): string {
  const base = baseUrl.replace(/\/+$/, "")
  const build = (value: string) =>
    `${base}/?${new URLSearchParams({ share: "1", dish: value }).toString()}`

  const full = build(dish)
  if (utf8ByteLength(full) <= COMPACT_QR_URL_MAX_BYTES) return full

  const chars = Array.from(dish)
  while (chars.length > 0) {
    chars.pop()
    const candidate = build(chars.join(""))
    if (utf8ByteLength(candidate) <= COMPACT_QR_URL_MAX_BYTES) return candidate
  }
  return base || baseUrl
}
