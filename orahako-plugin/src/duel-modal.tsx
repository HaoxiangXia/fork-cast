import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { Check, Swords, Trophy } from "lucide-react"
import type { Translator } from "@orahako/sdk"
import {
  Badge,
  Button,
  ResponsiveModal,
  ResponsiveModalBody,
  ResponsiveModalContent,
  ResponsiveModalDescription,
  ResponsiveModalFooter,
  ResponsiveModalHeader,
  ResponsiveModalTitle,
  cn,
  useHaptics,
} from "@orahako/ui-primitives"
import type { ForkCastDictionary } from "./dictionary"

interface DuelModalProps {
  readonly open: boolean
  readonly contenders: readonly string[]
  readonly winner: string | null
  readonly t: Translator<ForkCastDictionary>
  readonly onClose: () => void
  readonly onAccept: () => void
}

const WHEEL_COLORS = ["#D73318", "#C27911", "#1F2937", "#0284C7"]

function drawDuelWheel(
  canvas: HTMLCanvasElement | null,
  contenders: readonly string[],
  rotation: number
): void {
  if (!canvas) return
  const ctx = canvas.getContext("2d")
  if (!ctx) return

  const size = canvas.width
  const cx = size / 2
  const cy = size / 2
  const radius = cx - 6
  const count = Math.max(contenders.length, 2)
  const arc = (2 * Math.PI) / count

  ctx.clearRect(0, 0, size, size)

  for (let i = 0; i < count; i += 1) {
    const startAngle = rotation + i * arc
    ctx.beginPath()
    ctx.fillStyle = WHEEL_COLORS[i % WHEEL_COLORS.length] ?? "#D73318"
    ctx.moveTo(cx, cy)
    ctx.arc(cx, cy, radius, startAngle, startAngle + arc)
    ctx.closePath()
    ctx.fill()

    ctx.strokeStyle = "#FFFFFF"
    ctx.lineWidth = 2
    ctx.stroke()

    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(startAngle + arc / 2)
    ctx.textAlign = "right"
    ctx.fillStyle = "#FFFFFF"
    ctx.font = "700 13px sans-serif"
    ctx.shadowColor = "rgba(0,0,0,0.45)"
    ctx.shadowBlur = 4
    const label = contenders[i] ?? `#${i + 1}`
    const clipped = label.length > 8 ? `${label.slice(0, 7)}…` : label
    ctx.fillText(clipped, radius - 16, 5)
    ctx.restore()
  }

  ctx.beginPath()
  ctx.arc(cx, cy, 14, 0, 2 * Math.PI)
  ctx.fillStyle = "#FFFFFF"
  ctx.fill()
  ctx.strokeStyle = "#1E2721"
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

  const displayContenders =
    contenders.length >= 2
      ? contenders
      : [contenders[0] ?? "A", contenders[1] ?? winner ?? "B"]
  const resolvedWinner = winner ?? displayContenders[0] ?? ""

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
      drawDuelWheel(canvasRef.current, displayContenders, 0)
    })
    return () => cancelAnimationFrame(id)
  }, [open, displayContenders.join("|")])

  const handleSpin = useCallback(() => {
    if (spinning || settled) return
    setSpinning(true)
    performHaptic("dragStart")

    const targetIndex = Math.max(0, displayContenders.indexOf(resolvedWinner))
    const count = displayContenders.length
    const arc = (2 * Math.PI) / count
    const targetMiddle = -Math.PI / 2 - (targetIndex * arc + arc / 2)
    const finalAngle = 6 * 2 * Math.PI + targetMiddle

    const duration = 2600
    const startTime = performance.now()
    let lastTick = -1

    const step = (now: number) => {
      const elapsed = now - startTime
      const progress = Math.min(elapsed / duration, 1)
      const ease = 1 - Math.pow(1 - progress, 3)
      drawDuelWheel(canvasRef.current, displayContenders, ease * finalAngle)

      const tick = Math.floor(elapsed / 140)
      if (tick !== lastTick && progress < 0.92) {
        lastTick = tick
        setActiveIndex(tick % count)
        if (tick % 2 === 0) performHaptic("segmentFrequentTick")
      }

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(step)
      } else {
        rafRef.current = null
        setSpinning(false)
        setSettled(true)
        setActiveIndex(targetIndex)
        performHaptic("confirm")
      }
    }

    rafRef.current = requestAnimationFrame(step)
  }, [displayContenders, performHaptic, resolvedWinner, settled, spinning])

  return (
    <ResponsiveModal open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <ResponsiveModalContent className="sm:max-w-md">
        <ResponsiveModalHeader>
          <ResponsiveModalTitle className="flex items-center gap-2">
            <Swords className="size-4 text-primary" />
            {t("duel.title")}
          </ResponsiveModalTitle>
          <ResponsiveModalDescription>{t("duel.subtitle")}</ResponsiveModalDescription>
        </ResponsiveModalHeader>

        <ResponsiveModalBody className="flex flex-col items-center gap-4 py-2">
          <div className="grid w-full grid-cols-2 gap-2.5">
            {displayContenders.slice(0, 2).map((name, idx) => {
              const isWinner = settled && name === resolvedWinner
              const isDimmed = settled && name !== resolvedWinner
              const isPulsing = spinning && activeIndex === idx
              return (
                <div
                  key={`${name}-${idx}`}
                  className={cn(
                    "rounded-xl border px-3 py-2.5 text-center transition-all",
                    isWinner
                      ? "border-primary bg-primary/12 text-primary shadow-sm"
                      : isPulsing
                        ? "border-primary/50 bg-muted text-foreground"
                        : isDimmed
                          ? "border-border/50 bg-muted/40 text-muted-foreground opacity-55"
                          : "border-border/70 bg-muted/50 text-foreground"
                  )}
                >
                  <div className="truncate text-sm font-semibold">{name}</div>
                </div>
              )
            })}
          </div>

          <div className="relative flex items-center justify-center pt-2">
            <div
              className="pointer-events-none absolute top-0 left-1/2 z-10 -translate-x-1/2 border-x-[8px] border-t-[14px] border-x-transparent border-t-primary"
              aria-hidden="true"
            />
            <canvas
              ref={canvasRef}
              width={236}
              height={236}
              className="size-[236px] rounded-full shadow-inner"
            />
          </div>

          {settled && (
            <div className="flex w-full items-center justify-between rounded-xl bg-primary/10 px-4 py-2.5 text-primary">
              <div className="flex items-center gap-2 text-xs font-medium">
                <Trophy className="size-4 shrink-0" />
                <span>{t("duel.winnerPrefix")}</span>
              </div>
              <Badge className="bg-primary text-primary-foreground">{resolvedWinner}</Badge>
            </div>
          )}
        </ResponsiveModalBody>

        <ResponsiveModalFooter>
          {!settled ? (
            <Button className="w-full" disabled={spinning} onClick={handleSpin}>
              {spinning ? t("duel.spinning") : t("duel.spin")}
            </Button>
          ) : (
            <Button className="w-full gap-1.5" onClick={onAccept}>
              <Check className="size-4" />
              {t("duel.accept")}
            </Button>
          )}
        </ResponsiveModalFooter>
      </ResponsiveModalContent>
    </ResponsiveModal>
  )
}
