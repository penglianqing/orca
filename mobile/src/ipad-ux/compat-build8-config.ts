import { Platform } from 'react-native'
import type { Translate } from '../i18n/mobile-i18n'
import type { CompactQuotaSummary } from '../quota/compact-host-quota'

export type CompatContextSummary = {
  readonly sessionId: string
  readonly usedTokens: number | null
  readonly windowTokens: number | null
  readonly percentage: number | null
  readonly canCompact: boolean
  readonly compacting: boolean
}

export type CompatBuild8Config = {
  readonly enabled: '1' | '0'
  readonly colorScheme: 'dark' | 'light'
  readonly botHomeChatsJson: string
  readonly quotaJson: string
  readonly contextJson: string
  readonly suppressCloseToastUntil: string
  readonly otherWorkspacesLabel: string
  readonly searchPlaceholder: string
  readonly showSidebarLabel: string
  readonly hideSidebarLabel: string
  readonly dismissDrawerLabel: string
  readonly quotaTitleLabel: string
  readonly quotaEmptyLabel: string
  readonly quotaRefreshLabel: string
  readonly contextTitleLabel: string
  readonly compactLabel: string
  readonly compactingLabel: string
}

export function resolveCompatBuild8Config(args: {
  readonly colorScheme: 'dark' | 'light'
  readonly botHomeChats: Readonly<Record<string, string>>
  readonly quota: CompactQuotaSummary
  readonly context: CompatContextSummary | null
  readonly suppressCloseToastUntil: number
  readonly t: Translate
}): CompatBuild8Config | null {
  if (Platform.OS !== 'ios') {
    return null
  }
  const { colorScheme, botHomeChats, quota, context, suppressCloseToastUntil, t } = args
  return {
    enabled: '1',
    colorScheme,
    botHomeChatsJson: JSON.stringify(botHomeChats),
    quotaJson: JSON.stringify(quota),
    contextJson: context ? JSON.stringify(context) : '',
    suppressCloseToastUntil: String(suppressCloseToastUntil),
    otherWorkspacesLabel: t('session.sidebar.otherWorkspaces', 'Other workspaces'),
    searchPlaceholder: t('hostScreen.hostBottomBar.search', 'Search'),
    showSidebarLabel: t('session.header.showSidebar', 'Show sidebar'),
    hideSidebarLabel: t('hostScreen.header.hideSidebar', 'Hide sidebar'),
    dismissDrawerLabel: t('components.mountedBottomDrawer.dismissDrawer', 'Dismiss drawer'),
    quotaTitleLabel: t('sidebarQuota.title', 'Quota'),
    quotaEmptyLabel: t('sidebarQuota.empty', 'No quota data'),
    quotaRefreshLabel: t('sidebarQuota.refresh', 'Refresh quota'),
    contextTitleLabel: t('chat.contextUsage.title', 'Context'),
    compactLabel: t('chat.contextUsage.compact', 'Compact'),
    compactingLabel: t('chat.contextUsage.compacting', 'Compacting…')
  }
}
