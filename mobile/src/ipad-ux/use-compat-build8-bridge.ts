import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Platform } from 'react-native'
import type { OrcaMobileWebShellViewHandle } from '../../modules/orca-mobile-web-shell/src/index'
import { useHostAgentDashboard } from '../dashboard/use-host-agent-dashboard'
import type { Translate } from '../i18n/mobile-i18n'
import { useHardwareKeyboardShortcut } from '../platform/keyboard/hardware-keyboard'
import { useCompactHostQuota } from '../quota/use-compact-host-quota'
import { useHostClient } from '../transport/connection/host-client-hooks'
import type { RpcResponse } from '../transport/rpc/rpc-wire-types'
import {
  extractAgentSessionIdFromPaneKey,
  extractBotHomeChatMap,
  extractCompactSupportFromPayload,
  extractCompactingStateFromPayload,
  extractContextUsageFromPayload,
  extractSessionModelFromPayload,
  extractSessionTabsFromList,
  extractWorktreeIdFromPathname,
  parseSessionHref,
  rewriteBotMainRowRouteHref,
  type TappedSessionModel,
  type TappedSessionTab
} from './build8-context-tap'
import {
  activateCompatSessionTab,
  cycleCompatSessionTab,
  interceptCompatTabCloseError,
  mergeCompatContextSummary,
  promptAndRunCompatCompact,
  routeCompatBuild8Event,
  type CompatBuild8BridgeEvent
} from './compat-build8-actions'
import {
  resolveCompatBuild8Config,
  type CompatBuild8Config,
  type CompatContextSummary
} from './compat-build8-config'
import {
  applyCompatSessionOption,
  extractRuntimeFenceFromPayload,
  extractSessionModelCatalogFromPayload,
  refreshCompatModelOptions,
  type CompatSessionModelCatalog
} from './compat-model-options'

const BOT_MAIN_CLICK_WINDOW_MS = 1_800
const COMPACT_TIMEOUT_MS = 90_000

export type CompatBuild8Event = CompatBuild8BridgeEvent

export function useCompatBuild8Bridge(args: {
  readonly hostId: string
  readonly colorScheme: 'dark' | 'light'
  readonly initialPathname: string
  readonly initialParams: Readonly<Record<string, string | undefined>>
  readonly t: Translate
  readonly viewRef: { readonly current: OrcaMobileWebShellViewHandle | null }
  readonly onEscapeDismissBigBang: () => boolean
  readonly onRewriteToHomeChat: (worktreeId: string, chatSessionId: string) => void
  readonly onOpenDashboardCard?: (worktreeId: string, paneKey?: string) => void
}): {
  readonly compatBuild8Config: CompatBuild8Config | null
  readonly handleCompatBuild8Event: (event: CompatBuild8Event) => void
  readonly handleBridgeRpcResponse: (
    method: string,
    params: unknown,
    response: RpcResponse
  ) => Promise<RpcResponse | void>
  readonly handleBridgeSubscriptionEvent: (
    method: string,
    params: unknown,
    payload: unknown
  ) => void
  readonly rewriteRouteHref: (href: string) => string
  readonly recordPageLocation: (href: string) => void
  readonly focusComposerInWebShell: () => void
} {
  const {
    hostId,
    colorScheme,
    initialPathname,
    initialParams,
    t,
    viewRef,
    onEscapeDismissBigBang,
    onRewriteToHomeChat,
    onOpenDashboardCard
  } = args
  const { client, state: connState } = useHostClient(hostId, { passive: true })
  const lastConnectedAt = client?.getLastConnectedAt() ?? null
  const quota = useCompactHostQuota({ hostId, client, connState, lastConnectedAt })
  const dashboard = useHostAgentDashboard({ hostId, client, connState, lastConnectedAt, t })

  const [botHomeChats, setBotHomeChats] = useState<Record<string, string>>({})
  const [contextSummary, setContextSummary] = useState<CompatContextSummary | null>(null)
  const [suppressCloseToastUntil, setSuppressCloseToastUntil] = useState(0)

  const botHomeChatsRef = useRef(botHomeChats)
  botHomeChatsRef.current = botHomeChats
  const lastSidebarClickRef = useRef<{ kind: 'main' | 'child'; at: number } | null>(null)
  const activeWorktreeIdRef = useRef<string | null>(
    (typeof initialParams.worktreeId === 'string' && initialParams.worktreeId) ||
      extractWorktreeIdFromPathname(initialPathname)
  )
  const activeSessionIdRef = useRef<string | null>(
    extractAgentSessionIdFromPaneKey(initialParams.paneKey)
  )
  const pendingTargetSessionIdRef = useRef<string | null>(
    extractAgentSessionIdFromPaneKey(initialParams.paneKey)
  )
  const compactSupportBySessionRef = useRef<Map<string, boolean>>(new Map())
  const modelBySessionRef = useRef<Map<string, TappedSessionModel>>(new Map())
  const modelCatalogBySessionRef = useRef<Map<string, CompatSessionModelCatalog>>(new Map())
  const runtimeFenceBySessionRef = useRef<Map<string, number>>(new Map())
  const tabsByWorktreeRef = useRef<Map<string, readonly TappedSessionTab[]>>(new Map())
  const activeTabIdByWorktreeRef = useRef<Map<string, string>>(new Map())
  const compactTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Read-only initial fetch of bots.list so folderWorkspaceId -> chatSessionId is ready on first tap.
  useEffect(() => {
    if (Platform.OS !== 'ios' || !client || connState !== 'connected') {
      return
    }
    let cancelled = false
    void client
      .sendRequest('bots.list', undefined)
      .then((reply) => {
        if (!cancelled && reply.ok) {
          dashboard.ingestBotsPayload(reply.result)
          const map = extractBotHomeChatMap(reply.result)
          if (Object.keys(map).length > 0) {
            setBotHomeChats(map)
          }
        }
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [client, connState, dashboard.ingestBotsPayload, lastConnectedAt])

  useEffect(
    () => () => {
      if (compactTimerRef.current) {
        clearTimeout(compactTimerRef.current)
        compactTimerRef.current = null
      }
    },
    []
  )

  // Keep active worktree / session in sync with initial route props.
  useEffect(() => {
    const wt =
      (typeof initialParams.worktreeId === 'string' && initialParams.worktreeId) ||
      extractWorktreeIdFromPathname(initialPathname)
    if (wt) {
      activeWorktreeIdRef.current = wt
    }
    const sid = extractAgentSessionIdFromPaneKey(initialParams.paneKey)
    if (sid) {
      activeSessionIdRef.current = sid
      pendingTargetSessionIdRef.current = sid
    }
  }, [initialPathname, initialParams.paneKey, initialParams.paneIntent, initialParams.worktreeId])

  const isRecentBotMainClick = useCallback((): boolean => {
    const click = lastSidebarClickRef.current
    return (
      click !== null && click.kind === 'main' && Date.now() - click.at <= BOT_MAIN_CLICK_WINDOW_MS
    )
  }, [])

  const rewriteRouteHref = useCallback(
    (href: string): string =>
      rewriteBotMainRowRouteHref(href, botHomeChatsRef.current, isRecentBotMainClick()),
    [isRecentBotMainClick]
  )

  const recordPageLocation = useCallback(
    (href: string) => {
      const parsed = parseSessionHref(href)
      if (parsed.worktreeId) {
        activeWorktreeIdRef.current = parsed.worktreeId
      }
      activeSessionIdRef.current = parsed.agentSessionId
      if (!parsed.agentSessionId) {
        setContextSummary(null)
      }
      // Wide-layout in-page navigation: if a Bot main row was just clicked and the stock bundle
      // opened a side-chat pane instead of Home Chat, redirect cleanly to Home Chat.
      if (parsed.worktreeId && isRecentBotMainClick()) {
        const homeChatSessionId = botHomeChatsRef.current[parsed.worktreeId]
        if (homeChatSessionId && parsed.agentSessionId !== homeChatSessionId) {
          lastSidebarClickRef.current = null
          onRewriteToHomeChat(parsed.worktreeId, homeChatSessionId)
        }
      }
    },
    [isRecentBotMainClick, onRewriteToHomeChat]
  )

  const updateContextUsage = useCallback((sessionId: string, payload: unknown) => {
    const extracted = extractContextUsageFromPayload(payload)
    const compactingState = extractCompactingStateFromPayload(payload)
    const compactSupport = extractCompactSupportFromPayload(payload)
    const modelInfo = extractSessionModelFromPayload(payload)
    const modelCatalog = extractSessionModelCatalogFromPayload(payload)
    const fence = extractRuntimeFenceFromPayload(payload)
    if (compactSupport !== null) {
      compactSupportBySessionRef.current.set(sessionId, compactSupport)
    }
    if (modelInfo !== null) {
      modelBySessionRef.current.set(sessionId, modelInfo)
    }
    if (modelCatalog !== null) {
      modelCatalogBySessionRef.current.set(sessionId, modelCatalog)
    }
    if (fence !== null) {
      runtimeFenceBySessionRef.current.set(sessionId, fence)
    }
    if (
      !extracted &&
      compactingState === null &&
      compactSupport !== true &&
      !modelInfo &&
      !modelCatalog
    ) {
      return
    }
    if (activeSessionIdRef.current && sessionId !== activeSessionIdRef.current) {
      return
    }
    const cachedModel = modelBySessionRef.current.get(sessionId) ?? null
    const cachedModelCatalog = modelCatalogBySessionRef.current.get(sessionId) ?? null
    const compactSupported = compactSupportBySessionRef.current.get(sessionId)
    setContextSummary((prev) =>
      mergeCompatContextSummary({
        prev,
        sessionId,
        extracted,
        compactingState,
        compactSupported,
        cachedModel,
        cachedModelCatalog
      })
    )
  }, [])

  const syncTabsForWorktree = useCallback(
    (worktreeId: string, result: unknown): readonly TappedSessionTab[] => {
      const tabs = extractSessionTabsFromList(worktreeId, result)
      tabsByWorktreeRef.current.set(worktreeId, tabs)
      const active = tabs.find((tab) => tab.isActive)
      if (active) {
        activeTabIdByWorktreeRef.current.set(worktreeId, active.id)
        if (active.type === 'agent-session' && active.sessionId) {
          activeSessionIdRef.current = active.sessionId
        } else if (active.type && active.type !== 'agent-session') {
          activeSessionIdRef.current = null
          setContextSummary(null)
        }
      }
      // P0-1 guarantee: when opening a Bot main row with explicit Home Chat paneKey,
      // ensure 1.4.330 WebShell activates that Home Chat tab even if desktop had a side chat active.
      const pendingSid = pendingTargetSessionIdRef.current
      if (pendingSid && client && worktreeId === activeWorktreeIdRef.current) {
        const targetTab = tabs.find((tab) => tab.sessionId === pendingSid)
        if (targetTab) {
          pendingTargetSessionIdRef.current = null
          if (!targetTab.isActive) {
            activeTabIdByWorktreeRef.current.set(worktreeId, targetTab.id)
            activeSessionIdRef.current = pendingSid
            void activateCompatSessionTab(client, worktreeId, targetTab.id)
          }
        }
      }
      return tabs
    },
    [client]
  )

  const handleBridgeRpcResponse = useCallback(
    async (method: string, params: unknown, response: RpcResponse): Promise<RpcResponse | void> => {
      const paramRec =
        params && typeof params === 'object' && !Array.isArray(params)
          ? (params as Record<string, unknown>)
          : null

      // P0-1 & Build 9 Dashboard: Keep bot home chat map and bot names fresh on bots.list.
      if (method === 'bots.list' && response.ok) {
        dashboard.ingestBotsPayload(response.result)
        const map = extractBotHomeChatMap(response.result)
        if (Object.keys(map).length > 0) {
          setBotHomeChats(map)
        }
        return
      }
      if (method === 'worktree.ps' && response.ok) {
        dashboard.ingestWorktreePayload(response.result)
        return
      }
      if ((method === 'settings.get' || method === 'uiChrome.get') && response.ok) {
        dashboard.ingestSettingsPayload(response.result)
        return
      }

      // Track open tabs per worktree for P0-6 Cmd+Shift+[/] tab switching and active session ID.
      if (method === 'session.tabs.list' && response.ok) {
        const rawWorktree = typeof paramRec?.worktree === 'string' ? paramRec.worktree : ''
        const worktreeId = rawWorktree.startsWith('id:') ? rawWorktree.slice(3) : rawWorktree
        if (worktreeId) {
          syncTabsForWorktree(worktreeId, response.result)
        }
        return
      }
      if (method === 'session.tabs.activate' && response.ok) {
        const rawWorktree = typeof paramRec?.worktree === 'string' ? paramRec.worktree : ''
        const worktreeId = rawWorktree.startsWith('id:') ? rawWorktree.slice(3) : rawWorktree
        const tabId = typeof paramRec?.tabId === 'string' ? paramRec.tabId : ''
        if (worktreeId && tabId) {
          activeTabIdByWorktreeRef.current.set(worktreeId, tabId)
          const matched = tabsByWorktreeRef.current.get(worktreeId)?.find((t) => t.id === tabId)
          if (matched?.type === 'agent-session' && matched.sessionId) {
            activeSessionIdRef.current = matched.sessionId
          } else if (matched && matched.type !== 'agent-session') {
            activeSessionIdRef.current = null
            setContextSummary(null)
          }
        }
        return
      }

      // P0-5 / Build 9-10: Capture contextUsage, compact support, fence & current model from session RPCs.
      if (
        response.ok &&
        (method === 'nativeChat.readSession' ||
          method === 'agentSession.options' ||
          method === 'agentSession.setOption' ||
          method === 'agentSession.setOptions' ||
          method === 'agentSession.setModel' ||
          method === 'agentSession.history' ||
          method === 'agentSession.commands')
      ) {
        const sid =
          (typeof paramRec?.sessionId === 'string' && paramRec.sessionId) ||
          activeSessionIdRef.current
        if (sid) {
          activeSessionIdRef.current = sid
          updateContextUsage(sid, response.result)
        }
        return
      }

      // P0-3: Intercept editor_tab_has_unsaved_draft on session.tabs.close from 1.4.330 WebShell.
      if (method === 'session.tabs.close' && !response.ok && client) {
        return interceptCompatTabCloseError({
          client,
          paramRec,
          response,
          t,
          onSuppressGenericToast: () => setSuppressCloseToastUntil(Date.now() + 3_200)
        })
      }
    },
    [client, dashboard, syncTabsForWorktree, t, updateContextUsage]
  )

  const handleBridgeSubscriptionEvent = useCallback(
    (method: string, params: unknown, payload: unknown) => {
      const paramRec =
        params && typeof params === 'object' && !Array.isArray(params)
          ? (params as Record<string, unknown>)
          : null
      if (method.startsWith('worktree.') || method.startsWith('sidebarFeed.')) {
        dashboard.ingestWorktreePayload(payload)
      }
      if (method === 'session.tabs.subscribe') {
        const rawWorktree = typeof paramRec?.worktree === 'string' ? paramRec.worktree : ''
        const worktreeId =
          (rawWorktree.startsWith('id:') ? rawWorktree.slice(3) : rawWorktree) ||
          activeWorktreeIdRef.current ||
          ''
        if (worktreeId) {
          syncTabsForWorktree(worktreeId, payload)
        }
        return
      }
      if (!method.startsWith('agentSession.') && !method.startsWith('nativeChat.')) {
        return
      }
      const sid =
        (typeof paramRec?.sessionId === 'string' && paramRec.sessionId) ||
        activeSessionIdRef.current
      if (sid) {
        updateContextUsage(sid, payload)
      }
    },
    [dashboard, syncTabsForWorktree, updateContextUsage]
  )

  const runCompactForSession = useCallback(
    (sessionId: string) => {
      if (!client || !sessionId) {
        return
      }
      promptAndRunCompatCompact({
        client,
        sessionId,
        t,
        onCompactingChange: (compacting) => {
          setContextSummary((prev) =>
            prev && prev.sessionId === sessionId ? { ...prev, compacting } : prev
          )
          if (compactTimerRef.current) {
            clearTimeout(compactTimerRef.current)
            compactTimerRef.current = null
          }
          if (compacting) {
            compactTimerRef.current = setTimeout(() => {
              setContextSummary((prev) =>
                prev && prev.sessionId === sessionId ? { ...prev, compacting: false } : prev
              )
            }, COMPACT_TIMEOUT_MS)
          }
        },
        onRefreshPayload: (payload) => updateContextUsage(sessionId, payload)
      })
    },
    [client, t, updateContextUsage]
  )

  const cycleSessionTab = useCallback(
    (delta: 1 | -1) => {
      const worktreeId = activeWorktreeIdRef.current
      if (!client || !worktreeId) {
        return
      }
      void cycleCompatSessionTab({
        client,
        worktreeId,
        delta,
        cachedTabs: tabsByWorktreeRef.current.get(worktreeId),
        activeTabId: activeTabIdByWorktreeRef.current.get(worktreeId),
        onSyncTabs: syncTabsForWorktree,
        onActivated: (wt, tab) => {
          activeTabIdByWorktreeRef.current.set(wt, tab.id)
          if (tab.type === 'agent-session' && tab.sessionId) {
            activeSessionIdRef.current = tab.sessionId
          }
        }
      })
    },
    [client, syncTabsForWorktree]
  )

  const focusComposerInWebShell = useCallback(() => {
    void viewRef.current?.focusCompatComposer?.()
  }, [viewRef])

  // Wire native GCKeyboard hardware shortcuts into the active WebShell session screen.
  useHardwareKeyboardShortcut(['prevTab', 'nextTab', 'focusComposer', 'escape'], (shortcut) => {
    if (shortcut === 'prevTab') {
      cycleSessionTab(-1)
      return
    }
    if (shortcut === 'nextTab') {
      cycleSessionTab(1)
      return
    }
    if (shortcut === 'focusComposer') {
      focusComposerInWebShell()
      return
    }
    if (shortcut === 'escape') {
      if (onEscapeDismissBigBang()) {
        setTimeout(() => focusComposerInWebShell(), 80)
      } else {
        void viewRef.current?.dispatchCompatShortcut?.('escape')
      }
    }
  })

  const handleCompatBuild8Event = useCallback(
    (event: CompatBuild8Event) => {
      routeCompatBuild8Event(event, {
        onSidebarRowClick: (kind) => {
          lastSidebarClickRef.current = { kind, at: Date.now() }
        },
        onRefreshQuota: quota.refresh,
        onRefreshDashboard: dashboard.refresh,
        onOpenDashboardCard: (worktreeId, paneKey, sid) => {
          if (sid) {
            pendingTargetSessionIdRef.current = sid
          }
          onOpenDashboardCard?.(worktreeId, paneKey)
        },
        onSetWorkspaceStatus: dashboard.setWorkspaceStatus,
        onRequestCompact: (sessionId) => {
          const sid = sessionId || activeSessionIdRef.current || contextSummary?.sessionId || ''
          if (sid) {
            runCompactForSession(sid)
          }
        },
        onRefreshModelOptions: (sessionId) => {
          const sid = sessionId || activeSessionIdRef.current || contextSummary?.sessionId || ''
          refreshCompatModelOptions(client, sid, (payload) => updateContextUsage(sid, payload))
        },
        onSetSessionOption: (sessionId, key, value) => {
          const sid = sessionId || activeSessionIdRef.current || contextSummary?.sessionId || ''
          if (client && sid) {
            void applyCompatSessionOption({
              client,
              sessionId: sid,
              key,
              value,
              cachedFence: runtimeFenceBySessionRef.current.get(sid) ?? null,
              onOptionsRefresh: (p) => updateContextUsage(sid, p),
              onFenceObserved: (f) => runtimeFenceBySessionRef.current.set(sid, f)
            })
          }
        },
        onEscapeDismissBigBang,
        onFocusComposer: focusComposerInWebShell,
        onCycleTab: cycleSessionTab
      })
    },
    [
      client,
      contextSummary?.sessionId,
      cycleSessionTab,
      dashboard,
      focusComposerInWebShell,
      onEscapeDismissBigBang,
      onOpenDashboardCard,
      quota,
      runCompactForSession,
      updateContextUsage
    ]
  )

  const compatBuild8Config = useMemo(
    () =>
      resolveCompatBuild8Config({
        colorScheme,
        botHomeChats,
        quota: quota.summary,
        dashboard: dashboard.summary,
        workspaceBoard: dashboard.workspaceBoard,
        context: contextSummary,
        suppressCloseToastUntil,
        t
      }),
    [
      botHomeChats,
      colorScheme,
      contextSummary,
      dashboard.summary,
      dashboard.workspaceBoard,
      quota.summary,
      suppressCloseToastUntil,
      t
    ]
  )

  return {
    compatBuild8Config,
    handleCompatBuild8Event,
    handleBridgeRpcResponse,
    handleBridgeSubscriptionEvent,
    rewriteRouteHref,
    recordPageLocation,
    focusComposerInWebShell
  }
}
