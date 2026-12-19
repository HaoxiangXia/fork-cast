import {
  Component,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from "react"
import { useForkCastPlatform } from "./adapters"
import { BlindBoxModal } from "./blindbox-modal"
import { DuelModal } from "./duel-modal"
import { buildCompactQrUrl } from "./meta"
import { SettingsModal } from "./settings-modal"
import { ShareModal } from "./share-modal"
import { TicketCard } from "./ticket-card"
import type {
  DecisionResponse,
  ForkCastDataState,
  ForkCastSecretState,
  ForkCastSessionState,
  SettingsActions,
  TranslateFn,
} from "./types"
import { WelcomeModal } from "./welcome-modal"

interface ClockParts {
  readonly month: string
  readonly day: string
  readonly hour: string
  readonly min: string
  readonly sec: string
}

interface TicketErrorBoundaryProps {
  readonly children: ReactNode
  readonly fallback: ReactNode
}

interface TicketErrorBoundaryState {
  readonly hasError: boolean
}

class TicketErrorBoundary extends Component<TicketErrorBoundaryProps, TicketErrorBoundaryState> {
  state: TicketErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): TicketErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Fork-Cast ticket render error", error, info.componentStack)
  }

  render(): ReactNode {
    return this.state.hasError ? this.props.fallback : this.props.children
  }
}

function TicketFallback({ t }: { readonly t: TranslateFn }): ReactNode {
  return (
    <div className="fc-ticket-assembly">
      <div className="fc-ticket-paper-card">
        <article className="fc-diner-ticket">
          <div className="fc-diner-inner-frame">
            <div className="fc-ticket-verdict-box" role="alert">
              <div className="fc-verdict-dish">{t("ticket.renderFallbackTitle")}</div>
              <div className="fc-verdict-alt">{t("ticket.renderFallbackDesc")}</div>
            </div>
          </div>
        </article>
      </div>
    </div>
  )
}

function readClockParts(): ClockParts {
  const now = new Date()
  return {
    month: String(now.getMonth() + 1).padStart(2, "0"),
    day: String(now.getDate()).padStart(2, "0"),
    hour: String(now.getHours()).padStart(2, "0"),
    min: String(now.getMinutes()).padStart(2, "0"),
    sec: String(now.getSeconds()).padStart(2, "0"),
  }
}

function FlapCard({
  value,
  variant = "default",
}: {
  readonly value: string
  readonly variant?: "default" | "sec" | "amber" | "emerald"
}): ReactNode {
  const mountedRef = useRef(false)
  const prevRef = useRef(value)
  const seqRef = useRef(0)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [flipState, setFlipState] = useState<{
    readonly prev: string
    readonly next: string
    readonly key: number
  } | null>(null)

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true
      prevRef.current = value
      return
    }
    const prev = prevRef.current
    if (prev === value) return
    prevRef.current = value

    const reduceMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const hidden = typeof document !== "undefined" && document.hidden

    if (hidden || reduceMotion) {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      setFlipState(null)
      return
    }

    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
    }
    seqRef.current += 1
    setFlipState({ prev, next: value, key: seqRef.current })
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      setFlipState(null)
    }, 360)
  }, [value])

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
      }
    }
  }, [])

  const variantClass = variant === "default" ? "" : ` ${variant}`
  const flippingClass = flipState ? " is-flipping" : ""

  return (
    <span className={`fc-flap-card${variantClass}${flippingClass}`}>
      <span className="fc-flap-num">{value}</span>
      <span className="fc-flap-seam" />
      {flipState && (
        <span key={flipState.key} className="fc-flap-anim-layer" aria-hidden="true">
          <span className="fc-flap-half fc-flap-static-top">
            <span className="fc-flap-half-inner">{flipState.next}</span>
          </span>
          <span className="fc-flap-half fc-flap-static-bot">
            <span className="fc-flap-half-inner">{flipState.prev}</span>
          </span>
          <span className="fc-flap-half fc-flap-leaf-top">
            <span className="fc-flap-half-inner">{flipState.prev}</span>
          </span>
          <span className="fc-flap-half fc-flap-leaf-bot">
            <span className="fc-flap-half-inner">{flipState.next}</span>
          </span>
        </span>
      )}
    </span>
  )
}

export interface ForkCastViewProps {
  readonly data: ForkCastDataState
  readonly secrets: ForkCastSecretState
  readonly session: ForkCastSessionState
  readonly hydrated: boolean
  readonly t: TranslateFn
  readonly iconUrl?: string
  readonly shareOrigin: string
  readonly showServerUrlEditor?: boolean
  readonly suppressAutoWelcome?: boolean
  readonly topBanner?: ReactNode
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

export function ForkCastView({
  data,
  secrets,
  session,
  hydrated,
  t,
  iconUrl,
  shareOrigin,
  showServerUrlEditor = true,
  suppressAutoWelcome = false,
  topBanner,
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
  openWelcome,
  closeWelcome,
  setCandidates,
  restoreExclusion,
  settingsActions,
}: ForkCastViewProps): ReactNode {
  const { performHaptic, notify } = useForkCastPlatform()
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const welcomeAutoCheckedRef = useRef(false)
  const rawUid = useId().replace(/:/g, "_")
  const toothGradId = `fc_tooth_${rawUid}`
  const toothPatternId = `fc_teeth_${rawUid}`

  const [craving, setCraving] = useState("")
  const [clock, setClock] = useState<ClockParts>(() => readClockParts())

  useEffect(() => {
    setClock(readClockParts())
    const timer = setInterval(() => {
      setClock(readClockParts())
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!hydrated || welcomeAutoCheckedRef.current) return
    welcomeAutoCheckedRef.current = true
    if (!data.welcomeSeen && !suppressAutoWelcome) {
      openWelcome()
    }
  }, [data.welcomeSeen, hydrated, openWelcome, suppressAutoWelcome])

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
      performHaptic?.("reject")
      notify("info", t("toast.inputEmpty"))
      textareaRef.current?.focus()
      return
    }
    performHaptic?.("dragStart")
    await submitDecision(trimmed)
  }, [craving, notify, performHaptic, submitDecision, t])

  const handleAcceptMeal = useCallback(
    (dish: string) => {
      performHaptic?.("confirm")
      acceptDish(dish)
      setCraving("")
      notify("success", t("toast.accepted", { name: dish }))
    },
    [acceptDish, notify, performHaptic, t]
  )

  const handleRevokeMeal = useCallback(
    (dish: string) => {
      performHaptic?.("tap")
      revokeDish(dish)
      notify("info", t("toast.revoked", { name: dish }))
      textareaRef.current?.focus()
    },
    [notify, performHaptic, revokeDish, t]
  )

  const handleRefocus = useCallback(() => {
    performHaptic?.("tap")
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
  const remStr = String(Math.max(0, session.quotaRemaining)).padStart(2, "0")
  const limStr = String(Math.max(0, session.quotaLimit)).padStart(2, "0")
  const monthUnit = t("status.monthUnit")
  const dayUnit = t("status.dayUnit")

  const activeDish = session.lastDecision
    ? session.lastDecision.primary ??
      (session.lastDecision.verdict === "impasse"
        ? t("ticket.dishImpasse")
        : t("ticket.dishIndifference"))
    : ""
  const qrUrl = buildCompactQrUrl(shareOrigin, activeDish)
  const trimmedCraving = craving.trim()

  return (
    <div className="fc-root">
      <div className="fc-diner-chassis">
        <span className="fc-corner-bracket tl" aria-hidden="true">
          <span className="fc-bracket-rivet" />
        </span>
        <span className="fc-corner-bracket tr" aria-hidden="true">
          <span className="fc-bracket-rivet" />
        </span>
        <span className="fc-corner-bracket bl" aria-hidden="true">
          <span className="fc-bracket-rivet" />
        </span>
        <span className="fc-corner-bracket br" aria-hidden="true">
          <span className="fc-bracket-rivet" />
        </span>

        <header className="fc-instrument-brow">
          <div className="fc-brow-top-row">
            <div className="fc-brass-plaque">
              <span className="fc-plaque-title">{t("page.title")}</span>
              <span className="fc-plaque-sub">{t("page.subtitle")}</span>
            </div>
            <div className="fc-bakelite-group">
              <button
                type="button"
                className="fc-bakelite-btn gold-text"
                onClick={() => {
                  performHaptic?.("tap")
                  openBlindBox()
                }}
              >
                {t("page.blindBoxBtn")}({data.candidates.length})
              </button>
              <button
                type="button"
                className="fc-bakelite-btn"
                onClick={() => {
                  performHaptic?.("tap")
                  openSettings()
                }}
              >
                {t("page.settingsBtn")}
              </button>
            </div>
          </div>

          <div className="fc-brow-flap-row">
            <div className="fc-flap-clock-bar">
              <div className="fc-flap-date-part">
                <FlapCard value={clock.month} />
                {monthUnit && <span className="fc-flap-unit">{monthUnit}</span>}
                <FlapCard value={clock.day} />
                {dayUnit && <span className="fc-flap-unit">{dayUnit}</span>}
              </div>
              <div className="fc-flap-time-part">
                <FlapCard value={clock.hour} />
                <span className="fc-flap-colon">:</span>
                <FlapCard value={clock.min} />
                <span className="fc-flap-colon">:</span>
                <FlapCard value={clock.sec} variant="sec" />
              </div>
            </div>

            {hasByok ? (
              <div className="fc-flap-group">
                <span className="fc-flap-label">{t("status.flapByokLabel")}</span>
                <FlapCard value={t("status.flapUnlimited")} variant="emerald" />
              </div>
            ) : (
              <div className="fc-flap-group">
                <span className="fc-flap-label">{t("status.flapFreeLabel")}</span>
                <FlapCard value={remStr} variant="amber" />
                <span className="fc-flap-label">/</span>
                <FlapCard value={limStr} variant="amber" />
              </div>
            )}
          </div>
        </header>

        {topBanner}

        <section className="fc-order-pad-wrap">
          <div className="fc-brass-clip" aria-hidden="true">
            <span className="fc-clip-recess" />
            <span className="fc-clip-tongue" />
          </div>

          <div className="fc-order-pad">
            <div className="fc-pad-form-header">
              <span className="fc-pad-title">{t("input.label")}</span>
              <div className="fc-pad-sub-col">
                {recentDishes.length > 0
                  ? t("status.recentPrefix", {
                      hours: data.historyWindowHours,
                      items: recentDishes.join("、"),
                    })
                  : t("status.recentEmpty", { hours: data.historyWindowHours })}
              </div>
            </div>

            {session.exclusions.length > 0 && (
              <div className="fc-pad-excl-row">
                <span className="fc-excl-label">{t("input.exclusionsLabel")}</span>
                <div className="fc-excl-items-wrap">
                  {session.exclusions.map((item) => (
                    <button
                      key={item}
                      type="button"
                      className="fc-crossed-item"
                      aria-label={t("input.restoreExclusion", { name: item })}
                      onClick={() => {
                        performHaptic?.("tap")
                        restoreExclusion(item)
                        notify("info", t("toast.exclusionRestored", { name: item }))
                      }}
                    >
                      <span>{item}</span>
                      <svg
                        className="fc-strike-svg"
                        viewBox="0 0 80 14"
                        preserveAspectRatio="none"
                        aria-hidden="true"
                      >
                        <path
                          d="M2 8 Q24 5, 42 7 T78 6"
                          fill="none"
                          stroke="#B8271B"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                        <path
                          d="M4 11 Q30 8, 52 10 T76 8"
                          fill="none"
                          stroke="#B8271B"
                          strokeWidth="1.3"
                          strokeLinecap="round"
                          opacity="0.85"
                        />
                      </svg>
                      <span className="fc-red-x">×</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <textarea
              ref={textareaRef}
              className="fc-pad-textarea"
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

            <div className="fc-printed-checklist">
              <span className="fc-checklist-label">{t("input.quickLabel")}</span>
              <div className="fc-checklist-items">
                {quickPrompts.map((prompt) => {
                  const checked = Boolean(trimmedCraving) && trimmedCraving === prompt.text.trim()
                  return (
                    <button
                      key={prompt.label}
                      type="button"
                      className={`fc-check-item${checked ? " checked" : ""}`}
                      onClick={() => {
                        performHaptic?.("tap")
                        if (checked) {
                          setCraving("")
                        } else {
                          setCraving(prompt.text)
                        }
                      }}
                    >
                      <span className="fc-check-box">
                        <svg
                          className="fc-check-mark-svg"
                          viewBox="0 0 20 18"
                          aria-hidden="true"
                        >
                          <path
                            d="M3 10.5 L7.5 14.5 Q12 8.5 18.5 2"
                            fill="none"
                            stroke="#B8271B"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </span>
                      <span>{prompt.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </section>

        <div className="fc-register-key-collar">
          <div className="fc-register-key-well">
            <button
              type="button"
              className="fc-btn-register-plunger"
              disabled={session.isSubmitting}
              onClick={() => void handleSubmit()}
            >
              <span>{session.isSubmitting ? t("input.submitting") : t("input.submit")}</span>
            </button>
          </div>
        </div>

        <section className="fc-chute-section">
          <div className="fc-chute-recess">
            <div className="fc-chute-caption">{t("input.dispenserSlot")}</div>
            <div className="fc-chute-slot-housing">
              <div className="fc-brass-tear-bar" />
              <svg
                className="fc-brass-tear-teeth"
                viewBox="0 0 400 5"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id={toothGradId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#A98643" />
                    <stop offset="100%" stopColor="#6E5322" />
                  </linearGradient>
                  <pattern
                    id={toothPatternId}
                    width="8"
                    height="5"
                    patternUnits="userSpaceOnUse"
                  >
                    <polygon points="0,0 4,5 8,0" fill={`url(#${toothGradId})`} />
                  </pattern>
                </defs>
                <rect width="400" height="5" fill={`url(#${toothPatternId})`} />
              </svg>
            </div>
          </div>

          {session.lastDecision && (
            <div className="fc-slip-viewport">
              <TicketErrorBoundary key={session.ticketSerial} fallback={<TicketFallback t={t} />}>
                <TicketCard
                  decision={session.lastDecision}
                  serialNo={session.ticketSerial}
                  timeStr={session.ticketTime}
                  shareUrl={qrUrl}
                  t={t}
                  onAccept={handleAcceptMeal}
                  onRevoke={handleRevokeMeal}
                  onOpenShare={() => {
                    performHaptic?.("tap")
                    openShare()
                  }}
                  onRefocus={handleRefocus}
                  onOpenBlindBox={() => {
                    performHaptic?.("tap")
                    openBlindBox()
                  }}
                  onOpenDuel={() => {
                    performHaptic?.("tap")
                    openDuel()
                  }}
                />
              </TicketErrorBoundary>
            </div>
          )}
        </section>
      </div>

      <footer className="fc-page-footer">
        <div className="fc-footer-links">
          <button
            type="button"
            className="fc-footer-github-link fc-footer-intro-btn"
            onClick={() => {
              performHaptic?.("tap")
              openWelcome()
            }}
          >
            <span>{t("page.introBtn")}</span>
          </button>
          <a
            href="https://github.com/HaoxiangXia/fork-cast"
            target="_blank"
            rel="noopener noreferrer"
            className="fc-footer-github-link"
          >
            <svg
              viewBox="0 0 16 16"
              width="15"
              height="15"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.012 8.012 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
            </svg>
            <span>{t("page.githubLink")}</span>
            <svg
              viewBox="0 0 12 12"
              width="11"
              height="11"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3.5 1.5h7v7M10.5 1.5L4.5 7.5" />
            </svg>
          </a>
        </div>
        <span className="fc-footer-tagline">{t("page.footerTagline")}</span>
      </footer>

      <WelcomeModal
        open={session.welcomeOpen}
        candidates={data.candidates}
        t={t}
        onSetCandidates={setCandidates}
        onAddCandidate={settingsActions.addCandidate}
        onRemoveCandidate={settingsActions.removeCandidate}
        onConfirmStart={closeWelcome}
        onOpenSettings={() => {
          closeWelcome()
          openSettings()
        }}
        onClose={closeWelcome}
      />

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
        shareUrl={qrUrl}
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
        showServerUrlEditor={showServerUrlEditor}
        actions={settingsActions}
        t={t}
        onClose={closeSettings}
      />
    </div>
  )
}
