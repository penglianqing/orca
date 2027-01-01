import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'

const clipboardWriteMock = vi.hoisted(() => vi.fn(async () => undefined))
const bigBangRenderedProps = vi.hoisted(() => ({
  current: null as { visible: boolean; text: string; onClose: () => void } | null
}))

vi.mock('react-native', () => ({
  Alert: { alert: vi.fn() },
  Modal: ({ visible, children }: { visible: boolean; children: React.ReactNode }) =>
    visible ? createElement('Modal', null, children) : null,
  Pressable: (props: Record<string, unknown>) => createElement('Pressable', props),
  ScrollView: (props: Record<string, unknown>) => createElement('ScrollView', props),
  StyleSheet: {
    create: <T,>(s: T): T => s,
    hairlineWidth: 0.5
  },
  Text: (props: Record<string, unknown>) => createElement('Text', props),
  View: (props: Record<string, unknown>) => createElement('View', props)
}))

vi.mock('lucide-react-native', () => ({
  Copy: () => null,
  GitFork: () => null,
  MessageSquarePlus: () => null,
  Pencil: () => null,
  Quote: () => null,
  Sparkles: () => null,
  TextSelect: () => null,
  Trash2: () => null,
  X: () => null
}))

vi.mock('./MobileNativeChatSelectTextPage', () => ({
  MobileNativeChatSelectTextPage: () => null
}))

vi.mock('../../../../components/bottom-drawer/BottomDrawer', () => ({
  PushLevels: ({ children }: { children: React.ReactNode }) => children,
  BottomDrawer: ({
    visible,
    onAfterClose,
    children
  }: {
    visible: boolean
    onClose: () => void
    onAfterClose?: () => void
    children: React.ReactNode
  }) => createElement('BottomDrawer', { visible, onAfterClose }, visible ? children : null)
}))

vi.mock('../../../../components/sheets/ActionSheetModal', () => ({
  ActionSheetContent: ({
    actions,
    onClose
  }: {
    actions: Array<{ id?: string; label: string; disabled?: boolean; onPress: () => void }>
    onClose?: () => void
  }) =>
    createElement(
      'ActionSheetContent',
      { actions },
      actions.map((action) =>
        createElement('Pressable', {
          key: action.id ?? action.label,
          testID: `sheet-action:${action.id ?? action.label}`,
          accessibilityLabel: action.label,
          disabled: action.disabled,
          onPress: () => {
            action.onPress()
            onClose?.()
          }
        })
      )
    )
}))

vi.mock('../../../../bigbang/MobileBigBangModal', () => ({
  MobileBigBangModal: (props: { visible: boolean; text: string; onClose: () => void }) => {
    bigBangRenderedProps.current = props
    return createElement('MobileBigBangModal', props)
  }
}))

vi.mock('../../../../platform/clipboard/clipboard', () => ({
  useClipboardWriter: () => ({ writeText: clipboardWriteMock })
}))

vi.mock('../../../../platform/haptics/haptics', () => ({
  triggerError: vi.fn()
}))

vi.mock('../../../../layout/side-safe-area', () => ({
  useWindowSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 })
}))

vi.mock('../../../../theme/themed-styles', () => ({
  themedStyleSheet: (fn: (colors: Record<string, string>) => Record<string, unknown>) => fn,
  useThemedStyles: (fn: (colors: Record<string, string>) => Record<string, unknown>) =>
    fn({ bgBase: '#111', borderSubtle: '#222', textPrimary: '#fff', textSecondary: '#aaa' })
}))

vi.mock('../../../../theme/use-mobile-color-scheme', () => ({
  useMobileColors: () => ({ textSecondary: '#aaa' })
}))

vi.mock('../../../../navigation/use-back-claim', () => ({
  useBackClaim: () => undefined
}))

vi.mock('../../../../i18n/mobile-i18n', () => ({
  translate: (_key: string, fallback: string) => fallback
}))

vi.mock('../../../../i18n/use-mobile-translation', () => ({
  useMobileTranslation: () => (_key: string, fallback: string) => fallback
}))

vi.mock('../../slack-mirror/use-mobile-slack-mirror', () => ({
  useMobileSlackMirrorContext: () => null
}))

vi.mock('../messages/use-mobile-message-time', () => ({
  useMobileMessageTime: () => ({ dayLabel: () => 'Today 17:00', full: () => 'Today 17:00' })
}))

vi.mock('../../composer/quotes/use-mobile-native-chat-selection-quote', () => ({
  useMobileNativeChatSelectedTextIn: () => null
}))

import { MobileNativeChatMessageActionsSheet } from './MobileNativeChatMessageActionsSheet'

function makeMessage(role: 'user' | 'assistant', text: string): NativeChatMessage {
  return {
    id: `${role}-msg-1`,
    role,
    blocks: [{ type: 'text', text }],
    timestamp: Date.now()
  } as NativeChatMessage
}

describe('MobileNativeChatMessageActionsSheet Big Bang integration', () => {
  beforeEach(() => {
    clipboardWriteMock.mockReset()
    clipboardWriteMock.mockResolvedValue(undefined)
    bigBangRenderedProps.current = null
  })

  it('lists Big Bang right next to Copy message on assistant messages and only opens Big Bang when selected', () => {
    const onClose = vi.fn()
    const editDraft = vi.fn()
    let renderer!: ReactTestRenderer

    act(() => {
      renderer = create(
        <MobileNativeChatMessageActionsSheet
          message={makeMessage('assistant', 'Hello from Orca assistant')}
          editDraft={editDraft}
          onClose={onClose}
        />
      )
    })

    const sheetContent = renderer.root.findByType('ActionSheetContent' as never)
    const ids = (sheetContent.props.actions as Array<{ id?: string }>).map((a) => a.id)
    expect(ids).toEqual(['copyMessage', 'bigBang', 'quote', 'selectText'])
    // Big Bang modal is NOT opened automatically when the long-press sheet opens.
    expect(bigBangRenderedProps.current).toBeNull()

    // Pressing Big Bang closes the sheet and presents MobileBigBangModal onAfterClose.
    act(() => {
      renderer.root.findByProps({ testID: 'sheet-action:bigBang' }).props.onPress()
    })
    const drawer = renderer.root.findByType('BottomDrawer' as never)
    expect(drawer.props.visible).toBe(false)
    act(() => {
      drawer.props.onAfterClose()
    })
    expect(bigBangRenderedProps.current?.visible).toBe(true)
    expect(bigBangRenderedProps.current?.text).toBe('Hello from Orca assistant')
    expect(onClose).not.toHaveBeenCalled()

    act(() => {
      renderer.unmount()
    })
  })

  it('keeps Copy intact on user messages without triggering Big Bang', () => {
    const onClose = vi.fn()
    let renderer!: ReactTestRenderer

    act(() => {
      renderer = create(
        <MobileNativeChatMessageActionsSheet
          message={makeMessage('user', 'User prompt message')}
          rewindable
          onClose={onClose}
        />
      )
    })

    const sheetContent = renderer.root.findByType('ActionSheetContent' as never)
    const ids = (sheetContent.props.actions as Array<{ id?: string }>).map((a) => a.id)
    expect(ids).toEqual(['copyMessage', 'bigBang', 'editAndResend', 'selectText'])

    act(() => {
      renderer.root.findByProps({ testID: 'sheet-action:copyMessage' }).props.onPress()
    })
    const drawer = renderer.root.findByType('BottomDrawer' as never)
    act(() => {
      drawer.props.onAfterClose()
    })

    expect(clipboardWriteMock).toHaveBeenCalledWith('User prompt message')
    expect(bigBangRenderedProps.current).toBeNull()
    expect(onClose).toHaveBeenCalledTimes(1)

    act(() => {
      renderer.unmount()
    })
  })
})
