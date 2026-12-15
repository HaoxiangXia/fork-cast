import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react"
import { BookOpen, Download, Eye, EyeOff, Plus, RotateCcw, Trash2, Upload, X } from "lucide-react"
import { toast } from "sonner"
import type { Translator } from "@orahako/sdk"
import {
  Badge,
  Button,
  GroupedList,
  GroupedListItem,
  Input,
  ResponsiveSelect,
  SettingsSection,
  useHaptics,
} from "@orahako/ui-primitives"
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
import type {
  ForkCastDataState,
  ForkCastSecretState,
} from "./store"
import type { DecisionModelId, HistoryEntry } from "./types"

export interface SettingsPanelActions {
  readonly addCandidate: (name: string) => "added" | "duplicate" | "full" | "empty"
  readonly removeCandidate: (name: string) => void
  readonly resetCandidates: () => void
  readonly setHistoryWindowHours: (hours: number) => void
  readonly clearHistory: () => void
  readonly setModel: (model: DecisionModelId) => void
  readonly setServerUrl: (url: string) => void
  readonly setSecrets: (apiKey: string, gatewayBaseUrl: string) => void
  readonly importBackup: (payload: {
    readonly candidates?: readonly string[]
    readonly history?: readonly HistoryEntry[]
    readonly serverUrl?: string
    readonly historyWindowHours?: number
  }) => void
  readonly refreshQuota: () => Promise<void>
  readonly openIntro?: () => void
}

interface SettingsPanelProps {
  readonly data: ForkCastDataState
  readonly secrets: ForkCastSecretState
  readonly actions: SettingsPanelActions
  readonly t: Translator<ForkCastDictionary>
  readonly nested?: boolean
}

export function SettingsPanel({
  data,
  secrets,
  actions,
  t,
  nested = false,
}: SettingsPanelProps): ReactNode {
  const performHaptic = useHaptics()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const gatewayInputRef = useRef<HTMLInputElement | null>(null)
  const customHourInputRef = useRef<HTMLInputElement | null>(null)
  const [newCandidate, setNewCandidate] = useState("")
  const [showKey, setShowKey] = useState(false)
  const [apiKeyDraft, setApiKeyDraft] = useState(secrets.apiKey)
  const [gatewayMode, setGatewayMode] = useState<GatewayPresetId>(() =>
    detectGatewayPreset(secrets.gatewayBaseUrl)
  )
  const [gatewayDraft, setGatewayDraft] = useState(() =>
    secrets.gatewayBaseUrl.trim() ? secrets.gatewayBaseUrl : GATEWAY_URL_DEFAULT_DISPLAY
  )
  const [serverDraft, setServerDraft] = useState(data.serverUrl)
  const [customHourMode, setCustomHourMode] = useState(
    () => !HISTORY_WINDOW_OPTIONS.includes(data.historyWindowHours as 24 | 48 | 72 | 168)
  )
  const [customHourDraft, setCustomHourDraft] = useState(() => String(data.historyWindowHours))

  useEffect(() => {
    const detected = detectGatewayPreset(secrets.gatewayBaseUrl)
    setApiKeyDraft(secrets.apiKey)
    setGatewayMode(detected)
    setGatewayDraft(detected === "default" ? GATEWAY_URL_DEFAULT_DISPLAY : secrets.gatewayBaseUrl)
  }, [secrets.apiKey, secrets.gatewayBaseUrl])

  useEffect(() => {
    const isPreset = HISTORY_WINDOW_OPTIONS.includes(
      data.historyWindowHours as 24 | 48 | 72 | 168
    )
    setCustomHourMode(!isPreset)
    setCustomHourDraft(String(data.historyWindowHours))
  }, [data.historyWindowHours])

  useEffect(() => {
    setServerDraft(data.serverUrl)
  }, [data.serverUrl])

  const commitCustomHours = () => {
    const parsed = Math.floor(Number(customHourDraft))
    const clamped = Number.isFinite(parsed) ? Math.max(1, Math.min(8760, parsed)) : 48
    setCustomHourDraft(String(clamped))
    actions.setHistoryWindowHours(clamped)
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
    const url = GATEWAY_PRESET_URLS[preset]
    setGatewayDraft(url)
    actions.setSecrets(apiKeyDraft, toStoredGatewayUrl(url, preset))
  }

  const handleAddCandidate = () => {
    const result = actions.addCandidate(newCandidate)
    if (result === "added") {
      performHaptic("tap")
      toast.success(t("toast.candidateAdded", { name: newCandidate.trim() }))
      setNewCandidate("")
    } else if (result === "duplicate") {
      toast.info(t("toast.candidateDuplicate", { name: newCandidate.trim() }))
    } else if (result === "full") {
      performHaptic("reject")
      toast.error(t("toast.candidateFull", { cap: CANDIDATE_POOL_CAP }))
    }
  }

  const handleRemoveCandidate = (name: string) => {
    performHaptic("tap")
    actions.removeCandidate(name)
    toast.success(t("toast.candidateRemoved", { name }))
  }

  const handleResetCandidates = () => {
    performHaptic("confirm")
    actions.resetCandidates()
    toast.success(t("toast.candidateReset"))
  }

  const handleSaveServerUrl = () => {
    if (!isValidServerUrl(serverDraft)) {
      performHaptic("reject")
      toast.error(t("toast.serverInvalid"))
      return
    }
    actions.setServerUrl(serverDraft)
    performHaptic("confirm")
    toast.success(t("toast.serverSaved"))
    void actions.refreshQuota()
  }

  const handleResetServerUrl = () => {
    setServerDraft(DEFAULT_SERVER_URL)
    actions.setServerUrl(DEFAULT_SERVER_URL)
    performHaptic("tap")
    toast.success(t("toast.serverSaved"))
    void actions.refreshQuota()
  }

  const handleExportBackup = () => {
    const backup = {
      server_url: data.serverUrl,
      model: data.model,
      history_window_hours: data.historyWindowHours,
      candidates: data.candidates,
      history: data.history,
      exported_at: new Date().toISOString(),
    }
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(blob)
    const link = document.createElement("a")
    link.href = url
    link.download = `fork-cast-backup-${new Date().toISOString().slice(0, 10)}.json`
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
          actions.setSecrets(
            typeof parsed.api_key === "string" ? parsed.api_key : secrets.apiKey,
            typeof parsed.base_url === "string" ? parsed.base_url : secrets.gatewayBaseUrl
          )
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

  const recentLogs = [...data.history].slice(-10).reverse()

  return (
    <div className="flex flex-col gap-5">
      <SettingsSection
        title={`${t("settings.sectionPool")} (${data.candidates.length}/${CANDIDATE_POOL_CAP})`}
      >
        <GroupedList inset="edge">
          <div className="flex flex-col gap-3 p-4">
            <div className="flex gap-2">
              <Input
                value={newCandidate}
                onChange={(e) => setNewCandidate(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    handleAddCandidate()
                  }
                }}
                placeholder={t("settings.poolPlaceholder")}
                className="flex-1"
              />
              <Button type="button" size="sm" className="gap-1 px-3" onClick={handleAddCandidate}>
                <Plus className="size-4" />
                {t("settings.poolAdd")}
              </Button>
            </div>

            {data.candidates.length === 0 ? (
              <p className="py-2 text-xs text-muted-foreground">{t("settings.poolEmpty")}</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {data.candidates.map((dish) => (
                  <Badge
                    key={dish}
                    variant="secondary"
                    className="gap-1 py-1 pr-1.5 pl-2.5 text-xs font-normal"
                  >
                    <span>{dish}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveCandidate(dish)}
                      className="rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      aria-label={dish}
                    >
                      <X className="size-3" />
                    </button>
                  </Badge>
                ))}
              </div>
            )}

            <div className="flex justify-end">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1 px-2 text-xs text-muted-foreground"
                onClick={handleResetCandidates}
              >
                <RotateCcw className="size-3.5" />
                {t("settings.poolReset")}
              </Button>
            </div>
          </div>
        </GroupedList>
      </SettingsSection>

      <SettingsSection title={t("settings.sectionHistory")}>
        <GroupedList inset="edge">
          <div className="flex flex-col gap-2 px-4 py-3">
            <div className="flex flex-col gap-0.5">
              <span className="text-[15px] text-foreground">{t("settings.historyWindowTitle")}</span>
              <span className="text-xs text-muted-foreground">{t("settings.historyWindowDesc")}</span>
            </div>
            <ResponsiveSelect
              nested={nested}
              value={customHourMode ? "custom" : String(data.historyWindowHours)}
              onValueChange={(value) => {
                if (value === "custom") {
                  setCustomHourMode(true)
                  setCustomHourDraft(String(data.historyWindowHours))
                  setTimeout(() => customHourInputRef.current?.focus(), 0)
                } else {
                  setCustomHourMode(false)
                  actions.setHistoryWindowHours(Number(value))
                }
              }}
              title={t("settings.historyWindowTitle")}
              items={[
                { value: "24", label: t("settings.window24") },
                { value: "48", label: t("settings.window48") },
                { value: "72", label: t("settings.window72") },
                { value: "168", label: t("settings.window168") },
                { value: "custom", label: t("settings.windowCustom") },
              ]}
            />
            {customHourMode && (
              <div className="flex items-center gap-2 pt-1">
                <Input
                  ref={customHourInputRef}
                  type="number"
                  min={1}
                  max={8760}
                  step={1}
                  inputMode="numeric"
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
                  onBlur={commitCustomHours}
                  className="w-28"
                />
                <span className="text-xs font-medium text-muted-foreground">
                  {t("settings.windowCustomUnit")}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2.5 px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                {data.history.length === 0
                  ? t("settings.historyEmpty")
                  : t("settings.historyCount", {
                      count: data.history.length,
                      shown: recentLogs.length,
                    })}
              </span>
              {data.history.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs text-destructive hover:text-destructive"
                  onClick={() => {
                    performHaptic("tap")
                    actions.clearHistory()
                    toast.success(t("toast.historyCleared"))
                  }}
                >
                  <Trash2 className="size-3.5" />
                  {t("settings.historyClear")}
                </Button>
              )}
            </div>

            {recentLogs.length > 0 && (
              <div className="flex flex-col gap-1 rounded-xl bg-muted/45 px-3 py-2">
                {recentLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-3 py-1 text-xs"
                  >
                    <span className="truncate font-medium text-foreground">{entry.candidate}</span>
                    <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                      {entry.timestamp.slice(5, 16).replace("T", " ")}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </GroupedList>
      </SettingsSection>

      <SettingsSection title={t("settings.sectionEngine")}>
        <GroupedList inset="edge">
          <div className="flex flex-col gap-2 px-4 py-3">
            <span className="text-[15px] text-foreground">{t("settings.modelLabel")}</span>
            <ResponsiveSelect
              nested={nested}
              value={data.model}
              onValueChange={(value) => actions.setModel(value as DecisionModelId)}
              title={t("settings.modelLabel")}
              items={[
                { value: "gemini-decision-1", label: t("settings.modelGemini") },
                { value: "jev-latest", label: t("settings.modelJev") },
                { value: "d1:free", label: t("settings.modelD1") },
              ]}
            />
          </div>

          <div className="flex flex-col gap-2 px-4 py-3">
            <span className="text-[15px] text-foreground">{t("settings.apiKeyLabel")}</span>
            <div className="flex gap-2">
              <Input
                type={showKey ? "text" : "password"}
                value={apiKeyDraft}
                onChange={(e) => setApiKeyDraft(e.target.value)}
                onBlur={() =>
                  actions.setSecrets(apiKeyDraft, toStoredGatewayUrl(gatewayDraft, gatewayMode))
                }
                placeholder={t("settings.apiKeyPlaceholder")}
                className="flex-1"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setShowKey((prev) => !prev)}
                aria-label="Toggle API key visibility"
              >
                {showKey ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </Button>
              {apiKeyDraft && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setApiKeyDraft("")
                    actions.setSecrets("", toStoredGatewayUrl(gatewayDraft, gatewayMode))
                    toast.success(t("toast.keyCleared"))
                    void actions.refreshQuota()
                  }}
                >
                  {t("settings.apiKeyClear")}
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2 px-4 py-3">
            <span className="text-[15px] text-foreground">{t("settings.gatewayLabel")}</span>
            <Input
              ref={gatewayInputRef}
              readOnly={gatewayMode !== "custom"}
              value={gatewayDraft}
              onChange={(e) => {
                setGatewayMode("custom")
                setGatewayDraft(e.target.value)
              }}
              onBlur={() =>
                actions.setSecrets(apiKeyDraft, toStoredGatewayUrl(gatewayDraft, gatewayMode))
              }
              placeholder={t("settings.gatewayPlaceholder")}
            />
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: "default", label: t("settings.gatewayDefault") },
                  { id: "jev", label: t("settings.gatewayJev") },
                  { id: "gemini", label: t("settings.gatewayGemini") },
                  { id: "d1", label: t("settings.gatewayD1") },
                  { id: "custom", label: t("settings.gatewayCustom") },
                ] as const
              ).map((opt) => (
                <Button
                  key={opt.id}
                  type="button"
                  variant={gatewayMode === opt.id ? "default" : "secondary"}
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => handleSelectGatewayPreset(opt.id)}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
          </div>
        </GroupedList>
      </SettingsSection>

      <SettingsSection title={t("settings.sectionServer")}>
        <GroupedList inset="edge">
          <div className="flex flex-col gap-2 px-4 py-3">
            <span className="text-[15px] text-foreground">{t("settings.serverUrlLabel")}</span>
            <div className="flex gap-2">
              <Input
                value={serverDraft}
                onChange={(e) => setServerDraft(e.target.value)}
                onBlur={handleSaveServerUrl}
                placeholder={t("settings.serverUrlPlaceholder")}
                className="flex-1"
              />
              <Button type="button" variant="secondary" size="sm" onClick={handleSaveServerUrl}>
                {t("settings.done")}
              </Button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">{t("settings.serverUrlHint")}</span>
              {data.serverUrl !== DEFAULT_SERVER_URL && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 shrink-0 px-2 text-xs"
                  onClick={handleResetServerUrl}
                >
                  {t("settings.serverUrlReset")}
                </Button>
              )}
            </div>
          </div>
        </GroupedList>
      </SettingsSection>

      <SettingsSection title={t("settings.sectionBackup")}>
        <GroupedList inset="edge">
          {actions.openIntro && (
            <GroupedListItem
              icon={<BookOpen className="size-4" />}
              title={t("settings.openIntro")}
              chevron
              onClick={actions.openIntro}
            />
          )}
          <GroupedListItem
            icon={<Download className="size-4" />}
            title={t("settings.exportJson")}
            chevron
            onClick={handleExportBackup}
          />
          <GroupedListItem
            icon={<Upload className="size-4" />}
            title={t("settings.importJson")}
            chevron
            onClick={() => fileInputRef.current?.click()}
          />
        </GroupedList>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json"
          className="hidden"
          onChange={handleImportChange}
        />
      </SettingsSection>
    </div>
  )
}
