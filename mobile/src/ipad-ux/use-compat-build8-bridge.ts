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
  mergeCompatContextSummary,
  promptAndRunCompatCompact,
  routeCompatBuild8Event,
  type CompatBuild8BridgeEvent
} from './compat-build8-actions'
import { resolveCompatBuild8Config, type CompatContextSummary } from './compat-build8-config'
import { processCompatBridgeRpcResponse, stripWorktreeIdPrefix } from './compat-build8-rpc-tap'
import {
  applyCompatSessionOption,
  extractRuntimeFenceFromPayload,
  extractSessionModelCatalogFromPayload,
  refreshCompatModelOptions,
  type CompatSessionModelCatalog
} from './compat-model-options'
import type { CompatSessionNavTarget } from './compat-session-route'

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
  readonly onOpenDashboardCard?: (target: CompatSessionNavTarget) => void
}) {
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
      if (parsed.worktreeId && isRecentBotMainClick()) {
        const homeChatSessionId = botHomeChatsRef.current[parsed.worktreeId]
        if (homeChatSessionId && parsed.agentSessionId !== homeChatSessionId) {
          const targetWorktreeId = parsed.worktreeId
          lastSidebarClickRef.current = null
          pendingTargetSessionIdRef.current = homeChatSessionId
          // Defer past MobileWebShellScreen's synchronous openTarget.recordLocation(href)
          // so the pageRoute trail update does not overwrite our params.open Home Chat rewrite.
          setTimeout(() => onRewriteToHomeChat(targetWorktreeId, homeChatSessionId), 0)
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
    setContextSummary((prev) =>
      mergeCompatContextSummary({
        prev,
        sessionId,
        extracted,
        compactingState,
        compactSupported: compactSupportBySessionRef.current.get(sessionId),
        cachedModel: modelBySessionRef.current.get(sessionId) ?? null,
        cachedModelCatalog: modelCatalogBySessionRef.current.get(sessionId) ?? null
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
    (method: string, params: unknown, response: RpcResponse): Promise<RpcResponse | void> =>
      processCompatBridgeRpcResponse({
        method,
        params,
        response,
        client,
        t,
        activeSessionIdRef,
        tabsByWorktreeRef,
        activeTabIdByWorktreeRef,
        onBotHomeChats: setBotHomeChats,
        onIngestBots: dashboard.ingestBotsPayload,
        onIngestBotItems: dashboard.ingestBotItemsPayload,
        onNotifyBotsChanged: dashboard.notifyBotsChanged,
        onIngestWorktrees: dashboard.ingestWorktreePayload,
        onIngestSettings: dashboard.ingestSettingsPayload,
        onSyncTabs: syncTabsForWorktree,
        onClearContext: () => setContextSummary(null),
        onUpdateContext: updateContextUsage,
        onSuppressCloseToast: () => setSuppressCloseToastUntil(Date.now() + 3_200)
      }),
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
      if (method === 'botsChanged' || method.startsWith('bots.')) {
        dashboard.notifyBotsChanged()
      }
      if (method === 'session.tabs.subscribe') {
        const worktreeId =
          stripWorktreeIdPrefix(paramRec?.worktree) || activeWorktreeIdRef.current || ''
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

  useHardwareKeyboardShortcut(['prevTab', 'nextTab', 'focusComposer', 'escape'], (shortcut) => {
    if (shortcut === 'prevTab') {
      cycleSessionTab(-1)
    } else if (shortcut === 'nextTab') {
      cycleSessionTab(1)
    } else if (shortcut === 'focusComposer') {
      focusComposerInWebShell()
    } else if (shortcut === 'escape') {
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
        onOpenDashboardCard: (target) => {
          // Board jumps must never be hijacked by Build 8's Bot main row -> Home Chat rewrite.
          lastSidebarClickRef.current = null
          pendingTargetSessionIdRef.current = target.sessionId ?? null
          onOpenDashboardCard?.({
            worktreeId: target.worktreeId,
            paneKey: target.paneKey,
            botItem: target.botItem,
            executionHost: target.executionHost
          })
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
