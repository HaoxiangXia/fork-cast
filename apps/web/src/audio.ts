import type { HapticKind } from "@fork-cast/shared"

let audioCtx: AudioContext | null = null

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!audioCtx) {
    try {
      audioCtx = new Ctor()
    } catch {
      return null
    }
  }
  return audioCtx
}

export function playWebHaptic(kind: HapticKind): void {
  const ctx = getCtx()
  if (!ctx) return
  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => {})
  }
  try {
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.connect(gain)
    gain.connect(ctx.destination)

    if (kind === "confirm") {
      osc.type = "triangle"
      osc.frequency.setValueAtTime(160, now)
      osc.frequency.exponentialRampToValueAtTime(55, now + 0.08)
      gain.gain.setValueAtTime(0.08, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09)
      osc.start(now)
      osc.stop(now + 0.1)
    } else if (kind === "reject") {
      osc.type = "sawtooth"
      osc.frequency.setValueAtTime(180, now)
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.1)
      gain.gain.setValueAtTime(0.04, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11)
      osc.start(now)
      osc.stop(now + 0.12)
    } else {
      osc.type = "sine"
      osc.frequency.setValueAtTime(kind === "segmentFrequentTick" ? 640 : 480, now)
      gain.gain.setValueAtTime(0.03, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03)
      osc.start(now)
      osc.stop(now + 0.035)
    }
  } catch {
    // Ignore audio errors on restricted devices.
  }
}
