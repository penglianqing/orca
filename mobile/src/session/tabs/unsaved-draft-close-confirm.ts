import { Alert } from 'react-native'
import {
  EDITOR_TAB_UNSAVED_DRAFT_ERROR,
  SESSION_TAB_CLOSE_PINNED_ERROR
} from '#shared/workspace-layout/client-views/session-tab-close'
import {
  markdownTabRead,
  markdownTabSave
} from '../../files/session-documents/mobile-markdown-tab-operations'
import { translate } from '../../i18n/mobile-i18n'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { RpcFailure } from '../../transport/rpc/rpc-wire-types'

export const SESSION_TAB_NOT_FOUND_ERROR = 'session_tab_not_found'

function closeErrorReason(error?: RpcFailure['error']): string | undefined {
  if (!error) {
    return undefined
  }
  return error.code === 'runtime_error' ? error.message : error.code
}

export function isUnsavedDraftCloseError(error?: RpcFailure['error']): boolean {
  const reason = closeErrorReason(error)
  return (
    reason === EDITOR_TAB_UNSAVED_DRAFT_ERROR ||
    error?.message === EDITOR_TAB_UNSAVED_DRAFT_ERROR ||
    error?.code === EDITOR_TAB_UNSAVED_DRAFT_ERROR
  )
}

export function isTabNotFoundCloseError(error?: RpcFailure['error']): boolean {
  const reason = closeErrorReason(error)
  return (
    reason === SESSION_TAB_NOT_FOUND_ERROR ||
    reason === 'tab_not_found' ||
    error?.message === SESSION_TAB_NOT_FOUND_ERROR ||
    error?.message === 'tab_not_found'
  )
}

export type UnsavedDraftCloseChoice = 'save' | 'discard' | 'cancel'

export function promptUnsavedDraftCloseConfirm(options?: {
  tabTitle?: string
}): Promise<UnsavedDraftCloseChoice> {
  const title = options?.tabTitle?.trim()
    ? `${translate('session.useCloseActions.unsavedDraftTitle', 'Unsaved changes')} (${options.tabTitle.trim()})`
    : translate('session.useCloseActions.unsavedDraftTitle', 'Unsaved changes')
  const message = translate(
    'session.useCloseActions.unsavedDraftMessage',
    'This tab has unsaved changes. Save or discard them before closing.'
  )
  return new Promise<UnsavedDraftCloseChoice>((resolve) => {
    let settled = false
    const finish = (choice: UnsavedDraftCloseChoice) => {
      if (settled) {
        return
      }
      settled = true
      resolve(choice)
    }
    Alert.alert(
      title,
      message,
      [
        {
          text: translate('session.useCloseActions.saveAndClose', 'Save & Close'),
          onPress: () => finish('save')
        },
        {
          text: translate('session.useCloseActions.discardAndClose', 'Discard & Close'),
          style: 'destructive',
          onPress: () => finish('discard')
        },
        {
          text: translate('common.cancel', 'Cancel'),
          style: 'cancel',
          onPress: () => finish('cancel')
        }
      ],
      {
        cancelable: true,
        onDismiss: () => finish('cancel')
      }
    )
  })
}

export async function saveMarkdownTabBeforeClose(
  client: RpcClient,
  worktree: string,
  tabId: string,
  localDraft?: { readonly content: string; readonly baseVersion?: string }
): Promise<boolean> {
  try {
    let content = localDraft?.content
    let baseVersion = localDraft?.baseVersion
    if (content === undefined || !baseVersion) {
      const readReply = await markdownTabRead.request(client, { worktree, tabId })
      const readDoc = markdownTabRead.interpret(readReply)
      if (!readDoc || readDoc.editable === false) {
        return false
      }
      content = content ?? readDoc.content
      baseVersion = baseVersion ?? readDoc.version
    }
    if (!baseVersion || content === undefined) {
      return false
    }
    const saveReply = await markdownTabSave.request(client, {
      worktree,
      tabId,
      baseVersion,
      content
    })
    markdownTabSave.interpret(saveReply)
    return true
  } catch {
    return false
  }
}

export function closeFailureMessage(error?: RpcFailure['error']): string {
  const refusal = closeErrorReason(error)
  if (
    refusal === SESSION_TAB_CLOSE_PINNED_ERROR ||
    refusal === 'terminal_tab_pinned' ||
    refusal === 'tab_pinned'
  ) {
    return translate(
      'session.useCloseActions.closeFailedPinned',
      'Unpin this tab on your computer before closing it here.'
    )
  }
  if (isUnsavedDraftCloseError(error)) {
    return translate(
      'session.useCloseActions.closeFailedUnsavedDraft',
      'This tab has unsaved changes. Save or discard them before closing.'
    )
  }
  if (isTabNotFoundCloseError(error)) {
    return translate(
      'session.useCloseActions.closeFailedNotFound',
      'This tab is already closed or no longer exists.'
    )
  }
  return error?.code === 'runtime_unavailable'
    ? translate(
        'session.useCloseActions.closeFailedDesktopNotReady',
        "Couldn't close the tab. Orca on your computer is still loading. Try again in a moment."
      )
    : translate('session.useCloseActions.closeFailed', "Couldn't close the tab. Try again.")
}

export async function resolveUnsavedDraftClose(args: {
  readonly client: RpcClient
  readonly worktree: string
  readonly tabId: string
  readonly tabTitle?: string
  readonly isMarkdown: boolean
  readonly localDraft?: { readonly content: string; readonly baseVersion?: string }
}): Promise<'saved' | 'discard' | 'save-failed' | 'cancel'> {
  const choice = await promptUnsavedDraftCloseConfirm({ tabTitle: args.tabTitle })
  if (choice === 'cancel') {
    return 'cancel'
  }
  if (choice === 'discard') {
    return 'discard'
  }
  if (!args.isMarkdown) {
    return 'save-failed'
  }
  const saved = await saveMarkdownTabBeforeClose(
    args.client,
    args.worktree,
    args.tabId,
    args.localDraft
  )
  return saved ? 'saved' : 'save-failed'
}
