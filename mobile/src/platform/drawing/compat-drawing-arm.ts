export const DEFAULT_COMPAT_DRAWING_ARM_TTL_MS = 2500

export type CompatDrawingArm = {
  readonly arm: () => void
  readonly disarm: () => void
  readonly consume: () => boolean
}

/**
 * One-shot TTL latch for legacy desktop bundles that lack `native.media.draw`.
 * Tapping the compat "Create Drawing" row arms the next `native.media.pick('library')`
 * so the native shell launches PencilKit while reusing the page's real slot-limit,
 * connection-state, chunked-read, upload, and draft pipeline.
 */
export function createCompatDrawingArm(args?: {
  readonly now?: () => number
  readonly ttlMs?: number
}): CompatDrawingArm {
  const now = args?.now ?? Date.now
  const ttlMs = args?.ttlMs ?? DEFAULT_COMPAT_DRAWING_ARM_TTL_MS
  let armedAt: number | null = null

  return {
    arm() {
      armedAt = now()
    },
    disarm() {
      armedAt = null
    },
    consume() {
      if (armedAt === null) {
        return false
      }
      const elapsed = now() - armedAt
      armedAt = null
      return elapsed >= 0 && elapsed <= ttlMs
    }
  }
}
