import type { Translate } from '../i18n/mobile-i18n'
import type { MobileVncWorkspaceScope } from './mobile-vnc-storage'

export type CompatVncWorkspace = MobileVncWorkspaceScope & {
  readonly workspaceName: string
}

export type CompatVncBoundWorkspace = {
  readonly key: string
  readonly hostId: string
  readonly executionHost: string
  readonly worktreeId: string
  readonly hostLabel: string
}

export type CompatVncConfig = {
  readonly enabled: '1' | '0'
  readonly inSession: '1' | '0'
  readonly hostId: string
  readonly activeWorkspaceKey: string
  readonly boundWorkspacesJson: string
  readonly newTabTitle: string
  readonly browserLabel: string
  readonly terminalLabel: string
  readonly vncLabel: string
  readonly moreActionsLabel: string
  readonly oneTabLabel: string
  readonly tabCountPrefix: string
  readonly tabCountSuffix: string
  readonly closeTabPrefix: string
  readonly closeTabSuffix: string
  readonly closeVncLabel: string
  readonly dismissDrawerLabel: string
  readonly backToPrefix: string
  readonly backToSuffix: string
  readonly vncOpen: '1' | '0'
  readonly vncActive: '1' | '0'
  readonly boundHostLabel: string
  readonly workspaceName: string
}

const COUNT_SENTINEL = 987654
const TITLE_SENTINEL = '__ORCA_TITLE__'

function splitTemplate(
  rendered: string,
  sentinel: string
): { readonly prefix: string; readonly suffix: string } {
  const index = rendered.indexOf(sentinel)
  if (index === -1) {
    return { prefix: rendered, suffix: '' }
  }
  return {
    prefix: rendered.slice(0, index),
    suffix: rendered.slice(index + sentinel.length)
  }
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/**
 * Parse the active session workspace scope from a web-shell route pathname/href
 * (`/h/<hostId>/session/<worktreeId>?executionHost=...&name=...`).
 * Returns `null` when not on a workspace session screen.
 */
export function parseCompatVncWorkspaceFromHref(
  href: string | null | undefined,
  fallbackHostId: string,
  fallbackParams?: Readonly<Record<string, string | undefined>>
): CompatVncWorkspace | null {
  if (!href) {
    return null
  }
  let pathname = href
  let searchParams: URLSearchParams | null = null
  try {
    const parsed = new URL(href, 'https://orca.local')
    pathname = parsed.pathname
    searchParams = parsed.searchParams
  } catch {
    const qIdx = href.indexOf('?')
    if (qIdx !== -1) {
      pathname = href.slice(0, qIdx)
      searchParams = new URLSearchParams(href.slice(qIdx + 1))
    }
  }

  const match = /^\/h\/([^/]+)\/session\/([^/]+)/.exec(pathname)
  if (!match) {
    return null
  }

  const hostId = safeDecode(match[1]) || fallbackHostId
  const worktreeId = safeDecode(match[2])
  if (!hostId || !worktreeId) {
    return null
  }

  const executionHostRaw =
    searchParams?.get('executionHost') ?? fallbackParams?.executionHost ?? undefined
  const executionHost =
    executionHostRaw && executionHostRaw.trim().length > 0 ? executionHostRaw.trim() : undefined

  const workspaceName =
    searchParams?.get('name')?.trim() || fallbackParams?.name?.trim() || ''

  return {
    hostId,
    executionHost,
    worktreeId,
    workspaceName
  }
}

export function hasCompatVncPaneKey(href: string | null | undefined): boolean {
  if (!href) {
    return false
  }
  try {
    const parsed = new URL(href, 'https://orca.local')
    const paneKey = parsed.searchParams.get('paneKey')
    return Boolean(paneKey && paneKey.trim().length > 0)
  } catch {
    return /[?&]paneKey=[^&]+/.test(href)
  }
}

export function resolveCompatVncConfig(args: {
  readonly enabled: boolean
  readonly inSession?: boolean
  readonly hostId?: string
  readonly activeWorkspaceKey?: string | null
  readonly boundWorkspaces?: readonly CompatVncBoundWorkspace[]
  readonly vncOpen: boolean
  readonly vncActive: boolean
  readonly boundHostLabel: string | null
  readonly workspaceName: string
  readonly t: Translate
}): CompatVncConfig {
  const tabCountParts = splitTemplate(
    args.t('session.tabBar.tabCount', '{{count}} tabs', { count: COUNT_SENTINEL }),
    String(COUNT_SENTINEL)
  )
  const closeTabParts = splitTemplate(
    args.t('session.tabsSheet.closeTab', 'Close {{title}}', { title: TITLE_SENTINEL }),
    TITLE_SENTINEL
  )
  const backToParts = splitTemplate(
    args.t('session.sidebar.backTo', 'Back to {{title}}', { title: TITLE_SENTINEL }),
    TITLE_SENTINEL
  )
  const vncLabel = args.t('session.sheets.vnc', 'VNC')
  const boundWorkspaces = args.boundWorkspaces ?? []
  const inSession = args.inSession ?? args.enabled
  const enabled = args.enabled || boundWorkspaces.length > 0

  return {
    enabled: enabled ? '1' : '0',
    inSession: inSession ? '1' : '0',
    hostId: args.hostId ?? '',
    activeWorkspaceKey: args.activeWorkspaceKey ?? '',
    boundWorkspacesJson: JSON.stringify(boundWorkspaces),
    newTabTitle: args.t('session.sheets.newTab', 'New tab'),
    browserLabel: args.t('session.sheets.browser', 'Browser'),
    terminalLabel: args.t('session.sheets.terminal', 'Terminal'),
    vncLabel,
    moreActionsLabel: args.t('session.header.moreActions', 'More session actions'),
    oneTabLabel: args.t('session.tabBar.oneTab', '1 tab'),
    tabCountPrefix: tabCountParts.prefix,
    tabCountSuffix: tabCountParts.suffix,
    closeTabPrefix: closeTabParts.prefix,
    closeTabSuffix: closeTabParts.suffix,
    closeVncLabel: args.t('session.tabsSheet.closeTab', 'Close {{title}}', { title: vncLabel }),
    dismissDrawerLabel: args.t('components.mountedBottomDrawer.dismissDrawer', 'Dismiss drawer'),
    backToPrefix: backToParts.prefix,
    backToSuffix: backToParts.suffix,
    vncOpen: args.vncOpen ? '1' : '0',
    vncActive: args.vncActive ? '1' : '0',
    boundHostLabel: args.boundHostLabel ?? '',
    workspaceName: args.workspaceName
  }
}
