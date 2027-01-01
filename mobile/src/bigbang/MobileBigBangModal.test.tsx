import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const clipboardWriteMock = vi.hoisted(() => vi.fn(async () => undefined))
const expoClipboardSetMock = vi.hoisted(() => vi.fn(async () => true))

vi.mock('expo-clipboard', () => ({
  setStringAsync: expoClipboardSetMock
}))

vi.mock('react-native', () => ({
  Alert: { alert: vi.fn() },
  Modal: ({ visible, children }: { visible: boolean; children: React.ReactNode }) =>
    visible ? createElement('Modal', null, children) : null,
  Platform: { OS: 'ios' },
  Pressable: (props: Record<string, unknown>) => createElement('Pressable', props),
  ScrollView: (props: Record<string, unknown>) => createElement('ScrollView', props),
  StyleSheet: {
    create: <T,>(s: T): T => s,
    absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    hairlineWidth: 0.5
  },
  Text: (props: Record<string, unknown>) => createElement('Text', props),
  useWindowDimensions: () => ({ width: 1024, height: 768 }),
  View: (props: Record<string, unknown>) => createElement('View', props)
}))

vi.mock('react-native-gesture-handler', () => {
  const makeChain = () => {
    const chain: Record<string, (...args: unknown[]) => unknown> = {}
    for (const method of [
      'runOnJS',
      'activeOffsetX',
      'failOffsetY',
      'activateAfterLongPress',
      'onStart',
      'onUpdate',
      'onFinalize'
    ]) {
      chain[method] = () => chain
    }
    return chain
  }
  return {
    Gesture: {
      Pan: makeChain,
      Race: () => ({})
    },
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
    GestureHandlerRootView: ({ children }: { children: React.ReactNode }) => children
  }
})

vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 20, left: 0, right: 0 })
}))

vi.mock('lucide-react-native', () => ({
  Check: () => null,
  CheckCheck: () => null,
  Copy: () => null,
  Sparkles: () => null,
  Trash2: () => null,
  X: () => null
}))

vi.mock('../i18n/use-mobile-translation', () => ({
  useMobileTranslation: () => (_key: string, fallback: string, vars?: Record<string, unknown>) =>
    vars
      ? fallback.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(vars[k] ?? ''))
      : fallback
}))

vi.mock('../navigation/use-back-claim', () => ({
  useBackClaim: () => undefined
}))

vi.mock('../platform/clipboard/clipboard', () => ({
  useClipboardWriter: () => ({ writeText: clipboardWriteMock })
}))

vi.mock('../platform/haptics/haptics', () => ({
  triggerError: vi.fn(),
  triggerSelection: vi.fn()
}))

vi.mock('../theme/use-mobile-color-scheme', () => ({
  useMobileColorScheme: () => 'dark'
}))

import { MobileBigBangModal } from './MobileBigBangModal'

describe('MobileBigBangModal', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    clipboardWriteMock.mockReset()
    clipboardWriteMock.mockResolvedValue(undefined)
    expoClipboardSetMock.mockReset()
    expoClipboardSetMock.mockResolvedValue(true)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('explodes text into chips, toggles selection, updates live preview, and copies with toast + dismiss', async () => {
    const onClose = vi.fn()
    const onCopied = vi.fn()
    let renderer!: ReactTestRenderer

    act(() => {
      renderer = create(
        <MobileBigBangModal
          visible
          text="Check https://orca.dev/docs and MobileVncPane.tsx"
          onClose={onClose}
          onCopied={onCopied}
        />
      )
    })

    // Initially Copy is disabled and placeholder is shown.
    const copyBtn = renderer.root.findByProps({ testID: 'bigbang-copy' })
    expect(copyBtn.props.disabled).toBe(true)
    expect(renderer.root.findByProps({ testID: 'bigbang-preview-placeholder' })).toBeDefined()

    // Tap the URL chip and the code filename chip.
    const urlChip = renderer.root.findByProps({ accessibilityLabel: 'https://orca.dev/docs' })
    const fileChip = renderer.root.findByProps({ accessibilityLabel: 'MobileVncPane.tsx' })

    act(() => {
      urlChip.props.onPress()
      fileChip.props.onPress()
    })

    const preview = renderer.root.findByProps({ testID: 'bigbang-preview-text' })
    expect(preview.props.children).toBe('https://orca.dev/docs MobileVncPane.tsx')
    expect(renderer.root.findByProps({ testID: 'bigbang-copy' }).props.disabled).toBe(false)

    // Select All selects the full original string verbatim.
    const selectAllBtn = renderer.root.findByProps({ testID: 'bigbang-select-all' })
    act(() => {
      selectAllBtn.props.onPress()
    })
    expect(renderer.root.findByProps({ testID: 'bigbang-preview-text' }).props.children).toBe(
      'Check https://orca.dev/docs and MobileVncPane.tsx'
    )

    // Clear resets selection.
    const clearBtn = renderer.root.findByProps({ testID: 'bigbang-clear' })
    act(() => {
      clearBtn.props.onPress()
    })
    expect(renderer.root.findByProps({ testID: 'bigbang-copy' }).props.disabled).toBe(true)

    // Re-select URL chip and press Copy.
    act(() => {
      renderer.root.findByProps({ accessibilityLabel: 'https://orca.dev/docs' }).props.onPress()
    })
    await act(async () => {
      await renderer.root.findByProps({ testID: 'bigbang-copy' }).props.onPress()
    })

    expect(expoClipboardSetMock).toHaveBeenCalledWith('https://orca.dev/docs')
    expect(onCopied).toHaveBeenCalledWith('https://orca.dev/docs')
    expect(renderer.root.findByProps({ testID: 'bigbang-copied-toast' })).toBeDefined()

    // Dismisses automatically after brief confirmation toast.
    act(() => {
      vi.advanceTimersByTime(500)
    })
    expect(onClose).toHaveBeenCalledTimes(1)

    act(() => {
      renderer.unmount()
    })
  })
})
