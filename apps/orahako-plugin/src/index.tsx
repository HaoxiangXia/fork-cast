import "@fork-cast/shared/machine.css"
import { useEffect, useMemo, type ReactNode } from "react"
import { UtensilsCrossed } from "lucide-react"
import { toast } from "sonner"
import {
  definePlugin,
  type DerivedComponentProps,
  type ObservableSource,
} from "@orahako/sdk"
import { useHaptics, useSaveImage } from "@orahako/ui-primitives"
import {
  buildTicketStampMeta,
  fetchQuotaStatus,
  ForkCastApiError,
  ForkCastPlatformProvider,
  ForkCastView,
  generateDeviceId,
  getRecentHistoryForApi,
  normalizeDuelPair,
  normalizeServerUrl,
  requestDecision,
  sanitizeShareUrl,
  type DecisionResponse,
  type ForkCastPlatformAdapter,
  type ForkCastSecretState,
  type ForkCastSessionState,
  type HttpSendFn,
  type SettingsActions,
} from "@fork-cast/shared"
import { forkCastDictionary, type ForkCastDictionary } from "./dictionary"
import {
  FORK_CAST_INJECT,
  FORK_CAST_OPTIONAL_INJECT,
  FORK_CAST_ROUTE,
  FORK_CAST_SETTINGS_CATEGORY_ID,
  forkCastManifest,
  forkCastNavSpec,
} from "./meta"
import {
  forkCastDataStore,
  forkCastSecretStore,
  forkCastSessionStore,
  type ForkCastDataStoreInstance,
} from "./store"

interface ForkCastPageInject {
  readonly hooks: {
    readonly secrets: ObservableSource<ForkCastSecretState>
    readonly session: ObservableSource<ForkCastSessionState>
    readonly hydrated: ObservableSource<boolean>
  }
  readonly iconUrl?: string
  readonly fontUrl?: string
  readonly submitDecision: (craving: string) => Promise<boolean>
  readonly acceptDish: (dish: string) => void
  readonly revokeDish: (dish: string) => void
  readonly copyShareText: (decision: DecisionResponse) => Promise<void>
  readonly openBlindBox: () => void
  readonly closeBlindBox: () => void
  readonly openDuel: () => void
  readonly closeDuel: () => void
  readonly openShare: () => void
  readonly closeShare: () => void
  readonly openSettings: () => void
  readonly closeSettings: () => void
  readonly openWelcome: () => void
  readonly closeWelcome: () => void
  readonly setCandidates: (list: readonly string[]) => void
  readonly restoreExclusion: (dish: string) => void
  readonly settingsActions: SettingsActions
}

type ForkCastPageProps = DerivedComponentProps<
  Record<string, never>,
  ForkCastDictionary,
  undefined,
  ForkCastDataStoreInstance,
  ForkCastPageInject
>

function ForkCastPluginPage(props: ForkCastPageProps): ReactNode {
  const performHaptic = useHaptics()
  const saveImage = useSaveImage()
  const data = props.useStore()
  const secrets = props.useSecrets()
  const session = props.useSession()
  const hydrated = props.useHydrated()

  useEffect(() => {
    const url = props.fontUrl?.trim()
    if (!url || typeof document === "undefined") return
    if (typeof FontFace === "function" && document.fonts) {
      const exists = Array.from(document.fonts).some(
        (f) => f.family.replace(/^["']|["']$/g, "") === "Ma Shan Zheng" && f.status === "loaded"
      )
      if (exists) return
      const face = new FontFace("Ma Shan Zheng", `url("${url}") format("woff2")`, {
        weight: "400",
        style: "normal",
        display: "swap",
      })
      void face
        .load()
        .then((loaded) => {
          document.fonts.add(loaded)
        })
        .catch(() => {
          // Graceful fallback to system Kaiti stack
        })
    }
  }, [props.fontUrl])

  const adapter = useMemo<ForkCastPlatformAdapter>(
    () => ({
      performHaptic: (kind) => performHaptic(kind),
      notify: (kind, message) => {
        if (kind === "success") toast.success(message)
        else if (kind === "error") toast.error(message)
        else toast.info(message)
      },
      saveImage: saveImage ?? undefined,
    }),
    [performHaptic, saveImage]
  )

  return (
    <ForkCastPlatformProvider adapter={adapter}>
      <ForkCastView
        data={data}
        secrets={secrets}
        session={session}
        hydrated={hydrated}
        t={(key, params) => props.t(key as never, params as never)}
        iconUrl={props.iconUrl}
        shareOrigin={normalizeServerUrl(data.serverUrl)}
        showServerUrlEditor
        submitDecision={props.submitDecision}
        acceptDish={props.acceptDish}
        revokeDish={props.revokeDish}
        copyShareText={props.copyShareText}
        openBlindBox={props.openBlindBox}
        closeBlindBox={props.closeBlindBox}
        openDuel={props.openDuel}
        closeDuel={props.closeDuel}
        openShare={props.openShare}
        closeShare={props.closeShare}
        openSettings={props.openSettings}
        closeSettings={props.closeSettings}
        openWelcome={props.openWelcome}
        closeWelcome={props.closeWelcome}
        setCandidates={props.setCandidates}
        restoreExclusion={props.restoreExclusion}
        settingsActions={props.settingsActions}
      />
    </ForkCastPlatformProvider>
  )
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

    const httpSend: HttpSendFn = async (req) => {
      const res = await http.send({
        method: req.method,
        url: req.url,
        headers: { ...req.headers },
        body: req.body,
        redirect: "follow",
        timeoutMs: req.timeoutMs,
        transport: "direct",
      })
      return {
        status: res.status,
        text: () => res.text(),
      }
    }

    const ensureDeviceId = (): string => {
      const current = dataStore.source.getSnapshot().deviceId
      if (current) return current
      const created = generateDeviceId()
      dataStore.actions.setDeviceId(created)
      return created
    }

    const refreshQuota = async (): Promise<void> => {
      if (disposed) return
      if (secretStore.source.getSnapshot().apiKey.trim()) return
      const data = dataStore.source.getSnapshot()
      try {
        const quota = await fetchQuotaStatus(httpSend, data.serverUrl, ensureDeviceId(), "orahako-plugin")
        if (!disposed) {
          sessionStore.actions.setQuota(quota.remaining, quota.limit)
        }
      } catch {
        // Keep cached display offline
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

      sessionStore.actions.setSubmitting(true)
      try {
        const result = await requestDecision(
          httpSend,
          data.serverUrl,
          {
            craving,
            exclusions: session.exclusions,
            candidates: data.candidates,
            recent_history: getRecentHistoryForApi(data.history, data.historyWindowHours),
            api_key: secrets.apiKey.trim() || null,
            base_url: secrets.gatewayBaseUrl.trim() || null,
            model: hasByok ? data.model : "gemini-decision-1",
            device_id: ensureDeviceId(),
            history_window_hours: data.historyWindowHours,
          },
          "orahako-plugin"
        )
        if (disposed) return false

        if (typeof result.quota_remaining === "number") {
          sessionStore.actions.setQuota(
            result.quota_remaining,
            typeof result.quota_limit === "number" ? result.quota_limit : session.quotaLimit
          )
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
          toast.error(err.message || t("toast.quotaExhausted"))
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

    const copyShareText = async (decision: DecisionResponse): Promise<void> => {
      const dish =
        decision.primary ??
        (decision.verdict === "impasse" ? t("ticket.dishImpasse") : t("ticket.dishIndifference"))
      const url = sanitizeShareUrl(
        normalizeServerUrl(dataStore.source.getSnapshot().serverUrl),
        dish,
        decision.message
      )
      try {
        if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(url)
          haptics?.perform("confirm")
          toast.success(t("toast.copied"))
          return
        }
      } catch {
        // Fallback error below
      }
      haptics?.perform("reject")
      toast.error(t("toast.copyFailed"))
    }

    const settingsActions: SettingsActions = {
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
          fontUrl: assets?.url("assets/ma-shan-zheng.woff2"),
          submitDecision,
          acceptDish: () => sessionStore.actions.setDecision(null),
          revokeDish: (dish) => {
            dataStore.actions.popLastHistory()
            sessionStore.actions.addExclusion(dish)
            sessionStore.actions.setDecision(null)
          },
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
      ForkCastPluginPage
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
        inject: () => ({
          openApp: () => {
            sessionStore.actions.setSettingsOpen(true)
            router.push(FORK_CAST_ROUTE)
          },
        }),
      },
      ({ openApp }: { readonly openApp: () => void }) => (
        <div className="p-4 flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">{t("settings.description")}</p>
          <button
            type="button"
            className="fc-btn-eat"
            style={{ width: "100%", height: "44px" }}
            onClick={openApp}
          >
            {t("settings.title")}
          </button>
        </div>
      )
    )

    const unsubBackGuard = router.registerBackGuard(() => {
      const s = sessionStore.source.getSnapshot()
      if (s.welcomeOpen) {
        if (dataStore.source.getSnapshot().candidates.length === 0) return false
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
