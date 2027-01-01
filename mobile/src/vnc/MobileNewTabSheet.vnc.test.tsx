import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { MobileNewTabSheet, type MobileNewTabBotActions } from '../session/tabs/MobileNewTabSheet'

const drawerCallbacks = vi.hoisted(() => ({ onAfterClose: null as (() => void) | null }))

vi.mock('react-native-reanimated', () => ({
  default: { View: 'Animated.View' },
  useAnimatedStyle: () => ({}),
  useSharedValue: (value: unknown) => ({ value }),
  withTiming: (value: unknown) => value
}))

vi.mock('lucide-react-native', () => ({
  FileText: 'FileText',
  Globe: 'Globe',
  Monitor: 'Monitor',
  SquareTerminal: 'SquareTerminal',
  UserRound: 'UserRound'
}))

vi.mock('../components/bottom-drawer/BottomDrawer', () => ({
  BottomDrawer: ({
    children,
    visible,
    onAfterClose
  }: {
    children: unknown
    visible: boolean
    onAfterClose?: () => void
  }) => {
    drawerCallbacks.onAfterClose = onAfterClose ?? null
    return visible ? children : null
  }
}))

vi.mock('../components/sheets/ActionSheetModal', () => ({
  ActionSheetContent: () => null
}))

vi.mock('../components/list/ListGroup', () => ({
  LIST_LEADING_INSET: 56,
  ListGroup: ({ children }: { children: unknown }) => children,
  ListRow: (props: Record<string, unknown>) => createElement('mock-list-row', props),
  SectionHeader: () => null
}))

vi.mock('../components/icons/MobileAgentIcon', () => ({
  MobileAgentIcon: () => null
}))

vi.mock('../components/nav-bar/SheetHeader', () => ({
  SheetHeader: () => null
}))

vi.mock('../components/controls/MobileSegmentedControl', () => ({
  MobileSegmentedControl: () => null
}))

vi.mock('../i18n/use-mobile-translation', () => ({
  useMobileTranslation: () => (_key: string, fallback: string) => fallback
}))

vi.mock('../theme/themed-styles', () => ({
  themedStyleSheet: (fn: (colors: Record<string, string>) => Record<string, unknown>) => fn({}),
  useThemedStyles: (s: Record<string, unknown>) => s
}))

vi.mock('../theme/use-mobile-color-scheme', () => ({
  useMobileColors: () => ({ textSecondary: '#888888' })
}))

vi.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator'
}))

function rowTitles(renderer: ReactTestRenderer): string[] {
  return renderer.root
    .findAllByType('mock-list-row' as never)
    .map((node) => String(node.props.title))
}

describe('MobileNewTabSheet VNC entry', () => {
  const baseProps = {
    visible: true,
    workspaceName: 'mac',
    agentOptions: [],
    surfaceChoice: null,
    agentStatusRow: null,
    bot: null as MobileNewTabBotActions | null,
    canCreateBrowser: true,
    browserProfileLabel: null,
    canCreateMarkdownNote: true,
    onClose: vi.fn(),
    onCreateAgent: vi.fn(),
    terminalShells: [],
    onCreateTerminal: vi.fn(),
    onCreateBrowser: vi.fn(),
    onChooseBrowserProfile: vi.fn(),
    onOpenVnc: vi.fn(),
    onCreateMarkdownNote: vi.fn()
  }

  it('renders VNC right underneath Browser in regular workspaces and triggers onOpenVnc after close', () => {
    const onClose = vi.fn()
    const onOpenVnc = vi.fn()
    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(
        <MobileNewTabSheet
          {...baseProps}
          vncHostLabel="vnc.example.com"
          onClose={onClose}
          onOpenVnc={onOpenVnc}
        />
      )
    })

    const titles = rowTitles(renderer)
    expect(titles).toEqual(['Terminal', 'Browser', 'VNC', 'Markdown note'])

    const vncRow = renderer.root
      .findAllByType('mock-list-row' as never)
      .find((node) => node.props.title === 'VNC')
    expect(vncRow).toBeDefined()
    expect(vncRow?.props.value).toBe('vnc.example.com')

    act(() => {
      if (vncRow) {
        ;(vncRow.props.onPress as () => void)()
      }
    })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onOpenVnc).not.toHaveBeenCalled()

    act(() => {
      drawerCallbacks.onAfterClose?.()
    })
    expect(onOpenVnc).toHaveBeenCalledTimes(1)
    renderer.unmount()
  })

  it('still renders VNC in Bot home chats and when canCreateBrowser is false', () => {
    const bot: MobileNewTabBotActions = {
      homeChat: { label: 'Home chat', onPress: vi.fn() },
      sideChatsTitle: 'Side chats',
      sideChats: []
    }
    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(
        <MobileNewTabSheet
          {...baseProps}
          bot={bot}
          canCreateBrowser={false}
          canCreateMarkdownNote={false}
        />
      )
    })

    expect(rowTitles(renderer)).toEqual(['Terminal', 'VNC'])
    renderer.unmount()
  })
})
