import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react"
import { toast } from "sonner"
import type { Translator } from "@orahako/sdk"
import { useHaptics } from "@orahako/ui-primitives"
import { isValidServerUrl } from "./api"
import type { ForkCastDictionary } from "./dictionary"
import {
  CANDIDATE_POOL_CAP,
  DEFAULT_SERVER_URL,
  detectGatewayPreset,
  GATEWAY_PRESET_URLS,
  GATEWAY_URL_DEFAULT_DISPLAY,
  HISTORY_WINDOW_OPTIONS,
  toStoredGatewayUrl,
  type GatewayPresetId,
} from "./meta"
import type { SettingsPanelActions } from "./settings-panel"
import type { ForkCastDataState, ForkCastSecretState } from "./store"
import type { DecisionModelId, HistoryEntry } from "./types"

interface SettingsModalProps {
  readonly open: boolean
  readonly data: ForkCastDataState
  readonly secrets: ForkCastSecretState
  readonly quotaRemaining: number
  readonly quotaLimit: number
  readonly actions: SettingsPanelActions
  readonly t: Translator<ForkCastDictionary>
  readonly onClose: () => void
}

export function SettingsModal({
  open,
  data,
  secrets,
  quotaRemaining,
  quotaLimit,
  actions,
  t,
  onClose,
}: SettingsModalProps): ReactNode {
  const performHaptic = useHaptics()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const gatewayInputRef = useRef<HTMLInputElement | null>(null)
  const customHourInputRef = useRef<HTMLInputElement | null>(null)
  const [newCandidate, setNewCandidate] = useState("")
  const [showKey, setShowKey] = useState(false)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [apiKeyDraft, setApiKeyDraft] = useState(secrets.apiKey)
  const [gatewayMode, setGatewayMode] = useState<GatewayPresetId>(() =>
    detectGatewayPreset(secrets.gatewayBaseUrl)
  )
  const [gatewayDraft, setGatewayDraft] = useState(() =>
    secrets.gatewayBaseUrl.trim() ? secrets.gatewayBaseUrl : GATEWAY_URL_DEFAULT_DISPLAY
  )
  const [serverDraft, setServerDraft] = useState(data.serverUrl)
  const [customHourActive, setCustomHourActive] = useState(
    () => !HISTORY_WINDOW_OPTIONS.includes(data.historyWindowHours as 24 | 48 | 72 | 168)
  )
  const [customHourDraft, setCustomHourDraft] = useState(() => String(data.historyWindowHours))

  useEffect(() => {
    if (open) {
      const detected = detectGatewayPreset(secrets.gatewayBaseUrl)
      setApiKeyDraft(secrets.apiKey)
      setGatewayMode(detected)
      setGatewayDraft(
        detected === "default" ? GATEWAY_URL_DEFAULT_DISPLAY : secrets.gatewayBaseUrl
      )
      setServerDraft(data.serverUrl)
      const isPresetHour = HISTORY_WINDOW_OPTIONS.includes(
        data.historyWindowHours as 24 | 48 | 72 | 168
      )
      setCustomHourActive(!isPresetHour)
      setCustomHourDraft(String(data.historyWindowHours))
    }
  }, [open, secrets.apiKey, secrets.gatewayBaseUrl, data.serverUrl, data.historyWindowHours])

  if (!open) return null

  const isGemini = data.model.startsWith("gemini")
  const isD1 = data.model.startsWith("d1")
  const hasByok = Boolean(apiKeyDraft.trim())

  const commitCustomHours = (): number | null => {
    if (!customHourActive) return null
    const parsed = Math.floor(Number(customHourDraft))
    if (!Number.isFinite(parsed) || parsed < 1) {
      const clamped = 1
      setCustomHourDraft(String(clamped))
      actions.setHistoryWindowHours(clamped)
      return clamped
    }
    const clamped = Math.min(8760, parsed)
    setCustomHourDraft(String(clamped))
    actions.setHistoryWindowHours(clamped)
    return clamped
  }

  const commitInputs = (): boolean => {
    if (!isValidServerUrl(serverDraft)) {
      performHaptic("reject")
      toast.error(t("toast.serverInvalid"))
      return false
    }
    commitCustomHours()
    const storedGateway = toStoredGatewayUrl(gatewayDraft, gatewayMode)
    actions.setSecrets(apiKeyDraft, storedGateway)
    actions.setServerUrl(serverDraft)
    return true
  }

  const handleSaveAndClose = () => {
    if (!commitInputs()) return
    performHaptic("confirm")
    toast.success(t("settings.done"))
    void actions.refreshQuota()
    onClose()
  }

  const handleAddCandidate = () => {
    const result = actions.addCandidate(newCandidate)
    if (result === "added") {
      performHaptic("tap")
      toast.success(t("toast.candidateAdded", { name: newCandidate.trim() }))
      setNewCandidate("")
    } else if (result === "duplicate") {
      toast.info(t("toast.candidateDuplicate"))
    } else if (result === "full") {
      performHaptic("reject")
      toast.error(t("toast.candidateFull", { cap: CANDIDATE_POOL_CAP }))
    }
  }

  const handleSwitchModel = (model: DecisionModelId) => {
    performHaptic("segmentTick")
    actions.setModel(model)
  }

  const handleSetHistoryHours = (hours: number) => {
    performHaptic("segmentTick")
    setCustomHourActive(false)
    setCustomHourDraft(String(hours))
    actions.setHistoryWindowHours(hours)
  }

  const handleSelectGatewayPreset = (preset: GatewayPresetId) => {
    performHaptic("segmentTick")
    setGatewayMode(preset)
    if (preset === "custom") {
      if (gatewayDraft === GATEWAY_URL_DEFAULT_DISPLAY) {
        setGatewayDraft("")
      }
      setTimeout(() => gatewayInputRef.current?.focus(), 0)
      return
    }
    const displayUrl = GATEWAY_PRESET_URLS[preset]
    setGatewayDraft(displayUrl)
    actions.setSecrets(apiKeyDraft, toStoredGatewayUrl(displayUrl, preset))
  }

  const handleExport = () => {
    const backup = {
      api_key: apiKeyDraft,
      base_url: gatewayDraft,
      server_url: serverDraft,
      candidates: data.candidates,
      history: data.history,
      exported_at: new Date().toISOString(),
    }
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `chilema_backup_${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
    performHaptic("confirm")
    toast.success(t("toast.backupExported"))
  }

  const handleImportChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result ?? "")) as {
          candidates?: unknown
          history?: unknown
          server_url?: unknown
          history_window_hours?: unknown
          api_key?: unknown
          base_url?: unknown
        }
        actions.importBackup({
          candidates: Array.isArray(parsed.candidates)
            ? parsed.candidates.filter((item): item is string => typeof item === "string" && !!item.trim())
            : undefined,
          history: Array.isArray(parsed.history) ? (parsed.history as HistoryEntry[]) : undefined,
          serverUrl: typeof parsed.server_url === "string" ? parsed.server_url : undefined,
          historyWindowHours:
            typeof parsed.history_window_hours === "number"
              ? parsed.history_window_hours
              : undefined,
        })
        if (typeof parsed.api_key === "string" || typeof parsed.base_url === "string") {
          const nextKey = typeof parsed.api_key === "string" ? parsed.api_key : apiKeyDraft
          const nextUrl = typeof parsed.base_url === "string" ? parsed.base_url : gatewayDraft
          setApiKeyDraft(nextKey)
          setGatewayDraft(nextUrl)
          actions.setSecrets(nextKey, nextUrl)
        }
        performHaptic("confirm")
        toast.success(t("toast.backupImported"))
      } catch {
        performHaptic("reject")
        toast.error(t("toast.backupInvalid"))
      }
    }
    reader.readAsText(file)
  }

  const recentLogs = [...data.history].slice(-8).reverse()

  return (
    <div
      className="fc-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleSaveAndClose()
      }}
    >
      <div className="fc-modal-box fc-modal-ledger">
        <div className="fc-modal-head">
          <span className="fc-modal-title-text">{t("settings.title")}</span>
          <button type="button" className="fc-modal-close" onClick={handleSaveAndClose}>
            ✕
          </button>
        </div>

        <div className="fc-modal-content">
          {actions.openIntro && (
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                type="button"
                className="fc-quick-tag"
                onClick={() => {
                  performHaptic("tap")
                  actions.openIntro?.()
                }}
              >
                {t("settings.openIntro")}
              </button>
            </div>
          )}

          {/* GROUP 1: MODEL & API KEY */}
          <div className="fc-settings-group">
            <div className="fc-settings-group-header">
              <span className="fc-settings-title">{t("settings.sectionEngine")}</span>
              <span
                style={{
                  fontSize: "11px",
                  fontWeight: 700,
                  color: hasByok || quotaRemaining > 0 ? "#1B6841" : "#B8271B",
                }}
              >
                {hasByok
                  ? t("status.keyActive")
                  : quotaRemaining > 0
                    ? t("status.keyFreeReady", { remaining: quotaRemaining, limit: quotaLimit })
                    : t("status.keyFreeExhausted")}
              </span>
            </div>
            <p style={{ fontSize: "11.5px", color: "#6B5842", lineHeight: 1.45 }}>
              {t("settings.engineDesc")}
            </p>

            <div style={{ display: "flex", gap: "6px" }}>
              <button
                type="button"
                className={`fc-quick-tag${isGemini ? " fc-model-tab-active" : ""}`}
                style={{ flex: 1, textAlign: "center" }}
                onClick={() => handleSwitchModel("gemini-decision-1")}
              >
                {t("settings.modelGemini")}
              </button>
              <button
                type="button"
                className={`fc-quick-tag${!isGemini && !isD1 ? " fc-model-tab-active" : ""}`}
                style={{ flex: 1, textAlign: "center" }}
                onClick={() => handleSwitchModel("jev-latest")}
              >
                {t("settings.modelJev")}
              </button>
              <button
                type="button"
                className={`fc-quick-tag${isD1 ? " fc-model-tab-active" : ""}`}
                style={{ flex: 1, textAlign: "center" }}
                onClick={() => handleSwitchModel("d1:free")}
              >
                {t("settings.modelD1")}
              </button>
            </div>

            <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
              <input
                type={showKey ? "text" : "password"}
                className="fc-input-clean"
                value={apiKeyDraft}
                onChange={(e) => setApiKeyDraft(e.target.value)}
                placeholder={t("settings.apiKeyPlaceholder")}
              />
              <button
                type="button"
                className="fc-btn-ledger-secondary"
                onClick={() => {
                  performHaptic("tap")
                  setShowKey((prev) => !prev)
                }}
              >
                {showKey ? t("settings.hideKey") : t("settings.showKey")}
              </button>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: "11px",
                  color: "#6B5842",
                }}
              >
                <span>{t("settings.gatewayLabel")}</span>
                <button
                  type="button"
                  style={{
                    background: "none",
                    border: "none",
                    color: "#8A5D16",
                    fontSize: "11px",
                    cursor: "pointer",
                    fontWeight: 700,
                  }}
                  onClick={() => setShowAdvanced((prev) => !prev)}
                >
                  {showAdvanced ? t("settings.advancedCollapse") : t("settings.advancedToggle")}
                </button>
              </div>
              {showAdvanced && (
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                  <input
                    ref={gatewayInputRef}
                    type="text"
                    className="fc-input-clean"
                    readOnly={gatewayMode !== "custom"}
                    value={gatewayDraft}
                    onChange={(e) => {
                      setGatewayMode("custom")
                      setGatewayDraft(e.target.value)
                    }}
                    placeholder={t("settings.gatewayPlaceholder")}
                  />
                  <div className="fc-gateway-chip-row">
                    {(
                      [
                        { id: "default", label: t("settings.gatewayDefault") },
                        { id: "jev", label: t("settings.gatewayJev") },
                        { id: "gemini", label: t("settings.gatewayGemini") },
                        { id: "d1", label: t("settings.gatewayD1") },
                        { id: "custom", label: t("settings.gatewayCustom") },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`fc-history-chip fc-choice-chip${gatewayMode === opt.id ? " active" : ""}`}
                        onClick={() => handleSelectGatewayPreset(opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="fc-add-row">
                    <input
                      type="text"
                      className="fc-input-clean"
                      value={serverDraft}
                      onChange={(e) => setServerDraft(e.target.value)}
                      placeholder={t("settings.serverUrlPlaceholder")}
                    />
                    {serverDraft !== DEFAULT_SERVER_URL && (
                      <button
                        type="button"
                        className="fc-quick-tag"
                        onClick={() => setServerDraft(DEFAULT_SERVER_URL)}
                      >
                        {t("settings.serverUrlReset")}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* GROUP 2: HISTORY WINDOW */}
          <div className="fc-settings-group">
            <div className="fc-settings-group-header">
              <span className="fc-settings-title">{t("settings.historyWindowTitle")}</span>
              <span style={{ fontSize: "11px", fontWeight: 700, color: "#172B22" }}>
                {data.historyWindowHours} {t("settings.windowCustomUnit")}
              </span>
            </div>
            <p style={{ fontSize: "11.5px", color: "#6B5842", lineHeight: 1.45 }}>
              {t("settings.historyWindowDesc")}
            </p>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              {HISTORY_WINDOW_OPTIONS.map((hours) => (
                <button
                  key={hours}
                  type="button"
                  className={`fc-history-chip${!customHourActive && data.historyWindowHours === hours ? " active" : ""}`}
                  onClick={() => handleSetHistoryHours(hours)}
                >
                  {t(`settings.window${hours}` as const)}
                </button>
              ))}
              <button
                type="button"
                className={`fc-history-chip${customHourActive ? " active" : ""}`}
                onClick={() => {
                  performHaptic("segmentTick")
                  setCustomHourActive(true)
                  setCustomHourDraft(String(data.historyWindowHours))
                  setTimeout(() => customHourInputRef.current?.focus(), 0)
                }}
              >
                {t("settings.windowCustom")}
              </button>
            </div>
            {customHourActive && (
              <div className="fc-custom-hour-row">
                <input
                  ref={customHourInputRef}
                  type="number"
                  min={1}
                  max={8760}
                  step={1}
                  inputMode="numeric"
                  className="fc-input-clean fc-custom-hour-input"
                  value={customHourDraft}
                  placeholder={t("settings.windowCustomPlaceholder")}
                  onChange={(e) => {
                    const next = e.target.value
                    setCustomHourDraft(next)
                    const parsed = Math.floor(Number(next))
                    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 8760) {
                      actions.setHistoryWindowHours(parsed)
                    }
                  }}
                  onBlur={() => commitCustomHours()}
                />
                <span className="fc-custom-hour-unit">{t("settings.windowCustomUnit")}</span>
              </div>
            )}
          </div>

          {/* GROUP 3: CANDIDATE POOL */}
          <div className="fc-settings-group">
            <div className="fc-settings-group-header">
              <span className="fc-settings-title">{t("settings.sectionPool")}</span>
              <span style={{ fontSize: "11px", fontWeight: 700, color: "#6B5842" }}>
                {t("status.poolCount", { count: data.candidates.length })}
              </span>
            </div>
            <div className="fc-add-row">
              <input
                type="text"
                className="fc-input-clean"
                value={newCandidate}
                onChange={(e) => setNewCandidate(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    handleAddCandidate()
                  }
                }}
                placeholder={t("settings.poolPlaceholder")}
              />
              <button type="button" className="fc-btn-add" onClick={handleAddCandidate}>
                {t("settings.poolAdd")}
              </button>
            </div>
            <div className="fc-chip-grid">
              {data.candidates.map((dish) => (
                <div key={dish} className="fc-candidate-chip">
                  <span
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {dish}
                  </span>
                  <button
                    type="button"
                    aria-label={dish}
                    onClick={() => {
                      performHaptic("tap")
                      actions.removeCandidate(dish)
                      toast.success(t("toast.candidateRemoved", { name: dish }))
                    }}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                type="button"
                style={{
                  background: "none",
                  border: "none",
                  color: "#6B5842",
                  fontSize: "11px",
                  cursor: "pointer",
                }}
                onClick={() => {
                  performHaptic("confirm")
                  actions.resetCandidates()
                  toast.success(t("toast.candidateReset"))
                }}
              >
                {t("settings.poolReset")}
              </button>
            </div>
          </div>

          {/* GROUP 4: RECENT HISTORY */}
          <div className="fc-settings-group">
            <div className="fc-settings-group-header">
              <span className="fc-settings-title">{t("settings.sectionHistory")}</span>
              {data.history.length > 0 && (
                <button
                  type="button"
                  style={{
                    background: "none",
                    border: "none",
                    color: "#B8271B",
                    fontSize: "11px",
                    cursor: "pointer",
                    fontWeight: 700,
                  }}
                  onClick={() => {
                    performHaptic("tap")
                    actions.clearHistory()
                    toast.success(t("toast.historyCleared"))
                  }}
                >
                  {t("settings.historyClear")}
                </button>
              )}
            </div>
            <div
              style={{
                fontSize: "11.5px",
                color: "#6B5842",
                maxHeight: "92px",
                overflowY: "auto",
                display: "flex",
                flexDirection: "column",
                gap: "4px",
              }}
            >
              {recentLogs.length === 0 ? (
                <div style={{ padding: "6px 0", color: "#8A765E" }}>
                  {t("settings.historyEmpty")}
                </div>
              ) : (
                recentLogs.map((entry) => (
                  <div
                    key={entry.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      padding: "3px 0",
                      borderBottom: "1px dashed rgba(140, 108, 68, 0.3)",
                    }}
                  >
                    <span style={{ fontWeight: 700, color: "#231911" }}>{entry.candidate}</span>
                    <span style={{ fontSize: "10px", color: "#8A765E" }}>
                      {entry.timestamp.slice(5, 16).replace("T", " ")}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* GROUP 5: BACKUP & SAVE */}
          <div style={{ display: "flex", flexDirection: "column", gap: "10px", paddingTop: "6px" }}>
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                className="fc-btn-ledger-secondary"
                style={{ flex: 1 }}
                onClick={handleExport}
              >
                {t("settings.exportJson")}
              </button>
              <button
                type="button"
                className="fc-btn-ledger-secondary"
                style={{ flex: 1 }}
                onClick={() => fileInputRef.current?.click()}
              >
                {t("settings.importJson")}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                style={{ display: "none" }}
                onChange={handleImportChange}
              />
            </div>

            <button
              type="button"
              className="fc-btn-eat"
              style={{ width: "100%", height: "50px", fontSize: "15px", fontWeight: 800, flex: "none" }}
              onClick={handleSaveAndClose}
            >
              {t("settings.done")}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
