import type { Translate } from '../i18n/mobile-i18n'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import type { RpcResponse } from '../transport/rpc/rpc-wire-types'
import { extractBotHomeChatMap, type TappedSessionTab } from './build8-context-tap'
import { interceptCompatTabCloseError } from './compat-build8-actions'

const SESSION_CONTEXT_METHODS = new Set([
  'nativeChat.readSession',
  'agentSession.options',
  'agentSession.setOption',
  'agentSession.setOptions',
  'agentSession.setModel',
  'agentSession.history',
  'agentSession.commands'
])

const BOT_ITEM_MUTATION_METHODS = new Set([
  'bots.items.owner.comment',
  'bots.items.owner.status',
  'bots.items.owner.snooze',
  'bots.items.owner.mark'
])

export function stripWorktreeIdPrefix(raw: unknown): string {
  if (typeof raw !== 'string') {
    return ''
  }
  return raw.startsWith('id:') ? raw.slice(3) : raw
}

export async function processCompatBridgeRpcResponse(args: {
  readonly method: string
  readonly params: unknown
  readonly response: RpcResponse
  readonly client: RpcClient | null
  readonly t: Translate
  readonly activeSessionIdRef: { current: string | null }
  readonly tabsByWorktreeRef: { current: Map<string, readonly TappedSessionTab[]> }
  readonly activeTabIdByWorktreeRef: { current: Map<string, string> }
  readonly onBotHomeChats: (map: Record<string, string>) => void
  readonly onIngestBots: (payload: unknown) => void
  readonly onIngestBotItems: (botId: string, payload: unknown) => void
  readonly onNotifyBotsChanged: () => void
  readonly onIngestWorktrees: (payload: unknown) => void
  readonly onIngestSettings: (payload: unknown) => void
  readonly onSyncTabs: (worktreeId: string, result: unknown) => void
  readonly onClearContext: () => void
  readonly onUpdateContext: (sessionId: string, payload: unknown) => void
  readonly onSuppressCloseToast: () => void
}): Promise<RpcResponse | void> {
  const { method, params, response, client, t } = args
  const paramRec =
    params && typeof params === 'object' && !Array.isArray(params)
      ? (params as Record<string, unknown>)
      : null

  if (method === 'bots.list' && response.ok) {
    args.onIngestBots(response.result)
    const map = extractBotHomeChatMap(response.result)
    if (Object.keys(map).length > 0) {
      args.onBotHomeChats(map)
    }
    return
  }
  if (method === 'bots.items.owner.list' && response.ok) {
    if (typeof paramRec?.botId === 'string') {
      args.onIngestBotItems(paramRec.botId, response.result)
    }
    return
  }
  if (BOT_ITEM_MUTATION_METHODS.has(method) && response.ok) {
    args.onNotifyBotsChanged()
    return
  }
  if (method === 'worktree.ps' && response.ok) {
    args.onIngestWorktrees(response.result)
    return
  }
  if ((method === 'settings.get' || method === 'uiChrome.get') && response.ok) {
    args.onIngestSettings(response.result)
    return
  }
  if (method === 'session.tabs.list' && response.ok) {
    const worktreeId = stripWorktreeIdPrefix(paramRec?.worktree)
    if (worktreeId) {
      args.onSyncTabs(worktreeId, response.result)
    }
    return
  }
  if (method === 'session.tabs.activate' && response.ok) {
    const worktreeId = stripWorktreeIdPrefix(paramRec?.worktree)
    const tabId = typeof paramRec?.tabId === 'string' ? paramRec.tabId : ''
    if (worktreeId && tabId) {
      args.activeTabIdByWorktreeRef.current.set(worktreeId, tabId)
      const matched = args.tabsByWorktreeRef.current
        .get(worktreeId)
        ?.find((tab) => tab.id === tabId)
      if (matched?.type === 'agent-session' && matched.sessionId) {
        args.activeSessionIdRef.current = matched.sessionId
      } else if (matched && matched.type !== 'agent-session') {
        args.activeSessionIdRef.current = null
        args.onClearContext()
      }
    }
    return
  }
  if (response.ok && SESSION_CONTEXT_METHODS.has(method)) {
    const sid =
      (typeof paramRec?.sessionId === 'string' && paramRec.sessionId) ||
      args.activeSessionIdRef.current
    if (sid) {
      args.activeSessionIdRef.current = sid
      args.onUpdateContext(sid, response.result)
    }
    return
  }
  if (method === 'session.tabs.close' && !response.ok && client) {
    return interceptCompatTabCloseError({
      client,
      paramRec,
      response,
      t,
      onSuppressGenericToast: args.onSuppressCloseToast
    })
  }
}
