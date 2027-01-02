import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMobileAccountsSnapshot } from '../accounts/use-mobile-accounts-snapshot'
import { useNow } from '../hooks/use-now'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import type { ConnectionState } from '../transport/connection/connection-state'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { selectCompactHostQuota, type CompactQuotaSummary } from './compact-host-quota'

export type CompactHostQuotaState = {
  readonly summary: CompactQuotaSummary
  readonly refreshing: boolean
  readonly connected: boolean
  readonly refresh: () => void
}

export function useCompactHostQuota(args: {
  hostId: string
  client: RpcClient | null
  connState: ConnectionState
  lastConnectedAt: number | null
}): CompactHostQuotaState {
  const { hostId, client, connState, lastConnectedAt } = args
  const t = useMobileTranslation()
  const now = useNow(60_000)
  const { snapshot, refresh } = useMobileAccountsSnapshot({
    hostId,
    client,
    connState,
    lastConnectedAt
  })
  const [refreshing, setRefreshing] = useState(false)
  const didInitialReadRef = useRef<string | null>(null)
  const connected = connState === 'connected' && client !== null

  useEffect(() => {
    if (!connected || !client) {
      return
    }
    const stamp = `${hostId}:${lastConnectedAt ?? ''}`
    if (didInitialReadRef.current === stamp) {
      return
    }
    didInitialReadRef.current = stamp
    void refresh()
  }, [client, connected, hostId, lastConnectedAt, refresh])

  const triggerRefresh = useCallback(() => {
    if (!client || connState !== 'connected' || refreshing) {
      return
    }
    setRefreshing(true)
    void client
      .sendRequest('accounts.list', { refreshUsage: true })
      .catch(() => undefined)
      .finally(() => {
        void refresh().finally(() => setRefreshing(false))
      })
  }, [client, connState, refresh, refreshing])

  const summary = useMemo(() => selectCompactHostQuota(snapshot, now, t), [snapshot, now, t])
  return {
    summary,
    refreshing,
    connected,
    refresh: triggerRefresh
  }
}
