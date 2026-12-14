import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { Check, Dices, RefreshCw } from "lucide-react"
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
  useHaptics,
} from "@orahako/ui-primitives"
import type { ForkCastDictionary } from "./dictionary"

interface BlindBoxModalProps {
  readonly open: boolean
  readonly candidates: readonly string[]
  readonly exclusions: readonly string[]
  readonly t: Translator<ForkCastDictionary>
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
  const performHaptic = useHaptics()
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [rolling, setRolling] = useState(false)
  const [displayDish, setDisplayDish] = useState("")
  const [selectedDish, setSelectedDish] = useState<string | null>(null)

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
      return
    }

    const chosen = available[Math.floor(Math.random() * available.length)] ?? available[0]
    setRolling(true)
    setSelectedDish(null)
    performHaptic("dragStart")

    let step = 0
    const maxSteps = 16

    const tick = () => {
      step += 1
      const preview = available[Math.floor(Math.random() * available.length)] ?? chosen
      setDisplayDish(preview)
      if (step % 2 === 0) performHaptic("segmentTick")

      if (step < maxSteps) {
        const delay = 40 + Math.pow(step / maxSteps, 2) * 150
        timerRef.current = setTimeout(tick, delay)
      } else {
        setDisplayDish(chosen)
        setSelectedDish(chosen)
        setRolling(false)
        performHaptic("confirm")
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
    }
    return clearTimer
  }, [open])

  return (
    <ResponsiveModal open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <ResponsiveModalContent className="sm:max-w-md">
        <ResponsiveModalHeader>
          <ResponsiveModalTitle className="flex items-center gap-2">
            <Dices className="size-4 text-primary" />
            {t("blindBox.title")}
          </ResponsiveModalTitle>
          <ResponsiveModalDescription>{t("blindBox.subtitle")}</ResponsiveModalDescription>
        </ResponsiveModalHeader>

        <ResponsiveModalBody className="flex flex-col items-center gap-4 py-3">
          {available.length === 0 ? (
            <div className="w-full rounded-xl bg-muted/60 px-4 py-6 text-center text-sm text-muted-foreground">
              {t("blindBox.empty")}
            </div>
          ) : (
            <div className="flex w-full flex-col items-center gap-2.5 rounded-2xl bg-muted/55 px-4 py-7 text-center">
              {selectedDish && !rolling && (
                <Badge className="bg-primary/12 text-primary hover:bg-primary/12">
                  {t("blindBox.resultBadge")}
                </Badge>
              )}
              <div className="min-h-[2.25rem] text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                {displayDish || t("blindBox.ready")}
              </div>
              {rolling && (
                <div className="text-xs text-muted-foreground">{t("blindBox.rolling")}</div>
              )}
            </div>
          )}
        </ResponsiveModalBody>

        <ResponsiveModalFooter>
          <Button
            variant="secondary"
            className="gap-1.5"
            disabled={rolling || available.length === 0}
            onClick={startRoll}
          >
            <RefreshCw className="size-4" />
            {selectedDish ? t("blindBox.reroll") : t("blindBox.roll")}
          </Button>
          {selectedDish && !rolling ? (
            <Button className="gap-1.5" onClick={() => onAccept(selectedDish)}>
              <Check className="size-4" />
              {t("blindBox.accept")}
            </Button>
          ) : (
            <Button variant="outline" onClick={onClose}>
              {t("blindBox.close")}
            </Button>
          )}
        </ResponsiveModalFooter>
      </ResponsiveModalContent>
    </ResponsiveModal>
  )
}
