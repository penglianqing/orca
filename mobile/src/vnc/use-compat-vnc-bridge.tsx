import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { Pencil, RotateCw, X } from 'lucide-react-native'
import type { Translate } from '../i18n/mobile-i18n'
import { ActionSheetModal } from '../components/sheets/ActionSheetModal'
import {
  clearMobileVncUrl,
  closeOpenMobileVncUrl,
  getOpenMobileVncUrl,
  mobileVncWorkspaceKey,
  readMobileVncUrl,
  saveMobileVncUrl,
  setOpenMobileVncUrl
} from './mobile-vnc-storage'
import { getMobileVncHostLabel } from './mobile-vnc-url'
import {
  parseCompatVncWorkspaceFromHref,
  resolveCompatVncConfig,
  type CompatVncWorkspace
} from './compat-vnc-config'
import { MobileVncPane } from './MobileVncPane'
import { MobileVncUrlSheet } from './MobileVncUrlSheet'

export type CompatVncEventPayload =
  | { action: 'openVnc' | 'activateVnc' | 'deactivateVnc' | 'closeVnc' | 'openVncMenu' }
  | {
      action: 'layout'
      left: number
      top: number
      width: number
      height: number
      overlayBlocked: boolean
    }

type PaneLayout = {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
  readonly overlayBlocked: boolean
}

export function useCompatVncBridge(args: {
  readonly hostId: string
  readonly initialPathname: string
  readonly initialParams?: Readonly<Record<string, string | undefined>>
  readonly t: Translate
}) {
  const { hostId, initialPathname, initialParams, t } = args
  const enabledPlatform = Platform.OS === 'ios'

  const [workspace, setWorkspace] = useState<CompatVncWorkspace | null>(() =>
    parseCompatVncWorkspaceFromHref(initialPathname, hostId, initialParams)
  )

  useEffect(() => {
    const parsed = parseCompatVncWorkspaceFromHref(initialPathname, hostId, initialParams)
    if (parsed) {
      setWorkspace(parsed)
    }
  }, [hostId, initialPathname, initialParams])

  const workspaceKey = workspace ? mobileVncWorkspaceKey(workspace) : null
  const [boundUrl, setBoundUrl] = useState<string | null>(null)
  const [vncOpen, setVncOpen] = useState(false)
  const [vncActive, setVncActive] = useState(false)
  const [showUrlSheet, setShowUrlSheet] = useState(false)
  const [showMoreMenu, setShowMoreMenu] = useState(false)
  const [reloadNonce, setReloadNonce] = useState(0)
  const [layout, setLayout] = useState<PaneLayout | null>(null)

  const workspaceRef = useRef(workspace)
  workspaceRef.current = workspace
  const loadedKeyRef = useRef<string | null>(null)
  const boundUrlRef = useRef<string | null>(null)
  boundUrlRef.current = boundUrl

  useEffect(() => {
    let live = true
    loadedKeyRef.current = null
    setBoundUrl(null)
    // Switching workspaces ALWAYS deactivates VNC so its WKWebView unmounts immediately.
    setVncActive(false)
    setShowUrlSheet(false)
    setShowMoreMenu(false)

    if (!workspace) {
      setVncOpen(false)
      return () => {
        live = false
      }
    }

    const openUrl = getOpenMobileVncUrl(workspace)
    setVncOpen(openUrl !== null)

    void readMobileVncUrl(workspace).then((url) => {
      if (!live) {
        return
      }
      loadedKeyRef.current = mobileVncWorkspaceKey(workspace)
      setBoundUrl(url)
    })

    return () => {
      live = false
    }
  }, [workspaceKey, workspace])

  const recordPageLocation = useCallback(
    (href: string) => {
      const parsed = parseCompatVncWorkspaceFromHref(href, hostId)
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

  const openAndActivate = useCallback((ws: CompatVncWorkspace, url: string) => {
    setOpenMobileVncUrl(ws, url)
    setVncOpen(true)
    setVncActive(true)
  }, [])

  const handleOpenVncFromNewTab = useCallback(() => {
    const ws = workspaceRef.current
    if (!ws) {
      return
    }
    const key = mobileVncWorkspaceKey(ws)
    if (loadedKeyRef.current === key) {
      if (boundUrlRef.current) {
        openAndActivate(ws, boundUrlRef.current)
      } else {
        setShowUrlSheet(true)
      }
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

  const handleCompatVncEvent = useCallback(
    (payload: CompatVncEventPayload) => {
      switch (payload.action) {
        case 'openVnc':
          handleOpenVncFromNewTab()
          break
        case 'activateVnc': {
          const ws = workspaceRef.current
          if (ws && boundUrlRef.current) {
            openAndActivate(ws, boundUrlRef.current)
          } else {
            handleOpenVncFromNewTab()
          }
          break
        }
        case 'deactivateVnc':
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
    [handleCloseVncTab, handleOpenVncFromNewTab, openAndActivate]
  )

  const boundHostLabel = getMobileVncHostLabel(boundUrl)

  const compatVncConfig = useMemo(() => {
    if (!enabledPlatform) {
      return null
    }
    return resolveCompatVncConfig({
      enabled: workspace !== null,
      vncOpen,
      vncActive,
      boundHostLabel,
      workspaceName: workspace?.workspaceName ?? '',
      t
    })
  }, [boundHostLabel, enabledPlatform, t, vncActive, vncOpen, workspace])

  const activeUrl = vncActive ? (boundUrl ?? (workspace ? getOpenMobileVncUrl(workspace) : null)) : null
  const showVncPane =
    enabledPlatform &&
    vncActive &&
    activeUrl !== null &&
    layout !== null &&
    layout.width > 0 &&
    layout.height > 0

  const overlay = enabledPlatform ? (
    <>
      {showVncPane ? (
        <View
          pointerEvents={layout.overlayBlocked ? 'none' : 'auto'}
          style={[
            styles.paneOverlay,
            {
              left: layout.left,
              top: layout.top,
              width: layout.width,
              height: layout.height
            },
            layout.overlayBlocked && styles.paneHiddenForModal
          ]}
        >
          <MobileVncPane
            url={activeUrl}
            reloadNonce={reloadNonce}
            onEditUrl={() => setShowUrlSheet(true)}
          />
        </View>
      ) : null}
      <MobileVncUrlSheet
        visible={showUrlSheet}
        workspaceName={workspace?.workspaceName ?? ''}
        initialUrl={boundUrl}
        onSave={handleSaveUrl}
        onClear={boundUrl ? handleClearUrl : undefined}
        onClose={() => setShowUrlSheet(false)}
      />
      <ActionSheetModal
        visible={showMoreMenu}
        title={t('session.vnc.tabTitle', 'VNC')}
        message={boundHostLabel ?? undefined}
        actions={[
          {
            id: 'vncReload',
            label: t('session.vnc.reload', 'Reload'),
            icon: RotateCw,
            onPress: () => setReloadNonce((n) => n + 1)
          },
          {
            id: 'vncEditUrl',
            label: t('session.vnc.editUrl', 'Edit VNC URL'),
            icon: Pencil,
            closeBeforePress: true,
            onPress: () => setShowUrlSheet(true)
          },
          {
            id: 'vncClose',
            label: t('session.tabMenu.closeTab', 'Close tab'),
            icon: X,
            destructive: true,
            onPress: handleCloseVncTab
          }
        ]}
        onClose={() => setShowMoreMenu(false)}
      />
    </>
  ) : null

  return {
    compatVncConfig,
    handleCompatVncEvent,
    recordPageLocation,
    overlay
  }
}

const styles = StyleSheet.create({
  paneOverlay: {
    position: 'absolute',
    zIndex: 20,
    overflow: 'hidden'
  },
  paneHiddenForModal: {
    opacity: 0
  }
})
