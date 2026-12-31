import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  getActiveMobileVncWorkspaceKey,
  listMobileVncBindings,
  subscribeActiveMobileVncWorkspaceKey,
  subscribeMobileVncBindings,
  type MobileVncBinding
} from './mobile-vnc-storage'

const EMPTY_BINDINGS: readonly MobileVncBinding[] = []

/**
 * Reactive workspace key whose local VNC tab is currently active on screen (or null).
 */
export function useActiveMobileVncWorkspaceKey(): string | null {
  return useSyncExternalStore(
    subscribeActiveMobileVncWorkspaceKey,
    getActiveMobileVncWorkspaceKey,
    getActiveMobileVncWorkspaceKey
  )
}

/**
 * Subscribe to all persisted per-workspace VNC URL bindings (optionally scoped to one host).
 * Refreshes immediately whenever any binding is saved or cleared.
 */
export function useMobileVncBindings(hostId?: string): {
  readonly bindings: readonly MobileVncBinding[]
  readonly byWorkspaceKey: ReadonlyMap<string, MobileVncBinding>
} {
  const [bindings, setBindings] = useState<readonly MobileVncBinding[]>(EMPTY_BINDINGS)

  useEffect(() => {
    let live = true
    const refresh = () => {
      void listMobileVncBindings(hostId).then((next) => {
        if (!live) {
          return
        }
        setBindings((previous) => (areBindingsEqual(previous, next) ? previous : next))
      })
    }
    refresh()
    const unsubscribe = subscribeMobileVncBindings(refresh)
    return () => {
      live = false
      unsubscribe()
    }
  }, [hostId])

  const byWorkspaceKey = useMemo(() => {
    const map = new Map<string, MobileVncBinding>()
    for (const binding of bindings) {
      map.set(binding.key, binding)
    }
    return map
  }, [bindings])

  return { bindings, byWorkspaceKey }
}

function areBindingsEqual(
  a: readonly MobileVncBinding[],
  b: readonly MobileVncBinding[]
): boolean {
  if (a.length !== b.length) {
    return false
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i].key !== b[i].key || a[i].url !== b[i].url || a[i].hostLabel !== b[i].hostLabel) {
      return false
    }
  }
  return true
}
