import { createQRCodeMatrix } from "./qrcode"
import type { DecisionResponse, TranslateFn, VerdictType } from "./types"

type CornerRadius = number | readonly [number, number, number, number]

const LOGO_LOAD_TIMEOUT_MS = 3000
const logoImageCache = new Map<string, HTMLImageElement>()
const logoImageInFlight = new Map<string, Promise<HTMLImageElement | null>>()

function clampRadius(radius: number, limit: number): number {
  if (!Number.isFinite(radius) || radius <= 0) return 0
  return Math.min(radius, limit)
}

function isCrossOriginHttpUrl(iconUrl: string): boolean {
  if (typeof window === "undefined") return false
  try {
    const parsed = new URL(iconUrl, window.location.href)
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false
    return parsed.origin !== window.location.origin
  } catch {
    return false
  }
}

function loadLogoImageOnce(iconUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image()
    let settled = false
    let timer: number | undefined

    const finish = (result: HTMLImageElement | null) => {
      if (settled) return
      settled = true
      if (timer !== undefined) window.clearTimeout(timer)
      image.onload = null
      image.onerror = null
      resolve(result)
    }

    if (isCrossOriginHttpUrl(iconUrl)) {
      image.crossOrigin = "anonymous"
    }

    image.onload = () => {
      if (typeof image.decode === "function") {
        image.decode().then(
          () => finish(image),
          () => finish(null)
        )
        return
      }
      finish(image)
    }
    image.onerror = () => finish(null)
    timer = window.setTimeout(() => finish(null), LOGO_LOAD_TIMEOUT_MS)
    image.src = iconUrl
  })
}

export function loadLogoImage(iconUrl: string): Promise<HTMLImageElement | null> {
  const url = iconUrl.trim()
  if (!url) return Promise.resolve(null)

  const cached = logoImageCache.get(url)
  if (cached) return Promise.resolve(cached)

  const pending = logoImageInFlight.get(url)
  if (pending) return pending

  const request = loadLogoImageOnce(url)
    .then((image) => {
      if (image && image.naturalWidth > 0 && image.naturalHeight > 0) {
        logoImageCache.set(url, image)
        return image
      }
      return null
    })
    .finally(() => {
      logoImageInFlight.delete(url)
    })
  logoImageInFlight.set(url, request)
  return request
}

export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: CornerRadius
): void {
  const limit = Math.min(Math.abs(w), Math.abs(h)) / 2
  const [rawTl, rawTr, rawBr, rawBl] =
    typeof radius === "number" ? [radius, radius, radius, radius] : radius
  const tl = clampRadius(rawTl, limit)
  const tr = clampRadius(rawTr, limit)
  const br = clampRadius(rawBr, limit)
  const bl = clampRadius(rawBl, limit)

  ctx.beginPath()
  ctx.moveTo(x + tl, y)
  ctx.lineTo(x + w - tr, y)
  if (tr > 0) ctx.arcTo(x + w, y, x + w, y + tr, tr)
  ctx.lineTo(x + w, y + h - br)
  if (br > 0) ctx.arcTo(x + w, y + h, x + w - br, y + h, br)
  ctx.lineTo(x + bl, y + h)
  if (bl > 0) ctx.arcTo(x, y + h, x, y + h - bl, bl)
  ctx.lineTo(x, y + tl)
  if (tl > 0) ctx.arcTo(x, y, x + tl, y, tl)
  ctx.closePath()
}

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

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const chars = Array.from(text)
  const lines: string[] = []
  let current = ""

  for (let i = 0; i < chars.length; i += 1) {
    const next = current + chars[i]
    if (ctx.measureText(next).width <= maxWidth) {
      current = next
      continue
    }
    if (lines.length + 1 >= maxLines) {
      let truncated = current
      while (truncated.length > 0 && ctx.measureText(`${truncated}…`).width > maxWidth) {
        truncated = Array.from(truncated).slice(0, -1).join("")
      }
      lines.push(`${truncated}…`)
      return lines
    }
    lines.push(current)
    current = chars[i] ?? ""
  }

  if (current) lines.push(current)
  return lines.length > 0 ? lines : [""]
}

function buildSerratedTicketPath(
  ctx: CanvasRenderingContext2D,
  cardX: number,
  cardY: number,
  cardW: number,
  cardH: number,
  toothW: number,
  toothH: number
): void {
  ctx.beginPath()
  ctx.moveTo(cardX, cardY + 5)
  ctx.arcTo(cardX, cardY, cardX + 5, cardY, 5)
  ctx.lineTo(cardX + cardW - 5, cardY)
  ctx.arcTo(cardX + cardW, cardY, cardX + cardW, cardY + 5, 5)
  ctx.lineTo(cardX + cardW, cardY + cardH)

  const teeth = Math.max(1, Math.round(cardW / toothW))
  const step = cardW / teeth
  for (let i = teeth; i > 0; i -= 1) {
    const rx = cardX + (i - 0.5) * step
    const lx = cardX + (i - 1) * step
    ctx.lineTo(rx, cardY + cardH + toothH)
    ctx.lineTo(lx, cardY + cardH)
  }
  ctx.lineTo(cardX, cardY + 5)
  ctx.closePath()
}

export function renderTicketPosterBlob(options: {
  readonly decision: DecisionResponse
  readonly craving: string
  readonly shareUrl: string
  readonly serialNo: string
  readonly timestampText: string
  readonly iconUrl?: string
  readonly t: TranslateFn
}): Promise<Blob> {
  const { decision, shareUrl, serialNo, timestampText, iconUrl, t } = options

  return new Promise((resolve, reject) => {
    const run = async () => {
      const dish =
        decision.primary ??
        (decision.verdict === "impasse" ? t("ticket.dishImpasse") : t("ticket.dishIndifference"))
      const msg = (decision.message || "").trim()
      const conf = decision.confidence ?? 0.95
      const alts = decision.alternatives ?? []
      const stampText = t(`ticket.stamps.${decision.verdict}`)
      const color = stampColor(decision.verdict)

      const logoImg = iconUrl ? await loadLogoImage(iconUrl) : null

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
      const cardX = 22
      const cardY = 22
      const cardW = w - cardX * 2
      const toothW = 16.5
      const toothH = 9

      // Pre-measure wrapped quote lines on an offscreen context
      const measureCanvas = document.createElement("canvas")
      const mCtx = measureCanvas.getContext("2d")
      const quoteText = msg ? `“${msg}”` : ""
      let quoteLines: string[] = []
      if (quoteText && mCtx) {
        mCtx.font = "12.5px sans-serif"
        quoteLines = wrapCanvasLines(mCtx, quoteText, cardW - 60, 2)
      } else if (quoteText) {
        quoteLines = [quoteText.length > 26 ? `${quoteText.slice(0, 26)}…` : quoteText]
      }

      const distRaw = t("ticket.distribution", {
        items: topPairsStr || t("ticket.confidencePick"),
      })
      let distText = distRaw
      if (mCtx) {
        mCtx.font = "10.5px sans-serif"
        distText = wrapCanvasLines(mCtx, distRaw, cardW - 52, 1)[0] ?? distRaw
      }

      const headerDivY = cardY + 62
      const dishY = headerDivY + 46
      const altsH = alts.length > 0 ? 22 : 0
      const quoteY = dishY + 18 + altsH
      const quoteH = quoteLines.length > 1 ? 56 : 38
      const confY = quoteY + quoteH + 14
      const confBoxH = topPairsStr ? 48 : 30
      const qrBoxY = confY + confBoxH + 18
      const qrX = cardX + 20
      const qrSize = 88
      const noticeY = qrBoxY + qrSize + 24

      const cardH = noticeY - cardY + 18
      const h = cardY + cardH + toothH + 26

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

      // Warm light paper-mat background (clean contrast in both light & dark chat themes)
      ctx.fillStyle = "#EAE2D3"
      ctx.fillRect(0, 0, w, h)

      // Pure serrated paper ticket with soft natural drop shadow
      ctx.save()
      ctx.shadowColor = "rgba(42, 30, 18, 0.17)"
      ctx.shadowBlur = 18
      ctx.shadowOffsetX = 0
      ctx.shadowOffsetY = 7
      buildSerratedTicketPath(ctx, cardX, cardY, cardW, cardH, toothW, toothH)
      ctx.fillStyle = "#FBF5E6"
      ctx.fill()
      ctx.restore()

      // Crisp outer paper hairline border
      buildSerratedTicketPath(ctx, cardX, cardY, cardW, cardH, toothW, toothH)
      ctx.lineWidth = 1
      ctx.strokeStyle = "#CBBBA0"
      ctx.stroke()

      // Inner crimson vintage receipt frame
      ctx.strokeStyle = "rgba(158, 48, 36, 0.5)"
      ctx.lineWidth = 1.3
      ctx.strokeRect(cardX + 9, cardY + 9, cardW - 18, cardH - 16)

      // Ticket header: Logo + Brand + Timestamp on left
      let logoDrawn = false
      const logoX = cardX + 20
      const logoY = cardY + 21
      const logoSize = 30
      if (logoImg) {
        try {
          ctx.save()
          roundRectPath(ctx, logoX, logoY, logoSize, logoSize, 6)
          ctx.clip()
          ctx.drawImage(logoImg, logoX, logoY, logoSize, logoSize)
          ctx.restore()

          roundRectPath(ctx, logoX, logoY, logoSize, logoSize, 6)
          ctx.lineWidth = 1
          ctx.strokeStyle = "rgba(169, 134, 67, 0.6)"
          ctx.stroke()
          logoDrawn = true
        } catch {
          logoDrawn = false
        }
      }

      const brandX = logoDrawn ? logoX + logoSize + 10 : cardX + 20
      ctx.fillStyle = "#8C261B"
      ctx.font = 'bold 12px "Songti SC", "Noto Serif SC", serif'
      ctx.textAlign = "left"
      ctx.textBaseline = "alphabetic"
      ctx.fillText(t("ticket.brand"), brandX, cardY + 34)

      ctx.font = "10px monospace"
      ctx.fillStyle = "#806B51"
      ctx.fillText(timestampText, brandX, cardY + 49)

      // Verdict stamp on top-right (zero overlap with left-aligned header)
      ctx.save()
      ctx.translate(cardX + cardW - 58, cardY + 36)
      ctx.rotate((-6.5 * Math.PI) / 180)
      ctx.strokeStyle = color
      ctx.lineWidth = 2.1
      ctx.strokeRect(-40, -13, 80, 26)
      ctx.fillStyle = color
      ctx.font = 'bold 12.5px "Songti SC", "Noto Serif SC", serif'
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"
      ctx.fillText(stampText, 0, 0)
      ctx.restore()

      // Header dashed separator
      ctx.strokeStyle = "rgba(140, 108, 68, 0.45)"
      ctx.lineWidth = 1
      ctx.setLineDash([3, 3])
      ctx.beginPath()
      ctx.moveTo(cardX + 18, headerDivY)
      ctx.lineTo(cardX + cardW - 18, headerDivY)
      ctx.stroke()
      ctx.setLineDash([])

      // Hero dish title (auto-scales down if long)
      ctx.fillStyle = "#231911"
      ctx.textAlign = "center"
      ctx.textBaseline = "alphabetic"
      let dishFontSize = 30
      ctx.font = `900 ${dishFontSize}px "Songti SC", "Noto Serif SC", Georgia, serif`
      while (dishFontSize > 20 && ctx.measureText(dish).width > cardW - 44) {
        dishFontSize -= 2
        ctx.font = `900 ${dishFontSize}px "Songti SC", "Noto Serif SC", Georgia, serif`
      }
      ctx.fillText(dish, cardX + cardW / 2, dishY)

      if (alts.length > 0) {
        ctx.fillStyle = "#6B5842"
        ctx.font = "12px sans-serif"
        ctx.fillText(
          t("ticket.alternatives", { items: alts.join("、") }),
          cardX + cardW / 2,
          dishY + 22
        )
      }

      // Quote box (rounded, 1-2 cleanly wrapped lines)
      ctx.fillStyle = "rgba(168, 134, 82, 0.12)"
      roundRectPath(ctx, cardX + 18, quoteY, cardW - 36, quoteH, 4)
      ctx.fill()
      ctx.fillStyle = "#3B2B1C"
      ctx.font = "12.5px sans-serif"
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"
      if (quoteLines.length <= 1) {
        ctx.fillText(quoteLines[0] ?? "", cardX + cardW / 2, quoteY + quoteH / 2)
      } else {
        ctx.fillText(quoteLines[0] ?? "", cardX + cardW / 2, quoteY + 19)
        ctx.fillText(quoteLines[1] ?? "", cardX + cardW / 2, quoteY + 38)
      }
      ctx.textBaseline = "alphabetic"

      // Confidence & candidate distribution block
      ctx.strokeStyle = "rgba(140, 108, 68, 0.48)"
      ctx.lineWidth = 1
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
      ctx.fillText(t("ticket.confidence"), cardX + 26, confY + 19)
      ctx.textAlign = "right"
      ctx.fillText(`${Math.round(conf * 100)}%`, cardX + cardW - 26, confY + 19)

      if (topPairsStr) {
        ctx.textAlign = "left"
        ctx.font = "10.5px sans-serif"
        ctx.fillStyle = "#6B5740"
        ctx.fillText(distText, cardX + 26, confY + 38)
      }

      // QR verification block
      let qrDrawn = false
      if (shareUrl.trim() !== "") {
        try {
          const matrix = createQRCodeMatrix(shareUrl)
          const mLen = matrix.length
          const qrCanvas = document.createElement("canvas")
          qrCanvas.width = mLen
          qrCanvas.height = mLen
          const qrCtx = qrCanvas.getContext("2d")
          if (qrCtx) {
            ctx.fillStyle = "#FFFDF5"
            ctx.fillRect(qrX, qrBoxY, qrSize, qrSize)
            ctx.lineWidth = 1.2
            ctx.strokeStyle = "#967B52"
            ctx.strokeRect(qrX, qrBoxY, qrSize, qrSize)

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
            qrDrawn = true
          }
        } catch {
          qrDrawn = false
        }
      }

      const metaX = qrDrawn ? qrX + qrSize + 14 : cardX + 20
      ctx.textAlign = "left"
      ctx.font = "bold 10px monospace"
      ctx.fillStyle = "#422F1C"
      ctx.fillText(`${t("ticket.serialPrefix")}${serialNo}`, metaX, qrBoxY + 18)

      ctx.font = "bold 11.5px sans-serif"
      ctx.fillStyle = "#4D3722"
      ctx.fillText(qrDrawn ? t("ticket.qrTitle") : t("ticket.qrTooLongTitle"), metaX, qrBoxY + 38)

      ctx.font = "10px sans-serif"
      ctx.fillStyle = "#826B50"
      ctx.fillText(t("ticket.qrSub"), metaX, qrBoxY + 54)

      ctx.font = "bold 8.5px monospace"
      ctx.fillStyle = "#9A722E"
      ctx.fillText(t("ticket.qrTag"), metaX, qrBoxY + 70)

      // Bottom notice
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
