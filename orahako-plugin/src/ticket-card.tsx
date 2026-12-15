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
  const uid = useId().replace(/:/g, "_")
  const gradId = `fc_buff_${uid}`
  const patternId = `fc_teeth_${uid}`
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
    <div className="fc-ticket-paper-card dispensing">
      <article className="fc-diner-ticket">
        <div className="fc-diner-inner-frame">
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
              <div className="fc-prob-top-row">
                <span>{t("ticket.confidence")}</span>
                <span>{Math.round((decision.confidence ?? 0) * 100)}%</span>
              </div>
              {topPairs && (
                <div className="fc-prob-dist-row">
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
                  <rect width="100%" height="100%" fill="#FFFDF5" />
                  <path d={path} fill="#231911" />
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
      </article>
      <svg
        className="fc-tear-edge"
        viewBox="0 0 400 10"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#E5D9BB" />
            <stop offset="8%" stopColor="#FBF5E6" />
            <stop offset="50%" stopColor="#FFFDF4" />
            <stop offset="92%" stopColor="#FBF5E6" />
            <stop offset="100%" stopColor="#E3D6B6" />
          </linearGradient>
          <pattern id={patternId} width="16" height="10" patternUnits="userSpaceOnUse">
            <polygon points="0,0 8,9 16,0" fill={`url(#${gradId})`} />
          </pattern>
        </defs>
        <rect width="400" height="10" fill={`url(#${patternId})`} />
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
      <div className="fc-ticket-controls fc-key-tray">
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
              style={{
                background: "linear-gradient(180deg, #3D2B1D 0%, #24180F 100%)",
                flex: 1,
              }}
              onClick={onRefocus}
            >
              {t("ticket.actions.refocus")}
            </button>
            <button
              type="button"
              className="fc-btn-share-ticket"
              style={{ flex: 1 }}
              onClick={onOpenShare}
            >
              {t("ticket.actions.share")}
            </button>
          </>
        )}

        {decision.verdict === "indifference" && (
          <>
            <button
              type="button"
              className="fc-btn-eat"
              style={{
                background: "linear-gradient(180deg, #D8B979 0%, #A98643 100%)",
                color: "#261807",
                textShadow: "0 1px 0 rgba(255, 244, 210, 0.65)",
                flex: 1,
              }}
              onClick={onOpenBlindBox}
            >
              {t("ticket.actions.drawBlindBox")}
            </button>
            <button
              type="button"
              className="fc-btn-share-ticket"
              style={{ flex: 1 }}
              onClick={onOpenShare}
            >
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
              style={{ color: "#FAD37C", borderColor: "#A98643" }}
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
