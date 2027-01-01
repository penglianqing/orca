import { describe, expect, it } from 'vitest'
import {
  mobileNativeChatComposerFieldKeyAction,
  type MobileNativeChatComposerFieldKey,
  type MobileNativeChatComposerFieldKeyContext
} from './mobile-native-chat-composer-field-key'

function makeKey(
  overrides: Partial<MobileNativeChatComposerFieldKey> = {}
): MobileNativeChatComposerFieldKey {
  return {
    key: 'Enter',
    keyCode: 13,
    isComposing: false,
    repeat: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    ctrlKey: false,
    ...overrides
  }
}

function makeContext(
  overrides: Partial<MobileNativeChatComposerFieldKeyContext> = {}
): MobileNativeChatComposerFieldKeyContext {
  return {
    composingText: '',
    primaryModifier: 'Meta',
    canSubmit: true,
    canAcceptSuggestion: false,
    hardwareKeyboardEnterSubmits: true,
    suggestionMenuOpen: false,
    ...overrides
  }
}

describe('mobileNativeChatComposerFieldKeyAction (iPad hardware keyboard Enter-to-Send)', () => {
  it('submits on plain Enter when hardware keyboard is connected', () => {
    expect(mobileNativeChatComposerFieldKeyAction(makeKey(), makeContext())).toBe('submit')
  })

  it('inserts newline (pass) on Shift+Enter even when hardware keyboard is connected', () => {
    expect(
      mobileNativeChatComposerFieldKeyAction(makeKey({ shiftKey: true }), makeContext())
    ).toBe('pass')
  })

  it('submits on Cmd+Enter as fallback chord', () => {
    expect(
      mobileNativeChatComposerFieldKeyAction(makeKey({ metaKey: true }), makeContext())
    ).toBe('submit')
    expect(
      mobileNativeChatComposerFieldKeyAction(
        makeKey({ metaKey: true }),
        makeContext({ hardwareKeyboardEnterSubmits: false })
      )
    ).toBe('submit')
  })

  it('passes plain Enter untouched when hardware keyboard is disconnected (touch-safe)', () => {
    expect(
      mobileNativeChatComposerFieldKeyAction(
        makeKey(),
        makeContext({ hardwareKeyboardEnterSubmits: false })
      )
    ).toBe('pass')
  })

  it('never submits while Chinese/CJK IME is composing (isComposing=true or keyCode=229)', () => {
    expect(
      mobileNativeChatComposerFieldKeyAction(
        makeKey({ isComposing: true }),
        makeContext({ composingText: 'nihao' })
      )
    ).toBe('pass')
    expect(
      mobileNativeChatComposerFieldKeyAction(
        makeKey({ keyCode: 229 }),
        makeContext({ composingText: 'nihao' })
      )
    ).toBe('pass')
    expect(
      mobileNativeChatComposerFieldKeyAction(
        makeKey({ metaKey: true, isComposing: true }),
        makeContext({ composingText: 'nihao' })
      )
    ).toBe('pass')
  })

  it('passes plain Enter to open suggestion/slash/mention popup without submitting', () => {
    expect(
      mobileNativeChatComposerFieldKeyAction(
        makeKey(),
        makeContext({ suggestionMenuOpen: true })
      )
    ).toBe('pass')
  })

  it('swallows held Enter key repeats to prevent duplicate sends', () => {
    expect(
      mobileNativeChatComposerFieldKeyAction(makeKey({ repeat: true }), makeContext())
    ).toBe('swallow')
    expect(
      mobileNativeChatComposerFieldKeyAction(
        makeKey({ metaKey: true, repeat: true }),
        makeContext()
      )
    ).toBe('swallow')
  })

  it('ignores Alt+Enter and Ctrl+Enter on Apple keyboards', () => {
    expect(
      mobileNativeChatComposerFieldKeyAction(makeKey({ altKey: true }), makeContext())
    ).toBe('pass')
    expect(
      mobileNativeChatComposerFieldKeyAction(makeKey({ ctrlKey: true }), makeContext())
    ).toBe('pass')
  })
})
