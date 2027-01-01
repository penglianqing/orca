import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Platform } from 'react-native'
import type { Translate } from '../i18n/mobile-i18n'
import {
  clearMobileVncUrl,
  clearPendingMobileVncOpen,
  closeOpenMobileVncUrl,
  consumePendingMobileVncOpen,
  getOpenMobileVncUrl,
  mobileVncWorkspaceKey,
  readMobileVncUrl,
  saveMobileVncUrl,
  setActiveMobileVncWorkspaceKey,
  setOpenMobileVncUrl,
  subscribeDeactivateMobileVnc,
  subscribePendingMobileVncOpen
} from './mobile-vnc-storage'
import { useMobileVncBindings } from './use-mobile-vnc-bindings'
import { getMobileVncHostLabel } from './mobile-vnc-url'
import {
  hasCompatVncPaneKey,
  parseCompatVncWorkspaceFromHref,
  resolveCompatVncConfig,
  type CompatVncBoundWorkspace,
  type CompatVncWorkspace
} from './compat-vnc-config'
import { CompatVncOverlay, type CompatVncPaneLayout } from './CompatVncOverlay'
import { useAppStateActive } from './use-app-state-active'

const PENDING_WORKSPACE_VNC_TTL_MS = 10_000

export type CompatVncEventPayload =
  | { action: 'openVnc' | 'activateVnc' | 'deactivateVnc' | 'closeVnc' | 'openVncMenu' }
  | {
      action: 'openWorkspaceVnc'
      workspaceKey: string
      hostId: string
      executionHost: string
      worktreeId: string
    }
  | {
      action: 'layout'
      left: number
      top: number
      width: number
      height: number
      overlayBlocked: boolean
    }

type PendingWorkspaceVncTarget = {
  readonly workspaceKey: string
  readonly setAt: number
}

export function useCompatVncBridge(args: {
  readonly hostId: string
  readonly initialPathname: string
  readonly initialParams?: Readonly<Record<string, string | undefined>>
  readonly t: Translate
}) {
  const { hostId, initialPathname, initialParams, t } = args
  const enabledPlatform = Platform.OS === 'ios'
  const isForeground = useAppStateActive()

  const [workspace, setWorkspace] = useState<CompatVncWorkspace | null>(() =>
    parseCompatVncWorkspaceFromHref(initialPathname, hostId, initialParams)
  )

  const initialExecutionHost = initialParams?.executionHost
  const initialWorkspaceName = initialParams?.name
  useEffect(() => {
    const parsed = parseCompatVncWorkspaceFromHref(initialPathname, hostId, {
      executionHost: initialExecutionHost,
      name: initialWorkspaceName
    })
    if (!parsed) {
      return
    }
    setWorkspace((previous) => {
      if (
        previous &&
        previous.hostId === parsed.hostId &&
        previous.executionHost === parsed.executionHost &&
        previous.worktreeId === parsed.worktreeId &&
        previous.workspaceName === (parsed.workspaceName || previous.workspaceName)
      ) {
        return previous
      }
      return {
        ...parsed,
        workspaceName:
          parsed.workspaceName ||
          (previous?.worktreeId === parsed.worktreeId ? previous.workspaceName : '')
      }
    })
  }, [hostId, initialExecutionHost, initialPathname, initialWorkspaceName])

  const { bindings, byWorkspaceKey } = useMobileVncBindings(hostId)
  const bindingsByKeyRef = useRef(byWorkspaceKey)
  bindingsByKeyRef.current = byWorkspaceKey

  const workspaceKey = workspace ? mobileVncWorkspaceKey(workspace) : null
  const [boundUrl, setBoundUrl] = useState<string | null>(null)
  const [vncOpen, setVncOpen] = useState(false)
  const [vncActive, setVncActive] = useState(false)
  const [showUrlSheet, setShowUrlSheet] = useState(false)
  const [showMoreMenu, setShowMoreMenu] = useState(false)
  const [reloadNonce, setReloadNonce] = useState(0)
  const [layout, setLayout] = useState<CompatVncPaneLayout | null>(null)

  const workspaceRef = useRef(workspace)
  workspaceRef.current = workspace
  const loadedKeyRef = useRef<string | null>(null)
  const boundUrlRef = useRef<string | null>(null)
  boundUrlRef.current = boundUrl
  const pendingTargetRef = useRef<PendingWorkspaceVncTarget | null>(null)
  const lastHrefRef = useRef<string>(initialPathname)

  const openAndActivate = useCallback((ws: CompatVncWorkspace, url: string) => {
    setOpenMobileVncUrl(ws, url)
    setVncOpen(true)
    setVncActive(true)
  }, [])

  useEffect(() => {
    let live = true
    const currentWorkspace = workspaceRef.current
    loadedKeyRef.current = null
    setBoundUrl(null)
    // Switching workspaces ALWAYS deactivates VNC so its WKWebView unmounts immediately.
    setVncActive(false)
    setShowUrlSheet(false)
    setShowMoreMenu(false)

    const pending = pendingTargetRef.current
    // Clear pending target on every route settlement (whether matched, mismatched, or left session)
    // so it never unexpectedly re-triggers on a future navigation.
    pendingTargetRef.current = null

    if (!currentWorkspace || !workspaceKey) {
      setVncOpen(false)
      return () => {
        live = false
      }
    }

    const shouldAutoActivate =
      (pending !== null &&
        pending.workspaceKey === workspaceKey &&
        Date.now() - pending.setAt <= PENDING_WORKSPACE_VNC_TTL_MS) ||
      consumePendingMobileVncOpen(currentWorkspace)

    const cachedBindingUrl = bindingsByKeyRef.current.get(workspaceKey)?.url ?? null
    const openUrl = getOpenMobileVncUrl(currentWorkspace)
    const immediateUrl = cachedBindingUrl ?? openUrl

    if (shouldAutoActivate && immediateUrl) {
      loadedKeyRef.current = workspaceKey
      setBoundUrl(immediateUrl)
      openAndActivate(currentWorkspace, immediateUrl)
    } else {
      setVncOpen(openUrl !== null)
      if (cachedBindingUrl) {
        setBoundUrl(cachedBindingUrl)
      }
    }

    void readMobileVncUrl(currentWorkspace).then((url) => {
      if (!live) {
        return
      }
      loadedKeyRef.current = workspaceKey
      setBoundUrl(url)
      if (shouldAutoActivate && url && !immediateUrl) {
        openAndActivate(currentWorkspace, url)
      } else if (!url && shouldAutoActivate) {
        closeOpenMobileVncUrl(currentWorkspace)
        setVncActive(false)
        setVncOpen(false)
      }
    })

    return () => {
      live = false
    }
  }, [openAndActivate, workspaceKey])

  const recordPageLocation = useCallback(
    (href: string) => {
      const previousHref = lastHrefRef.current
      lastHrefRef.current = href
      const parsed = parseCompatVncWorkspaceFromHref(href, hostId)
      const previousWs = workspaceRef.current
      const previousKey = previousWs ? mobileVncWorkspaceKey(previousWs) : null
      const nextKey = parsed ? mobileVncWorkspaceKey(parsed) : null

      // Selecting an agent child row under the currently active workspace navigates with paneKey
      // while keeping the same workspaceKey; exit VNC so the chosen agent tab becomes visible.
      if (
        nextKey !== null &&
        nextKey === previousKey &&
        href !== previousHref &&
        hasCompatVncPaneKey(href)
      ) {
        pendingTargetRef.current = null
        setVncActive(false)
        setShowMoreMenu(false)
      }

      setWorkspace((previous) => {
        if (!parsed) {
          return null
        }
        if (
          previous &&
          previous.hostId === parsed.hostId &&
          previous.executionHost === parsed.executionHost &&
          previous.worktreeId === parsed.worktreeId &&
          previous.workspaceName === (parsed.workspaceName || previous.workspaceName)
        ) {
          return previous
        }
        return {
          ...parsed,
          workspaceName:
            parsed.workspaceName ||
            (previous?.worktreeId === parsed.worktreeId ? previous.workspaceName : '')
        }
      })
    },
    [hostId]
  )

  const handleOpenVncFromNewTab = useCallback(() => {
    const ws = workspaceRef.current
    if (!ws) {
      return
    }
    const key = mobileVncWorkspaceKey(ws)
    const immediateOpenUrl =
      boundUrlRef.current ?? bindingsByKeyRef.current.get(key)?.url ?? getOpenMobileVncUrl(ws)
    if (immediateOpenUrl) {
      openAndActivate(ws, immediateOpenUrl)
      return
    }
    if (loadedKeyRef.current === key) {
      setShowUrlSheet(true)
      return
    }
    void readMobileVncUrl(ws).then((url) => {
      if (!workspaceRef.current || mobileVncWorkspaceKey(workspaceRef.current) !== key) {
        return
      }
      loadedKeyRef.current = key
      setBoundUrl(url)
      if (url) {
        openAndActivate(ws, url)
      } else {
        setShowUrlSheet(true)
      }
    })
  }, [openAndActivate])

  const handleCloseVncTab = useCallback(() => {
    pendingTargetRef.current = null
    const ws = workspaceRef.current
    if (ws) {
      closeOpenMobileVncUrl(ws)
    }
    setVncActive(false)
    setVncOpen(false)
    setShowMoreMenu(false)
  }, [])

  const handleSaveUrl = useCallback(
    async (rawUrl: string) => {
      const ws = workspaceRef.current
      if (!ws) {
        return
      }
      const saved = await saveMobileVncUrl(ws, rawUrl)
      loadedKeyRef.current = mobileVncWorkspaceKey(ws)
      setBoundUrl(saved)
      setShowUrlSheet(false)
      openAndActivate(ws, saved)
      setReloadNonce((n) => n + 1)
    },
    [openAndActivate]
  )

  const handleClearUrl = useCallback(async () => {
    const ws = workspaceRef.current
    if (!ws) {
      return
    }
    await clearMobileVncUrl(ws)
    closeOpenMobileVncUrl(ws)
    loadedKeyRef.current = mobileVncWorkspaceKey(ws)
    setBoundUrl(null)
    setShowUrlSheet(false)
    setShowMoreMenu(false)
    setVncActive(false)
    setVncOpen(false)
  }, [])

  const openWorkspaceVncByKey = useCallback(
    (targetKey: string) => {
      const ws = workspaceRef.current
      const currentKey = ws ? mobileVncWorkspaceKey(ws) : null
      if (ws && currentKey === targetKey) {
        pendingTargetRef.current = null
        clearPendingMobileVncOpen()
        const immediateUrl =
          bindingsByKeyRef.current.get(targetKey)?.url ??
          boundUrlRef.current ??
          getOpenMobileVncUrl(ws)
        if (immediateUrl) {
          setBoundUrl(immediateUrl)
          openAndActivate(ws, immediateUrl)
        } else {
          handleOpenVncFromNewTab()
        }
      } else {
        // Immediately unmount any active VNC WebView while navigating to the target workspace.
        setVncActive(false)
        setShowMoreMenu(false)
        setShowUrlSheet(false)
        pendingTargetRef.current = {
          workspaceKey: targetKey,
          setAt: Date.now()
        }
      }
    },
    [handleOpenVncFromNewTab, openAndActivate]
  )

  useEffect(() => {
    const unsubOpen = subscribePendingMobileVncOpen((targetKey) => {
      openWorkspaceVncByKey(targetKey)
    })
    const unsubDeactivate = subscribeDeactivateMobileVnc((targetKey) => {
      const ws = workspaceRef.current
      if (ws && mobileVncWorkspaceKey(ws) === targetKey) {
        pendingTargetRef.current = null
        setVncActive(false)
        setShowMoreMenu(false)
      }
    })
    return () => {
      unsubOpen()
      unsubDeactivate()
    }
  }, [openWorkspaceVncByKey])

  useEffect(() => {
    if (!enabledPlatform) {
      return
    }
    setActiveMobileVncWorkspaceKey(vncActive && workspaceKey ? workspaceKey : null)
    return () => {
      setActiveMobileVncWorkspaceKey(null)
    }
  }, [enabledPlatform, vncActive, workspaceKey])

  const handleCompatVncEvent = useCallback(
    (payload: CompatVncEventPayload) => {
      switch (payload.action) {
        case 'openVnc':
          pendingTargetRef.current = null
          handleOpenVncFromNewTab()
          break
        case 'activateVnc': {
          pendingTargetRef.current = null
          const ws = workspaceRef.current
          const key = ws ? mobileVncWorkspaceKey(ws) : null
          const immediateUrl =
            boundUrlRef.current ??
            (key ? bindingsByKeyRef.current.get(key)?.url : null) ??
            (ws ? getOpenMobileVncUrl(ws) : null)
          if (ws && immediateUrl) {
            openAndActivate(ws, immediateUrl)
          } else {
            handleOpenVncFromNewTab()
          }
          break
        }
        case 'openWorkspaceVnc': {
          openWorkspaceVncByKey(payload.workspaceKey)
          break
        }
        case 'deactivateVnc':
          pendingTargetRef.current = null
          setVncActive(false)
          setShowMoreMenu(false)
          break
        case 'closeVnc':
          handleCloseVncTab()
          break
        case 'openVncMenu':
          setShowMoreMenu(true)
          break
        case 'layout':
          if (payload.width > 0 && payload.height > 0) {
            setLayout({
              left: payload.left,
              top: payload.top,
              width: payload.width,
              height: payload.height,
              overlayBlocked: payload.overlayBlocked
            })
          } else {
            setLayout(null)
          }
          break
      }
    },
    [handleCloseVncTab, handleOpenVncFromNewTab, openAndActivate, openWorkspaceVncByKey]
  )

  const boundWorkspaces = useMemo<readonly CompatVncBoundWorkspace[]>(
    () =>
      bindings.map((binding) => ({
        key: binding.key,
        hostId: binding.hostId,
        executionHost: binding.executionHost ?? '',
        worktreeId: binding.worktreeId,
        hostLabel: binding.hostLabel
      })),
    [bindings]
  )

  const effectiveBoundUrl =
    boundUrl ??
    (workspaceKey ? byWorkspaceKey.get(workspaceKey)?.url : null) ??
    (workspace ? getOpenMobileVncUrl(workspace) : null)
  const boundHostLabel = getMobileVncHostLabel(effectiveBoundUrl)

  const compatVncConfig = useMemo(() => {
    if (!enabledPlatform) {
      return null
    }
    return resolveCompatVncConfig({
      enabled: workspace !== null || boundWorkspaces.length > 0,
      inSession: workspace !== null,
      hostId,
      activeWorkspaceKey: workspaceKey ?? '',
      boundWorkspaces,
      vncOpen,
      vncActive,
      boundHostLabel,
      workspaceName: workspace?.workspaceName ?? '',
      t
    })
  }, [
    boundHostLabel,
    boundWorkspaces,
    enabledPlatform,
    hostId,
    t,
    vncActive,
    vncOpen,
    workspace,
    workspaceKey
  ])

  const activeUrl = vncActive ? effectiveBoundUrl : null
  const showVncPane =
    enabledPlatform &&
    isForeground &&
    vncActive &&
    activeUrl !== null &&
    layout !== null &&
    layout.width > 0 &&
    layout.height > 0

  const overlay = enabledPlatform ? (
    <CompatVncOverlay
      showVncPane={showVncPane}
      activeUrl={activeUrl}
      layout={layout}
      reloadNonce={reloadNonce}
      showUrlSheet={showUrlSheet}
      showMoreMenu={showMoreMenu}
      workspaceName={workspace?.workspaceName ?? ''}
      boundUrl={boundUrl}
      boundHostLabel={boundHostLabel}
      t={t}
      onSaveUrl={handleSaveUrl}
      onClearUrl={handleClearUrl}
      onCloseUrlSheet={() => setShowUrlSheet(false)}
      onEditUrl={() => setShowUrlSheet(true)}
      onReload={() => setReloadNonce((n) => n + 1)}
      onCloseVncTab={handleCloseVncTab}
      onCloseMoreMenu={() => setShowMoreMenu(false)}
    />
  ) : null

  return {
    compatVncConfig,
    handleCompatVncEvent,
    recordPageLocation,
    overlay
  }
}
