import { Alert } from 'react-native'
import type { Translate } from '../i18n/mobile-i18n'
import { dispatchHardwareKeyboardShortcut } from '../platform/keyboard/hardware-keyboard'
import {
  isTabNotFoundCloseError,
  isUnsavedDraftCloseError,
  promptUnsavedDraftCloseConfirm,
  saveMarkdownTabBeforeClose
} from '../session/tabs/unsaved-draft-close-confirm'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import type { RpcResponse } from '../transport/rpc/rpc-wire-types'
import {
  extractAgentSessionIdFromPaneKey,
  type TappedContextUsage,
  type TappedSessionModel,
  type TappedSessionTab
} from './build8-context-tap'
import type { CompatContextSummary } from './compat-build8-config'
import type { CompatSessionModelCatalog } from './compat-model-options'

export type CompatBuild8BridgeEvent =
  | { readonly action: 'sidebarRowClick'; readonly kind: 'main' | 'child'; readonly label?: string }
  | { readonly action: 'refreshQuota' }
  | { readonly action: 'refreshDashboard' }
  | {
      readonly action: 'openDashboardCard'
      readonly worktreeId: string
      readonly paneKey?: string
      readonly sessionId?: string
      readonly botItem?: string
      readonly executionHost?: string
    }
  | {
      readonly action: 'openWorkspaceCard'
      readonly worktreeId: string
      readonly executionHost?: string
    }
  | {
      readonly action: 'setWorkspaceStatus'
      readonly worktreeId: string
      readonly workspaceStatus: string
    }
  | { readonly action: 'requestCompact'; readonly sessionId?: string }
  | { readonly action: 'refreshModelOptions'; readonly sessionId?: string }
  | {
      readonly action: 'setSessionOption'
      readonly sessionId: string
      readonly key: 'model' | 'effort'
      readonly value: string
    }
  | { readonly action: 'shortcut'; readonly shortcut: string; readonly handledInDom?: boolean }

export function routeCompatBuild8Event(
  event: CompatBuild8BridgeEvent,
  handlers: {
    readonly onSidebarRowClick: (kind: 'main' | 'child') => void
    readonly onRefreshQuota: () => void
    readonly onRefreshDashboard: () => void
    readonly onOpenDashboardCard: (target: {
      readonly worktreeId: string
      readonly paneKey?: string
      readonly sessionId?: string | null
      readonly botItem?: string
      readonly executionHost?: string
    }) => void
    readonly onSetWorkspaceStatus: (worktreeId: string, workspaceStatus: string) => void
    readonly onRequestCompact: (sessionId?: string) => void
    readonly onRefreshModelOptions: (sessionId?: string) => void
    readonly onSetSessionOption: (sessionId: string, key: 'model' | 'effort', value: string) => void
    readonly onEscapeDismissBigBang: () => boolean
    readonly onFocusComposer: () => void
    readonly onCycleTab: (delta: 1 | -1) => void
  }
): void {
  switch (event.action) {
    case 'sidebarRowClick':
      handlers.onSidebarRowClick(event.kind)
      return
    case 'refreshQuota':
      handlers.onRefreshQuota()
      return
    case 'refreshDashboard':
      handlers.onRefreshDashboard()
      return
    case 'openDashboardCard':
      handlers.onOpenDashboardCard({
        worktreeId: event.worktreeId,
        paneKey: event.paneKey || undefined,
        sessionId: event.sessionId || extractAgentSessionIdFromPaneKey(event.paneKey),
        botItem: event.botItem || undefined,
        executionHost: event.executionHost || undefined
      })
      return
    case 'openWorkspaceCard':
      handlers.onOpenDashboardCard({
        worktreeId: event.worktreeId,
        paneKey: undefined,
        sessionId: null,
        botItem: undefined,
        executionHost: event.executionHost || undefined
      })
      return
    case 'setWorkspaceStatus':
      handlers.onSetWorkspaceStatus(event.worktreeId, event.workspaceStatus)
      return
    case 'requestCompact':
      handlers.onRequestCompact(event.sessionId)
      return
    case 'refreshModelOptions':
      handlers.onRefreshModelOptions(event.sessionId)
      return
    case 'setSessionOption':
      handlers.onSetSessionOption(event.sessionId, event.key, event.value)
      return
    case 'shortcut':
      if (event.shortcut === 'escape') {
        if (handlers.onEscapeDismissBigBang()) {
          setTimeout(() => handlers.onFocusComposer(), 80)
        }
      } else if (event.shortcut === 'prevTab') {
        handlers.onCycleTab(-1)
      } else if (event.shortcut === 'nextTab') {
        handlers.onCycleTab(1)
      } else if (
        !event.handledInDom &&
        (event.shortcut === 'prevWorkspace' ||
          event.shortcut === 'nextWorkspace' ||
          event.shortcut === 'toggleSidebar')
      ) {
        dispatchHardwareKeyboardShortcut(event.shortcut)
      }
  }
}

/** Merge newly tapped context usage, compacting state, and model metadata into a CompatContextSummary. */
export function mergeCompatContextSummary(args: {
  readonly prev: CompatContextSummary | null
  readonly sessionId: string
  readonly extracted: TappedContextUsage | null
  readonly compactingState: boolean | null
  readonly compactSupported: boolean | undefined
  readonly cachedModel: TappedSessionModel | null
  readonly cachedModelCatalog?: CompatSessionModelCatalog | null
}): CompatContextSummary {
  const {
    prev,
    sessionId,
    extracted,
    compactingState,
    compactSupported,
    cachedModel,
    cachedModelCatalog
  } = args
  const base: CompatContextSummary =
    prev && prev.sessionId === sessionId
      ? prev
      : {
          sessionId,
          usedTokens: null,
          windowTokens: null,
          percentage: null,
          canCompact: compactSupported ?? true,
          compacting: false,
          modelLabel: cachedModel?.displayLabel ?? null,
          canSwitchModel: cachedModel?.canSwitch ?? false,
          modelCatalog: cachedModelCatalog ?? null
        }
  const nextPercentage = extracted ? extracted.percentage : base.percentage
  const nextUsed = extracted ? extracted.usedTokens : base.usedTokens
  const nextWindow = extracted ? extracted.windowTokens : base.windowTokens
  const usageChanged =
    extracted !== null &&
    (nextUsed !== base.usedTokens ||
      base.percentage === null ||
      nextPercentage === null ||
      Math.round(nextPercentage) !== Math.round(base.percentage))
  const nextCompacting =
    compactingState !== null
      ? compactingState
      : base.compacting && usageChanged
        ? false
        : base.compacting
  const nextCatalog = cachedModelCatalog ?? base.modelCatalog ?? null
  return {
    sessionId,
    usedTokens: nextUsed,
    windowTokens: nextWindow,
    percentage: nextPercentage,
    canCompact: compactSupported ?? base.canCompact,
    compacting: nextCompacting,
    modelLabel: cachedModel?.displayLabel ?? base.modelLabel ?? null,
    canSwitchModel: Boolean(
      cachedModel?.canSwitch ||
      (nextCatalog && nextCatalog.models.length > 0) ||
      base.canSwitchModel
    ),
    modelCatalog: nextCatalog
  }
}

/** Activate a session tab on the host with caller/user intent so WebShell updates immediately. */
export function activateCompatSessionTab(
  client: RpcClient,
  worktreeId: string,
  tabId: string
): Promise<unknown> {
  return client
    .sendRequest('session.tabs.activate', {
      worktree: `id:${worktreeId}`,
      tabId,
      notifyClients: true,
      navigation: 'caller',
      intent: 'user'
    })
    .catch(() => undefined)
}

/** Cycle to the previous or next open tab in a worktree, fetching `session.tabs.list` if uncached. */
export async function cycleCompatSessionTab(args: {
  readonly client: RpcClient
  readonly worktreeId: string
  readonly delta: 1 | -1
  readonly cachedTabs: readonly TappedSessionTab[] | undefined
  readonly activeTabId: string | undefined
  readonly onSyncTabs: (worktreeId: string, result: unknown) => readonly TappedSessionTab[]
  readonly onActivated: (worktreeId: string, tab: TappedSessionTab) => void
}): Promise<void> {
  const { client, worktreeId, delta, activeTabId, onSyncTabs, onActivated } = args
  let tabs = args.cachedTabs
  if (!tabs || tabs.length < 2) {
    const reply = await client
      .sendRequest('session.tabs.list', { worktree: `id:${worktreeId}` })
      .catch(() => null)
    if (reply?.ok) {
      tabs = onSyncTabs(worktreeId, reply.result)
    }
  }
  if (!tabs || tabs.length < 2) {
    return
  }
  const currentIndex = tabs.findIndex((tab) => tab.id === activeTabId)
  const base = Math.max(currentIndex, 0)
  const target = tabs[(base + delta + tabs.length) % tabs.length]
  if (!target) {
    return
  }
  onActivated(worktreeId, target)
  await activateCompatSessionTab(client, worktreeId, target.id)
}

/**
 * Intercept `session.tabs.close` failures from stock WebShell bundles (`1.4.330`) and run the
 * 3-option unsaved-draft confirmation loop (Save & Close / Discard & Close / Cancel) or exact
 * tab-not-found alert. Never silently forces close without explicit user confirmation.
 */
export async function interceptCompatTabCloseError(args: {
  readonly client: RpcClient
  readonly paramRec: Record<string, unknown> | null
  readonly response: RpcResponse
  readonly t: Translate
  readonly onSuppressGenericToast: () => void
}): Promise<RpcResponse | void> {
  const { client, paramRec, response, t, onSuppressGenericToast } = args
  if (response.ok) {
    return
  }
  const forceAlreadySet = paramRec?.force === true
  if (!forceAlreadySet && isUnsavedDraftCloseError(response.error)) {
    const worktree = typeof paramRec?.worktree === 'string' ? paramRec.worktree : ''
    const tabId = typeof paramRec?.tabId === 'string' ? paramRec.tabId : ''
    const choice = await promptUnsavedDraftCloseConfirm()
    if (choice === 'cancel') {
      onSuppressGenericToast()
      return
    }
    if (choice === 'save') {
      const saved =
        worktree && tabId ? await saveMarkdownTabBeforeClose(client, worktree, tabId) : false
      if (saved) {
        return client.sendRequest('session.tabs.close', {
          ...paramRec,
          reason: 'user'
        })
      }
      Alert.alert(
        t('session.useCloseActions.unsavedDraftTitle', 'Unsaved changes'),
        t(
          'session.useCloseActions.saveBeforeCloseFailed',
          'Could not save changes before closing. Discard changes or save on desktop.'
        )
      )
      onSuppressGenericToast()
      return
    }
    return client.sendRequest('session.tabs.close', {
      ...paramRec,
      force: true,
      reason: 'user'
    })
  }
  if (isTabNotFoundCloseError(response.error)) {
    Alert.alert(
      t(
        'session.useCloseActions.closeFailedNotFound',
        'This tab is already closed or no longer exists.'
      )
    )
    onSuppressGenericToast()
  }
}

/**
 * Confirm with the user and execute `/compact` on a live host session via native
 * `agentSession.conversationCommand` (falling back to `agentSession.send`), then refresh context.
 */
export function promptAndRunCompatCompact(args: {
  readonly client: RpcClient
  readonly sessionId: string
  readonly t: Translate
  readonly onCompactingChange: (compacting: boolean) => void
  readonly onRefreshPayload: (payload: unknown) => void
}): void {
  const { client, sessionId, t, onCompactingChange, onRefreshPayload } = args
  Alert.alert(
    t('chat.contextUsage.compactConfirmTitle', 'Compact context?'),
    t(
      'chat.contextUsage.compactConfirmMessage',
      'Summarize earlier messages to free context window space.'
    ),
    [
      {
        text: t('common.cancel', 'Cancel'),
        style: 'cancel'
      },
      {
        text: t('chat.contextUsage.compactConfirmAction', 'Compact now'),
        onPress: () => {
          onCompactingChange(true)
          void (async () => {
            try {
              const reply = await client.sendRequest(
                'agentSession.conversationCommand',
                {
                  sessionId,
                  command: 'compact',
                  delivery: 'queue-if-active'
                },
                { timeoutMs: 195_000 }
              )
              if (!reply.ok) {
                await client.sendRequest('agentSession.send', {
                  sessionId,
                  text: '/compact'
                })
              }
            } catch {
              onCompactingChange(false)
            } finally {
              const fresh = await client
                .sendRequest('agentSession.options', { sessionId })
                .catch(() => null)
              if (fresh?.ok) {
                onRefreshPayload(fresh.result)
              }
              const legacy = await client
                .sendRequest('nativeChat.readSession', { sessionId })
                .catch(() => null)
              if (legacy?.ok) {
                onRefreshPayload(legacy.result)
              }
              onCompactingChange(false)
            }
          })()
        }
      }
    ],
    { cancelable: true }
  )
}
