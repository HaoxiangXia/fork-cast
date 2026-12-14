import { useId, type ReactNode } from "react"
import type { Translator } from "@orahako/sdk"
import type { ForkCastDictionary } from "./dictionary"
import { getQRCodePathData } from "./qrcode"
import type { DecisionResponse, VerdictType } from "./types"

export interface TicketPaperProps {
  readonly decision: DecisionResponse
  readonly serialNo: string
  readonly timeStr: string
  readonly shareUrl: string
  readonly t: Translator<ForkCastDictionary>
}

function getStampClass(verdict: VerdictType): string {
  switch (verdict) {
    case "decisive_pick":
      return "fc-stamp-seal decisive"
    case "soft_pick":
      return "fc-stamp-seal soft"
    case "impasse":
      return "fc-stamp-seal impasse"
    case "indifference":
    case "blind_box":
      return "fc-stamp-seal indifference"
    case "dilemma_duel":
      return "fc-stamp-seal duel"
  }
}

export function TicketPaper({
  decision,
  serialNo,
  timeStr,
  shareUrl,
  t,
}: TicketPaperProps): ReactNode {
  const patternId = useId().replace(/:/g, "_")
  const dishTitle =
    decision.primary ??
    (decision.verdict === "impasse" ? t("ticket.dishImpasse") : t("ticket.dishIndifference"))

  const stampLabel = t(`ticket.stamps.${decision.verdict}` as const)
  const { viewBoxSize, path } = getQRCodePathData(shareUrl, 2)

  const probEntries = Object.entries(decision.probabilities ?? {})
  const topPairs = probEntries
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k, v]) => `${k}: ${Math.round(v * 100)}%`)
    .join("  |  ")

  return (
    <div className="fc-ticket-paper-card">
      <div className="fc-ticket-paper">
        <div className={getStampClass(decision.verdict)}>{stampLabel}</div>
        <div className="fc-ticket-header">
          <div className="fc-ticket-brand">{t("ticket.brand")}</div>
          <div className="fc-ticket-time">{timeStr}</div>
        </div>
        <div className="fc-ticket-verdict-box">
          <div className="fc-verdict-dish">{dishTitle}</div>
          {decision.alternatives.length > 0 && (
            <div className="fc-verdict-alt">
              {t("ticket.alternatives", { items: decision.alternatives.join("、") })}
            </div>
          )}
        </div>
        <div className="fc-ticket-quote">“{decision.message}”</div>
        {probEntries.length > 0 && (
          <div className="fc-prob-breakdown">
            <div className="fc-prob-header">
              <span>{t("ticket.confidence")}</span>
              <span>{Math.round((decision.confidence ?? 0) * 100)}%</span>
            </div>
            {topPairs && (
              <div style={{ fontSize: "10px", lineHeight: 1.3 }}>
                {t("ticket.distribution", { items: topPairs })}
              </div>
            )}
          </div>
        )}
        <div className="fc-receipt-footer-section">
          <div className="fc-receipt-qr-row">
            <div className="fc-receipt-qr-box">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
                width={56}
                height={56}
                shapeRendering="crispEdges"
              >
                <rect width="100%" height="100%" fill="#FFFFFF" />
                <path d={path} fill="#141A16" />
              </svg>
            </div>
            <div className="fc-receipt-qr-meta">
              <div className="fc-receipt-serial">
                {t("ticket.serialPrefix")}
                {serialNo}
              </div>
              <div className="fc-receipt-qr-title">{t("ticket.qrTitle")}</div>
              <div className="fc-receipt-qr-sub">{t("ticket.qrSub")}</div>
              <div className="fc-receipt-engine-tag">{t("ticket.qrTag")}</div>
            </div>
          </div>
          <div className="fc-receipt-notice">{t("ticket.notice")}</div>
        </div>
      </div>
      <svg className="fc-ticket-zigzag-svg" height="10" aria-hidden="true">
        <defs>
          <pattern id={patternId} width="16" height="10" patternUnits="userSpaceOnUse">
            <polygon points="0,0 8,8 16,0" fill="#FFFFFF" />
            <polyline points="0,0 8,8 16,0" fill="none" stroke="#1E2721" strokeWidth="2" />
          </pattern>
        </defs>
        <rect width="100%" height="2" fill="#FFFFFF" />
        <rect width="100%" height="10" fill={`url(#${patternId})`} />
      </svg>
    </div>
  )
}

interface TicketCardProps {
  readonly decision: DecisionResponse
  readonly serialNo: string
  readonly timeStr: string
  readonly shareUrl: string
  readonly t: Translator<ForkCastDictionary>
  readonly onAccept: (dish: string) => void
  readonly onRevoke: (dish: string) => void
  readonly onOpenShare: () => void
  readonly onRefocus: () => void
  readonly onOpenBlindBox: () => void
  readonly onOpenDuel: () => void
}

export function TicketCard({
  decision,
  serialNo,
  timeStr,
  shareUrl,
  t,
  onAccept,
  onRevoke,
  onOpenShare,
  onRefocus,
  onOpenBlindBox,
  onOpenDuel,
}: TicketCardProps): ReactNode {
  const dishTitle =
    decision.primary ??
    (decision.verdict === "impasse" ? t("ticket.dishImpasse") : t("ticket.dishIndifference"))

  return (
    <div className="fc-ticket-assembly">
      <TicketPaper
        decision={decision}
        serialNo={serialNo}
        timeStr={timeStr}
        shareUrl={shareUrl}
        t={t}
      />
      <div className="fc-ticket-controls">
        {(decision.verdict === "decisive_pick" || decision.verdict === "soft_pick") && (
          <>
            <button type="button" className="fc-btn-eat" onClick={() => onAccept(dishTitle)}>
              {t("ticket.actions.eat")}
            </button>
            <button type="button" className="fc-btn-share-ticket" onClick={onOpenShare}>
              {t("ticket.actions.share")}
            </button>
            <button type="button" className="fc-btn-revoke" onClick={() => onRevoke(dishTitle)}>
              {t("ticket.actions.revoke")}
            </button>
          </>
        )}

        {decision.verdict === "impasse" && (
          <>
            <button
              type="button"
              className="fc-btn-eat"
              style={{ background: "#1A241E" }}
              onClick={onRefocus}
            >
              {t("ticket.actions.refocus")}
            </button>
            <button type="button" className="fc-btn-share-ticket" onClick={onOpenShare}>
              {t("ticket.actions.share")}
            </button>
          </>
        )}

        {decision.verdict === "indifference" && (
          <>
            <button
              type="button"
              className="fc-btn-eat"
              style={{ background: "#C27911" }}
              onClick={onOpenBlindBox}
            >
              {t("ticket.actions.drawBlindBox")}
            </button>
            <button type="button" className="fc-btn-share-ticket" onClick={onOpenShare}>
              {t("ticket.actions.share")}
            </button>
          </>
        )}

        {decision.verdict === "dilemma_duel" && (
          <>
            <button type="button" className="fc-btn-eat" onClick={() => onAccept(dishTitle)}>
              {t("ticket.actions.acceptDuel")}
            </button>
            <button type="button" className="fc-btn-share-ticket" onClick={onOpenShare}>
              {t("ticket.actions.share")}
            </button>
            <button
              type="button"
              className="fc-btn-revoke"
              style={{ color: "#C27911", borderColor: "#C27911" }}
              onClick={onOpenDuel}
            >
              {t("ticket.actions.viewDuel")}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
