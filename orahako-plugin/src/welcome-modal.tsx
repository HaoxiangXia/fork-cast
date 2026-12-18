import { useRef, useState, type ReactNode } from "react"
import { Sparkles, UtensilsCrossed } from "lucide-react"
import { toast } from "sonner"
import type { Translator } from "@orahako/sdk"
import { useHaptics } from "@orahako/ui-primitives"
import type { ForkCastDictionary } from "./dictionary"
import { CANDIDATE_POOL_CAP, DEFAULT_PRESET_CANDIDATES } from "./meta"

interface WelcomeModalProps {
  readonly open: boolean
  readonly candidates: readonly string[]
  readonly t: Translator<ForkCastDictionary>
  readonly onSetCandidates: (list: readonly string[]) => void
  readonly onAddCandidate: (name: string) => "added" | "duplicate" | "full" | "empty"
  readonly onRemoveCandidate: (name: string) => void
  readonly onConfirmStart: () => void
  readonly onOpenSettings: () => void
  readonly onClose: () => void
}

export function WelcomeModal({
  open,
  candidates,
  t,
  onSetCandidates,
  onAddCandidate,
  onRemoveCandidate,
  onConfirmStart,
  onOpenSettings,
  onClose,
}: WelcomeModalProps): ReactNode {
  const performHaptic = useHaptics()
  const [customDraft, setCustomDraft] = useState("")
  const inputRef = useRef<HTMLInputElement | null>(null)

  if (!open) return null

  const customItems = candidates.filter(
    (item) => !DEFAULT_PRESET_CANDIDATES.includes(item)
  )

  const handleTogglePreset = (dish: string) => {
    performHaptic("tap")
    if (candidates.includes(dish)) {
      onSetCandidates(candidates.filter((item) => item !== dish))
      return
    }
    if (candidates.length >= CANDIDATE_POOL_CAP) {
      toast.error(t("toast.candidateFull", { cap: CANDIDATE_POOL_CAP }))
      return
    }
    onSetCandidates([...candidates, dish])
  }

  const handleSelectAllPresets = () => {
    performHaptic("tap")
    const next = [...customItems, ...DEFAULT_PRESET_CANDIDATES].slice(
      0,
      CANDIDATE_POOL_CAP
    )
    onSetCandidates(next)
  }

  const handleClearAll = () => {
    performHaptic("tap")
    onSetCandidates([])
  }

  const handleAddCustom = () => {
    const trimmed = customDraft.trim()
    if (!trimmed) {
      inputRef.current?.focus()
      return
    }
    const status = onAddCandidate(trimmed)
    if (status === "added") {
      performHaptic("confirm")
      toast.success(t("toast.candidateAdded", { name: trimmed }))
      setCustomDraft("")
    } else if (status === "duplicate") {
      performHaptic("reject")
      toast.info(t("toast.candidateDuplicate"))
    } else if (status === "full") {
      performHaptic("reject")
      toast.error(t("toast.candidateFull", { cap: CANDIDATE_POOL_CAP }))
    }
  }

  const handleStart = () => {
    if (candidates.length === 0) {
      performHaptic("reject")
      toast.error(t("welcome.poolEmptyWarn"))
      return
    }
    performHaptic("confirm")
    onConfirmStart()
  }

  const handleOpenAdvanced = () => {
    performHaptic("tap")
    onOpenSettings()
  }

  return (
    <div
      className="fc-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          if (candidates.length === 0) {
            toast.error(t("welcome.poolEmptyWarn"))
            return
          }
          onClose()
        }
      }}
    >
      <div className="fc-modal-box fc-modal-ledger fc-welcome-ledger">
        <div className="fc-modal-head">
          <div>
            <div className="fc-modal-title-text">{t("welcome.title")}</div>
            <p className="fc-welcome-tagline">{t("welcome.tagline")}</p>
          </div>
          <button
            type="button"
            className="fc-modal-close"
            onClick={() => {
              if (candidates.length === 0) {
                toast.error(t("welcome.poolEmptyWarn"))
                return
              }
              onClose()
            }}
            aria-label="close"
          >
            ✕
          </button>
        </div>

        <div className="fc-modal-content">
          <div className="fc-welcome-feature-card">
            <div className="fc-welcome-feature-head">
              <span className="fc-welcome-step-no">01</span>
              <span className="fc-welcome-feature-title">{t("welcome.point1Title")}</span>
            </div>
            <p className="fc-welcome-feature-desc">{t("welcome.point1Desc")}</p>
          </div>

          <div className="fc-welcome-feature-card">
            <div className="fc-welcome-feature-head">
              <span className="fc-welcome-step-no">02</span>
              <span className="fc-welcome-feature-title">{t("welcome.point2Title")}</span>
            </div>
            <p className="fc-welcome-feature-desc">{t("welcome.point2Desc")}</p>
          </div>

          <div className="fc-welcome-pool-card">
            <div className="fc-welcome-feature-head">
              <span className="fc-welcome-step-no">03</span>
              <span className="fc-welcome-feature-title">{t("welcome.point3Title")}</span>
            </div>
            <p className="fc-welcome-feature-desc">{t("welcome.point3Desc")}</p>

            <div className="fc-welcome-pool-toolbar">
              <span className="fc-welcome-count-pill">
                <UtensilsCrossed className="size-3" />
                <span>{t("welcome.selectedCount", { count: candidates.length })}</span>
              </span>
              <div className="fc-welcome-toolbar-btns">
                <button
                  type="button"
                  className="fc-welcome-mini-btn"
                  onClick={handleSelectAllPresets}
                >
                  {t("welcome.selectAll")}
                </button>
                <button
                  type="button"
                  className="fc-welcome-mini-btn"
                  onClick={handleClearAll}
                >
                  {t("welcome.clearAll")}
                </button>
              </div>
            </div>

            <div className="fc-welcome-preset-grid">
              {DEFAULT_PRESET_CANDIDATES.map((dish) => {
                const checked = candidates.includes(dish)
                return (
                  <button
                    key={dish}
                    type="button"
                    className={`fc-welcome-preset-item${checked ? " checked" : ""}`}
                    onClick={() => handleTogglePreset(dish)}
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
                    <span className="fc-welcome-preset-name">{dish}</span>
                  </button>
                )
              })}
            </div>

            <div className="fc-add-row">
              <input
                ref={inputRef}
                type="text"
                className="fc-input-clean"
                value={customDraft}
                onChange={(e) => setCustomDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault()
                    handleAddCustom()
                  }
                }}
                placeholder={t("welcome.customPlaceholder")}
              />
              <button
                type="button"
                className="fc-btn-add"
                onClick={handleAddCustom}
              >
                {t("welcome.customAdd")}
              </button>
            </div>

            {customItems.length > 0 && (
              <div className="fc-welcome-custom-wrap">
                <span className="fc-welcome-custom-label">
                  {t("welcome.customSectionLabel")}
                </span>
                <div className="fc-welcome-custom-chips">
                  {customItems.map((item) => (
                    <span key={item} className="fc-candidate-chip">
                      <span>{item}</span>
                      <button
                        type="button"
                        onClick={() => {
                          performHaptic("tap")
                          onRemoveCandidate(item)
                        }}
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {candidates.length === 0 && (
              <p className="fc-welcome-empty-warn">{t("welcome.poolEmptyWarn")}</p>
            )}
          </div>

          <details className="fc-welcome-privacy-card">
            <summary className="fc-welcome-privacy-summary">
              <span className="fc-welcome-step-no">04</span>
              <span className="fc-welcome-privacy-title">{t("welcome.privacySummary")}</span>
            </summary>
            <ul className="fc-welcome-privacy-list">
              <li>{t("welcome.privacyItem1")}</li>
              <li>{t("welcome.privacyItem2")}</li>
              <li>{t("welcome.privacyItem3")}</li>
            </ul>
          </details>
        </div>

        <div className="fc-welcome-footer">
          <button
            type="button"
            className="fc-btn-ledger-secondary fc-welcome-footer-sec"
            style={{ gap: "5px" }}
            onClick={handleOpenAdvanced}
          >
            <Sparkles className="size-3.5" />
            <span>{t("welcome.openSettingsBtn")}</span>
          </button>
          <button
            type="button"
            className="fc-btn-eat fc-welcome-footer-pri"
            onClick={handleStart}
          >
            {t("welcome.startBtn")}
          </button>
        </div>
      </div>
    </div>
  )
}
