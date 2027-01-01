import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MobileSessionGroups } from '../session/mobile-session-groups'
import { useWorkspaceExecutionHost } from '../navigation/workspace-execution-host'
import {
  clearMobileVncUrl,
  clearPendingMobileVncOpen,
  consumePendingMobileVncOpen,
  mobileVncWorkspaceKey,
  readMobileVncUrl,
  saveMobileVncUrl,
  setOpenMobileVncUrl,
  subscribePendingMobileVncOpen,
  type MobileVncWorkspaceScope
} from './mobile-vnc-storage'
import { createMobileLocalVncTab, mergeOpenLocalVncTab } from './mobile-vnc-tab'
import { getMobileVncHostLabel } from './mobile-vnc-url'
import { useAppStateActive } from './use-app-state-active'

export type MobileSessionVncScope = Pick<
  MobileSessionGroups,
  'route' | 'tabState' | 'tabSwitching' | 'closeActions'
>

export function useMobileSessionVnc(scope: MobileSessionVncScope) {
  const { hostId, worktreeId } = scope.route
  const executionHost = useWorkspaceExecutionHost()
  const { setSessionTabs, sessionTabsRef } = scope.tabState
  const { switchSessionTab } = scope.tabSwitching
  const { handleCloseSessionTab } = scope.closeActions

  const workspaceScope: MobileVncWorkspaceScope = useMemo(
    () => ({ hostId, executionHost, worktreeId }),
    [hostId, executionHost, worktreeId]
  )

  const [boundUrl, setBoundUrl] = useState<string | null>(null)
  const [showUrlSheet, setShowUrlSheet] = useState(false)
  const [reloadNonce, setReloadNonce] = useState(0)
  const isForeground = useAppStateActive()
  const loadedScopeKeyRef = useRef<string | null>(null)
  const boundUrlRef = useRef<string | null>(null)
  boundUrlRef.current = boundUrl

  const scopeKey = `${hostId}\0${executionHost ?? ''}\0${worktreeId}`

  const openOrUpdateLocalVncTab = useCallback(
    (url: string) => {
      setOpenMobileVncUrl(workspaceScope, url)
      const tab = createMobileLocalVncTab(worktreeId, url, false)
      const nextTabs = mergeOpenLocalVncTab(sessionTabsRef.current, tab)
      sessionTabsRef.current = nextTabs
      setSessionTabs(nextTabs)
      switchSessionTab(tab)
    },
    [sessionTabsRef, setSessionTabs, switchSessionTab, workspaceScope, worktreeId]
  )

  useEffect(() => {
    let active = true
    loadedScopeKeyRef.current = null
    setBoundUrl(null)
    setShowUrlSheet(false)
    const shouldAutoOpen = consumePendingMobileVncOpen(workspaceScope)
    void readMobileVncUrl(workspaceScope).then((url) => {
      if (!active) {
        return
      }
      loadedScopeKeyRef.current = scopeKey
      setBoundUrl(url)
      if (shouldAutoOpen && url) {
        openOrUpdateLocalVncTab(url)
      }
    })
    return () => {
      active = false
    }
  }, [openOrUpdateLocalVncTab, scopeKey, workspaceScope])

  const handleNewTabVncPress = useCallback(() => {
    if (loadedScopeKeyRef.current === scopeKey) {
      if (boundUrlRef.current) {
        openOrUpdateLocalVncTab(boundUrlRef.current)
      } else {
        setShowUrlSheet(true)
      }
      return
    }
    void readMobileVncUrl(workspaceScope).then((url) => {
      loadedScopeKeyRef.current = scopeKey
      setBoundUrl(url)
      if (url) {
        openOrUpdateLocalVncTab(url)
      } else {
        setShowUrlSheet(true)
      }
    })
  }, [openOrUpdateLocalVncTab, scopeKey, workspaceScope])

  useEffect(() => {
    const currentKey = mobileVncWorkspaceKey(workspaceScope)
    return subscribePendingMobileVncOpen((targetKey) => {
      if (targetKey !== currentKey) {
        return
      }
      clearPendingMobileVncOpen()
      handleNewTabVncPress()
    })
  }, [handleNewTabVncPress, workspaceScope])

  const openEditUrlSheet = useCallback(() => {
    setShowUrlSheet(true)
  }, [])

  const closeUrlSheet = useCallback(() => {
    setShowUrlSheet(false)
  }, [])

  const saveUrlAndOpen = useCallback(
    async (rawUrl: string): Promise<void> => {
      const savedUrl = await saveMobileVncUrl(workspaceScope, rawUrl)
      loadedScopeKeyRef.current = scopeKey
      setBoundUrl(savedUrl)
      setShowUrlSheet(false)
      openOrUpdateLocalVncTab(savedUrl)
      setReloadNonce((nonce) => nonce + 1)
    },
    [openOrUpdateLocalVncTab, scopeKey, workspaceScope]
  )

  const clearBoundUrl = useCallback(async (): Promise<void> => {
    await clearMobileVncUrl(workspaceScope)
    loadedScopeKeyRef.current = scopeKey
    setBoundUrl(null)
    setShowUrlSheet(false)
    const existingTab = sessionTabsRef.current.find((tab) => tab.type === 'local-vnc')
    if (existingTab) {
      await handleCloseSessionTab(existingTab)
    }
  }, [handleCloseSessionTab, scopeKey, sessionTabsRef, workspaceScope])

  const reloadVnc = useCallback(() => {
    setReloadNonce((nonce) => nonce + 1)
  }, [])

  return {
    boundUrl,
    boundHostLabel: getMobileVncHostLabel(boundUrl),
    showUrlSheet,
    reloadNonce,
    isForeground,
    handleNewTabVncPress,
    openEditUrlSheet,
    closeUrlSheet,
    saveUrlAndOpen,
    clearBoundUrl,
    reloadVnc
  }
}
