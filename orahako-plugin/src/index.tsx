import "./machine.css"
import type { ReactNode } from "react"
import { UtensilsCrossed } from "lucide-react"
import { toast } from "sonner"
import {
  definePlugin,
  type DerivedComponentProps,
  type ObservableSource,
} from "@orahako/sdk"
import {
  fetchQuotaStatus,
  ForkCastApiError,
  normalizeServerUrl,
  requestDecision,
} from "./api"
import { forkCastDictionary, type ForkCastDictionary } from "./dictionary"
import {
  FORK_CAST_INJECT,
  FORK_CAST_OPTIONAL_INJECT,
  FORK_CAST_ROUTE,
  FORK_CAST_SETTINGS_CATEGORY_ID,
  forkCastManifest,
  forkCastNavSpec,
} from "./meta"
import { ForkCastPage, type ForkCastPageInject } from "./page"
import { SettingsPanel, type SettingsPanelActions } from "./settings-panel"
import {
  forkCastDataStore,
  forkCastSecretStore,
  forkCastSessionStore,
  generateDeviceId,
  getRecentHistoryForApi,
  type ForkCastDataStoreInstance,
  type ForkCastSecretState,
} from "./store"
import type { DecisionResponse } from "./types"

interface ForkCastSettingsInject {
  readonly hooks: {
    readonly secrets: ObservableSource<ForkCastSecretState>
  }
  readonly settingsActions: SettingsPanelActions
}

type ForkCastSettingsPageProps = DerivedComponentProps<
  Record<string, never>,
  ForkCastDictionary,
  undefined,
  ForkCastDataStoreInstance,
  ForkCastSettingsInject
>

function ForkCastSettingsPage({
  t,
  useStore,
  useSecrets,
  settingsActions,
}: ForkCastSettingsPageProps): ReactNode {
  const data = useStore()
  const secrets = useSecrets()
  return (
    <SettingsPanel
      data={data}
      secrets={secrets}
      actions={settingsActions}
      t={t}
    />
  )
}

function normalizeDuelPair(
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

function buildTicketStampMeta(): { readonly serial: string; readonly timeStr: string } {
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

export const forkCastPlugin = definePlugin({
  manifest: forkCastManifest,
  inject: FORK_CAST_INJECT,
  optionalInject: FORK_CAST_OPTIONAL_INJECT,
  apply(ctx) {
    const { ui, i18n, storage, http, router, settings, haptics, assets } = ctx
    const t = i18n.translator(forkCastDictionary)
    i18n.register(forkCastDictionary)

    let disposed = false
    const dataStore = forkCastDataStore.create(storage)
    const secretStore = forkCastSecretStore.create(storage)
    const sessionStore = forkCastSessionStore.create()

    const ensureDeviceId = (): string => {
      const current = dataStore.source.getSnapshot().deviceId
      if (current) return current
      const created = generateDeviceId()
      dataStore.actions.setDeviceId(created)
      return created
    }

    const refreshQuota = async (): Promise<void> => {
      if (disposed) return
      const secrets = secretStore.source.getSnapshot()
      if (secrets.apiKey.trim()) return

      const data = dataStore.source.getSnapshot()
      const deviceId = ensureDeviceId()
      try {
        const quota = await fetchQuotaStatus(http, data.serverUrl, deviceId)
        if (!disposed) {
          sessionStore.actions.setQuota(quota.remaining, quota.limit)
        }
      } catch {
        // Offline or unreachable server keeps cached/default quota display.
      }
    }

    const tryInitialSync = () => {
      if (disposed) return
      if (!dataStore.hydrated.getSnapshot() || !secretStore.hydrated.getSnapshot()) return
      ensureDeviceId()
      void refreshQuota()
    }

    const unsubDataHydrated = dataStore.hydrated.subscribe(tryInitialSync)
    const unsubSecretHydrated = secretStore.hydrated.subscribe(tryInitialSync)
    tryInitialSync()

    const submitDecision = async (craving: string): Promise<boolean> => {
      if (disposed) return false
      const data = dataStore.source.getSnapshot()
      const secrets = secretStore.source.getSnapshot()
      const session = sessionStore.source.getSnapshot()

      if (data.candidates.length === 0) {
        haptics?.perform("reject")
        toast.info(t("toast.poolEmpty"))
        sessionStore.actions.setSettingsOpen(true)
        return false
      }

      const hasByok = Boolean(secrets.apiKey.trim())
      if (!hasByok && session.quotaRemaining <= 0) {
        haptics?.perform("reject")
        toast.error(t("toast.quotaExhausted"))
        sessionStore.actions.setSettingsOpen(true)
        return false
      }

      const deviceId = ensureDeviceId()
      sessionStore.actions.setSubmitting(true)
      try {
        const result = await requestDecision(http, data.serverUrl, {
          craving,
          exclusions: session.exclusions,
          candidates: data.candidates,
          recent_history: getRecentHistoryForApi(data.history, data.historyWindowHours),
          api_key: secrets.apiKey.trim() || null,
          base_url: secrets.gatewayBaseUrl.trim() || null,
          model: hasByok ? data.model : "gemini-decision-1",
          device_id: deviceId,
          history_window_hours: data.historyWindowHours,
        })

        if (disposed) return false

        if (
          typeof result.quota_remaining === "number" &&
          typeof result.quota_limit === "number"
        ) {
          sessionStore.actions.setQuota(result.quota_remaining, result.quota_limit)
        } else if (typeof result.quota_remaining === "number") {
          sessionStore.actions.setQuota(result.quota_remaining, session.quotaLimit)
        }

        if (result.auto_logged && result.history_entry) {
          dataStore.actions.appendHistory(result.history_entry)
        }

        const { serial, timeStr } = buildTicketStampMeta()
        sessionStore.actions.setDecision(result, craving, serial, timeStr)

        if (result.verdict === "dilemma_duel") {
          const pair = normalizeDuelPair(result.alternatives, result.primary)
          const winner = result.primary && pair.includes(result.primary) ? result.primary : pair[0]
          sessionStore.actions.openDuel(pair, winner)
          haptics?.perform("tap")
        } else {
          haptics?.perform("confirm")
        }

        return true
      } catch (err) {
        if (disposed) return false
        haptics?.perform("reject")
        if (err instanceof ForkCastApiError && err.code === "quota_exhausted") {
          sessionStore.actions.setQuota(0, session.quotaLimit)
          toast.error(t("toast.quotaExhausted"))
          sessionStore.actions.setSettingsOpen(true)
          return false
        }
        const reason = err instanceof Error ? err.message : "Unknown error"
        toast.error(t("toast.requestFailed", { reason }))
        return false
      } finally {
        if (!disposed) {
          sessionStore.actions.setSubmitting(false)
        }
      }
    }

    const acceptDish = () => {
      sessionStore.actions.setDecision(null)
    }

    const revokeDish = (dish: string) => {
      dataStore.actions.popLastHistory()
      sessionStore.actions.addExclusion(dish)
      sessionStore.actions.setDecision(null)
    }

    const copyShareText = async (decision: DecisionResponse): Promise<void> => {
      const dish =
        decision.primary ??
        (decision.verdict === "impasse" ? t("ticket.dishImpasse") : t("ticket.dishIndifference"))
      const base = normalizeServerUrl(dataStore.source.getSnapshot().serverUrl)
      const shareUrl = `${base}/?share=1&dish=${encodeURIComponent(dish)}`
      try {
        if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(shareUrl)
          haptics?.perform("confirm")
          toast.success(t("toast.copied"))
          return
        }
      } catch {
        // Fallback below
      }
      haptics?.perform("reject")
      toast.error(t("toast.copyFailed"))
    }

    const settingsActions: SettingsPanelActions = {
      addCandidate: (name) => dataStore.actions.addCandidate(name),
      removeCandidate: (name) => dataStore.actions.removeCandidate(name),
      resetCandidates: () => dataStore.actions.resetCandidates(),
      setHistoryWindowHours: (hours) => dataStore.actions.setHistoryWindowHours(hours),
      clearHistory: () => dataStore.actions.clearHistory(),
      setModel: (model) => dataStore.actions.setModel(model),
      setServerUrl: (url) => dataStore.actions.setServerUrl(url),
      setSecrets: (apiKey, gatewayBaseUrl) =>
        secretStore.actions.setSecrets(apiKey, gatewayBaseUrl),
      importBackup: (payload) => dataStore.actions.importBackup(payload),
      refreshQuota,
      openIntro: () => {
        sessionStore.actions.setSettingsOpen(false)
        sessionStore.actions.openWelcome()
      },
    }

    const globalSettingsActions: SettingsPanelActions = {
      ...settingsActions,
      openIntro: () => {
        sessionStore.actions.openWelcome()
        router.push(FORK_CAST_ROUTE)
      },
    }

    ui.registerPage(
      {
        id: "index",
        route: FORK_CAST_ROUTE,
        title: "吃了么",
        titleKey: "page.title",
        requiresProvider: false,
        fullscreen: true,
        mobileHeader: "compact",
        dictionary: forkCastDictionary,
        store: dataStore,
        pullRefresh: { onRefresh: refreshQuota },
        inject: (): ForkCastPageInject => ({
          hooks: {
            secrets: secretStore.source,
            session: sessionStore.source,
            hydrated: dataStore.hydrated,
          },
          iconUrl: assets?.url("assets/icon.png"),
          submitDecision,
          acceptDish,
          revokeDish,
          copyShareText,
          openBlindBox: () => sessionStore.actions.openBlindBox(),
          closeBlindBox: () => sessionStore.actions.closeBlindBox(),
          openDuel: () => {
            const current = sessionStore.source.getSnapshot().lastDecision
            if (!current) return
            const pair = normalizeDuelPair(current.alternatives, current.primary)
            const winner =
              current.primary && pair.includes(current.primary) ? current.primary : pair[0]
            sessionStore.actions.openDuel(pair, winner)
          },
          closeDuel: () => sessionStore.actions.closeDuel(),
          openShare: () => sessionStore.actions.openShare(),
          closeShare: () => sessionStore.actions.closeShare(),
          openSettings: () => sessionStore.actions.setSettingsOpen(true),
          closeSettings: () => sessionStore.actions.setSettingsOpen(false),
          openWelcome: () => sessionStore.actions.openWelcome(),
          closeWelcome: () => {
            dataStore.actions.setWelcomeSeen(true)
            sessionStore.actions.closeWelcome()
          },
          setCandidates: (list) => dataStore.actions.setCandidates(list),
          restoreExclusion: (dish) => sessionStore.actions.removeExclusion(dish),
          settingsActions,
        }),
      },
      ForkCastPage
    )

    ui.registerNavigation(forkCastNavSpec)

    settings.registerCategory(
      {
        id: FORK_CAST_SETTINGS_CATEGORY_ID,
        title: "吃了么",
        titleKey: "settings.title",
        description: "常吃清单、防腻回溯窗口、决策模型与服务端点",
        descriptionKey: "settings.description",
        icon: UtensilsCrossed,
        order: 90,
        dictionary: forkCastDictionary,
        store: dataStore,
        inject: (): ForkCastSettingsInject => ({
          hooks: {
            secrets: secretStore.source,
          },
          settingsActions: globalSettingsActions,
        }),
      },
      ForkCastSettingsPage
    )

    const unsubBackGuard = router.registerBackGuard(() => {
      const s = sessionStore.source.getSnapshot()
      if (s.welcomeOpen) {
        if (dataStore.source.getSnapshot().candidates.length === 0) {
          return false
        }
        dataStore.actions.setWelcomeSeen(true)
        sessionStore.actions.closeWelcome()
        return false
      }
      if (s.settingsOpen) {
        sessionStore.actions.setSettingsOpen(false)
        return false
      }
      if (s.shareOpen) {
        sessionStore.actions.closeShare()
        return false
      }
      if (s.duelOpen) {
        sessionStore.actions.closeDuel()
        return false
      }
      if (s.blindBoxOpen) {
        sessionStore.actions.closeBlindBox()
        return false
      }
      return true
    }, 100)

    ctx.effect(() => () => {
      disposed = true
      unsubBackGuard()
      unsubDataHydrated()
      unsubSecretHydrated()
      dataStore.dispose()
      secretStore.dispose()
      sessionStore.dispose()
    })
  },
})

export default forkCastPlugin
