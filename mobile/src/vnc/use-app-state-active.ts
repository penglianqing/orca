import { useEffect, useState } from 'react'
import { AppState, type AppStateStatus } from 'react-native'

/** Returns true only while the app is foreground-active (`'active'`), or when AppState is unavailable. */
export function isVncForegroundAppState(state: AppStateStatus | string | undefined | null): boolean {
  return !state || state === 'active'
}

/**
 * Tracks whether the app is currently foreground-active (`AppState === 'active'`).
 * Entering `'inactive'` or `'background'` immediately returns `false` so VNC WKWebViews
 * disconnect cleanly instead of staying alive until iPadOS suspends them.
 */
export function useAppStateActive(): boolean {
  const [isActive, setIsActive] = useState<boolean>(() =>
    isVncForegroundAppState(AppState?.currentState)
  )

  useEffect(() => {
    setIsActive(isVncForegroundAppState(AppState?.currentState))
    const subscription = AppState?.addEventListener?.('change', (nextState) => {
      setIsActive(isVncForegroundAppState(nextState))
    })
    return () => {
      subscription?.remove?.()
    }
  }, [])

  return isActive
}
