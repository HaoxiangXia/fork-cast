export type VerdictType =
  | "decisive_pick"
  | "dilemma_duel"
  | "soft_pick"
  | "impasse"
  | "indifference"
  | "blind_box"

export type DecisionModelId = "gemini-decision-1" | "jev-latest" | "d1:free"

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
