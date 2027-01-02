import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { dispatchHardwareKeyboardShortcut } from '../platform/keyboard/hardware-keyboard'
import type { CompactQuotaSummary } from './compact-host-quota'
import { SidebarQuotaBar } from './SidebarQuotaBar'

vi.mock('react-native', () => ({
  ActivityIndicator: (props: Record<string, unknown>) => createElement('ActivityIndicator', props),
  Modal: ({ visible, children }: { visible?: boolean; children?: unknown }) =>
    visible ? createElement('Modal', { visible }, children as never) : null,
  Platform: { OS: 'ios' },
  Pressable: (props: Record<string, unknown>) => createElement('Pressable', props),
  ScrollView: (props: Record<string, unknown>) => createElement('ScrollView', props),
  StyleSheet: { create: <T,>(s: T): T => s, hairlineWidth: 0.5 },
  Text: (props: Record<string, unknown>) => createElement('Text', props),
  View: (props: Record<string, unknown>) => createElement('View', props),
  useWindowDimensions: () => ({ width: 1024, height: 768 })
}))

vi.mock('lucide-react-native', () => ({
  AlertTriangle: (props: Record<string, unknown>) => createElement('AlertTriangle', props),
  ChevronDown: (props: Record<string, unknown>) => createElement('ChevronDown', props),
  Gauge: (props: Record<string, unknown>) => createElement('Gauge', props),
  GitBranch: (props: Record<string, unknown>) => createElement('GitBranch', props),
  Kanban: (props: Record<string, unknown>) => createElement('Kanban', props),
  LayoutDashboard: (props: Record<string, unknown>) => createElement('LayoutDashboard', props),
  RefreshCw: (props: Record<string, unknown>) => createElement('RefreshCw', props),
  X: (props: Record<string, unknown>) => createElement('X', props)
}))

vi.mock('../components/icons/MobileAgentIcon', () => ({
  MobileAgentIcon: (props: Record<string, unknown>) => createElement('MobileAgentIcon', props)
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
    textPrimary: '#ffffff',
    textSecondary: '#c7c7cc',
    textMuted: '#8e8e93',
    statusGreen: '#34c759',
    statusAmber: '#ff9500',
    statusRed: '#ff3b30',
    accentBlue: '#007aff',
    onAccent: '#ffffff',
    bgBase: '#111113',
    bgRaised: '#1c1c1e',
    bgPanel: '#222226',
    borderSubtle: 'rgba(255,255,255,0.1)',
    translucentFill: 'rgba(255,255,255,0.08)'
  })
}))

const SAMPLE_SUMMARY: CompactQuotaSummary = {
  updatedAt: 1_700_000_000_000,
  providers: [
    {
      id: 'antigravity',
      shortLabel: 'AGY',
      displayName: 'Antigravity',
      headline: { remainingPercent: 78, usedPercent: 22, windowTag: '周', resetLabel: '3h26m' },
      windows: [
        {
          key: 'weekly',
          shortLabel: '周',
          fullLabel: 'Weekly',
          usedPercent: 22,
          remainingPercent: 78,
          resetLabel: '3d4h'
        },
        {
          key: 'geminiPro',
          shortLabel: 'Pro',
          fullLabel: 'Gemini Pro',
          usedPercent: 10,
          remainingPercent: 90,
          resetLabel: '3h26m'
        }
      ]
    },
    {
      id: 'codex',
      shortLabel: 'Codex',
      displayName: 'Codex',
      headline: { remainingPercent: 80, usedPercent: 20, windowTag: '周', resetLabel: '2d1h' },
      windows: [
        {
          key: 'weekly',
          shortLabel: '周',
          fullLabel: 'Weekly',
          usedPercent: 20,
          remainingPercent: 80,
          resetLabel: '2d1h'
        }
      ]
    },
    {
      id: 'claude',
      shortLabel: 'Claude',
      displayName: 'Claude',
      headline: { remainingPercent: 95, usedPercent: 5, windowTag: '5h', resetLabel: '4h' },
      windows: [
        {
          key: 'fiveHour',
          shortLabel: '5h',
          fullLabel: '5h window',
          usedPercent: 5,
          remainingPercent: 95,
          resetLabel: '4h'
        }
      ]
    }
  ]
}

describe('SidebarQuotaBar + SidebarQuotaDetailModal (Build 9)', () => {
  it('renders at most 2 compact providers in collapsed strip, refreshes without opening modal, and opens/closes full details via tap & Esc', () => {
    const onRefresh = vi.fn()
    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(
        createElement(SidebarQuotaBar, {
          summary: SAMPLE_SUMMARY,
          refreshing: false,
          connected: true,
          onRefresh
        })
      )
    })

    const hasTestId = (id: string): boolean =>
      renderer.root.findAll((node) => typeof node.type === 'string' && node.props.testID === id)
        .length === 1

    // Collapsed bar shows only first 2 providers (AGY + Codex), no external refresh button, no window tag text, and no trailing New/+ button when omitted
    expect(hasTestId('sidebar-quota-provider:antigravity')).toBe(true)
    expect(hasTestId('sidebar-quota-provider:codex')).toBe(true)
    expect(hasTestId('sidebar-quota-provider:claude')).toBe(false)
    expect(hasTestId('sidebar-quota-refresh-button')).toBe(false)
    expect(hasTestId('sidebar-quota-detail-modal')).toBe(false)
    expect(
      renderer.root.findAll(
        (node) => node.type === 'Pressable' && node.props.accessibilityLabel === 'New'
      )
    ).toHaveLength(0)
    const collapsedTexts = renderer.root
      .findAll((node) => node.type === 'Text')
      .map((node) => String(node.props.children ?? ''))
      .join('')
    expect(collapsedTexts).toContain('78')
    expect(collapsedTexts).toContain('80')
    expect(collapsedTexts).not.toContain('周')
    expect(collapsedTexts).not.toContain('5h')

    // Tapping the quota strip opens detail modal with ALL 3 providers and its manual refresh button
    const trigger = renderer.root.find(
      (node) => node.type === 'Pressable' && node.props.testID === 'sidebar-quota-bar-trigger'
    )
    act(() => {
      trigger.props.onPress()
    })
    expect(hasTestId('sidebar-quota-detail-modal')).toBe(true)
    expect(hasTestId('sidebar-quota-detail-provider:claude')).toBe(true)

    const detailRefresh = renderer.root.find(
      (node) => node.type === 'Pressable' && node.props.testID === 'sidebar-quota-detail-refresh'
    )
    act(() => {
      detailRefresh.props.onPress()
    })
    expect(onRefresh).toHaveBeenCalledTimes(1)

    // Esc closes the detail modal
    act(() => {
      dispatchHardwareKeyboardShortcut('escape')
    })
    expect(hasTestId('sidebar-quota-detail-modal')).toBe(false)

    // Reopen and close via backdrop tap
    act(() => {
      trigger.props.onPress()
    })
    expect(hasTestId('sidebar-quota-detail-modal')).toBe(true)
    const backdrop = renderer.root.find(
      (node) => node.type === 'Pressable' && node.props.testID === 'sidebar-quota-detail-backdrop'
    )
    act(() => {
      backdrop.props.onPress()
    })
    expect(hasTestId('sidebar-quota-detail-modal')).toBe(false)
  })
})
