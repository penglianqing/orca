import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Platform } from 'react-native'
import type { WorkspaceStatusDefinition } from '#shared/worktree/types'
import { useNow } from '../hooks/use-now'
import type { Translate } from '../i18n/mobile-i18n'
import type { ConnectionState } from '../transport/connection/connection-state'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import {
  buildAgentDashboardFromWorktrees,
  extractBotDashboardMetaFromPayload,
  extractBotNamesByWorktreeId,
  extractBotNeedsYouItemsFromPayload,
  extractDashboardWorktreesFromPayload,
  type AgentDashboardSummary,
  type DashboardBotMeta,
  type DashboardBotNeedsYouFallback,
  type DashboardBotNeedsYouItem,
  type DashboardWorktreeSource
} from './agent-dashboard-model'
import {
  buildWorkspaceBoardFromWorktrees,
  extractWorkspaceStatusesFromPayload,
  type WorkspaceBoardSummary
} from './workspace-board-model'

const DASHBOARD_FALLBACK_POLL_MS = 30_000
const BOTS_CHANGED_DEBOUNCE_MS = 400

/**
 * Live host-backed dual-tab Board state (Agents + Workspace board) for the iPad 1.4.330 WebShell
 * compat bridge. Taps `worktree.ps`, `bots.list`, `bots.items.owner.list`, and `settings.get`
 * RPC traffic, aggregates Bot `needs_you` items into the Needs you column & amber dot, and
 * supports optimistic workspace status writes via `worktree.set`.
 */
export function useHostAgentDashboard(args: {
  readonly hostId: string
  readonly client: RpcClient | null
  readonly connState: ConnectionState
  readonly lastConnectedAt: number | null
  readonly t: Translate
}): {
  readonly summary: AgentDashboardSummary
  readonly workspaceBoard: WorkspaceBoardSummary
  readonly refreshing: boolean
  readonly refresh: () => void
  readonly ingestWorktreePayload: (payload: unknown) => void
  readonly ingestBotsPayload: (payload: unknown) => void
  readonly ingestBotItemsPayload: (botId: string, payload: unknown) => void
  readonly ingestSettingsPayload: (payload: unknown) => void
  readonly notifyBotsChanged: () => void
  readonly setWorkspaceStatus: (worktreeId: string, workspaceStatus: string) => void
} {
  const { hostId, client, connState, lastConnectedAt, t } = args
  const now = useNow(30_000)
  const [worktrees, setWorktrees] = useState<readonly DashboardWorktreeSource[]>([])
  const [botNames, setBotNames] = useState<Record<string, string>>({})
  const [botsMeta, setBotsMeta] = useState<readonly DashboardBotMeta[]>([])
  const [needsYouCounts, setNeedsYouCounts] = useState<Readonly<Record<string, number>>>({})
  const [botItemsByBotId, setBotItemsByBotId] = useState<
    Readonly<Record<string, readonly DashboardBotNeedsYouItem[]>>
  >({})
  const [workspaceStatuses, setWorkspaceStatuses] = useState<
    readonly WorkspaceStatusDefinition[] | undefined
  >(undefined)
  const [refreshing, setRefreshing] = useState(false)

  const botsMetaRef = useRef<readonly DashboardBotMeta[]>([])
  botsMetaRef.current = botsMeta
  const botsChangedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fetchNeedsYouItemsForBots = useCallback(
    async (
      activeClient: RpcClient,
      botsInPayload: readonly DashboardBotMeta[],
      countsInPayload: Readonly<Record<string, number>>
    ) => {
      const payloadBotIds = new Set(botsInPayload.map((b) => b.id))
      const asking = botsInPayload.filter((bot) => (countsInPayload[bot.id] ?? 0) > 0)
      const askingIds = new Set(asking.map((b) => b.id))
      const entries =
        asking.length === 0
          ? []
          : await Promise.all(
              asking.map(async (bot) => {
                const reply = await activeClient
                  .sendRequest('bots.items.owner.list', {
                    botId: bot.id,
                    summary: true,
                    needsYouOnly: true
                  })
                  .catch(() => null)
                if (!reply?.ok) {
                  return null
                }
                return [bot.id, extractBotNeedsYouItemsFromPayload(reply.result, bot)] as const
              })
            )
      setBotItemsByBotId((prev) => {
        const next: Record<string, readonly DashboardBotNeedsYouItem[]> = {}
        for (const [id, list] of Object.entries(prev)) {
          // Keep items from bots on other hosts; only drop cleared bots from THIS payload.
          if (!payloadBotIds.has(id) || askingIds.has(id)) {
            next[id] = list
          }
        }
        for (const entry of entries) {
          if (entry) {
            next[entry[0]] = entry[1]
          }
        }
        return next
      })
    },
    []
  )

  const ingestWorktreePayload = useCallback((payload: unknown) => {
    const parsed = extractDashboardWorktreesFromPayload(payload)
    if (parsed) {
      setWorktrees(parsed)
    }
  }, [])

  const ingestBotsPayload = useCallback(
    (payload: unknown) => {
      const names = extractBotNamesByWorktreeId(payload)
      if (Object.keys(names).length > 0) {
        setBotNames((prev) => ({ ...prev, ...names }))
      }
      const { bots, needsYouCounts: nextCounts } = extractBotDashboardMetaFromPayload(payload)
      if (bots.length === 0 && Object.keys(nextCounts).length === 0) {
        return
      }
      const payloadBotIds = new Set(bots.map((b) => b.id))
      setBotsMeta((prev) => {
        const byId = new Map(prev.map((b) => [b.id, b]))
        for (const bot of bots) {
          byId.set(bot.id, bot)
        }
        const merged = Array.from(byId.values())
        botsMetaRef.current = merged
        return merged
      })
      setNeedsYouCounts((prev) => {
        const merged: Record<string, number> = {}
        for (const [id, count] of Object.entries(prev)) {
          if (!payloadBotIds.has(id) && count > 0) {
            merged[id] = count
          }
        }
        for (const [id, count] of Object.entries(nextCounts)) {
          if (count > 0) {
            merged[id] = count
          }
        }
        return merged
      })
      if (Platform.OS === 'ios' && client && connState === 'connected') {
        void fetchNeedsYouItemsForBots(client, bots, nextCounts)
      }
    },
    [client, connState, fetchNeedsYouItemsForBots]
  )

  const ingestBotItemsPayload = useCallback((botId: string, payload: unknown) => {
    if (!botId) {
      return
    }
    const bot = botsMetaRef.current.find((entry) => entry.id === botId)
    if (!bot) {
      return
    }
    const items = extractBotNeedsYouItemsFromPayload(payload, bot)
    setBotItemsByBotId((prev) => ({ ...prev, [botId]: items }))
  }, [])

  const ingestSettingsPayload = useCallback((payload: unknown) => {
    const defs = extractWorkspaceStatusesFromPayload(payload)
    if (defs) {
      setWorkspaceStatuses(defs)
    }
  }, [])

  const refresh = useCallback(() => {
    if (Platform.OS !== 'ios' || !client || connState !== 'connected') {
      return
    }
    setRefreshing(true)
    void Promise.all([
      client
        .sendRequest('worktree.ps', {})
        .then((reply) => {
          if (reply.ok) {
            ingestWorktreePayload(reply.result)
          }
        })
        .catch(() => undefined),
      client
        .sendRequest('bots.list', undefined)
        .then((reply) => {
          if (reply.ok) {
            ingestBotsPayload(reply.result)
          }
        })
        .catch(() => undefined),
      client
        .sendRequest('settings.get', undefined)
        .then((reply) => {
          if (reply.ok) {
            ingestSettingsPayload(reply.result)
          }
        })
        .catch(() => undefined)
    ]).finally(() => setRefreshing(false))
  }, [client, connState, ingestBotsPayload, ingestSettingsPayload, ingestWorktreePayload])

  const notifyBotsChanged = useCallback(() => {
    if (Platform.OS !== 'ios' || !client || connState !== 'connected') {
      return
    }
    if (botsChangedTimerRef.current) {
      clearTimeout(botsChangedTimerRef.current)
    }
    botsChangedTimerRef.current = setTimeout(() => {
      botsChangedTimerRef.current = null
      void client
        .sendRequest('bots.list', undefined)
        .then((reply) => {
          if (reply.ok) {
            ingestBotsPayload(reply.result)
          }
        })
        .catch(() => undefined)
    }, BOTS_CHANGED_DEBOUNCE_MS)
  }, [client, connState, ingestBotsPayload])

  const setWorkspaceStatus = useCallback(
    (worktreeId: string, workspaceStatus: string) => {
      if (!client || connState !== 'connected' || !worktreeId || !workspaceStatus) {
        return
      }
      setWorktrees((prev) =>
        prev.map((wt) => (wt.worktreeId === worktreeId ? { ...wt, workspaceStatus } : wt))
      )
      void client
        .sendRequest('worktree.set', {
          worktree: `id:${worktreeId}`,
          workspaceStatus
        })
        .then((reply) => {
          if (!reply.ok) {
            refresh()
          }
        })
        .catch(() => refresh())
    },
    [client, connState, refresh]
  )

  useEffect(() => {
    if (Platform.OS !== 'ios' || !client || connState !== 'connected') {
      return
    }
    let cancelled = false
    const poll = () => {
      void client
        .sendRequest('worktree.ps', {})
        .then((reply) => {
          if (!cancelled && reply.ok) {
            ingestWorktreePayload(reply.result)
          }
        })
        .catch(() => undefined)
      void client
        .sendRequest('bots.list', undefined)
        .then((reply) => {
          if (!cancelled && reply.ok) {
            ingestBotsPayload(reply.result)
          }
        })
        .catch(() => undefined)
    }
    poll()
    void client
      .sendRequest('settings.get', undefined)
      .then((reply) => {
        if (!cancelled && reply.ok) {
          ingestSettingsPayload(reply.result)
        }
      })
      .catch(() => undefined)
    const timer = setInterval(poll, DASHBOARD_FALLBACK_POLL_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
      if (botsChangedTimerRef.current) {
        clearTimeout(botsChangedTimerRef.current)
        botsChangedTimerRef.current = null
      }
    }
  }, [
    client,
    connState,
    lastConnectedAt,
    ingestBotsPayload,
    ingestSettingsPayload,
    ingestWorktreePayload
  ])

  const botNeedsYouItems = useMemo(() => Object.values(botItemsByBotId).flat(), [botItemsByBotId])

  const botNeedsYouFallbacks = useMemo<readonly DashboardBotNeedsYouFallback[]>(() => {
    const out: DashboardBotNeedsYouFallback[] = []
    for (const bot of botsMeta) {
      const count = needsYouCounts[bot.id] ?? 0
      if (count > 0) {
        out.push({ bot, count })
      }
    }
    return out
  }, [botsMeta, needsYouCounts])

  const summary = useMemo(
    () =>
      buildAgentDashboardFromWorktrees({
        defaultHostId: hostId,
        worktrees,
        botNamesByWorktreeId: botNames,
        botNeedsYouItems,
        botNeedsYouFallbacks,
        now,
        t
      }),
    [botNames, botNeedsYouFallbacks, botNeedsYouItems, hostId, now, t, worktrees]
  )

  const workspaceBoard = useMemo(
    () =>
      buildWorkspaceBoardFromWorktrees({
        defaultHostId: hostId,
        worktrees,
        workspaceStatuses,
        botNamesByWorktreeId: botNames,
        now,
        t
      }),
    [botNames, hostId, now, t, workspaceStatuses, worktrees]
  )

  return {
    summary,
    workspaceBoard,
    refreshing,
    refresh,
    ingestWorktreePayload,
    ingestBotsPayload,
    ingestBotItemsPayload,
    ingestSettingsPayload,
    notifyBotsChanged,
    setWorkspaceStatus
  }
}
