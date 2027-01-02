import { useCallback, useEffect, useMemo, useState } from 'react'
import { Platform } from 'react-native'
import type { WorkspaceStatusDefinition } from '#shared/worktree/types'
import { useNow } from '../hooks/use-now'
import type { Translate } from '../i18n/mobile-i18n'
import type { ConnectionState } from '../transport/connection/connection-state'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import {
  buildAgentDashboardFromWorktrees,
  extractBotNamesByWorktreeId,
  extractDashboardWorktreesFromPayload,
  type AgentDashboardSummary,
  type DashboardWorktreeSource
} from './agent-dashboard-model'
import {
  buildWorkspaceBoardFromWorktrees,
  extractWorkspaceStatusesFromPayload,
  type WorkspaceBoardSummary
} from './workspace-board-model'

const DASHBOARD_FALLBACK_POLL_MS = 30_000

/**
 * Live host-backed dual-tab Board state (Agents + Workspace board) for the iPad 1.4.330 WebShell
 * compat bridge. Taps `worktree.ps`, `bots.list`, and `settings.get` RPC traffic and supports
 * optimistic workspace status writes via `worktree.set`.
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
  readonly ingestSettingsPayload: (payload: unknown) => void
  readonly setWorkspaceStatus: (worktreeId: string, workspaceStatus: string) => void
} {
  const { hostId, client, connState, lastConnectedAt, t } = args
  const now = useNow(30_000)
  const [worktrees, setWorktrees] = useState<readonly DashboardWorktreeSource[]>([])
  const [botNames, setBotNames] = useState<Record<string, string>>({})
  const [workspaceStatuses, setWorkspaceStatuses] = useState<
    readonly WorkspaceStatusDefinition[] | undefined
  >(undefined)
  const [refreshing, setRefreshing] = useState(false)

  const ingestWorktreePayload = useCallback((payload: unknown) => {
    const parsed = extractDashboardWorktreesFromPayload(payload)
    if (parsed) {
      setWorktrees(parsed)
    }
  }, [])

  const ingestBotsPayload = useCallback((payload: unknown) => {
    const names = extractBotNamesByWorktreeId(payload)
    if (Object.keys(names).length > 0) {
      setBotNames(names)
    }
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
    }
  }, [client, connState, lastConnectedAt, ingestSettingsPayload, ingestWorktreePayload])

  const summary = useMemo(
    () =>
      buildAgentDashboardFromWorktrees({
        defaultHostId: hostId,
        worktrees,
        botNamesByWorktreeId: botNames,
        now,
        t
      }),
    [botNames, hostId, now, t, worktrees]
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
    ingestSettingsPayload,
    setWorkspaceStatus
  }
}
