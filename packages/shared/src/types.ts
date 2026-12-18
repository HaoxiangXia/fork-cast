export type VerdictType =
  | "decisive_pick"
  | "dilemma_duel"
  | "soft_pick"
  | "impasse"
  | "indifference"
  | "blind_box"

export type DecisionModelId = "gemini-decision-1" | "jev-latest" | "d1:free"

export type SupportedLocale = "zh" | "en"

export interface HistoryEntry {
  readonly id: string
  readonly timestamp: string
  readonly candidate: string
  readonly verdict_type: string
  readonly craving: string
}

export interface DecisionRequest {
  readonly craving: string
  readonly exclusions: readonly string[]
  readonly candidates: readonly string[]
  readonly recent_history: readonly HistoryEntry[]
  readonly api_key: string | null
  readonly base_url: string | null
  readonly model: DecisionModelId
  readonly device_id: string
  readonly history_window_hours: number
}

export interface DecisionResponse {
  readonly verdict: VerdictType
  readonly primary: string | null
  readonly alternatives: readonly string[]
  readonly message: string
  readonly probabilities: Readonly<Record<string, number>>
  readonly confidence: number
  readonly is_achievable?: number
  readonly is_indifferent?: number
  readonly auto_logged: boolean
  readonly history_entry_id?: string | null
  readonly history_entry?: HistoryEntry | null
  readonly model?: string | null
  readonly quota_remaining?: number | null
  readonly quota_limit?: number | null
}

export interface QuotaStatusResponse {
  readonly limit: number
  readonly used: number
  readonly remaining: number
  readonly date: string
  readonly byok_active: boolean
}

export interface ForkCastDataState {
  readonly deviceId: string
  readonly serverUrl: string
  readonly model: DecisionModelId
  readonly historyWindowHours: number
  readonly welcomeSeen: boolean
  readonly candidates: readonly string[]
  readonly history: readonly HistoryEntry[]
}

export interface ForkCastSecretState {
  readonly apiKey: string
  readonly gatewayBaseUrl: string
}

export interface ForkCastSessionState {
  readonly exclusions: readonly string[]
  readonly isSubmitting: boolean
  readonly lastDecision: DecisionResponse | null
  readonly lastCraving: string
  readonly ticketSerial: string
  readonly ticketTime: string
  readonly quotaRemaining: number
  readonly quotaLimit: number
  readonly duelOpen: boolean
  readonly duelContenders: readonly string[]
  readonly duelWinner: string | null
  readonly blindBoxOpen: boolean
  readonly shareOpen: boolean
  readonly settingsOpen: boolean
  readonly welcomeOpen: boolean
}

export type AddCandidateResult = "added" | "duplicate" | "full" | "empty"

export interface BackupImportPayload {
  readonly candidates?: readonly string[]
  readonly history?: readonly HistoryEntry[]
  readonly serverUrl?: string
  readonly historyWindowHours?: number
}

export interface SettingsActions {
  readonly addCandidate: (name: string) => AddCandidateResult
  readonly removeCandidate: (name: string) => void
  readonly resetCandidates: () => void
  readonly setHistoryWindowHours: (hours: number) => void
  readonly clearHistory: () => void
  readonly setModel: (model: DecisionModelId) => void
  readonly setServerUrl: (url: string) => void
  readonly setSecrets: (apiKey: string, gatewayBaseUrl: string) => void
  readonly importBackup: (payload: BackupImportPayload) => void
  readonly refreshQuota: () => Promise<void>
  readonly openIntro?: () => void
}

export type TranslateFn = (key: string, params?: Record<string, string | number>) => string

export type HapticKind = "tap" | "confirm" | "reject" | "dragStart" | "segmentTick" | "segmentFrequentTick"

export type NotifyKind = "success" | "info" | "error"

export interface ForkCastPlatformAdapter {
  readonly performHaptic?: (kind: HapticKind) => void
  readonly notify: (kind: NotifyKind, message: string) => void
  readonly saveImage?: (blob: Blob, fileName: string) => Promise<void>
}

export interface HttpSendRequest {
  readonly method: "GET" | "POST"
  readonly url: string
  readonly headers: Readonly<Record<string, string>>
  readonly body?: string
  readonly timeoutMs: number
}

export interface HttpSendResponse {
  readonly status: number
  readonly text: () => Promise<string>
}

export type HttpSendFn = (req: HttpSendRequest) => Promise<HttpSendResponse>
