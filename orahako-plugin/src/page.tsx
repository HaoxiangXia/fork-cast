import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { toast } from "sonner"
import type { DerivedComponentProps, ObservableSource } from "@orahako/sdk"
import { useHaptics } from "@orahako/ui-primitives"
import { normalizeServerUrl } from "./api"
import { BlindBoxModal } from "./blindbox-modal"
import type { ForkCastDictionary } from "./dictionary"
import { DuelModal } from "./duel-modal"
import type { SettingsPanelActions } from "./settings-panel"
import { SettingsModal } from "./settings-modal"
import { ShareModal } from "./share-modal"
import type {
  ForkCastDataStoreInstance,
  ForkCastSecretState,
  ForkCastSessionState,
} from "./store"
import { TicketCard } from "./ticket-card"
import type { DecisionResponse } from "./types"

export interface ForkCastPageInject {
  readonly hooks: {
    readonly secrets: ObservableSource<ForkCastSecretState>
    readonly session: ObservableSource<ForkCastSessionState>
  }
  readonly iconUrl?: string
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
  readonly restoreExclusion: (dish: string) => void
  readonly settingsActions: SettingsPanelActions
}

export type ForkCastPageProps = DerivedComponentProps<
  Record<string, never>,
  ForkCastDictionary,
  undefined,
  ForkCastDataStoreInstance,
  ForkCastPageInject
>

function formatClock(locale: "zh" | "en"): string {
  const now = new Date()
  const zhWeekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"]
  const enWeekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
  const w = (locale === "en" ? enWeekdays : zhWeekdays)[now.getDay()] ?? ""
  const h = String(now.getHours()).padStart(2, "0")
  const m = String(now.getMinutes()).padStart(2, "0")
  return `${w} ${h}:${m}`
}

export function ForkCastPage({
  t,
  locale,
  useStore,
  useSecrets,
  useSession,
  iconUrl,
  submitDecision,
  acceptDish,
  revokeDish,
  copyShareText,
  openBlindBox,
  closeBlindBox,
  openDuel,
  closeDuel,
  openShare,
  closeShare,
  openSettings,
  closeSettings,
  restoreExclusion,
  settingsActions,
}: ForkCastPageProps): ReactNode {
  const performHaptic = useHaptics()
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const [craving, setCraving] = useState("")
  const [clockText, setClockText] = useState(() => formatClock(locale))

  useEffect(() => {
    setClockText(formatClock(locale))
    const timer = setInterval(() => setClockText(formatClock(locale)), 15000)
    return () => clearInterval(timer)
  }, [locale])

  const data = useStore()
  const secrets = useSecrets()
  const session = useSession()

  const cutoff = Date.now() - data.historyWindowHours * 3600 * 1000
  const recentDishes = data.history
    .filter((entry) => {
      const ts = Date.parse(entry.timestamp)
      return Number.isNaN(ts) || ts >= cutoff
    })
    .slice(-3)
    .reverse()
    .map((entry) => entry.candidate)

  const handleSubmit = useCallback(async () => {
    const trimmed = craving.trim()
    if (!trimmed) {
      performHaptic("reject")
      toast.info(t("toast.inputEmpty"))
      textareaRef.current?.focus()
      return
    }
    performHaptic("dragStart")
    await submitDecision(trimmed)
  }, [craving, performHaptic, submitDecision, t])

  const handleAcceptMeal = useCallback(
    (dish: string) => {
      performHaptic("confirm")
      acceptDish(dish)
      setCraving("")
      toast.success(t("toast.accepted", { name: dish }))
    },
    [acceptDish, performHaptic, t]
  )

  const handleRevokeMeal = useCallback(
    (dish: string) => {
      performHaptic("tap")
      revokeDish(dish)
      toast.info(t("toast.revoked", { name: dish }))
      textareaRef.current?.focus()
    },
    [performHaptic, revokeDish, t]
  )

  const handleRefocus = useCallback(() => {
    performHaptic("tap")
    acceptDish("")
    textareaRef.current?.focus()
  }, [acceptDish, performHaptic])

  const quickPrompts = [
    { label: t("input.quickTags.hotSoup"), text: t("input.quickTags.hotSoupText") },
    { label: t("input.quickTags.light"), text: t("input.quickTags.lightText") },
    { label: t("input.quickTags.treat"), text: t("input.quickTags.treatText") },
    { label: t("input.quickTags.random"), text: t("input.quickTags.randomText") },
  ]

  const hasByok = Boolean(secrets.apiKey.trim())
  const quotaLabel = hasByok
    ? t("status.quotaByok")
    : t("status.quotaFree", {
        remaining: session.quotaRemaining,
        limit: session.quotaLimit,
      })

  const activeDish = session.lastDecision
    ? session.lastDecision.primary ??
      (session.lastDecision.verdict === "impasse"
        ? t("ticket.dishImpasse")
        : t("ticket.dishIndifference"))
    : ""
  const shareUrl = `${normalizeServerUrl(data.serverUrl)}/?share=1&dish=${encodeURIComponent(activeDish)}`

  return (
    <div className="fc-root">
      {/* MACHINE HEADER */}
      <header className="fc-machine-header">
        <div className="fc-brand-title">
          <span className="fc-status-dot" />
          <span>{t("page.title")}</span>
          <span className="fc-brand-subtitle">{t("page.subtitle")}</span>
        </div>
        <div className="fc-header-actions">
          <button
            type="button"
            className="fc-nav-btn gold"
            onClick={() => {
              performHaptic("tap")
              openBlindBox()
            }}
          >
            {t("page.blindBoxBtn")}({data.candidates.length})
          </button>
          <button
            type="button"
            className="fc-nav-btn"
            onClick={() => {
              performHaptic("tap")
              openSettings()
            }}
          >
            {t("page.settingsBtn")}
          </button>
        </div>
      </header>

      {/* MACHINE BODY */}
      <div className="fc-machine-body">
        <div className="fc-meta-ribbon">
          <div className="fc-clock-display">{clockText}</div>
          <div className="fc-history-crumb" style={{ fontWeight: 700, color: "#1A241E" }}>
            {quotaLabel}
          </div>
        </div>

        <section className="fc-craving-zone">
          <div className="fc-field-label">
            <span>{t("input.label")}</span>
            <div className="fc-history-crumb">
              {recentDishes.length > 0
                ? t("status.recentPrefix", {
                    hours: data.historyWindowHours,
                    items: recentDishes.join("、"),
                  })
                : t("status.recentEmpty", { hours: data.historyWindowHours })}
            </div>
          </div>

          {session.exclusions.length > 0 && (
            <div className="fc-exclusion-bar">
              <span style={{ fontSize: "11px", fontWeight: 700, color: "#D73318" }}>
                {t("input.exclusionsLabel")}
              </span>
              {session.exclusions.map((item) => (
                <span key={item} className="fc-excl-tag">
                  {item}
                  <button
                    type="button"
                    aria-label={t("input.restoreExclusion", { name: item })}
                    onClick={() => {
                      performHaptic("tap")
                      restoreExclusion(item)
                      toast.info(t("toast.exclusionRestored", { name: item }))
                    }}
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
          )}

          <textarea
            ref={textareaRef}
            className="fc-craving-textarea"
            value={craving}
            onChange={(e) => setCraving(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                void handleSubmit()
              }
            }}
            placeholder={t("input.placeholder")}
          />

          <div className="fc-tag-rack">
            <span className="fc-tag-rack-label">{t("input.quickLabel")}</span>
            {quickPrompts.map((prompt) => (
              <button
                key={prompt.label}
                type="button"
                className="fc-quick-tag"
                onClick={() => {
                  performHaptic("tap")
                  setCraving(prompt.text)
                }}
              >
                {prompt.label}
              </button>
            ))}
          </div>
        </section>

        <button
          type="button"
          className="fc-btn-slap"
          disabled={session.isSubmitting}
          onClick={() => void handleSubmit()}
        >
          <span>{session.isSubmitting ? t("input.submitting") : t("input.submit")}</span>
        </button>

        <div className="fc-dispenser-slot">
          <div className="fc-slot-slit" />
          <span className="fc-slot-label">{t("input.dispenserSlot")}</span>
        </div>

        {session.lastDecision && (
          <TicketCard
            decision={session.lastDecision}
            serialNo={session.ticketSerial}
            timeStr={session.ticketTime}
            shareUrl={shareUrl}
            t={t}
            onAccept={handleAcceptMeal}
            onRevoke={handleRevokeMeal}
            onOpenShare={() => {
              performHaptic("tap")
              openShare()
            }}
            onRefocus={handleRefocus}
            onOpenBlindBox={() => {
              performHaptic("tap")
              openBlindBox()
            }}
            onOpenDuel={() => {
              performHaptic("tap")
              openDuel()
            }}
          />
        )}

        <footer className="fc-page-footer">
          <a
            href="https://github.com/HaoxiangXia/fork-cast"
            target="_blank"
            rel="noopener noreferrer"
            className="fc-footer-github-link"
          >
            <span>{t("page.githubLink")}</span>
          </a>
          <span className="fc-footer-tagline">{t("page.footerTagline")}</span>
        </footer>
      </div>

      <DuelModal
        open={session.duelOpen}
        contenders={session.duelContenders}
        winner={session.duelWinner}
        t={t}
        onClose={closeDuel}
        onAccept={closeDuel}
      />

      <BlindBoxModal
        open={session.blindBoxOpen}
        candidates={data.candidates}
        exclusions={session.exclusions}
        t={t}
        onClose={closeBlindBox}
        onAccept={(dish) => {
          closeBlindBox()
          handleAcceptMeal(dish)
        }}
      />

      <ShareModal
        open={session.shareOpen}
        decision={session.lastDecision}
        craving={session.lastCraving}
        serialNo={session.ticketSerial}
        timeStr={session.ticketTime}
        shareUrl={shareUrl}
        iconUrl={iconUrl}
        t={t}
        onClose={closeShare}
        onCopyLink={copyShareText}
      />

      <SettingsModal
        open={session.settingsOpen}
        data={data}
        secrets={secrets}
        quotaRemaining={session.quotaRemaining}
        quotaLimit={session.quotaLimit}
        actions={settingsActions}
        t={t}
        onClose={closeSettings}
      />
    </div>
  )
}
