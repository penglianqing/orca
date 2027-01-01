import type { BigBangParagraph } from './bigbang-types'

const ASCII_WORD_TAIL_RE = /[A-Za-z0-9._/:@+-]$/
const ASCII_WORD_HEAD_RE = /^[A-Za-z0-9._/:@+-]/

/** Joins two non-adjacent selected fragments cleanly: spaces between ASCII tokens, no awkward space for CJK. */
function joinNonAdjacentFragments(left: string, right: string): string {
  if (!left) {
    return right
  }
  if (!right) {
    return left
  }
  if (ASCII_WORD_TAIL_RE.test(left) && ASCII_WORD_HEAD_RE.test(right)) {
    return `${left} ${right}`
  }
  return `${left}${right}`
}

/**
 * Reconstructs exact original text for selected chips.
 * - Adjacent selected chips within a paragraph slice `paragraph.text.slice(first.start, last.end)`
 *   directly, preserving original spacing & punctuation verbatim.
 * - Non-adjacent selected runs join cleanly without inserting awkward CJK spaces.
 * - Selections spanning multiple paragraphs preserve paragraph breaks (`\n`).
 */
export function assembleBigBangSelection(
  paragraphs: readonly BigBangParagraph[],
  selectedIds: ReadonlySet<string>
): string {
  if (selectedIds.size === 0) {
    return ''
  }

  const paragraphOutputs: string[] = []

  for (const paragraph of paragraphs) {
    const fragments: string[] = []
    let runStartOffset: number | null = null
    let runEndOffset: number | null = null

    const flushRun = () => {
      if (runStartOffset !== null && runEndOffset !== null && runEndOffset > runStartOffset) {
        fragments.push(paragraph.text.slice(runStartOffset, runEndOffset))
      }
      runStartOffset = null
      runEndOffset = null
    }

    for (const token of paragraph.tokens) {
      if (selectedIds.has(token.id)) {
        if (runStartOffset === null) {
          runStartOffset = token.start
        }
        runEndOffset = token.end
      } else {
        flushRun()
      }
    }
    flushRun()

    if (fragments.length > 0) {
      let combined = fragments[0]
      for (let i = 1; i < fragments.length; i += 1) {
        combined = joinNonAdjacentFragments(combined, fragments[i])
      }
      paragraphOutputs.push(combined)
    }
  }

  return paragraphOutputs.join('\n')
}

export function flattenBigBangTokenIds(paragraphs: readonly BigBangParagraph[]): string[] {
  const ids: string[] = []
  for (const paragraph of paragraphs) {
    for (const token of paragraph.tokens) {
      ids.push(token.id)
    }
  }
  return ids
}

export function toggleBigBangToken(
  selectedIds: ReadonlySet<string>,
  tokenId: string
): Set<string> {
  const next = new Set(selectedIds)
  if (next.has(tokenId)) {
    next.delete(tokenId)
  } else {
    next.add(tokenId)
  }
  return next
}

export function selectAllBigBangTokens(paragraphs: readonly BigBangParagraph[]): Set<string> {
  return new Set(flattenBigBangTokenIds(paragraphs))
}

export type ChipLayoutRect = {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

const CHIP_HIT_TOLERANCE = 8

/** Finds the chip under `(x, y)` in canvas coordinates, tolerating small inter-chip gaps during drags. */
export function hitTestBigBangChip(
  rects: ReadonlyMap<string, ChipLayoutRect>,
  x: number,
  y: number
): string | null {
  let nearestId: string | null = null
  let nearestDistSq = CHIP_HIT_TOLERANCE * CHIP_HIT_TOLERANCE

  for (const [id, rect] of rects) {
    if (x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height) {
      return id
    }
    const clampedX = Math.max(rect.x, Math.min(x, rect.x + rect.width))
    const clampedY = Math.max(rect.y, Math.min(y, rect.y + rect.height))
    const dx = x - clampedX
    const dy = y - clampedY
    const distSq = dx * dx + dy * dy
    if (distSq <= nearestDistSq) {
      nearestDistSq = distSq
      nearestId = id
    }
  }

  return nearestId
}

/**
 * Applies a single-finger drag sweep from `anchorId` to `currentId` relative to `baselineSelected`.
 * Sweeping forward and back cleanly restores chips outside the current `[anchor..current]` span.
 */
export function applyBigBangDragSelection(
  orderedIds: readonly string[],
  baselineSelected: ReadonlySet<string>,
  anchorId: string,
  currentId: string,
  mode: 'select' | 'deselect'
): Set<string> {
  const anchorIdx = orderedIds.indexOf(anchorId)
  const currentIdx = orderedIds.indexOf(currentId)
  const next = new Set(baselineSelected)
  if (anchorIdx === -1 || currentIdx === -1) {
    return next
  }
  const from = Math.min(anchorIdx, currentIdx)
  const to = Math.max(anchorIdx, currentIdx)
  for (let i = from; i <= to; i += 1) {
    if (mode === 'select') {
      next.add(orderedIds[i])
    } else {
      next.delete(orderedIds[i])
    }
  }
  return next
}
