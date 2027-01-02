import { useEffect, useRef, useState } from 'react'
import { Platform } from 'react-native'
import {
  OrcaIpadUx,
  type OrcaHardwareKeyboardModifiersEvent,
  type OrcaHardwareKeyboardShortcutAction,
  type OrcaHardwareKeyboardState
} from '../../../modules/orca-ipad-ux/src/index'

export type { OrcaHardwareKeyboardShortcutAction }

const EMPTY_MODIFIERS: OrcaHardwareKeyboardModifiersEvent = {
  shift: false,
  alt: false,
  ctrl: false,
  meta: false
}

const DEFAULT_KEYBOARD_STATE: OrcaHardwareKeyboardState = {
  connected: false,
  shift: false,
  alt: false,
  ctrl: false,
  meta: false,
  isComposing: false
}

/** Synchronous check for an attached external hardware keyboard on iOS/iPadOS. Always false elsewhere. */
export function isHardwareKeyboardConnected(): boolean {
  if (Platform.OS !== 'ios' || !OrcaIpadUx) {
    return false
  }
  try {
    return Boolean(OrcaIpadUx.isHardwareKeyboardConnected())
  } catch {
    return false
  }
}

/** Synchronous snapshot of hardware keyboard connection, modifier flags, and active UIKit IME composition state. */
export function getHardwareKeyboardState(): OrcaHardwareKeyboardState {
  if (Platform.OS !== 'ios' || !OrcaIpadUx) {
    return DEFAULT_KEYBOARD_STATE
  }
  try {
    const raw = OrcaIpadUx.getHardwareKeyboardState()
    return {
      connected: Boolean(raw?.connected),
      shift: Boolean(raw?.shift),
      alt: Boolean(raw?.alt),
      ctrl: Boolean(raw?.ctrl),
      meta: Boolean(raw?.meta),
      isComposing: Boolean(raw?.isComposing)
    }
  } catch {
    return DEFAULT_KEYBOARD_STATE
  }
}

/** Live React hook tracking whether a hardware keyboard is currently connected on iOS/iPadOS. */
export function useHardwareKeyboardConnected(): boolean {
  const [connected, setConnected] = useState<boolean>(() => isHardwareKeyboardConnected())

  useEffect(() => {
    if (Platform.OS !== 'ios' || !OrcaIpadUx) {
      setConnected(false)
      return
    }
    setConnected(isHardwareKeyboardConnected())
    const subscription = OrcaIpadUx.addListener?.('onHardwareKeyboardChange', (event) => {
      setConnected(Boolean(event?.connected))
    })
    return () => {
      subscription?.remove?.()
    }
  }, [])

  return connected
}

/**
 * Tracks hardware keyboard connection, live modifier keys (Shift/Alt/Ctrl/Cmd), and Cmd+Enter
 * presses for native iOS composer TextInputs.
 */
export function useHardwareKeyboardComposerState(options: {
  readonly enabled: boolean
  readonly focused: boolean
  readonly onCmdEnter?: () => void
}): {
  readonly connected: boolean
  readonly modifiers: OrcaHardwareKeyboardModifiersEvent
} {
  const { enabled, focused, onCmdEnter } = options
  const [connected, setConnected] = useState<boolean>(() =>
    enabled ? isHardwareKeyboardConnected() : false
  )
  const [modifiers, setModifiers] = useState<OrcaHardwareKeyboardModifiersEvent>(EMPTY_MODIFIERS)
  const onCmdEnterRef = useRef(onCmdEnter)
  onCmdEnterRef.current = onCmdEnter
  const focusedRef = useRef(focused)
  focusedRef.current = focused

  useEffect(() => {
    if (!enabled || Platform.OS !== 'ios' || !OrcaIpadUx) {
      setConnected(false)
      setModifiers(EMPTY_MODIFIERS)
      return
    }

    const initial = getHardwareKeyboardState()
    setConnected(initial.connected)
    setModifiers({
      shift: initial.shift,
      alt: initial.alt,
      ctrl: initial.ctrl,
      meta: initial.meta
    })

    const subConnect = OrcaIpadUx.addListener?.('onHardwareKeyboardChange', (event) => {
      const nextConnected = Boolean(event?.connected)
      setConnected(nextConnected)
      if (!nextConnected) {
        setModifiers(EMPTY_MODIFIERS)
      }
    })
    const subModifiers = OrcaIpadUx.addListener?.('onHardwareKeyboardModifiersChange', (event) => {
      setModifiers({
        shift: Boolean(event?.shift),
        alt: Boolean(event?.alt),
        ctrl: Boolean(event?.ctrl),
        meta: Boolean(event?.meta)
      })
    })
    const subCmdEnter = OrcaIpadUx.addListener?.('onHardwareKeyboardCmdEnter', () => {
      if (focusedRef.current) {
        onCmdEnterRef.current?.()
      }
    })

    return () => {
      subConnect?.remove?.()
      subModifiers?.remove?.()
      subCmdEnter?.remove?.()
    }
  }, [enabled])

  return { connected, modifiers }
}

const VALID_SHORTCUT_ACTIONS = new Set<OrcaHardwareKeyboardShortcutAction>([
  'escape',
  'toggleSidebar',
  'focusComposer',
  'prevTab',
  'nextTab',
  'prevWorkspace',
  'nextWorkspace'
])

type ShortcutListener = (action: OrcaHardwareKeyboardShortcutAction) => void
const shortcutListeners = new Set<ShortcutListener>()
let nativeShortcutSubscription: { remove?: () => void } | null = null
let lastShortcutKey = ''
let lastShortcutAt = 0
const SHORTCUT_DEDUP_MS = 140

function ensureNativeShortcutSubscription(): void {
  if (nativeShortcutSubscription || Platform.OS !== 'ios' || !OrcaIpadUx?.addListener) {
    return
  }
  nativeShortcutSubscription = OrcaIpadUx.addListener('onHardwareKeyboardShortcut', (event) => {
    const action = event?.action
    if (action && VALID_SHORTCUT_ACTIONS.has(action)) {
      dispatchHardwareKeyboardShortcut(action)
    }
  })
}

export function dispatchHardwareKeyboardShortcut(action: OrcaHardwareKeyboardShortcutAction): void {
  const now = Date.now()
  if (action === lastShortcutKey && now - lastShortcutAt < SHORTCUT_DEDUP_MS) {
    return
  }
  lastShortcutKey = action
  lastShortcutAt = now
  for (const listener of shortcutListeners) {
    listener(action)
  }
}

/**
 * Subscribe to global iPad hardware keyboard shortcuts (Esc, Cmd+B / Cmd+\, Cmd+L,
 * Cmd+Shift+[/], Cmd+Option+Up/Down) with built-in 140ms deduplication.
 */
export function useHardwareKeyboardShortcut(
  action: OrcaHardwareKeyboardShortcutAction | readonly OrcaHardwareKeyboardShortcutAction[],
  handler: (matched: OrcaHardwareKeyboardShortcutAction) => void,
  enabled = true
): void {
  const handlerRef = useRef(handler)
  handlerRef.current = handler
  const actionKey: string = typeof action === 'string' ? action : action.join(',')

  useEffect(() => {
    if (!enabled) {
      return
    }
    ensureNativeShortcutSubscription()
    const allowed = new Set(actionKey.split(','))
    const listener: ShortcutListener = (received) => {
      if (allowed.has(received)) {
        handlerRef.current(received)
      }
    }
    shortcutListeners.add(listener)
    return () => {
      shortcutListeners.delete(listener)
    }
  }, [actionKey, enabled])
}
