import {
  Component,
  StrictMode,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ErrorInfo,
  type ReactNode,
} from "react"
import { createRoot } from "react-dom/client"
import { Toaster, toast } from "sonner"
import "@fork-cast/shared/machine.css"
import {
  buildTicketStampMeta,
  CANDIDATE_POOL_CAP,
  createFetchHttpSend,
  createTranslator,
  DEFAULT_PRESET_CANDIDATES,
  fetchQuotaStatus,
  ForkCastApiError,
  ForkCastPlatformProvider,
  ForkCastView,
  generateDeviceId,
  getRecentHistoryForApi,
  MAX_HISTORY_ENTRIES,
  normalizeDuelPair,
  requestDecision,
  type AddCandidateResult,
  type BackupImportPayload,
  type DecisionModelId,
  type DecisionResponse,
  type ForkCastDataState,
  type ForkCastPlatformAdapter,
  type ForkCastSecretState,
  type ForkCastSessionState,
  type HistoryEntry,
} from "@fork-cast/shared"
import { playWebHaptic } from "./audio"
import "./web.css"

const LS_KEYS = {
  deviceId: "chilema_device_id",
  apiKey: "chilema_api_key",
  baseUrl: "chilema_base_url",
  model: "chilema_model",
  historyHours: "chilema_history_hours",
  candidates: "chilema_candidates",
  history: "chilema_history",
  welcomeSeen: "chilema_welcome_seen",
} as const

interface RootErrorBoundaryProps {
  readonly children: ReactNode
}

interface RootErrorBoundaryState {
  readonly hasError: boolean
}

class RootErrorBoundary extends Component<RootErrorBoundaryProps, RootErrorBoundaryState> {
  state: RootErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): RootErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Fork-Cast web root render error", error, info.componentStack)
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: "100dvh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "24px",
            background: "#130c07",
            color: "#F4E7C8",
            textAlign: "center",
            lineHeight: 1.6,
          }}
        >
          <div style={{ maxWidth: "420px" }}>
            <div style={{ fontSize: "18px", fontWeight: 800, marginBottom: "8px" }}>吃了么</div>
            <div>页面暂时无法显示，请刷新重试。</div>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

function safeGetItem(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function safeSetItem(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Ignore storage errors (private mode / restricted WebView / quota exceeded)
  }
}

function loadInitialData(): ForkCastDataState {
  let deviceId = safeGetItem(LS_KEYS.deviceId) || ""
  if (!deviceId) {
    deviceId = generateDeviceId()
    safeSetItem(LS_KEYS.deviceId, deviceId)
  }
  const rawModel = (safeGetItem(LS_KEYS.model) || "gemini-decision-1").trim()
  const model: DecisionModelId =
    rawModel === "jev-latest" || rawModel === "d1:free" ? rawModel : "gemini-decision-1"

  const rawHours = parseInt(safeGetItem(LS_KEYS.historyHours) || "48", 10)
  const historyWindowHours =
    Number.isFinite(rawHours) && rawHours >= 1 && rawHours <= 8760 ? rawHours : 48

  let candidates: string[] = [...DEFAULT_PRESET_CANDIDATES]
  try {
    const parsed = JSON.parse(safeGetItem(LS_KEYS.candidates) || "null") as unknown
    if (Array.isArray(parsed) && parsed.length > 0) {
      candidates = parsed
        .map((x) => String(x).trim())
        .filter(Boolean)
        .slice(0, CANDIDATE_POOL_CAP)
    }
  } catch {
    // Use preset defaults
  }

  let history: HistoryEntry[] = []
  try {
    const parsed = JSON.parse(safeGetItem(LS_KEYS.history) || "[]") as unknown
    if (Array.isArray(parsed)) {
      history = (parsed as HistoryEntry[]).slice(-MAX_HISTORY_ENTRIES)
    }
  } catch {
    history = []
  }

  return {
    deviceId,
    serverUrl: "", // Web client calls same-origin Go backend
    model,
    historyWindowHours,
    welcomeSeen: safeGetItem(LS_KEYS.welcomeSeen) === "1",
    candidates,
    history,
  }
}

function loadInitialSecrets(): ForkCastSecretState {
  return {
    apiKey: (safeGetItem(LS_KEYS.apiKey) || "").trim(),
    gatewayBaseUrl: (safeGetItem(LS_KEYS.baseUrl) || "").trim(),
  }
}

function WebApp() {
  const httpSend = useMemo(() => createFetchHttpSend(), [])
  const locale = useMemo(() => {
    const lang = (navigator.language || "zh").toLowerCase()
    return lang.startsWith("en") ? "en" : "zh"
  }, [])
  const t = useMemo(() => createTranslator(locale), [locale])

  const [data, setData] = useState<ForkCastDataState>(() => loadInitialData())
  const [secrets, setSecrets] = useState<ForkCastSecretState>(() => loadInitialSecrets())
  const [session, setSession] = useState<ForkCastSessionState>({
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
  })
  const isSharedLanding = useMemo(() => {
    const params = new URLSearchParams(window.location.search)
    return params.get("share") === "1" && Boolean((params.get("dish") || "").trim())
  }, [])
  const [sharedBanner, setSharedBanner] = useState<{ dish: string; quote: string } | null>(null)

  const adapter = useMemo<ForkCastPlatformAdapter>(
    () => ({
      performHaptic: playWebHaptic,
      notify: (kind, message) => {
        if (kind === "success") toast.success(message)
        else if (kind === "error") toast.error(message)
        else toast.info(message)
      },
    }),
    []
  )

  // Persist data & secrets to localStorage
  useEffect(() => {
    safeSetItem(LS_KEYS.deviceId, data.deviceId)
    safeSetItem(LS_KEYS.model, data.model)
    safeSetItem(LS_KEYS.historyHours, String(data.historyWindowHours))
    safeSetItem(LS_KEYS.candidates, JSON.stringify(data.candidates))
    safeSetItem(LS_KEYS.history, JSON.stringify(data.history))
    safeSetItem(LS_KEYS.welcomeSeen, data.welcomeSeen ? "1" : "0")
  }, [data])

  useEffect(() => {
    safeSetItem(LS_KEYS.apiKey, secrets.apiKey)
    safeSetItem(LS_KEYS.baseUrl, secrets.gatewayBaseUrl)
  }, [secrets])

  const refreshQuota = useCallback(async () => {
    if (secrets.apiKey.trim()) return
    try {
      const q = await fetchQuotaStatus(httpSend, "", data.deviceId, "web")
      setSession((prev) => ({
        ...prev,
        quotaRemaining: q.remaining,
        quotaLimit: q.limit,
      }))
    } catch {
      // Keep cached display when offline
    }
  }, [data.deviceId, httpSend, secrets.apiKey])

  useEffect(() => {
    void refreshQuota()
  }, [refreshQuota])

  // Safe React-rendered URL share preview (zero innerHTML / zero XSS)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get("share") === "1") {
      const dish = (params.get("dish") || "").trim().slice(0, 64)
      const quote = (params.get("quote") || "").trim().slice(0, 160)
      if (dish) {
        setSharedBanner({ dish, quote })
        const { serial, timeStr } = buildTicketStampMeta()
        setSession((prev) => ({
          ...prev,
          lastDecision: {
            verdict: "decisive_pick",
            primary: dish,
            alternatives: [],
            message: quote || t("sharedBanner.defaultQuote"),
            probabilities: { [dish]: 0.94 },
            confidence: 0.94,
            auto_logged: false,
          },
          ticketSerial: serial,
          ticketTime: timeStr,
        }))
      }
    }
  }, [t])

  const submitDecision = useCallback(
    async (craving: string): Promise<boolean> => {
      if (data.candidates.length === 0) {
        playWebHaptic("reject")
        toast.info(t("toast.poolEmpty"))
        setSession((prev) => ({ ...prev, settingsOpen: true }))
        return false
      }
      const hasByok = Boolean(secrets.apiKey.trim())
      if (!hasByok && session.quotaRemaining <= 0) {
        playWebHaptic("reject")
        toast.error(t("toast.quotaExhausted"))
        setSession((prev) => ({ ...prev, settingsOpen: true }))
        return false
      }

      setSession((prev) => ({ ...prev, isSubmitting: true }))
      try {
        const result = await requestDecision(
          httpSend,
          "",
          {
            craving,
            exclusions: session.exclusions,
            candidates: data.candidates,
            recent_history: getRecentHistoryForApi(data.history, data.historyWindowHours),
            api_key: secrets.apiKey.trim() || null,
            base_url: secrets.gatewayBaseUrl.trim() || null,
            model: hasByok ? data.model : "gemini-decision-1",
            device_id: data.deviceId,
            history_window_hours: data.historyWindowHours,
          },
          "web"
        )

        if (result.auto_logged && result.history_entry) {
          setData((prev) => ({
            ...prev,
            history: [...prev.history, result.history_entry!].slice(-MAX_HISTORY_ENTRIES),
          }))
        }

        const { serial, timeStr } = buildTicketStampMeta()
        setSession((prev) => {
          const nextQuotaRem =
            typeof result.quota_remaining === "number"
              ? result.quota_remaining
              : prev.quotaRemaining
          const nextQuotaLim =
            typeof result.quota_limit === "number" ? result.quota_limit : prev.quotaLimit
          if (result.verdict === "dilemma_duel") {
            const pair = normalizeDuelPair(result.alternatives, result.primary)
            const winner =
              result.primary && pair.includes(result.primary) ? result.primary : pair[0]
            return {
              ...prev,
              quotaRemaining: nextQuotaRem,
              quotaLimit: nextQuotaLim,
              lastDecision: result,
              lastCraving: craving,
              ticketSerial: serial,
              ticketTime: timeStr,
              duelOpen: true,
              duelContenders: [...pair],
              duelWinner: winner,
            }
          }
          return {
            ...prev,
            quotaRemaining: nextQuotaRem,
            quotaLimit: nextQuotaLim,
            lastDecision: result,
            lastCraving: craving,
            ticketSerial: serial,
            ticketTime: timeStr,
          }
        })
        playWebHaptic("confirm")
        return true
      } catch (err) {
        playWebHaptic("reject")
        if (err instanceof ForkCastApiError && err.code === "quota_exhausted") {
          setSession((prev) => ({ ...prev, quotaRemaining: 0, settingsOpen: true }))
          toast.error(err.message || t("toast.quotaExhausted"))
          return false
        }
        const reason = err instanceof Error ? err.message : "Unknown error"
        toast.error(t("toast.requestFailed", { reason }))
        return false
      } finally {
        setSession((prev) => ({ ...prev, isSubmitting: false }))
      }
    },
    [data, httpSend, secrets, session.exclusions, session.quotaRemaining, t]
  )

  const addCandidate = useCallback(
    (rawName: string): AddCandidateResult => {
      const name = rawName.trim()
      if (!name) return "empty"
      if (data.candidates.includes(name)) return "duplicate"
      if (data.candidates.length >= CANDIDATE_POOL_CAP) return "full"
      setData((prev) => ({ ...prev, candidates: [...prev.candidates, name] }))
      return "added"
    },
    [data.candidates]
  )

  const copyShareText = useCallback(
    async (decision: DecisionResponse) => {
      const dish =
        decision.primary ??
        (decision.verdict === "impasse" ? t("ticket.dishImpasse") : t("ticket.dishIndifference"))
      const params = new URLSearchParams({ share: "1", dish })
      if (decision.message) params.set("quote", decision.message.slice(0, 160))
      const url = `${window.location.origin}/?${params.toString()}`
      try {
        await navigator.clipboard.writeText(url)
        toast.success(t("toast.copied"))
      } catch {
        toast.error(t("toast.copyFailed"))
      }
    },
    [t]
  )

  const settingsActions = useMemo(
    () => ({
      addCandidate,
      removeCandidate: (name: string) =>
        setData((prev) => ({
          ...prev,
          candidates: prev.candidates.filter((item) => item !== name),
        })),
      resetCandidates: () =>
        setData((prev) => ({ ...prev, candidates: [...DEFAULT_PRESET_CANDIDATES] })),
      setHistoryWindowHours: (hours: number) => {
        const clamped = Math.max(1, Math.min(8760, Math.floor(hours)))
        setData((prev) => ({ ...prev, historyWindowHours: clamped }))
      },
      clearHistory: () => setData((prev) => ({ ...prev, history: [] })),
      setModel: (model: DecisionModelId) => setData((prev) => ({ ...prev, model })),
      setServerUrl: () => {},
      setSecrets: (apiKey: string, gatewayBaseUrl: string) =>
        setSecrets({ apiKey: apiKey.trim(), gatewayBaseUrl: gatewayBaseUrl.trim() }),
      importBackup: (payload: BackupImportPayload) => {
        setData((prev) => ({
          ...prev,
          ...(payload.candidates && payload.candidates.length > 0
            ? { candidates: payload.candidates.slice(0, CANDIDATE_POOL_CAP) }
            : {}),
          ...(payload.history ? { history: payload.history.slice(-MAX_HISTORY_ENTRIES) } : {}),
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
      refreshQuota,
    }),
    [addCandidate, refreshQuota]
  )

  const topBannerNode = sharedBanner ? (
    <div className="fc-shared-banner">
      <div className="fc-shared-banner-title">
        {t("sharedBanner.title", { dish: sharedBanner.dish })}
      </div>
      <div className="fc-shared-banner-desc">
        {t("sharedBanner.desc", {
          quote: sharedBanner.quote || t("sharedBanner.defaultQuote"),
        })}
      </div>
      <div className="fc-shared-banner-actions">
        <button
          type="button"
          className="fc-btn-eat"
          style={{ flex: 1, height: "38px", fontSize: "12.5px" }}
          onClick={() => {
            const entry: HistoryEntry = {
              id: `shared_${Date.now()}`,
              timestamp: new Date().toISOString(),
              candidate: sharedBanner.dish,
              verdict_type: "decisive_pick",
              craving: sharedBanner.quote,
            }
            setData((prev) => ({
              ...prev,
              history: [...prev.history, entry].slice(-MAX_HISTORY_ENTRIES),
            }))
            playWebHaptic("confirm")
            toast.success(t("toast.sharedAdopted", { name: sharedBanner.dish }))
          }}
        >
          {t("sharedBanner.adopt")}
        </button>
        <button
          type="button"
          className="fc-btn-share-ticket"
          style={{ flex: 1, height: "38px", fontSize: "12.5px" }}
          onClick={() => setSharedBanner(null)}
        >
          {t("sharedBanner.dismiss")}
        </button>
      </div>
    </div>
  ) : undefined

  return (
    <ForkCastPlatformProvider adapter={adapter}>
      <Toaster
        position="bottom-center"
        visibleToasts={2}
        duration={2400}
        richColors
        offset={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 20px)" }}
        mobileOffset={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 16px)" }}
      />
      <ForkCastView
        data={data}
        secrets={secrets}
        session={session}
        hydrated
        t={t}
        iconUrl="/apple-touch-icon.png"
        shareOrigin={window.location.origin}
        showServerUrlEditor={false}
        suppressAutoWelcome={isSharedLanding}
        topBanner={topBannerNode}
        submitDecision={submitDecision}
        acceptDish={() => setSession((prev) => ({ ...prev, lastDecision: null }))}
        revokeDish={(dish) => {
          setData((prev) => ({ ...prev, history: prev.history.slice(0, -1) }))
          setSession((prev) => ({
            ...prev,
            lastDecision: null,
            exclusions: prev.exclusions.includes(dish)
              ? prev.exclusions
              : [...prev.exclusions, dish],
          }))
        }}
        copyShareText={copyShareText}
        openBlindBox={() => setSession((prev) => ({ ...prev, blindBoxOpen: true }))}
        closeBlindBox={() => setSession((prev) => ({ ...prev, blindBoxOpen: false }))}
        openDuel={() => {
          const current = session.lastDecision
          if (!current) return
          const pair = normalizeDuelPair(current.alternatives, current.primary)
          const winner =
            current.primary && pair.includes(current.primary) ? current.primary : pair[0]
          setSession((prev) => ({
            ...prev,
            duelOpen: true,
            duelContenders: [...pair],
            duelWinner: winner,
          }))
        }}
        closeDuel={() => setSession((prev) => ({ ...prev, duelOpen: false }))}
        openShare={() => setSession((prev) => ({ ...prev, shareOpen: true }))}
        closeShare={() => setSession((prev) => ({ ...prev, shareOpen: false }))}
        openSettings={() => setSession((prev) => ({ ...prev, settingsOpen: true }))}
        closeSettings={() => setSession((prev) => ({ ...prev, settingsOpen: false }))}
        openWelcome={() => setSession((prev) => ({ ...prev, welcomeOpen: true }))}
        closeWelcome={() => {
          setData((prev) => ({ ...prev, welcomeSeen: true }))
          setSession((prev) => ({ ...prev, welcomeOpen: false }))
        }}
        setCandidates={(list) =>
          setData((prev) => ({
            ...prev,
            candidates: list.slice(0, CANDIDATE_POOL_CAP),
          }))
        }
        restoreExclusion={(dish) =>
          setSession((prev) => ({
            ...prev,
            exclusions: prev.exclusions.filter((x) => x !== dish),
          }))
        }
        settingsActions={settingsActions}
      />
    </ForkCastPlatformProvider>
  )
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RootErrorBoundary>
      <WebApp />
    </RootErrorBoundary>
  </StrictMode>
)
