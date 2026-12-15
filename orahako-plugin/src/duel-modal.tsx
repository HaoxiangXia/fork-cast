import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import type { Translator } from "@orahako/sdk"
import { useHaptics } from "@orahako/ui-primitives"
import type { ForkCastDictionary } from "./dictionary"

interface DuelModalProps {
  readonly open: boolean
  readonly contenders: readonly string[]
  readonly winner: string | null
  readonly t: Translator<ForkCastDictionary>
  readonly onClose: () => void
  readonly onAccept: () => void
}

const WHEEL_COLORS = ["#B8271B", "#B5893A"]

function resolveDuelPair(
  contenders: readonly string[],
  winner: string | null
): readonly [string, string] {
  const clean = contenders.filter(Boolean)
  let pair = clean.slice(0, 2)
  if (pair.length === 2 && winner && !pair.includes(winner)) {
    pair = [pair[0]!, winner]
  } else if (pair.length < 2) {
    const first = winner || pair[0] || "A"
    const second = pair.find((c) => c !== first) || "B"
    pair = [first, second]
  }
  return [pair[0]!, pair[1]!]
}

function drawDuelWheel(
  canvas: HTMLCanvasElement | null,
  pair: readonly [string, string],
  rotation: number
): void {
  if (!canvas) return
  const ctx = canvas.getContext("2d")
  if (!ctx) return

  const cx = canvas.width / 2
  const cy = canvas.height / 2
  const r = cx - 4
  const n = 2
  const arc = (2 * Math.PI) / n

  ctx.clearRect(0, 0, canvas.width, canvas.height)

  for (let i = 0; i < n; i += 1) {
    const angle = rotation + i * arc
    ctx.beginPath()
    ctx.fillStyle = WHEEL_COLORS[i % WHEEL_COLORS.length] ?? "#B8271B"
    ctx.moveTo(cx, cy)
    ctx.arc(cx, cy, r, angle, angle + arc)
    ctx.lineTo(cx, cy)
    ctx.fill()

    ctx.strokeStyle = "#FBF5E6"
    ctx.lineWidth = 2
    ctx.stroke()

    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(angle + arc / 2)
    ctx.textAlign = "right"
    ctx.fillStyle = "#FFFDF5"
    ctx.font = "900 14px sans-serif"
    ctx.shadowColor = "rgba(0,0,0,0.55)"
    ctx.shadowBlur = 4
    const label = pair[i] ?? `#${i + 1}`
    ctx.fillText(label.length > 8 ? `${label.slice(0, 7)}…` : label, r - 16, 5)
    ctx.restore()
  }

  ctx.beginPath()
  ctx.arc(cx, cy, 14, 0, 2 * Math.PI)
  ctx.fillStyle = "#D8B979"
  ctx.fill()
  ctx.strokeStyle = "#423010"
  ctx.lineWidth = 3
  ctx.stroke()
}

export function DuelModal({
  open,
  contenders,
  winner,
  t,
  onClose,
  onAccept,
}: DuelModalProps): ReactNode {
  const performHaptic = useHaptics()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const rafRef = useRef<number | null>(null)
  const [spinning, setSpinning] = useState(false)
  const [settled, setSettled] = useState(false)
  const [activeIndex, setActiveIndex] = useState<number | null>(null)

  const displayPair = resolveDuelPair(contenders, winner)
  const resolvedWinner =
    winner && displayPair.includes(winner) ? winner : displayPair[0]

  useEffect(() => {
    if (!open) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      setSpinning(false)
      setSettled(false)
      setActiveIndex(null)
      return
    }
    setSpinning(false)
    setSettled(false)
    setActiveIndex(null)
    const id = requestAnimationFrame(() => {
      drawDuelWheel(canvasRef.current, displayPair, 0)
    })
    return () => cancelAnimationFrame(id)
  }, [open, displayPair[0], displayPair[1]])

  const handleSpin = useCallback(() => {
    if (spinning || settled) return
    setSpinning(true)
    performHaptic("dragStart")

    const targetIndex = Math.max(0, displayPair.indexOf(resolvedWinner))
    const n = 2
    const arc = (2 * Math.PI) / n
    const targetMiddle = -Math.PI / 2 - (targetIndex * arc + arc / 2)
    const finalAngle = 6 * 2 * Math.PI + targetMiddle

    const duration = 2800
    const startTime = performance.now()
    let lastTick = -1

    const animate = (now: number) => {
      const elapsed = now - startTime
      const progress = Math.min(elapsed / duration, 1)
      const ease = 1 - Math.pow(1 - progress, 3)
      drawDuelWheel(canvasRef.current, displayPair, ease * finalAngle)

      const tick = Math.floor(elapsed / 120)
      if (tick !== lastTick && progress < 0.94) {
        lastTick = tick
        setActiveIndex(tick % 2)
        if (tick % 2 === 0) performHaptic("segmentFrequentTick")
      }

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(animate)
      } else {
        rafRef.current = null
        setSpinning(false)
        setSettled(true)
        setActiveIndex(targetIndex)
        performHaptic("confirm")
      }
    }

    rafRef.current = requestAnimationFrame(animate)
  }, [displayPair, performHaptic, resolvedWinner, settled, spinning])

  if (!open) return null

  const c0 = displayPair[0]
  const c1 = displayPair[1]
  const isZeroWinner = resolvedWinner === c0

  return (
    <div
      className="fc-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !spinning) onClose()
      }}
    >
      <div className="fc-modal-box fc-modal-machine" style={{ textAlign: "center", maxWidth: "420px" }}>
        <div className="fc-modal-head">
          <div className="fc-modal-head-title-wrap">
            <span className="fc-modal-title-text">{t("duel.title")}</span>
          </div>
          <button
            type="button"
            className="fc-modal-close"
            onClick={() => {
              if (!spinning) onClose()
            }}
          >
            ✕
          </button>
        </div>

        <div className="fc-modal-content" style={{ padding: "16px 16px 20px", gap: "14px" }}>
          <div className="fc-vs-arena">
            <div
              className={`fc-contender-card${
                settled
                  ? isZeroWinner
                    ? " winner"
                    : " dimmed"
                  : spinning && activeIndex === 0
                    ? " active-contender"
                    : ""
              }`}
            >
              <div className="fc-contender-name">{c0}</div>
            </div>
            <div className="fc-vs-badge">VS</div>
            <div
              className={`fc-contender-card${
                settled
                  ? !isZeroWinner
                    ? " winner"
                    : " dimmed"
                  : spinning && activeIndex === 1
                    ? " active-contender"
                    : ""
              }`}
            >
              <div className="fc-contender-name">{c1}</div>
            </div>
          </div>

          <div className="fc-duel-dial-stage">
            <div className="fc-duel-pointer">▼</div>
            <canvas ref={canvasRef} width={220} height={220} className="fc-duel-canvas" />
          </div>

          {settled && (
            <div className="fc-duel-winner-card">
              <div className="fc-winner-stamp">{t("duel.winnerPrefix")}</div>
              <div className="fc-winner-dish-title">{resolvedWinner}</div>
            </div>
          )}

          <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "2px" }}>
            {!settled ? (
              <button
                type="button"
                className="fc-btn-register-plunger"
                disabled={spinning}
                style={{ width: "100%", height: "50px", fontSize: "16px", letterSpacing: "3px" }}
                onClick={handleSpin}
              >
                {spinning ? t("duel.spinning") : t("duel.spin")}
              </button>
            ) : (
              <button
                type="button"
                className="fc-btn-eat"
                style={{ width: "100%", height: "52px", fontSize: "15px", fontWeight: 800 }}
                onClick={() => {
                  performHaptic("confirm")
                  onAccept()
                }}
              >
                {t("duel.accept")}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
