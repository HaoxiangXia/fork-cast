import type { PluginHttpService } from "@orahako/sdk"
import { DEFAULT_SERVER_URL } from "./meta"
import type { DecisionRequest, DecisionResponse, QuotaStatusResponse } from "./types"

export type ForkCastApiErrorCode = "quota_exhausted" | "invalid_input" | "network" | "server"

export class ForkCastApiError extends Error {
  readonly code: ForkCastApiErrorCode
  readonly status?: number

  constructor(code: ForkCastApiErrorCode, message: string, status?: number) {
    super(message)
    this.name = "ForkCastApiError"
    this.code = code
    this.status = status
  }
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, "")
  if (!trimmed) return DEFAULT_SERVER_URL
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

async function parseErrorDetail(text: string): Promise<string | undefined> {
  if (!text) return undefined
  try {
    const parsed = JSON.parse(text) as { detail?: unknown }
    if (typeof parsed.detail === "string") return parsed.detail
    if (
      parsed.detail &&
      typeof parsed.detail === "object" &&
      "message" in parsed.detail &&
      typeof (parsed.detail as { message?: unknown }).message === "string"
    ) {
      return (parsed.detail as { message: string }).message
    }
  } catch {
    // Non-JSON error body
  }
  return text.slice(0, 160)
}

export async function fetchQuotaStatus(
  http: PluginHttpService,
  serverUrl: string,
  deviceId: string
): Promise<QuotaStatusResponse> {
  const base = normalizeServerUrl(serverUrl)
  const url = `${base}/api/quota?device_id=${encodeURIComponent(deviceId)}`

  let responseText = ""
  let status = 0
  try {
    const res = await http.send({
      method: "GET",
      url,
      headers: {
        "X-Device-Id": deviceId,
      },
      redirect: "follow",
      timeoutMs: 10000,
      transport: "direct",
    })
    status = res.status
    responseText = await res.text()
  } catch (err) {
    throw new ForkCastApiError(
      "network",
      err instanceof Error ? err.message : "Network error"
    )
  }

  if (status < 200 || status >= 300) {
    const detail = await parseErrorDetail(responseText)
    throw new ForkCastApiError("server", detail ?? `HTTP ${status}`, status)
  }

  return JSON.parse(responseText) as QuotaStatusResponse
}

export async function requestDecision(
  http: PluginHttpService,
  serverUrl: string,
  payload: DecisionRequest
): Promise<DecisionResponse> {
  const base = normalizeServerUrl(serverUrl)
  const url = `${base}/api/decide`

  let responseText = ""
  let status = 0
  try {
    const res = await http.send({
      method: "POST",
      url,
      headers: {
        "Content-Type": "application/json",
        "X-Device-Id": payload.device_id,
      },
      body: JSON.stringify(payload),
      redirect: "follow",
      timeoutMs: 25000,
      transport: "direct",
    })
    status = res.status
    responseText = await res.text()
  } catch (err) {
    throw new ForkCastApiError(
      "network",
      err instanceof Error ? err.message : "Network error"
    )
  }

  if (status === 429) {
    const detail = await parseErrorDetail(responseText)
    throw new ForkCastApiError("quota_exhausted", detail ?? "Quota exhausted", 429)
  }
  if (status === 400) {
    const detail = await parseErrorDetail(responseText)
    throw new ForkCastApiError("invalid_input", detail ?? "Invalid request", 400)
  }
  if (status < 200 || status >= 300) {
    const detail = await parseErrorDetail(responseText)
    throw new ForkCastApiError("server", detail ?? `HTTP ${status}`, status)
  }

  return JSON.parse(responseText) as DecisionResponse
}
