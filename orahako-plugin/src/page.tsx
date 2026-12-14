import { useCallback, useRef, useState, type ReactNode } from "react"
import { Dices, Loader2, SlidersHorizontal, Sparkles, UtensilsCrossed, X } from "lucide-react"
import { toast } from "sonner"
import type { DerivedComponentProps, ObservableSource } from "@orahako/sdk"
import {
  Badge,
  Button,
  Card,
  CardContent,
  ResponsiveModal,
  ResponsiveModalBody,
  ResponsiveModalContent,
  ResponsiveModalDescription,
  ResponsiveModalFooter,
  ResponsiveModalHeader,
  ResponsiveModalTitle,
  Textarea,
  useHaptics,
} from "@orahako/ui-primitives"
import { BlindBoxModal } from "./blindbox-modal"
import type { ForkCastDictionary } from "./dictionary"
import { DuelModal } from "./duel-modal"
import { SettingsPanel, type SettingsPanelActions } from "./settings-panel"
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
  readonly submitDecision: (craving: string) => Promise<boolean>
  readonly acceptDish: (dish: string) => void
  readonly revokeDish: (dish: string) => void
  readonly copyShareText: (decision: DecisionResponse) => Promise<void>
  readonly openBlindBox: () => void
  readonly closeBlindBox: () => void
  readonly openDuel: () => void
  readonly closeDuel: () => void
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

export function ForkCastPage({
  t,
  useStore,
  useSecrets,
  useSession,
  submitDecision,
  acceptDish,
  revokeDish,
  copyShareText,
  openBlindBox,
  closeBlindBox,
  openDuel,
  closeDuel,
  openSettings,
  closeSettings,
  restoreExclusion,
  settingsActions,
}: ForkCastPageProps): ReactNode {
  const performHaptic = useHaptics()
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const [craving, setCraving] = useState("")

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
    performHaptic("tap")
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
    textareaRef.current?.focus()
  }, [])

  const quickPrompts = [
    { label: t("input.quickTags.hotSoup"), text: t("input.quickTags.hotSoupText") },
    { label: t("input.quickTags.light"), text: t("input.quickTags.lightText") },
    { label: t("input.quickTags.treat"), text: t("input.quickTags.treatText") },
    { label: t("input.quickTags.random"), text: t("input.quickTags.randomText") },
  ]

  const hasByok = Boolean(secrets.apiKey.trim())
  const quotaLabel = hasByok
    ? t("status.quotaByok")
    : session.quotaRemaining > 0
      ? t("status.quotaFree", {
          remaining: session.quotaRemaining,
          limit: session.quotaLimit,
        })
      : t("status.quotaExhausted")

  return (
    <div className="flex flex-col gap-4 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <UtensilsCrossed className="size-4.5" />
          </div>
          <div>
            <h1 className="text-lg leading-tight font-semibold text-foreground">
              {t("page.title")}
            </h1>
            <p className="text-xs text-muted-foreground">{t("page.subtitle")}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="gap-1.5"
            onClick={() => {
              performHaptic("tap")
              openBlindBox()
            }}
          >
            <Dices className="size-4" />
            {t("page.blindBoxBtn")}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => {
              performHaptic("tap")
              openSettings()
            }}
          >
            <SlidersHorizontal className="size-4" />
            {t("page.settingsBtn")}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Badge
          variant={!hasByok && session.quotaRemaining <= 0 ? "destructive" : "secondary"}
          className="font-normal"
        >
          {quotaLabel}
        </Badge>
        <Badge variant="secondary" className="font-normal">
          {t("status.poolCount", { count: data.candidates.length })}
        </Badge>
        <Badge variant="outline" className="max-w-full truncate font-normal text-muted-foreground">
          {recentDishes.length > 0
            ? t("status.recentPrefix", {
                hours: data.historyWindowHours,
                items: recentDishes.join("、"),
              })
            : t("status.recentEmpty", { hours: data.historyWindowHours })}
        </Badge>
      </div>

      <Card className="border border-border/70 bg-card shadow-sm">
        <CardContent className="flex flex-col gap-3.5 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-foreground">{t("input.label")}</span>
            <Badge variant="outline" className="text-[11px] font-normal text-muted-foreground">
              {hasByok ? data.model : "gemini-decision-1"}
            </Badge>
          </div>

          <Textarea
            ref={textareaRef}
            value={craving}
            onChange={(e) => setCraving(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                void handleSubmit()
              }
            }}
            rows={3}
            placeholder={t("input.placeholder")}
            className="resize-none bg-muted/40"
          />

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-muted-foreground">{t("input.quickLabel")}:</span>
            {quickPrompts.map((prompt) => (
              <button
                key={prompt.label}
                type="button"
                onClick={() => {
                  performHaptic("tap")
                  setCraving(prompt.text)
                }}
                className="rounded-full bg-muted px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-primary/12 hover:text-primary active:scale-[0.98]"
              >
                {prompt.label}
              </button>
            ))}
          </div>

          {session.exclusions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-muted/50 px-3 py-2">
              <span className="text-xs text-muted-foreground">{t("input.exclusionsLabel")}:</span>
              {session.exclusions.map((item) => (
                <Badge key={item} variant="outline" className="gap-1 bg-card text-xs font-normal">
                  <span>{item}</span>
                  <button
                    type="button"
                    onClick={() => {
                      performHaptic("tap")
                      restoreExclusion(item)
                      toast.info(t("toast.exclusionRestored", { name: item }))
                    }}
                    aria-label={t("input.restoreExclusion", { name: item })}
                    className="rounded-full text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}

          <Button
            type="button"
            size="lg"
            disabled={session.isSubmitting}
            onClick={() => void handleSubmit()}
            className="w-full gap-2 font-semibold"
          >
            {session.isSubmitting ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                {t("input.submitting")}
              </>
            ) : (
              <>
                <Sparkles className="size-4" />
                {t("input.submit")}
              </>
            )}
          </Button>
        </CardContent>
      </Card>

      {session.lastDecision && (
        <TicketCard
          decision={session.lastDecision}
          t={t}
          onAccept={handleAcceptMeal}
          onRevoke={handleRevokeMeal}
          onShare={(decision) => void copyShareText(decision)}
          onRefocus={handleRefocus}
          onOpenBlindBox={openBlindBox}
          onOpenDuel={openDuel}
        />
      )}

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

      <ResponsiveModal
        open={session.settingsOpen}
        onOpenChange={(next) => (!next ? closeSettings() : openSettings())}
      >
        <ResponsiveModalContent className="sm:max-w-lg">
          <ResponsiveModalHeader>
            <ResponsiveModalTitle>{t("settings.title")}</ResponsiveModalTitle>
            <ResponsiveModalDescription>{t("settings.description")}</ResponsiveModalDescription>
          </ResponsiveModalHeader>
          <ResponsiveModalBody className="py-2">
            <SettingsPanel
              data={data}
              secrets={secrets}
              actions={settingsActions}
              t={t}
              nested
            />
          </ResponsiveModalBody>
          <ResponsiveModalFooter>
            <Button type="button" className="w-full sm:w-auto" onClick={closeSettings}>
              {t("settings.done")}
            </Button>
          </ResponsiveModalFooter>
        </ResponsiveModalContent>
      </ResponsiveModal>
    </div>
  )
}
