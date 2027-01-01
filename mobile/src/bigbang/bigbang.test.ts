import { describe, expect, it, vi } from 'vitest'

vi.mock('react-native', () => ({
  Platform: { OS: 'ios' }
}))

import {
  applyBigBangDragSelection,
  assembleBigBangSelection,
  flattenBigBangTokenIds,
  hitTestBigBangChip,
  selectAllBigBangTokens,
  toggleBigBangToken,
  type ChipLayoutRect
} from './bigbang-selection'
import { tokenizeForBigBangFallback } from './bigbang-tokenizer'

describe('Big Bang tokenizer (atomic preservation + multi-paragraph UTF-16 offsets)', () => {
  it('keeps URLs, file paths, IPs/versions, and code identifiers intact alongside Chinese & English words', () => {
    const line =
      '请检查 https://example.com/docs/guide_(v2). 和 ~/work/orca-ipad/MobileVncPane.tsx，版本 0.0.86 / 127.0.0.1:8080 以及 useAppStateActive 和 snake_case_var！'
    const paragraphs = tokenizeForBigBangFallback(line)
    expect(paragraphs).toHaveLength(1)

    const texts = paragraphs[0].tokens.map((tok) => tok.text)
    expect(texts).toContain('https://example.com/docs/guide_(v2)')
    expect(texts).toContain('~/work/orca-ipad/MobileVncPane.tsx')
    expect(texts).toContain('0.0.86')
    expect(texts).toContain('127.0.0.1:8080')
    expect(texts).toContain('useAppStateActive')
    expect(texts).toContain('snake_case_var')

    // Every token's UTF-16 [start, end) range MUST match paragraph.text.slice(start, end) verbatim.
    for (const token of paragraphs[0].tokens) {
      expect(paragraphs[0].text.slice(token.start, token.end)).toBe(token.text)
    }
  })

  it('preserves multi-paragraph boundaries and skips blank lines cleanly', () => {
    const input = '第一段测试\n\nSecond paragraph with mobile/src/bigbang/index.ts'
    const paragraphs = tokenizeForBigBangFallback(input)
    expect(paragraphs).toHaveLength(2)
    expect(paragraphs[0].text).toBe('第一段测试')
    expect(paragraphs[1].tokens.map((t) => t.text)).toContain('mobile/src/bigbang/index.ts')
  })

  it('handles emoji-only paragraphs without dropping content', () => {
    const paragraphs = tokenizeForBigBangFallback('🚀🎉')
    expect(paragraphs).toHaveLength(1)
    expect(paragraphs[0].tokens.map((t) => t.text)).toEqual(['🚀', '🎉'])
    for (const token of paragraphs[0].tokens) {
      expect(paragraphs[0].text.slice(token.start, token.end)).toBe(token.text)
    }
  })
})

describe('Big Bang selection & smart text assembly', () => {
  it('slices adjacent tokens verbatim to preserve original spacing and punctuation', () => {
    const paragraphs = tokenizeForBigBangFallback('Hello, world! Check https://orca.dev/docs now.')
    const tokens = paragraphs[0].tokens
    const hello = tokens.find((t) => t.text === 'Hello')!
    const world = tokens.find((t) => t.text === 'world')!
    const selected = new Set([hello.id, world.id])

    expect(assembleBigBangSelection(paragraphs, selected)).toBe('Hello, world')
  })

  it('joins non-adjacent ASCII tokens with a single space and non-adjacent CJK tokens without spaces', () => {
    const en = tokenizeForBigBangFallback('Alpha beta gamma')
    const enIds = [en[0].tokens[0].id, en[0].tokens[2].id]
    expect(assembleBigBangSelection(en, new Set(enIds))).toBe('Alpha gamma')

    const zh = tokenizeForBigBangFallback('苹果 香蕉 橘子')
    const zhTokens = zh[0].tokens
    expect(zhTokens.length).toBeGreaterThanOrEqual(3)
    expect(
      assembleBigBangSelection(zh, new Set([zhTokens[0].id, zhTokens[zhTokens.length - 1].id]))
    ).toBe(`${zhTokens[0].text}${zhTokens[zhTokens.length - 1].text}`)
  })

  it('joins selections across multiple paragraphs with newlines', () => {
    const paragraphs = tokenizeForBigBangFallback('Line one\nLine two')
    const all = selectAllBigBangTokens(paragraphs)
    expect(assembleBigBangSelection(paragraphs, all)).toBe('Line one\nLine two')
  })

  it('supports tap toggle and reversible drag-sweep selection/deselection', () => {
    const paragraphs = tokenizeForBigBangFallback('one two three four five')
    const ordered = flattenBigBangTokenIds(paragraphs)
    expect(ordered).toHaveLength(5)

    let selected = toggleBigBangToken(new Set(), ordered[0])
    expect([...selected]).toEqual([ordered[0]])

    // Drag-select from index 1 to index 3 on top of baseline {ordered[0]}.
    const afterDragForward = applyBigBangDragSelection(
      ordered,
      selected,
      ordered[1],
      ordered[3],
      'select'
    )
    expect([...afterDragForward]).toEqual([ordered[0], ordered[1], ordered[2], ordered[3]])

    // Pulling finger back to index 2 before release cleanly drops index 3!
    const afterDragBack = applyBigBangDragSelection(
      ordered,
      selected,
      ordered[1],
      ordered[2],
      'select'
    )
    expect([...afterDragBack]).toEqual([ordered[0], ordered[1], ordered[2]])

    // Drag-deselect starting on an already-selected chip clears that span cleanly.
    selected = selectAllBigBangTokens(paragraphs)
    const afterDeselect = applyBigBangDragSelection(
      ordered,
      selected,
      ordered[1],
      ordered[3],
      'deselect'
    )
    expect([...afterDeselect]).toEqual([ordered[0], ordered[4]])
  })

  it('hit-tests chips directly and across small inter-chip gaps', () => {
    const rects = new Map<string, ChipLayoutRect>([
      ['a', { x: 0, y: 0, width: 60, height: 34 }],
      ['b', { x: 68, y: 0, width: 60, height: 34 }]
    ])
    expect(hitTestBigBangChip(rects, 20, 15)).toBe('a')
    expect(hitTestBigBangChip(rects, 63, 15)).toBe('a')
    expect(hitTestBigBangChip(rects, 66, 15)).toBe('b')
    expect(hitTestBigBangChip(rects, 200, 200)).toBeNull()
  })
})
