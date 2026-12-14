import type { ReactNode } from "react"
import { Check, Copy, Dices, RotateCcw, Sparkles, Swords, Utensils } from "lucide-react"
import type { Translator } from "@orahako/sdk"
import { Badge, Button, Card, CardContent, Progress, cn } from "@orahako/ui-primitives"
import type { ForkCastDictionary } from "./dictionary"
import type { DecisionResponse, VerdictType } from "./types"

interface TicketCardProps {
  readonly decision: DecisionResponse
  readonly t: Translator<ForkCastDictionary>
  readonly onAccept: (dish: string) => void
  readonly onRevoke: (dish: string) => void
  readonly onShare: (decision: DecisionResponse) => void
  readonly onRefocus: () => void
  readonly onOpenBlindBox: () => void
  readonly onOpenDuel: () => void
}

function getStampStyle(verdict: VerdictType): string {
  switch (verdict) {
    case "decisive_pick":
      return "border-primary/40 bg-primary/12 text-primary"
    case "soft_pick":
    case "dilemma_duel":
    case "indifference":
    case "blind_box":
      return "border-amber-500/40 bg-amber-500/12 text-amber-700 dark:text-amber-300"
    case "impasse":
      return "border-destructive/40 bg-destructive/10 text-destructive"
  }
}

export function TicketCard({
  decision,
  t,
  onAccept,
  onRevoke,
  onShare,
  onRefocus,
  onOpenBlindBox,
  onOpenDuel,
}: TicketCardProps): ReactNode {
  const dishTitle =
    decision.primary ??
    (decision.verdict === "impasse" ? t("ticket.dishImpasse") : t("ticket.dishIndifference"))

  const stampKey = `ticket.stamps.${decision.verdict}` as const
  const stampLabel = t(stampKey)
  const confidencePct = Math.max(0, Math.min(100, Math.round((decision.confidence ?? 0) * 100)))

  const topProbs = Object.entries(decision.probabilities ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, prob]) => `${name} ${Math.round(prob * 100)}%`)
    .join(" · ")

  return (
    <Card className="overflow-hidden border border-border/70 bg-card shadow-sm">
      <CardContent className="flex flex-col gap-4 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Utensils className="size-3.5 text-primary" />
            <span>{t("ticket.brand")}</span>
            {decision.model && (
              <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-normal">
                {decision.model}
              </Badge>
            )}
          </div>
          <span
            className={cn(
              "inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold",
              getStampStyle(decision.verdict)
            )}
          >
            {stampLabel}
          </span>
        </div>

        <div className="rounded-xl bg-muted/55 px-4 py-3.5 text-center">
          <div className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {dishTitle}
          </div>
          {decision.alternatives.length > 0 && (
            <div className="mt-1.5 text-xs text-muted-foreground">
              {t("ticket.alternatives", { items: decision.alternatives.join("、") })}
            </div>
          )}
        </div>

        <p className="rounded-lg border-l-2 border-primary/50 bg-primary/5 px-3 py-2 text-sm leading-relaxed text-foreground">
          “{decision.message}”
        </p>

        {Object.keys(decision.probabilities ?? {}).length > 0 && (
          <div className="flex flex-col gap-1.5 rounded-xl bg-muted/40 px-3.5 py-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-muted-foreground">{t("ticket.confidence")}</span>
              <span className="font-semibold text-foreground tabular-nums">{confidencePct}%</span>
            </div>
            <Progress value={confidencePct} className="h-1.5" />
            {topProbs && (
              <div className="pt-0.5 text-[11px] text-muted-foreground tabular-nums">
                {t("ticket.distribution", { items: topProbs })}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-0.5">
          {(decision.verdict === "decisive_pick" || decision.verdict === "soft_pick") && (
            <>
              <Button className="flex-1 gap-1.5" onClick={() => onAccept(dishTitle)}>
                <Check className="size-4" />
                {t("ticket.actions.eat")}
              </Button>
              <Button variant="secondary" className="gap-1.5" onClick={() => onShare(decision)}>
                <Copy className="size-4" />
                {t("ticket.actions.share")}
              </Button>
              <Button variant="outline" className="gap-1.5" onClick={() => onRevoke(dishTitle)}>
                <RotateCcw className="size-4" />
                {t("ticket.actions.revoke")}
              </Button>
            </>
          )}

          {decision.verdict === "impasse" && (
            <>
              <Button className="flex-1 gap-1.5" onClick={onRefocus}>
                <Sparkles className="size-4" />
                {t("ticket.actions.refocus")}
              </Button>
              <Button variant="secondary" className="gap-1.5" onClick={() => onShare(decision)}>
                <Copy className="size-4" />
                {t("ticket.actions.share")}
              </Button>
            </>
          )}

          {decision.verdict === "indifference" && (
            <>
              <Button className="flex-1 gap-1.5" onClick={onOpenBlindBox}>
                <Dices className="size-4" />
                {t("ticket.actions.drawBlindBox")}
              </Button>
              <Button variant="secondary" className="gap-1.5" onClick={() => onShare(decision)}>
                <Copy className="size-4" />
                {t("ticket.actions.share")}
              </Button>
            </>
          )}

          {decision.verdict === "dilemma_duel" && (
            <>
              <Button className="flex-1 gap-1.5" onClick={() => onAccept(dishTitle)}>
                <Check className="size-4" />
                {t("ticket.actions.acceptDuel")}
              </Button>
              <Button variant="secondary" className="gap-1.5" onClick={() => onShare(decision)}>
                <Copy className="size-4" />
                {t("ticket.actions.share")}
              </Button>
              <Button variant="outline" className="gap-1.5" onClick={onOpenDuel}>
                <Swords className="size-4" />
                {t("ticket.actions.viewDuel")}
              </Button>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
