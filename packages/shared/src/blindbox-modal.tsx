import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { useForkCastPlatform } from "./adapters"
import type { TranslateFn } from "./types"

interface BlindBoxModalProps {
  readonly open: boolean
  readonly candidates: readonly string[]
  readonly exclusions: readonly string[]
  readonly t: TranslateFn
  readonly onClose: () => void
  readonly onAccept: (dish: string) => void
}

export function BlindBoxModal({
  open,
  candidates,
  exclusions,
  t,
  onClose,
  onAccept,
}: BlindBoxModalProps): ReactNode {
  const { performHaptic } = useForkCastPlatform()
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [rolling, setRolling] = useState(false)
  const [displayDish, setDisplayDish] = useState("")
  const [selectedDish, setSelectedDish] = useState<string | null>(null)
  const [offsetY, setOffsetY] = useState(0)

  const available = candidates.filter((item) => !exclusions.includes(item))

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const startRoll = useCallback(() => {
    clearTimer()
    if (available.length === 0) {
      setRolling(false)
      setSelectedDish(null)
      setDisplayDish("")
      setOffsetY(0)
      performHaptic?.("reject")
      return
    }

    const chosen = available[Math.floor(Math.random() * available.length)] ?? available[0]!
    setRolling(true)
    setSelectedDish(null)
    performHaptic?.("dragStart")

    let step = 0
    const maxSteps = 16

    const tick = () => {
      step += 1
      const preview = available[Math.floor(Math.random() * available.length)] ?? chosen
      setDisplayDish(preview)
      setOffsetY(step % 2 === 0 ? -3 : 3)
      performHaptic?.("segmentTick")

      if (step < maxSteps) {
        const delay = 40 + Math.pow(step / maxSteps, 2) * 160
        timerRef.current = setTimeout(tick, delay)
      } else {
        setOffsetY(0)
        setDisplayDish(chosen)
        setSelectedDish(chosen)
        setRolling(false)
        performHaptic?.("confirm")
      }
    }

    tick()
  }, [available, clearTimer, performHaptic])

  useEffect(() => {
    if (open) {
      startRoll()
    } else {
      clearTimer()
      setRolling(false)
      setSelectedDish(null)
      setDisplayDish("")
      setOffsetY(0)
    }
    return clearTimer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null

  return (
    <div
      className="fc-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !rolling) onClose()
      }}
    >
      <div className="fc-modal-box fc-modal-machine" style={{ textAlign: "center", maxWidth: "400px" }}>
        <div className="fc-modal-head">
          <div className="fc-modal-head-title-wrap">
            <span className="fc-modal-title-text">{t("blindBox.title")}</span>
            <span className="fc-modal-sub-text">{t("blindBox.tag")}</span>
          </div>
          <button
            type="button"
            className="fc-modal-close"
            onClick={() => {
              if (!rolling) onClose()
            }}
          >
            ✕
          </button>
        </div>

        <div className="fc-modal-content" style={{ padding: "18px 16px 20px", gap: "14px" }}>
          <div className="fc-drum-bezel">
            <div className="fc-drum-window">
              <div className="fc-drum-cylinder">
                <div
                  className="fc-drum-dish-main"
                  style={{ transform: `translateY(${offsetY}px)` }}
                >
                  {available.length === 0 ? t("blindBox.empty") : displayDish || t("blindBox.ready")}
                </div>
              </div>
            </div>
          </div>

          {selectedDish && !rolling && (
            <div className="fc-blindbox-result-card">
              <div className="fc-fortune-tag">{t("blindBox.resultBadge")}</div>
              <div className="fc-fortune-dish">{selectedDish}</div>
              <div className="fc-fortune-hint">{t("blindBox.hint")}</div>
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "2px" }}>
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                className="fc-btn-share-ticket"
                disabled={rolling || available.length === 0}
                style={{ flex: 1 }}
                onClick={startRoll}
              >
                {selectedDish ? t("blindBox.reroll") : t("blindBox.roll")}
              </button>
              {selectedDish && !rolling && (
                <button
                  type="button"
                  className="fc-btn-eat"
                  style={{ flex: 1 }}
                  onClick={() => {
                    performHaptic?.("confirm")
                    onAccept(selectedDish)
                  }}
                >
                  {t("blindBox.accept")}
                </button>
              )}
            </div>
            <button
              type="button"
              className="fc-btn-revoke"
              style={{ width: "100%" }}
              onClick={onClose}
            >
              {t("blindBox.close")}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
