import { useState, type ReactNode } from "react"
import { toast } from "sonner"
import type { Translator } from "@orahako/sdk"
import { useHaptics, useSaveImage } from "@orahako/ui-primitives"
import type { ForkCastDictionary } from "./dictionary"
import { renderTicketPosterBlob } from "./poster"
import { TicketPaper } from "./ticket-card"
import type { DecisionResponse } from "./types"

interface ShareModalProps {
  readonly open: boolean
  readonly decision: DecisionResponse | null
  readonly craving: string
  readonly serialNo: string
  readonly timeStr: string
  readonly shareUrl: string
  readonly iconUrl?: string
  readonly t: Translator<ForkCastDictionary>
  readonly onClose: () => void
  readonly onCopyLink: (decision: DecisionResponse) => Promise<void>
}

export function ShareModal({
  open,
  decision,
  craving,
  serialNo,
  timeStr,
  shareUrl,
  iconUrl,
  t,
  onClose,
  onCopyLink,
}: ShareModalProps): ReactNode {
  const performHaptic = useHaptics()
  const hostSaveImage = useSaveImage()
  const [saving, setSaving] = useState(false)

  if (!open || !decision) return null

  const dish =
    decision.primary ??
    (decision.verdict === "impasse" ? t("ticket.dishImpasse") : t("ticket.dishIndifference"))

  const handleSaveImage = async () => {
    if (saving) return
    setSaving(true)
    performHaptic("tap")
    try {
      const blob = await renderTicketPosterBlob({
        decision,
        craving,
        shareUrl,
        serialNo,
        timestampText: timeStr,
        iconUrl,
        t,
      })
      const fileName = `fork-cast-${dish}.png`
      if (hostSaveImage) {
        await hostSaveImage(blob, fileName)
      } else {
        const url = URL.createObjectURL(blob)
        const link = document.createElement("a")
        link.href = url
        link.download = fileName
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
        URL.revokeObjectURL(url)
      }
      performHaptic("confirm")
      toast.success(t("toast.imageSaved"))
    } catch (err) {
      performHaptic("reject")
      const reason = err instanceof Error ? err.message : "Unknown error"
      toast.error(t("toast.imageSaveFailed", { reason }))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fc-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="fc-modal-box" style={{ maxWidth: "440px" }}>
        <div className="fc-modal-head">
          <span>{t("share.title")}</span>
          <button type="button" className="fc-modal-close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="fc-modal-content" style={{ padding: "16px", gap: "14px" }}>
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              overflowY: "auto",
              maxHeight: "420px",
              padding: "4px",
            }}
          >
            <TicketPaper
              decision={decision}
              serialNo={serialNo}
              timeStr={timeStr}
              shareUrl={shareUrl}
              t={t}
            />
          </div>
          <div style={{ fontSize: "11px", color: "#59675F", textAlign: "center" }}>
            {t("share.hint")}
          </div>
          <div style={{ display: "flex", gap: "8px" }}>
            <button
              type="button"
              className="fc-btn-eat"
              style={{ flex: 1, height: "42px", fontSize: "13px" }}
              onClick={() => {
                performHaptic("tap")
                void onCopyLink(decision)
              }}
            >
              {t("share.copyLink")}
            </button>
            <button
              type="button"
              className="fc-btn-revoke"
              disabled={saving}
              style={{ flex: 1, height: "42px", fontSize: "13px", color: "#1A241E" }}
              onClick={() => void handleSaveImage()}
            >
              {saving ? t("share.savingImage") : t("share.saveImage")}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
