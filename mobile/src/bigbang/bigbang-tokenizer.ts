import { Platform } from 'react-native'
import { OrcaIpadUx } from '../../modules/orca-ipad-ux/src/index'
import type { BigBangParagraph, BigBangToken } from './bigbang-types'

type CharSpan = {
  readonly start: number
  readonly end: number
}

const URL_RE = /https?:\/\/[^\s<>"'，。！？；：、（）【】《》]+/g
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
const ABS_OR_REL_PATH_RE = /(?<![A-Za-z0-9_.:/-])(?:~\/|\/|\.\.?\/)[A-Za-z0-9._@+/-]+/g
const MULTI_SEG_PATH_RE = /(?<![A-Za-z0-9_.:/-])(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+/g
const VERSION_OR_IP_RE = /\bv?\d+(?:\.\d+){1,3}(?::\d+)?\b/g
const CODE_IDENT_RE =
  /(?<![A-Za-z0-9_.-])(?:[A-Za-z_][A-Za-z0-9]*(?:[_.-][A-Za-z0-9]+)+|[a-z]+[A-Z][A-Za-z0-9]*|[A-Z]{2,}[a-z][A-Za-z0-9]*|[A-Z][a-z0-9]+[A-Z][A-Za-z0-9]*)(?![A-Za-z0-9_.-])/g

const TRAILING_URL_PUNCT_RE = /[.,;:!?"'”）】》]$/

function trimUrlTrailingPunctuation(line: string, start: number, end: number): CharSpan {
  let nextEnd = end
  while (nextEnd > start) {
    const ch = line.slice(nextEnd - 1, nextEnd)
    if (ch === ')' || ch === ']') {
      const open = ch === ')' ? '(' : '['
      const slice = line.slice(start, nextEnd)
      let opens = 0
      let closes = 0
      for (const c of slice) {
        if (c === open) {
          opens += 1
        }
        if (c === ch) {
          closes += 1
        }
      }
      if (closes > opens) {
        nextEnd -= 1
        continue
      }
      break
    }
    if (TRAILING_URL_PUNCT_RE.test(ch)) {
      nextEnd -= 1
    } else {
      break
    }
  }
  return { start, end: nextEnd }
}

function overlapsAny(candidate: CharSpan, occupied: readonly CharSpan[]): boolean {
  for (const item of occupied) {
    if (candidate.start < item.end && item.start < candidate.end) {
      return true
    }
  }
  return false
}

function extractAtomicSpans(line: string): CharSpan[] {
  const occupied: CharSpan[] = []
  const patterns: readonly { regex: RegExp; isUrl: boolean }[] = [
    { regex: URL_RE, isUrl: true },
    { regex: EMAIL_RE, isUrl: false },
    { regex: ABS_OR_REL_PATH_RE, isUrl: false },
    { regex: MULTI_SEG_PATH_RE, isUrl: false },
    { regex: VERSION_OR_IP_RE, isUrl: false },
    { regex: CODE_IDENT_RE, isUrl: false }
  ]

  for (const { regex, isUrl } of patterns) {
    regex.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = regex.exec(line)) !== null) {
      const rawStart = match.index
      const rawEnd = rawStart + match[0].length
      const span = isUrl
        ? trimUrlTrailingPunctuation(line, rawStart, rawEnd)
        : { start: rawStart, end: rawEnd }
      if (span.end > span.start && !overlapsAny(span, occupied)) {
        occupied.push(span)
      }
    }
  }

  occupied.sort((a, b) => a.start - b.start)
  return occupied
}

type WordSegmenter = {
  segment(input: string): Iterable<{ segment: string; index: number; isWordLike?: boolean }>
}

function createWordSegmenter(): WordSegmenter | null {
  const IntlWithSegmenter = Intl as typeof Intl & {
    Segmenter?: new (
      locales?: string | string[],
      options?: { granularity: 'word' | 'grapheme' }
    ) => WordSegmenter
  }
  if (typeof IntlWithSegmenter.Segmenter !== 'function') {
    return null
  }
  try {
    return new IntlWithSegmenter.Segmenter('zh', { granularity: 'word' })
  } catch {
    return null
  }
}

let cachedWordSegmenter: WordSegmenter | null | undefined

function getWordSegmenter(): WordSegmenter | null {
  if (cachedWordSegmenter === undefined) {
    cachedWordSegmenter = createWordSegmenter()
  }
  return cachedWordSegmenter
}

function tokenizeGapFallback(
  line: string,
  gapStart: number,
  gapEnd: number
): Omit<BigBangToken, 'id'>[] {
  const gap = line.slice(gapStart, gapEnd)
  if (!gap.trim()) {
    return []
  }

  const results: Omit<BigBangToken, 'id'>[] = []
  const segmenter = getWordSegmenter()

  if (segmenter) {
    for (const seg of segmenter.segment(gap)) {
      if (seg.isWordLike && seg.segment.trim()) {
        results.push({
          text: seg.segment,
          start: gapStart + seg.index,
          end: gapStart + seg.index + seg.segment.length
        })
      }
    }
  } else {
    const wordRe = /[A-Za-z0-9]+|[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]+/g
    let match: RegExpExecArray | null
    while ((match = wordRe.exec(gap)) !== null) {
      results.push({
        text: match[0],
        start: gapStart + match.index,
        end: gapStart + match.index + match[0].length
      })
    }
  }

  return results
}

/**
 * Pure TypeScript fallback tokenizer (Intl.Segmenter + atomic pre-extraction).
 * Used on non-iOS platforms and in Vitest; iOS runtime delegates to native Apple NaturalLanguage.
 */
export function tokenizeForBigBangFallback(input: string): BigBangParagraph[] {
  const normalized = input.replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')
  const paragraphs: BigBangParagraph[] = []

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const rawLine = lines[lineIdx]
    if (!rawLine.trim()) {
      continue
    }

    const atomicSpans = extractAtomicSpans(rawLine)
    const rawTokens: Omit<BigBangToken, 'id'>[] = []

    for (const span of atomicSpans) {
      const piece = rawLine.slice(span.start, span.end)
      if (piece.trim()) {
        rawTokens.push({ text: piece, start: span.start, end: span.end })
      }
    }

    let cursor = 0
    for (const span of atomicSpans) {
      if (span.start > cursor) {
        rawTokens.push(...tokenizeGapFallback(rawLine, cursor, span.start))
      }
      cursor = Math.max(cursor, span.end)
    }
    if (cursor < rawLine.length) {
      rawTokens.push(...tokenizeGapFallback(rawLine, cursor, rawLine.length))
    }

    if (rawTokens.length === 0) {
      let offset = 0
      for (const ch of Array.from(rawLine)) {
        if (ch.trim()) {
          rawTokens.push({ text: ch, start: offset, end: offset + ch.length })
        }
        offset += ch.length
      }
    }

    rawTokens.sort((a, b) => (a.start !== b.start ? a.start - b.start : a.end - b.end))
    if (rawTokens.length === 0) {
      continue
    }

    paragraphs.push({
      id: `p${lineIdx}`,
      text: rawLine,
      tokens: rawTokens.map((token, tokenIdx) => ({
        id: `p${lineIdx}-t${tokenIdx}`,
        text: token.text,
        start: token.start,
        end: token.end
      }))
    })
  }

  return paragraphs
}

/**
 * Tokenizes a message into Big Bang paragraphs & chips with exact UTF-16 indices.
 * Uses native Apple NaturalLanguage (`OrcaIpadUx.tokenizeForBigBang`) on iOS and falls back to
 * `Intl.Segmenter` elsewhere.
 */
export function tokenizeForBigBang(input: string): BigBangParagraph[] {
  if (!input.trim()) {
    return []
  }
  if (Platform.OS === 'ios' && typeof OrcaIpadUx?.tokenizeForBigBang === 'function') {
    try {
      const nativeResult = OrcaIpadUx.tokenizeForBigBang(input)
      if (Array.isArray(nativeResult)) {
        return nativeResult
      }
    } catch {
      // Fall back safely if native module invocation fails.
    }
  }
  return tokenizeForBigBangFallback(input)
}
