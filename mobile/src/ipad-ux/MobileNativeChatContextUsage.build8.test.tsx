import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { Alert } from 'react-native'
import { MobileNativeChatContextLimitLine } from '../session/native-chat/composer/commands/MobileNativeChatContextUsage'

vi.mock('react-native', () => ({
  ActivityIndicator: (props: Record<string, unknown>) => createElement('ActivityIndicator', props),
  Alert: { alert: vi.fn() },
  Pressable: (props: Record<string, unknown>) => createElement('Pressable', props),
  StyleSheet: { create: <T,>(s: T): T => s, hairlineWidth: 0.5 },
  Text: (props: Record<string, unknown>) => createElement('Text', props),
  View: (props: Record<string, unknown>) => createElement('View', props)
}))

vi.mock('lucide-react-native', () => ({
  ChevronDown: (props: Record<string, unknown>) => createElement('ChevronDown', props)
}))

vi.mock('../i18n/use-mobile-translation', () => ({
  useMobileTranslation: () => (_key: string, fallback: string, params?: Record<string, unknown>) =>
    params
      ? fallback.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(params[k] ?? ''))
      : fallback
}))

vi.mock('../theme/themed-styles', () => ({
  themedStyleSheet: (fn: (colors: Record<string, string>) => Record<string, unknown>) => fn({}),
  useThemedStyles: (s: Record<string, unknown>) => s
}))

vi.mock('../theme/use-mobile-color-scheme', () => ({
  useMobileColors: () => ({
    statusRed: '#ff3b30',
    statusAmber: '#ff9500',
    textSecondary: '#8e8e93',
    accentBlue: '#007aff',
    translucentFill: 'rgba(255,255,255,0.08)'
  })
}))

describe('MobileNativeChatContextLimitLine (Build 8 P0-5)', () => {
  it('renders token readout even below 80%, confirms before /compact, and clears busy state on refresh', () => {
    const onCompact = vi.fn()
    const alertSpy = vi.mocked(Alert.alert)
    let confirmAction: (() => void) | undefined
    alertSpy.mockImplementation((_title, _msg, buttons) => {
      confirmAction = buttons?.[1]?.onPress
    })

    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(
        createElement(MobileNativeChatContextLimitLine, {
          usage: {
            usedTokens: 183_000,
            windowTokens: 1_000_000,
            percentage: 18.3,
            estimated: false,
            rows: []
          },
          onCompact
        })
      )
    })

    const line = renderer.root.findByProps({ testID: 'native-chat-context-usage' })
    expect(line).toBeTruthy()
    const texts = renderer.root.findAllByType('Text' as never).map((node) => node.props.children)
    expect(texts).toContain('183k / 1M · 18%')

    const compactBtn = renderer.root.findByProps({ testID: 'native-chat-compact-button' })
    act(() => {
      compactBtn.props.onPress()
    })
    // Anti-misclick: Alert opens first, onCompact not yet called
    expect(alertSpy).toHaveBeenCalledTimes(1)
    expect(onCompact).not.toHaveBeenCalled()

    // Confirm compact -> triggers onCompact and disables button
    act(() => {
      confirmAction?.()
    })
    expect(onCompact).toHaveBeenCalledTimes(1)
    expect(renderer.root.findByProps({ testID: 'native-chat-compact-button' }).props.disabled).toBe(
      true
    )

    // Updated context usage arrives -> busy state clears automatically
    act(() => {
      renderer.update(
        createElement(MobileNativeChatContextLimitLine, {
          usage: {
            usedTokens: 42_000,
            windowTokens: 1_000_000,
            percentage: 4.2,
            estimated: false,
            rows: []
          },
          onCompact
        })
      )
    })
    expect(renderer.root.findByProps({ testID: 'native-chat-compact-button' }).props.disabled).toBe(
      false
    )
  })

  it('renders human-readable current model alongside context readout and triggers onPressModel', () => {
    const onPressModel = vi.fn()
    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(
        createElement(MobileNativeChatContextLimitLine, {
          usage: {
            usedTokens: 90_000,
            windowTokens: 512_000,
            percentage: 17.6,
            estimated: false,
            rows: []
          },
          modelLabel: 'Gemini Neon (High)',
          onPressModel,
          onCompact: vi.fn()
        })
      )
    })

    const texts = renderer.root.findAllByType('Text' as never).map((node) => node.props.children)
    expect(texts).toContain('90k / 512k · 18%')
    expect(texts).toContain('Gemini Neon (High)')

    const modelTrigger = renderer.root.findByProps({ testID: 'native-chat-context-model' })
    act(() => {
      modelTrigger.props.onPress()
    })
    expect(onPressModel).toHaveBeenCalledTimes(1)
  })
})
