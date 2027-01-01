import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const hwState = vi.hoisted(() => {
  const listeners = new Map<string, Set<(event?: unknown) => void>>()
  return {
    connected: false,
    shift: false,
    alt: false,
    ctrl: false,
    meta: false,
    isComposing: false,
    emit(eventName: string, payload?: unknown) {
      for (const fn of listeners.get(eventName) ?? []) {
        fn(payload)
      }
    },
    addListener(eventName: string, fn: (event?: unknown) => void) {
      let set = listeners.get(eventName)
      if (!set) {
        set = new Set()
        listeners.set(eventName, set)
      }
      set.add(fn)
      return {
        remove: () => {
          set.delete(fn)
        }
      }
    },
    reset() {
      this.connected = false
      this.shift = false
      this.alt = false
      this.ctrl = false
      this.meta = false
      this.isComposing = false
      listeners.clear()
    }
  }
})

vi.mock('../../../../../modules/orca-ipad-ux/src/index', () => ({
  OrcaIpadUx: {
    isHardwareKeyboardConnected: () => hwState.connected,
    getHardwareKeyboardState: () => ({
      connected: hwState.connected,
      shift: hwState.shift,
      alt: hwState.alt,
      ctrl: hwState.ctrl,
      meta: hwState.meta,
      isComposing: hwState.isComposing
    }),
    addListener: hwState.addListener
  }
}))

vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  StyleSheet: {
    create: <T,>(s: T): T => s
  },
  Text: (props: Record<string, unknown>) => createElement('Text', props),
  TextInput: (props: Record<string, unknown>) => createElement('TextInput', props),
  View: (props: Record<string, unknown>) => createElement('View', props)
}))

vi.mock('../../../../theme/themed-styles', () => ({
  themedStyleSheet: () => ({}),
  useThemedStyles: () => ({ messageText: {}, token: {} })
}))

vi.mock('./MobileNativeChatComposerFieldCopy', () => ({
  MobileNativeChatComposerFieldCopy: () => null
}))

import { MobileNativeChatComposerField } from './MobileNativeChatComposerField'

describe('MobileNativeChatComposerField (iOS native hardware keyboard Enter-to-Send)', () => {
  beforeEach(() => {
    hwState.reset()
  })

  it('switches submitBehavior cleanly between hardware Enter, Shift+Enter, Cmd+Enter, IME, suggestion popup, and touch mode', () => {
    const onKeyboardSubmit = vi.fn()
    let renderer!: ReactTestRenderer

    // 1) Pure touch keyboard (hardware keyboard disconnected): submitBehavior stays 'newline'.
    act(() => {
      renderer = create(
        <MobileNativeChatComposerField
          value="Hello"
          skillToken={null}
          onKeyboardSubmit={onKeyboardSubmit}
        />
      )
    })
    let input = renderer.root.findByType('TextInput' as never)
    expect(input.props.submitBehavior).toBe('newline')
    expect(input.props.onSubmitEditing).toBeUndefined()

    // 2) Connect hardware keyboard -> submitBehavior becomes 'submit'.
    act(() => {
      hwState.connected = true
      hwState.emit('onHardwareKeyboardChange', { connected: true })
    })
    input = renderer.root.findByType('TextInput' as never)
    expect(input.props.submitBehavior).toBe('submit')
    expect(typeof input.props.onSubmitEditing).toBe('function')

    // Plain Enter triggers onKeyboardSubmit.
    act(() => {
      input.props.onSubmitEditing()
    })
    expect(onKeyboardSubmit).toHaveBeenCalledTimes(1)

    // 3) Chinese IME composing (markedTextRange != nil): onSubmitEditing does NOT submit!
    hwState.isComposing = true
    act(() => {
      input.props.onSubmitEditing()
    })
    expect(onKeyboardSubmit).toHaveBeenCalledTimes(1)
    hwState.isComposing = false

    // 4) Holding Shift flips submitBehavior back to 'newline' so Shift+Enter inserts a newline.
    act(() => {
      hwState.shift = true
      hwState.emit('onHardwareKeyboardModifiersChange', {
        shift: true,
        alt: false,
        ctrl: false,
        meta: false
      })
    })
    input = renderer.root.findByType('TextInput' as never)
    expect(input.props.submitBehavior).toBe('newline')

    // Releasing Shift restores 'submit'.
    act(() => {
      hwState.shift = false
      hwState.emit('onHardwareKeyboardModifiersChange', {
        shift: false,
        alt: false,
        ctrl: false,
        meta: false
      })
    })
    expect(renderer.root.findByType('TextInput' as never).props.submitBehavior).toBe('submit')

    // 5) Opening suggestion picker disables plain Enter submit.
    act(() => {
      renderer.update(
        <MobileNativeChatComposerField
          value="/help"
          skillToken={null}
          suggestionMenuOpen
          onKeyboardSubmit={onKeyboardSubmit}
        />
      )
    })
    expect(renderer.root.findByType('TextInput' as never).props.submitBehavior).toBe('newline')

    // Close suggestion picker, focus field, and verify Cmd+Enter submits cleanly.
    act(() => {
      renderer.update(
        <MobileNativeChatComposerField
          value="Hello"
          skillToken={null}
          suggestionMenuOpen={false}
          onKeyboardSubmit={onKeyboardSubmit}
        />
      )
    })
    act(() => {
      renderer.root.findByType('TextInput' as never).props.onFocus()
    })
    act(() => {
      hwState.emit('onHardwareKeyboardCmdEnter')
    })
    expect(onKeyboardSubmit).toHaveBeenCalledTimes(2)

    // 6) Disconnecting hardware keyboard returns safely to touch 'newline'.
    act(() => {
      hwState.connected = false
      hwState.emit('onHardwareKeyboardChange', { connected: false })
    })
    expect(renderer.root.findByType('TextInput' as never).props.submitBehavior).toBe('newline')

    act(() => {
      renderer.unmount()
    })
  })
})
