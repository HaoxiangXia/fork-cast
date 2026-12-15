import type { Translator } from "@orahako/sdk"
import type { ForkCastDictionary } from "./dictionary"
import { createQRCodeMatrix } from "./qrcode"
import type { DecisionResponse, VerdictType } from "./types"

function stampColor(verdict: VerdictType): string {
  switch (verdict) {
    case "decisive_pick":
      return "#B8271B"
    case "impasse":
      return "#3E3328"
    case "dilemma_duel":
      return "#A85B10"
    default:
      return "#9E6D18"
  }
}

export function renderTicketPosterBlob(options: {
  readonly decision: DecisionResponse
  readonly craving: string
  readonly shareUrl: string
  readonly serialNo: string
  readonly timestampText: string
  readonly iconUrl?: string
  readonly t: Translator<ForkCastDictionary>
}): Promise<Blob> {
  const { decision, craving, shareUrl, serialNo, timestampText, iconUrl, t } = options

  return new Promise((resolve, reject) => {
    const run = async () => {
      const dish =
        decision.primary ??
        (decision.verdict === "impasse" ? t("ticket.dishImpasse") : t("ticket.dishIndifference"))
      const msg = decision.message || ""
      const conf = decision.confidence ?? 0.95
      const alts = decision.alternatives ?? []
      const stampText = t(`ticket.stamps.${decision.verdict}` as const)
      const color = stampColor(decision.verdict)

      const logoImg = new Image()
      if (iconUrl) {
        logoImg.crossOrigin = "anonymous"
        logoImg.src = iconUrl
        await new Promise<void>((done) => {
          logoImg.onload = () => done()
          logoImg.onerror = () => done()
          setTimeout(done, 250)
        })
      }

      const trimmedCraving = craving.trim()
      const displayCraving = trimmedCraving
        ? `“${trimmedCraving.length > 22 ? `${trimmedCraving.slice(0, 22)}...` : trimmedCraving}”`
        : t("ticket.posterFallbackCraving")

      const probs =
        decision.probabilities && Object.keys(decision.probabilities).length > 0
          ? decision.probabilities
          : null
      const topPairsStr = probs
        ? Object.entries(probs)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([k, v]) => `${k}: ${Math.round(v * 100)}%`)
            .join("  |  ")
        : ""

      const w = 440
      const cardX = 24
      const cardW = w - 48
      const toothW = 15
      const toothH = 9

      const cravingBoxY = 74
      const cravingH = 46
      const cravingBottom = cravingBoxY + cravingH + 20

      const labelY = cravingBottom + 18
      const slitY = labelY + 11
      const cardY = slitY + 8 + 16

      const headerTimeY = cardY + 44
      const dishY = cardY + 98
      const altsH = alts.length > 0 ? 22 : 0
      const quoteY = dishY + 16 + altsH
      const quoteH = 42
      const confY = quoteY + quoteH + 12
      const confBoxH = topPairsStr ? 46 : 28
      const divY = confY + confBoxH + 14
      const qrBoxY = divY + 14
      const qrX = cardX + 20
      const qrSize = 88
      const noticeY = qrBoxY + qrSize + 22

      const cardH = noticeY - cardY + 18
      const h = cardY + cardH + toothH + 28

      const canvas = document.createElement("canvas")
      const dpr = 2
      canvas.width = w * dpr
      canvas.height = h * dpr
      const ctx = canvas.getContext("2d")
      if (!ctx) {
        reject(new Error("Canvas context unavailable"))
        return
      }
      ctx.scale(dpr, dpr)

      ctx.fillStyle = "#132B22"
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = "#A98643"
      ctx.lineWidth = 4
      ctx.strokeRect(2, 2, w - 4, h - 4)

      ctx.fillStyle = "#0B1611"
      ctx.fillRect(4, 4, w - 8, 52)
      ctx.fillStyle = "#A98643"
      ctx.fillRect(4, 55, w - 8, 1.5)

      if (iconUrl && logoImg.complete && logoImg.naturalWidth > 0) {
        ctx.save()
        ctx.beginPath()
        ctx.arc(36, 30, 14, 0, Math.PI * 2)
        ctx.clip()
        ctx.drawImage(logoImg, 22, 16, 28, 28)
        ctx.restore()
      }

      ctx.fillStyle = "#D8B979"
      ctx.font = '900 18px "Songti SC", "Noto Serif SC", Georgia, serif'
      ctx.textAlign = "left"
      ctx.fillText(t("page.title"), iconUrl ? 60 : 24, 36)

      ctx.font = "11px sans-serif"
      ctx.fillStyle = "#B49C6D"
      ctx.fillText(t("ticket.posterSubtitle"), iconUrl ? 125 : 92, 35)

      ctx.fillStyle = "#D8B979"
      ctx.font = '800 11.5px "Songti SC", "Noto Serif SC", sans-serif'
      ctx.textAlign = "left"
      ctx.fillText(t("input.label"), 24, cravingBoxY + 13)

      ctx.fillStyle = "#FBF5E6"
      ctx.beginPath()
      ctx.roundRect(24, cravingBoxY + 20, cardW, cravingH, 5)
      ctx.fill()
      ctx.lineWidth = 1.2
      ctx.strokeStyle = "rgba(158, 48, 36, 0.55)"
      ctx.stroke()

      ctx.fillStyle = "#231911"
      ctx.font = "bold 12px sans-serif"
      ctx.fillText(displayCraving, 36, cravingBoxY + 48)

      ctx.textAlign = "center"
      ctx.font = '800 9.5px "Songti SC", "Noto Serif SC", sans-serif'
      ctx.fillStyle = "#B49C6D"
      ctx.fillText(t("input.dispenserSlot"), w / 2, labelY)

      ctx.fillStyle = "#040705"
      ctx.beginPath()
      ctx.roundRect(36, slitY, w - 72, 9, 4)
      ctx.fill()
      ctx.fillStyle = "#A98643"
      ctx.fillRect(38, slitY, w - 76, 4)

      ctx.save()
      ctx.fillStyle = "rgba(0,0,0,0.42)"
      ctx.beginPath()
      ctx.roundRect(cardX + 4, cardY + 6, cardW, cardH, [4, 4, 0, 0])
      ctx.fill()
      ctx.restore()

      ctx.beginPath()
      ctx.moveTo(cardX, cardY + 4)
      ctx.arcTo(cardX, cardY, cardX + 4, cardY, 4)
      ctx.lineTo(cardX + cardW - 4, cardY)
      ctx.arcTo(cardX + cardW, cardY, cardX + cardW, cardY + 4, 4)
      ctx.lineTo(cardX + cardW, cardY + cardH)

      const teeth = Math.round(cardW / toothW)
      for (let i = teeth; i > 0; i -= 1) {
        const rx = cardX + (i - 0.5) * toothW
        const lx = cardX + (i - 1) * toothW
        ctx.lineTo(rx, cardY + cardH + toothH)
        ctx.lineTo(lx, cardY + cardH)
      }
      ctx.lineTo(cardX, cardY + 4)
      ctx.closePath()

      ctx.fillStyle = "#FBF5E6"
      ctx.fill()
      ctx.lineWidth = 1.2
      ctx.strokeStyle = "#C2B290"
      ctx.stroke()

      ctx.strokeStyle = "rgba(158, 48, 36, 0.55)"
      ctx.lineWidth = 1.4
      ctx.strokeRect(cardX + 9, cardY + 9, cardW - 18, cardH - 16)

      ctx.save()
      ctx.translate(cardX + cardW - 58, cardY + 36)
      ctx.rotate((-7 * Math.PI) / 180)
      ctx.strokeStyle = color
      ctx.lineWidth = 2.2
      ctx.strokeRect(-42, -14, 84, 28)
      ctx.fillStyle = color
      ctx.font = 'bold 13px "Songti SC", "Noto Serif SC", serif'
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"
      ctx.fillText(stampText, 0, 0)
      ctx.restore()

      ctx.fillStyle = "#8C261B"
      ctx.font = 'bold 11.5px "Songti SC", "Noto Serif SC", serif'
      ctx.textAlign = "center"
      ctx.fillText(t("ticket.brand"), cardX + cardW / 2, cardY + 28)
      ctx.font = "10px monospace"
      ctx.fillStyle = "#806B51"
      ctx.fillText(timestampText, cardX + cardW / 2, headerTimeY)

      ctx.strokeStyle = "rgba(140, 108, 68, 0.45)"
      ctx.setLineDash([3, 3])
      ctx.beginPath()
      ctx.moveTo(cardX + 18, cardY + 56)
      ctx.lineTo(cardX + cardW - 18, cardY + 56)
      ctx.stroke()
      ctx.setLineDash([])

      ctx.fillStyle = "#231911"
      ctx.font = '900 28px "Songti SC", "Noto Serif SC", Georgia, serif'
      ctx.fillText(dish, cardX + cardW / 2, dishY)

      if (alts.length > 0) {
        ctx.fillStyle = "#6B5842"
        ctx.font = "12px sans-serif"
        ctx.fillText(
          t("ticket.alternatives", { items: alts.join("、") }),
          cardX + cardW / 2,
          cardY + 120
        )
      }

      ctx.fillStyle = "rgba(168, 134, 82, 0.12)"
      ctx.fillRect(cardX + 18, quoteY, cardW - 36, quoteH)
      ctx.fillStyle = "#3B2B1C"
      ctx.font = "12px sans-serif"
      ctx.textAlign = "center"
      const displayMsg = msg.length > 24 ? `${msg.slice(0, 24)}...` : msg
      ctx.fillText(`“${displayMsg}”`, cardX + cardW / 2, quoteY + 25)

      ctx.strokeStyle = "rgba(140, 108, 68, 0.48)"
      ctx.setLineDash([2, 2])
      ctx.beginPath()
      ctx.moveTo(cardX + 18, confY)
      ctx.lineTo(cardX + cardW - 18, confY)
      ctx.moveTo(cardX + 18, confY + confBoxH)
      ctx.lineTo(cardX + cardW - 18, confY + confBoxH)
      ctx.stroke()
      ctx.setLineDash([])

      ctx.font = "bold 11px monospace"
      ctx.fillStyle = "#362516"
      ctx.textAlign = "left"
      ctx.fillText(t("ticket.confidence"), cardX + 26, confY + 18)
      ctx.textAlign = "right"
      ctx.fillText(`${Math.round(conf * 100)}%`, cardX + cardW - 26, confY + 18)

      ctx.textAlign = "left"
      ctx.font = "10px sans-serif"
      ctx.fillStyle = "#6B5740"
      ctx.fillText(
        t("ticket.distribution", { items: topPairsStr || t("ticket.confidencePick") }),
        cardX + 26,
        confY + 36
      )

      ctx.fillStyle = "#FFFDF5"
      ctx.fillRect(qrX, qrBoxY, qrSize, qrSize)
      ctx.lineWidth = 1.2
      ctx.strokeStyle = "#967B52"
      ctx.strokeRect(qrX, qrBoxY, qrSize, qrSize)

      try {
        const matrix = createQRCodeMatrix(shareUrl)
        const mLen = matrix.length
        const qrCanvas = document.createElement("canvas")
        qrCanvas.width = mLen
        qrCanvas.height = mLen
        const qrCtx = qrCanvas.getContext("2d")
        if (qrCtx) {
          const imgData = qrCtx.createImageData(mLen, mLen)
          for (let r = 0; r < mLen; r += 1) {
            for (let c = 0; c < mLen; c += 1) {
              const idx = (r * mLen + c) * 4
              const dark = Boolean(matrix[r]?.[c])
              imgData.data[idx] = dark ? 35 : 255
              imgData.data[idx + 1] = dark ? 25 : 253
              imgData.data[idx + 2] = dark ? 17 : 245
              imgData.data[idx + 3] = 255
            }
          }
          qrCtx.putImageData(imgData, 0, 0)
          ctx.save()
          ctx.imageSmoothingEnabled = false
          ctx.drawImage(qrCanvas, qrX + 4, qrBoxY + 4, qrSize - 8, qrSize - 8)
          ctx.restore()
        }
      } catch {
        // Ignore QR fallback on poster canvas
      }

      const metaX = qrX + qrSize + 14
      ctx.textAlign = "left"
      ctx.font = "bold 10px monospace"
      ctx.fillStyle = "#422F1C"
      ctx.fillText(`${t("ticket.serialPrefix")}${serialNo}`, metaX, qrBoxY + 18)

      ctx.font = "bold 11px sans-serif"
      ctx.fillStyle = "#4D3722"
      ctx.fillText(t("ticket.qrTitle"), metaX, qrBoxY + 38)

      ctx.font = "10px sans-serif"
      ctx.fillStyle = "#826B50"
      ctx.fillText(t("ticket.qrSub"), metaX, qrBoxY + 54)

      ctx.font = "bold 8.5px monospace"
      ctx.fillStyle = "#9A722E"
      ctx.fillText(t("ticket.qrTag"), metaX, qrBoxY + 70)

      ctx.textAlign = "center"
      ctx.font = '9.5px "Songti SC", "Noto Serif SC", serif'
      ctx.fillStyle = "#8A6D4B"
      ctx.fillText(t("ticket.notice"), cardX + cardW / 2, noticeY)

      canvas.toBlob((blob) => {
        if (blob) resolve(blob)
        else reject(new Error("Failed to encode poster image"))
      }, "image/png")
    }

    run().catch(reject)
  })
}
