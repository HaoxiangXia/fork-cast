import { useEffect, useState, type ReactNode } from "react"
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

interface RenderedPoster {
  readonly key: string
  readonly blob: Blob
  readonly dataUrl: string
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result)
      } else {
        reject(new Error("Failed to encode poster image"))
      }
    }
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read poster image"))
    reader.readAsDataURL(blob)
  })
}

function isTouchDevice(): boolean {
  if (typeof navigator === "undefined") return false
  return (
    navigator.maxTouchPoints > 0 ||
    /Android|iPhone|iPad|iPod|HarmonyOS/i.test(navigator.userAgent)
  )
}

function isIosWebKit(): boolean {
  if (typeof navigator === "undefined") return false
  return (
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  )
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
  const [poster, setPoster] = useState<RenderedPoster | null>(null)

  const posterKey =
    open && decision
      ? `${decision.verdict}|${decision.primary ?? ""}|${decision.message}|${serialNo}|${timeStr}|${shareUrl}|${craving}`
      : ""

  useEffect(() => {
    if (!open || !decision || !posterKey) {
      setPoster(null)
      return
    }
    let cancelled = false
    void (async () => {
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
        const dataUrl = await blobToDataUrl(blob)
        if (!cancelled) {
          setPoster({ key: posterKey, blob, dataUrl })
        }
      } catch {
        if (!cancelled) {
          setPoster(null)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [craving, decision, iconUrl, open, posterKey, serialNo, shareUrl, t, timeStr])

  if (!open || !decision) return null

  const dish =
    decision.primary ??
    (decision.verdict === "impasse" ? t("ticket.dishImpasse") : t("ticket.dishIndifference"))
  const safeDishSlug =
    dish
      .replace(/[\\/:*?"<>|\s]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 32) || "ticket"

  const activePoster = poster?.key === posterKey ? poster : null

  const handleSaveImage = async () => {
    if (saving) return
    setSaving(true)
    performHaptic("tap")
    try {
      const blob =
        activePoster?.blob ??
        (await renderTicketPosterBlob({
          decision,
          craving,
          shareUrl,
          serialNo,
          timestampText: timeStr,
          iconUrl,
          t,
        }))
      const fileName = `fork-cast-${safeDishSlug}.png`

      if (hostSaveImage) {
        await hostSaveImage(blob, fileName)
        performHaptic("confirm")
        toast.success(t("toast.imageSaved"))
        return
      }

      if (
        isTouchDevice() &&
        typeof navigator !== "undefined" &&
        typeof navigator.share === "function" &&
        typeof File === "function"
      ) {
        const file = new File([blob], fileName, { type: "image/png" })
        const canShareFile =
          typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })
        if (canShareFile) {
          try {
            await navigator.share({ files: [file], title: fileName })
            performHaptic("confirm")
            toast.success(t("toast.imageSaved"))
            return
          } catch (shareErr) {
            if (shareErr instanceof DOMException && shareErr.name === "AbortError") {
              return
            }
          }
        }
      }

      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = fileName
      link.rel = "noopener"
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      window.setTimeout(() => {
        URL.revokeObjectURL(url)
      }, 60_000)

      if (isIosWebKit()) {
        toast.info(t("toast.imageLongPressHint"))
      } else {
        performHaptic("confirm")
        toast.success(t("toast.imageSaved"))
      }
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
      <div className="fc-modal-box fc-modal-machine fc-modal-share" style={{ maxWidth: "440px" }}>
        <div className="fc-modal-head">
          <span className="fc-modal-title-text">{t("share.title")}</span>
          <button type="button" className="fc-modal-close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="fc-modal-content">
          <div className="fc-share-preview-felt">
            {activePoster ? (
              <img
                src={activePoster.dataUrl}
                alt={dish}
                className="fc-share-poster-img"
              />
            ) : (
              <TicketPaper
                decision={decision}
                serialNo={serialNo}
                timeStr={timeStr}
                shareUrl={shareUrl}
                t={t}
              />
            )}
          </div>
          <div style={{ fontSize: "11.5px", color: "#D8C9AA", textAlign: "center" }}>
            {t("share.hint")}
          </div>
          <div className="fc-share-action-row">
            <button
              type="button"
              className="fc-btn-eat"
              style={{ flex: 1 }}
              onClick={() => {
                performHaptic("tap")
                void onCopyLink(decision)
              }}
            >
              {t("share.copyLink")}
            </button>
            <button
              type="button"
              className="fc-btn-share-ticket"
              disabled={saving}
              style={{ flex: 1 }}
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
