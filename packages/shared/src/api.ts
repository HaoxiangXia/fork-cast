import { normalizeServerUrl } from "./meta"
import type {
  DecisionRequest,
  DecisionResponse,
  HttpSendFn,
  QuotaStatusResponse,
} from "./types"

export type ForkCastApiErrorCode =
  | "quota_exhausted"
  | "invalid_input"
  | "auth_failed"
  | "network"
  | "server"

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

export function createFetchHttpSend(): HttpSendFn {
  return async (req) => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), req.timeoutMs)
    try {
      const res = await fetch(req.url, {
        method: req.method,
        headers: { ...req.headers },
        body: req.body,
        signal: controller.signal,
      })
      return {
        status: res.status,
        text: () => res.text(),
      }
    } finally {
      clearTimeout(timer)
    }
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
    // Non-JSON response body
  }
  return text.slice(0, 160)
}

export async function fetchQuotaStatus(
  send: HttpSendFn,
  serverUrl: string,
  deviceId: string,
  clientName: "web" | "orahako-plugin"
): Promise<QuotaStatusResponse> {
  const base = serverUrl === "" ? "" : normalizeServerUrl(serverUrl)
  const url = `${base}/api/quota?device_id=${encodeURIComponent(deviceId)}`

  let responseText = ""
  let status = 0
  try {
    const res = await send({
      method: "GET",
      url,
      headers: {
        "X-Device-Id": deviceId,
        "X-Client": clientName,
      },
      timeoutMs: 10000,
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
  send: HttpSendFn,
  serverUrl: string,
  payload: DecisionRequest,
  clientName: "web" | "orahako-plugin"
): Promise<DecisionResponse> {
  const base = serverUrl === "" ? "" : normalizeServerUrl(serverUrl)
  const url = `${base}/api/decide`

  let responseText = ""
  let status = 0
  try {
    const res = await send({
      method: "POST",
      url,
      headers: {
        "Content-Type": "application/json",
        "X-Device-Id": payload.device_id,
        "X-Client": clientName,
      },
      body: JSON.stringify(payload),
      timeoutMs: 25000,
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
  if (status === 401 || status === 403) {
    const detail = await parseErrorDetail(responseText)
    throw new ForkCastApiError("auth_failed", detail ?? `HTTP ${status}`, status)
  }
  if (status === 400 || status === 413) {
    const detail = await parseErrorDetail(responseText)
    throw new ForkCastApiError("invalid_input", detail ?? "Invalid request", status)
  }
  if (status < 200 || status >= 300) {
    const detail = await parseErrorDetail(responseText)
    throw new ForkCastApiError("server", detail ?? `HTTP ${status}`, status)
  }

  return JSON.parse(responseText) as DecisionResponse
}
