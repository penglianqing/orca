import { Platform } from 'react-native'
import type { AgentDashboardSummary } from '../dashboard/agent-dashboard-model'
import type { WorkspaceBoardSummary } from '../dashboard/workspace-board-model'
import type { Translate } from '../i18n/mobile-i18n'
import type { CompactQuotaSummary } from '../quota/compact-host-quota'
import type { CompatSessionModelCatalog } from './compat-model-options'

export type CompatContextSummary = {
  readonly sessionId: string
  readonly usedTokens: number | null
  readonly windowTokens: number | null
  readonly percentage: number | null
  readonly canCompact: boolean
  readonly compacting: boolean
  /** Human-readable current model (+ optional effort), e.g. `Gemini Neon (High)`. */
  readonly modelLabel?: string | null
  /** True when the session supports opening the model/options picker from this line. */
  readonly canSwitchModel?: boolean
  /** Live model & effort catalog from `agentSession.options` for zero-keyboard-flash switching. */
  readonly modelCatalog?: CompatSessionModelCatalog | null
}

export type CompatBuild8Config = {
  readonly enabled: '1' | '0'
  readonly colorScheme: 'dark' | 'light'
  readonly botHomeChatsJson: string
  readonly quotaJson: string
  readonly dashboardJson: string
  readonly workspaceBoardJson: string
  readonly contextJson: string
  readonly suppressCloseToastUntil: string
  readonly otherWorkspacesLabel: string
  readonly searchPlaceholder: string
  readonly showSidebarLabel: string
  readonly hideSidebarLabel: string
  readonly dismissDrawerLabel: string
  readonly quotaTitleLabel: string
  readonly quotaDetailTitleLabel: string
  readonly quotaEmptyLabel: string
  readonly quotaRefreshLabel: string
  readonly quotaOpenDetailsLabel: string
  readonly quotaCloseLabel: string
  readonly quotaResetsInTemplate: string
  readonly dashboardTitleLabel: string
  readonly dashboardOpenLabel: string
  readonly dashboardRefreshLabel: string
  readonly dashboardCloseLabel: string
  readonly dashboardEmptyLabel: string
  readonly dashboardWorkspaceEmptyLabel: string
  readonly dashboardBucketEmptyLabel: string
  readonly dashboardFailedBadgeLabel: string
  readonly dashboardChangeStatusLabel: string
  readonly dashboardAgentsTabLabel: string
  readonly dashboardWorkspacesTabLabel: string
  readonly dashboardNeedsYouLabel: string
  readonly dashboardWorkingLabel: string
  readonly dashboardDoneLabel: string
  readonly dashboardIdleLabel: string
  readonly contextTitleLabel: string
  readonly compactLabel: string
  readonly compactingLabel: string
  readonly switchModelLabel: string
  readonly modelSectionLabel: string
  readonly effortSectionLabel: string
  readonly doneLabel: string
}

export function resolveCompatBuild8Config(args: {
  readonly colorScheme: 'dark' | 'light'
  readonly botHomeChats: Readonly<Record<string, string>>
  readonly quota: CompactQuotaSummary
  readonly dashboard?: AgentDashboardSummary
  readonly workspaceBoard?: WorkspaceBoardSummary
  readonly context: CompatContextSummary | null
  readonly suppressCloseToastUntil: number
  readonly t: Translate
}): CompatBuild8Config | null {
  if (Platform.OS !== 'ios') {
    return null
  }
  const {
    colorScheme,
    botHomeChats,
    quota,
    dashboard,
    workspaceBoard,
    context,
    suppressCloseToastUntil,
    t
  } = args
  return {
    enabled: '1',
    colorScheme,
    botHomeChatsJson: JSON.stringify(botHomeChats),
    quotaJson: JSON.stringify(quota),
    dashboardJson: dashboard ? JSON.stringify(dashboard) : '',
    workspaceBoardJson: workspaceBoard ? JSON.stringify(workspaceBoard) : '',
    contextJson: context ? JSON.stringify(context) : '',
    suppressCloseToastUntil: String(suppressCloseToastUntil),
    otherWorkspacesLabel: t('session.sidebar.otherWorkspaces', 'Other workspaces'),
    searchPlaceholder: t('hostScreen.hostBottomBar.search', 'Search'),
    showSidebarLabel: t('session.header.showSidebar', 'Show sidebar'),
    hideSidebarLabel: t('hostScreen.header.hideSidebar', 'Hide sidebar'),
    dismissDrawerLabel: t('components.mountedBottomDrawer.dismissDrawer', 'Dismiss drawer'),
    quotaTitleLabel: t('sidebarQuota.title', 'Quota'),
    quotaDetailTitleLabel: t('sidebarQuota.detailTitle', 'Usage & Quota'),
    quotaEmptyLabel: t('sidebarQuota.empty', 'No quota data'),
    quotaRefreshLabel: t('sidebarQuota.refresh', 'Refresh quota'),
    quotaOpenDetailsLabel: t('sidebarQuota.openDetails', 'View quota details'),
    quotaCloseLabel: t('sidebarQuota.close', 'Close'),
    quotaResetsInTemplate: t('sidebarQuota.resetsIn', 'resets {{time}}'),
    dashboardTitleLabel: t('agentDashboard.title', 'Agent Dashboard'),
    dashboardOpenLabel: t('agentDashboard.openLabel', 'Boards (Agents & Workspaces)'),
    dashboardRefreshLabel: t('agentDashboard.refresh', 'Refresh'),
    dashboardCloseLabel: t('agentDashboard.close', 'Close'),
    dashboardEmptyLabel: t('agentDashboard.empty', 'No agents'),
    dashboardWorkspaceEmptyLabel: t('agentDashboard.workspaceEmpty', 'No workspaces'),
    dashboardBucketEmptyLabel: t('agentDashboard.bucketEmpty', 'None'),
    dashboardFailedBadgeLabel: t('agentDashboard.failedBadge', 'Failed'),
    dashboardChangeStatusLabel: t('agentDashboard.changeStatus', 'Change status'),
    dashboardAgentsTabLabel: t('agentDashboard.tabs.agents', 'Agents'),
    dashboardWorkspacesTabLabel: t('agentDashboard.tabs.workspaces', 'Workspace board'),
    dashboardNeedsYouLabel: t('agentDashboard.buckets.needsYou', 'Needs you'),
    dashboardWorkingLabel: t('agentDashboard.buckets.working', 'Working'),
    dashboardDoneLabel: t('agentDashboard.buckets.done', 'Done'),
    dashboardIdleLabel: t('agentDashboard.buckets.idle', 'Idle'),
    contextTitleLabel: t('chat.contextUsage.title', 'Context'),
    compactLabel: t('chat.contextUsage.compact', 'Compact'),
    compactingLabel: t('chat.contextUsage.compacting', 'Compacting…'),
    switchModelLabel: t('chat.contextUsage.switchModel', 'Switch model'),
    modelSectionLabel: t('chat.sessionOptions.model', 'Model'),
    effortSectionLabel: t('chat.sessionOptions.reasoningEffort', 'Reasoning effort'),
    doneLabel: t('common.done', 'Done')
  }
}
