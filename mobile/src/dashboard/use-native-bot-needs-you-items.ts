import { useCallback, useEffect, useMemo, useState } from 'react'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { scopeRpcClientToExecutionHost } from '../worktree/execution-hosts/execution-host-scoped-rpc-client'
import {
  asExecutionHostId,
  extractBotNeedsYouItemsFromPayload,
  type DashboardBotMeta,
  type DashboardBotNeedsYouFallback,
  type DashboardBotNeedsYouItem
} from './bot-needs-you-dashboard'

export type NativeAskingBotTarget = Readonly<{
  bot: DashboardBotMeta
  count: number
  client: RpcClient | null
}>

export function collectAskingBotTargetsFromHomeRows(
  botRows: readonly {
    readonly kind: string
    readonly bot?: {
      readonly id: string
      readonly name: string
      readonly folderWorkspaceId: string
      readonly chatSessionId?: string | null
    }
    readonly itemsNeedingYou?: number
    readonly pairedHostId?: string
    readonly executionHost?: string
  }[],
  allClients: readonly { readonly hostId: string; readonly client: RpcClient }[]
): readonly NativeAskingBotTarget[] {
  const targets: NativeAskingBotTarget[] = []
  for (const row of botRows) {
    if (row.kind !== 'bot' || !row.bot) {
      continue
    }
    const count = row.itemsNeedingYou ?? 0
    if (count <= 0) {
      continue
    }
    const botClient = allClients.find((entry) => entry.hostId === row.pairedHostId)?.client ?? null
    targets.push({
      bot: {
        id: row.bot.id,
        name: row.bot.name,
        folderWorkspaceId: row.bot.folderWorkspaceId,
        chatSessionId: row.bot.chatSessionId,
        executionHost:
          row.executionHost && row.executionHost !== LOCAL_EXECUTION_HOST_ID
            ? asExecutionHostId(row.executionHost)
            : null
      },
      count,
      client: botClient
    })
  }
  return targets
}

/**
 * Fetches live `needs_you` Bot items (`bots.items.owner.list`) for any native RN sidebar bot
 * reporting `needsYou > 0`, and provides fallback entries while reads are in flight.
 */
export function useNativeBotNeedsYouItems(targets: readonly NativeAskingBotTarget[]): {
  readonly items: readonly DashboardBotNeedsYouItem[]
  readonly fallbacks: readonly DashboardBotNeedsYouFallback[]
  readonly refresh: () => Promise<void>
} {
  const [itemsByBotKey, setItemsByBotKey] = useState<
    Readonly<Record<string, readonly DashboardBotNeedsYouItem[]>>
  >({})

  const targetSig = useMemo(
    () =>
      targets
        .filter((entry) => entry.count > 0 && entry.client !== null)
        .map(
          (entry) =>
            `${entry.bot.executionHost ?? LOCAL_EXECUTION_HOST_ID}:${entry.bot.id}:${entry.count}`
        )
        .sort()
        .join('|'),
    [targets]
  )

  const refresh = useCallback(async () => {
    const active = targets.filter((entry) => entry.count > 0 && entry.client !== null)
    if (active.length === 0) {
      setItemsByBotKey((prev) => (Object.keys(prev).length === 0 ? prev : {}))
      return
    }
    const activeKeys = new Set<string>()
    const results = await Promise.all(
      active.map(async ({ bot, client }) => {
        if (!client) {
          return null
        }
        const exec = bot.executionHost ?? LOCAL_EXECUTION_HOST_ID
        const key = `${exec}:${bot.id}`
        activeKeys.add(key)
        const scoped =
          exec === LOCAL_EXECUTION_HOST_ID ? client : scopeRpcClientToExecutionHost(client, exec)
        const reply = await scoped
          .sendRequest('bots.items.owner.list', {
            botId: bot.id,
            summary: true,
            needsYouOnly: true
          })
          .catch(() => null)
        if (!reply?.ok) {
          return null
        }
        return [key, extractBotNeedsYouItemsFromPayload(reply.result, bot)] as const
      })
    )
    setItemsByBotKey((prev) => {
      const next: Record<string, readonly DashboardBotNeedsYouItem[]> = {}
      for (const [key, list] of Object.entries(prev)) {
        if (activeKeys.has(key)) {
          next[key] = list
        }
      }
      for (const entry of results) {
        if (entry) {
          next[entry[0]] = entry[1]
        }
      }
      return next
    })
  }, [targets])

  useEffect(() => {
    void refresh()
  }, [targetSig, refresh])

  const items = useMemo(() => Object.values(itemsByBotKey).flat(), [itemsByBotKey])
  const fallbacks = useMemo<readonly DashboardBotNeedsYouFallback[]>(
    () => targets.filter((t) => t.count > 0).map(({ bot, count }) => ({ bot, count })),
    [targets]
  )

  return { items, fallbacks, refresh }
}
