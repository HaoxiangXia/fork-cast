import { defineStore } from "@orahako/sdk"
import {
  CANDIDATE_POOL_CAP,
  DEFAULT_PRESET_CANDIDATES,
  DEFAULT_SERVER_URL,
  MAX_HISTORY_ENTRIES,
  type BackupImportPayload,
  type DecisionModelId,
  type DecisionResponse,
  type ForkCastDataState,
  type ForkCastSecretState,
  type ForkCastSessionState,
  type HistoryEntry,
} from "@fork-cast/shared"

export const forkCastDataStore = defineStore({
  init: (): ForkCastDataState => ({
    deviceId: "",
    serverUrl: DEFAULT_SERVER_URL,
    model: "gemini-decision-1",
    historyWindowHours: 48,
    welcomeSeen: false,
    candidates: [...DEFAULT_PRESET_CANDIDATES],
    history: [],
  }),
  persist: {
    key: "fork-cast-data",
    mode: "local",
    version: 1,
  },
  actions: {
    setDeviceId(ctx, deviceId: string) {
      ctx.set((prev) => (prev.deviceId === deviceId ? prev : { ...prev, deviceId }))
    },
    setServerUrl(ctx, serverUrl: string) {
      const cleaned = serverUrl.trim().replace(/\/+$/, "") || DEFAULT_SERVER_URL
      ctx.set((prev) => ({ ...prev, serverUrl: cleaned }))
    },
    setModel(ctx, model: DecisionModelId) {
      ctx.set((prev) => (prev.model === model ? prev : { ...prev, model }))
    },
    setHistoryWindowHours(ctx, hours: number) {
      const parsed = Math.floor(Number(hours))
      const safeHours =
        Number.isFinite(parsed) && parsed >= 1 && parsed <= 8760 ? parsed : 48
      ctx.set((prev) => ({ ...prev, historyWindowHours: safeHours }))
    },
    setWelcomeSeen(ctx, seen: boolean) {
      ctx.set((prev) => (prev.welcomeSeen === seen ? prev : { ...prev, welcomeSeen: seen }))
    },
    setCandidates(ctx, list: readonly string[]) {
      const deduped: string[] = []
      for (const item of list) {
        const cleaned = String(item).trim()
        if (cleaned && !deduped.includes(cleaned)) {
          deduped.push(cleaned)
          if (deduped.length >= CANDIDATE_POOL_CAP) break
        }
      }
      ctx.set((prev) => ({ ...prev, candidates: deduped }))
    },
    addCandidate(ctx, rawName: string): "added" | "duplicate" | "full" | "empty" {
      const name = rawName.trim()
      if (!name) return "empty"
      const current = ctx.get().candidates
      if (current.includes(name)) return "duplicate"
      if (current.length >= CANDIDATE_POOL_CAP) return "full"
      ctx.set((prev) => ({ ...prev, candidates: [...prev.candidates, name] }))
      return "added"
    },
    removeCandidate(ctx, name: string) {
      ctx.set((prev) => ({
        ...prev,
        candidates: prev.candidates.filter((item) => item !== name),
      }))
    },
    resetCandidates(ctx) {
      ctx.set((prev) => ({ ...prev, candidates: [...DEFAULT_PRESET_CANDIDATES] }))
    },
    appendHistory(ctx, entry: HistoryEntry) {
      ctx.set((prev) => ({
        ...prev,
        history: [...prev.history, entry].slice(-MAX_HISTORY_ENTRIES),
      }))
    },
    popLastHistory(ctx): HistoryEntry | undefined {
      const current = ctx.get().history
      if (current.length === 0) return undefined
      const last = current[current.length - 1]
      ctx.set((prev) => ({
        ...prev,
        history: prev.history.slice(0, -1),
      }))
      return last
    },
    clearHistory(ctx) {
      ctx.set((prev) => ({ ...prev, history: [] }))
    },
    importBackup(ctx, payload: BackupImportPayload) {
      ctx.set((prev) => ({
        ...prev,
        ...(Array.isArray(payload.candidates) && payload.candidates.length > 0
          ? { candidates: payload.candidates.slice(0, CANDIDATE_POOL_CAP) }
          : {}),
        ...(Array.isArray(payload.history)
          ? { history: payload.history.slice(-MAX_HISTORY_ENTRIES) }
          : {}),
        ...(typeof payload.serverUrl === "string" && payload.serverUrl.trim()
          ? { serverUrl: payload.serverUrl.trim().replace(/\/+$/, "") }
          : {}),
        ...(typeof payload.historyWindowHours === "number" &&
        Number.isFinite(payload.historyWindowHours)
          ? {
              historyWindowHours: Math.max(
                1,
                Math.min(8760, Math.floor(payload.historyWindowHours))
              ),
            }
          : {}),
      }))
    },
  },
})

export const forkCastSecretStore = defineStore({
  init: (): ForkCastSecretState => ({
    apiKey: "",
    gatewayBaseUrl: "",
  }),
  persist: {
    key: "fork-cast-secrets",
    mode: "secure",
    version: 1,
  },
  actions: {
    setSecrets(ctx, apiKey: string, gatewayBaseUrl: string) {
      ctx.set({
        apiKey: apiKey.trim(),
        gatewayBaseUrl: gatewayBaseUrl.trim(),
      })
    },
  },
})

export const forkCastSessionStore = defineStore({
  init: (): ForkCastSessionState => ({
    exclusions: [],
    isSubmitting: false,
    lastDecision: null,
    lastCraving: "",
    ticketSerial: "",
    ticketTime: "",
    quotaRemaining: 10,
    quotaLimit: 10,
    duelOpen: false,
    duelContenders: [],
    duelWinner: null,
    blindBoxOpen: false,
    shareOpen: false,
    settingsOpen: false,
    welcomeOpen: false,
  }),
  actions: {
    setSubmitting(ctx, isSubmitting: boolean) {
      ctx.set((prev) => ({ ...prev, isSubmitting }))
    },
    setQuota(ctx, remaining: number, limit: number) {
      ctx.set((prev) => ({ ...prev, quotaRemaining: remaining, quotaLimit: limit }))
    },
    setDecision(
      ctx,
      decision: DecisionResponse | null,
      craving = "",
      serial = "",
      timeStr = ""
    ) {
      ctx.set((prev) => ({
        ...prev,
        lastDecision: decision,
        lastCraving: decision ? craving : "",
        ticketSerial: decision ? serial : "",
        ticketTime: decision ? timeStr : "",
      }))
    },
    addExclusion(ctx, name: string) {
      const cleaned = name.trim()
      if (!cleaned) return
      ctx.set((prev) =>
        prev.exclusions.includes(cleaned)
          ? prev
          : { ...prev, exclusions: [...prev.exclusions, cleaned] }
      )
    },
    removeExclusion(ctx, name: string) {
      ctx.set((prev) => ({
        ...prev,
        exclusions: prev.exclusions.filter((item) => item !== name),
      }))
    },
    openDuel(ctx, contenders: readonly string[], winner: string | null) {
      ctx.set((prev) => ({
        ...prev,
        duelOpen: true,
        duelContenders: [...contenders],
        duelWinner: winner,
      }))
    },
    closeDuel(ctx) {
      ctx.set((prev) => ({ ...prev, duelOpen: false }))
    },
    openBlindBox(ctx) {
      ctx.set((prev) => ({ ...prev, blindBoxOpen: true }))
    },
    closeBlindBox(ctx) {
      ctx.set((prev) => ({ ...prev, blindBoxOpen: false }))
    },
    openShare(ctx) {
      ctx.set((prev) => ({ ...prev, shareOpen: true }))
    },
    closeShare(ctx) {
      ctx.set((prev) => ({ ...prev, shareOpen: false }))
    },
    setSettingsOpen(ctx, open: boolean) {
      ctx.set((prev) => ({ ...prev, settingsOpen: open }))
    },
    openWelcome(ctx) {
      ctx.set((prev) => ({ ...prev, welcomeOpen: true }))
    },
    closeWelcome(ctx) {
      ctx.set((prev) => ({ ...prev, welcomeOpen: false }))
    },
  },
})

export type ForkCastDataStoreInstance = ReturnType<typeof forkCastDataStore.create>
