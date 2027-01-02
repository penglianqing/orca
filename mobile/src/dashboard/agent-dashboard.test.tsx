import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { RuntimeWorktreeAgentRow } from '#shared/worktree/catalog/runtime-worktree-contracts'
import { dispatchHardwareKeyboardShortcut } from '../platform/keyboard/hardware-keyboard'
import {
  buildAgentDashboardFromWorktrees,
  extractBotDashboardMetaFromPayload,
  extractBotNamesByWorktreeId,
  extractBotNeedsYouItemsFromPayload,
  extractDashboardWorktreesFromPayload
} from './agent-dashboard-model'
import {
  buildWorkspaceBoardFromWorktrees,
  extractWorkspaceStatusesFromPayload
} from './workspace-board-model'
import { AgentDashboardModal } from './AgentDashboardModal'

vi.mock('react-native', () => ({
  ActivityIndicator: (props: Record<string, unknown>) => createElement('ActivityIndicator', props),
  Modal: ({ visible, children }: { visible?: boolean; children?: unknown }) =>
    visible ? createElement('Modal', { visible }, children as never) : null,
  Platform: { OS: 'ios' },
  Pressable: (props: Record<string, unknown>) => createElement('Pressable', props),
  ScrollView: (props: Record<string, unknown>) => createElement('ScrollView', props),
  StyleSheet: { create: <T,>(s: T): T => s, hairlineWidth: 0.5 },
  Text: (props: Record<string, unknown>) => createElement('Text', props),
  View: (props: Record<string, unknown>) => createElement('View', props),
  useWindowDimensions: () => ({ width: 1024, height: 768 })
}))

vi.mock('lucide-react-native', () => ({
  AlertTriangle: (props: Record<string, unknown>) => createElement('AlertTriangle', props),
  ChevronDown: (props: Record<string, unknown>) => createElement('ChevronDown', props),
  GitBranch: (props: Record<string, unknown>) => createElement('GitBranch', props),
  Kanban: (props: Record<string, unknown>) => createElement('Kanban', props),
  LayoutDashboard: (props: Record<string, unknown>) => createElement('LayoutDashboard', props),
  RefreshCw: (props: Record<string, unknown>) => createElement('RefreshCw', props),
  X: (props: Record<string, unknown>) => createElement('X', props)
}))

vi.mock('../i18n/use-mobile-translation', () => ({
  useMobileTranslation: () => (_key: string, fallback: string, params?: Record<string, unknown>) =>
    params
      ? fallback.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(params[k] ?? ''))
      : fallback
}))

vi.mock('../theme/themed-styles', () => ({
  themedStyleSheet: (fn: (colors: Record<string, string>) => Record<string, unknown>) => fn({}),
  useThemedStyles: (s: Record<string, unknown>) => s
}))

vi.mock('../theme/use-mobile-color-scheme', () => ({
  useMobileColors: () => ({
    textPrimary: '#ffffff',
    textSecondary: '#c7c7cc',
    textMuted: '#8e8e93',
    statusGreen: '#34c759',
    statusAmber: '#ff9500',
    statusRed: '#ff3b30',
    accentBlue: '#007aff',
    onAccent: '#ffffff',
    bgBase: '#111113',
    bgRaised: '#1c1c1e',
    bgPanel: '#222226',
    borderSubtle: 'rgba(255,255,255,0.1)',
    translucentFill: 'rgba(255,255,255,0.08)'
  })
}))

function makeAgent(
  partial: Partial<RuntimeWorktreeAgentRow> & { paneKey: string }
): RuntimeWorktreeAgentRow {
  const now = 1_700_000_000_000
  return {
    parentPaneKey: null,
    state: 'idle',
    agentType: 'claude',
    prompt: '',
    taskTitle: null,
    displayName: null,
    lastAssistantMessage: null,
    toolName: null,
    toolInput: null,
    interrupted: false,
    stateStartedAt: now - 60_000,
    updatedAt: now - 60_000,
    ...partial
  }
}

describe('Dual-tab Agent Dashboard & Workspace Board (Build 9 Option B)', () => {
  const NOW = 1_700_000_000_000

  it('buckets agents into Needs you / Working / Done (with Failed badge) / Idle and derives status indicator', () => {
    const rawPs = {
      worktrees: [
        {
          worktreeId: 'wt-bot-1',
          displayName: 'folder',
          repo: 'bots',
          botHome: true,
          unread: true,
          agents: [
            makeAgent({
              paneKey: 'structured-agent-session-s1:main',
              state: 'waiting',
              conversationName: 'Release check',
              lastAssistantMessage: 'Approve build?'
            }),
            makeAgent({
              paneKey: 'structured-agent-session-s2:main',
              state: 'working',
              conversationName: 'Run tests'
            })
          ]
        },
        {
          worktreeId: 'wt-app',
          workspaceKind: 'git',
          workspaceStatus: 'in-progress',
          displayName: 'feature-ui',
          repo: 'orca',
          branch: 'feat/ui',
          lastActivityAt: NOW - 120_000,
          agents: [
            makeAgent({
              paneKey: 'structured-agent-session-s3:main',
              state: 'done',
              interrupted: true,
              conversationName: 'Broken lint'
            }),
            makeAgent({
              paneKey: 'structured-agent-session-s4:main',
              state: 'done',
              conversationName: 'Finished build'
            }),
            makeAgent({
              paneKey: 'structured-agent-session-s5:main',
              state: 'idle',
              conversationName: 'Dormant chat'
            })
          ]
        },
        {
          worktreeId: 'wt-folder',
          workspaceKind: 'folder-workspace',
          displayName: 'Notes Folder',
          repo: 'notes',
          branch: ''
        },
        {
          worktreeId: 'wt-archived',
          isArchived: true,
          displayName: 'Old',
          agents: [makeAgent({ paneKey: 'structured-agent-session-old:main', state: 'working' })]
        }
      ]
    }

    const worktrees = extractDashboardWorktreesFromPayload(rawPs)!
    const botNames = extractBotNamesByWorktreeId({
      bots: [{ folderWorkspaceId: 'wt-bot-1', name: 'Ops Bot' }]
    })
    const agents = buildAgentDashboardFromWorktrees({
      defaultHostId: 'host-1',
      worktrees,
      botNamesByWorktreeId: botNames,
      now: NOW
    })

    expect(agents.totalCount).toBe(5)
    expect(agents.counts).toEqual({ 'needs-you': 1, working: 1, done: 2, idle: 1 })
    expect(agents.indicator).toBe('needs-you')
    expect(agents.columns[0]?.cards[0]?.workspaceName).toBe('Ops Bot')
    expect(agents.columns[0]?.cards[0]?.sessionId).toBe('s1')
    // Failed card sorts first in Done column with isFailed = true
    const doneCards = agents.columns[2]?.cards ?? []
    expect(doneCards[0]?.isFailed).toBe(true)
    expect(doneCards[0]?.title).toBe('Broken lint')
    expect(doneCards[1]?.isFailed).toBe(false)

    // Workspace board skips bot homes & archived rows, defaults unset status to todo, marks folder read-only
    const customStatuses = extractWorkspaceStatusesFromPayload({
      settings: {
        workspaceStatuses: [
          { id: 'todo', label: 'Todo', color: 'neutral', icon: 'circle' },
          { id: 'in-progress', label: 'In progress', color: 'conductor-progress', icon: 'circle' },
          { id: 'in-review', label: 'In review', color: 'conductor-review', icon: 'circle' },
          { id: 'completed', label: 'Done', color: 'conductor-done', icon: 'circle' }
        ]
      }
    })!
    const wsBoard = buildWorkspaceBoardFromWorktrees({
      defaultHostId: 'host-1',
      worktrees,
      workspaceStatuses: customStatuses,
      botNamesByWorktreeId: botNames,
      now: NOW
    })

    expect(wsBoard.totalCount).toBe(2)
    expect(wsBoard.columns.map((c) => c.status.id)).toEqual([
      'todo',
      'in-progress',
      'in-review',
      'completed'
    ])
    const todoCol = wsBoard.columns.find((c) => c.status.id === 'todo')!
    expect(todoCol.cards[0]?.worktreeId).toBe('wt-folder')
    expect(todoCol.cards[0]?.canEditStatus).toBe(false)

    const inProgressCol = wsBoard.columns.find((c) => c.status.id === 'in-progress')!
    expect(inProgressCol.cards[0]?.worktreeId).toBe('wt-app')
    expect(inProgressCol.cards[0]?.canEditStatus).toBe(true)
  })

  it('switches between Agents and Workspace board tabs, selects cards, changes workspace status, and closes via Esc', () => {
    const worktrees = extractDashboardWorktreesFromPayload({
      worktrees: [
        {
          worktreeId: 'wt-1',
          workspaceKind: 'git',
          workspaceStatus: 'todo',
          displayName: 'Alpha',
          repo: 'orca',
          branch: 'feat/alpha',
          agents: [
            makeAgent({
              paneKey: 'structured-agent-session-a1:main',
              state: 'working',
              conversationName: 'Build Alpha'
            })
          ]
        }
      ]
    })!

    const summary = buildAgentDashboardFromWorktrees({
      defaultHostId: 'host-1',
      worktrees,
      now: NOW
    })
    const workspaceBoard = buildWorkspaceBoardFromWorktrees({
      defaultHostId: 'host-1',
      worktrees,
      now: NOW
    })

    const onSelectCard = vi.fn()
    const onSelectWorkspace = vi.fn()
    const onChangeWorkspaceStatus = vi.fn()
    const onClose = vi.fn()

    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(
        createElement(AgentDashboardModal, {
          visible: true,
          summary,
          workspaceBoard,
          refreshing: false,
          connected: true,
          onRefresh: vi.fn(),
          onSelectCard,
          onSelectWorkspace,
          onChangeWorkspaceStatus,
          onClose
        })
      )
    })

    // Default tab is Agents with all 4 columns rendered on wide layout
    expect(
      renderer.root.findAll(
        (n) => typeof n.type === 'string' && n.props.testID === 'agent-dashboard-column:working'
      ).length
    ).toBe(1)

    // Switch to Workspace board tab
    const wsTab = renderer.root.find(
      (n) => n.type === 'Pressable' && n.props.testID === 'board-modal-tab:workspaces'
    )
    act(() => {
      wsTab.props.onPress()
    })
    expect(
      renderer.root.findAll(
        (n) => typeof n.type === 'string' && n.props.testID === 'workspace-board-column:todo'
      ).length
    ).toBe(1)

    // Open status switcher on wt-1 and switch to in-progress
    const statusTrigger = renderer.root.find(
      (n) => n.type === 'Pressable' && n.props.testID === 'workspace-board-status-trigger:wt-1'
    )
    act(() => {
      statusTrigger.props.onPress({ stopPropagation: vi.fn() })
    })
    const optInProgress = renderer.root.find(
      (n) =>
        n.type === 'Pressable' &&
        n.props.testID === 'workspace-board-status-option:wt-1:in-progress'
    )
    act(() => {
      optInProgress.props.onPress({ stopPropagation: vi.fn() })
    })
    expect(onChangeWorkspaceStatus).toHaveBeenCalledTimes(1)
    expect(onChangeWorkspaceStatus.mock.calls[0]?.[1]).toBe('in-progress')

    // Tapping workspace card opens workspace and closes modal
    const wsCard = renderer.root.find(
      (n) => n.type === 'Pressable' && n.props.testID === 'workspace-board-card:wt-1'
    )
    act(() => {
      wsCard.props.onPress()
    })
    expect(onSelectWorkspace).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledTimes(1)

    // Esc also triggers onClose
    act(() => {
      dispatchHardwareKeyboardShortcut('escape')
    })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('aggregates Bot needs_you items into Needs you column with amber dot, bot-item:<uid> route, snooze filter, and fallback', () => {
    const botsPayload = {
      bots: [
        { id: 'bot-1', name: 'Release Bot', folderWorkspaceId: 'fw-1', chatSessionId: 'home-1' },
        { id: 'bot-2', name: 'Fallback Bot', folderWorkspaceId: 'fw-2', chatSessionId: 'home-2' }
      ],
      needsYou: { 'bot-1': 1, 'bot-2': 2 }
    }
    const { bots, needsYouCounts } = extractBotDashboardMetaFromPayload(botsPayload)
    expect(needsYouCounts).toEqual({ 'bot-1': 1, 'bot-2': 2 })

    const itemsPayload = {
      items: [
        {
          uid: 'item-uid-69',
          number: 69,
          title: 'Board jump verification',
          status: 'needs_you',
          question: { gist: 'Confirm build 12 rollout?' },
          snoozedUntil: null,
          lastActivityAt: NOW - 30_000,
          updatedAt: NOW - 30_000,
          createdAt: NOW - 60_000
        },
        {
          uid: 'item-uid-snoozed',
          number: 70,
          title: 'Snoozed item',
          status: 'needs_you',
          snoozedUntil: NOW + 60_000,
          lastActivityAt: NOW - 10_000
        },
        {
          uid: 'item-uid-done',
          number: 68,
          title: 'Closed item',
          status: 'done',
          lastActivityAt: NOW - 10_000
        }
      ]
    }
    const bot1Items = extractBotNeedsYouItemsFromPayload(itemsPayload, bots[0]!, NOW)
    expect(bot1Items).toHaveLength(1)
    expect(bot1Items[0]?.uid).toBe('item-uid-69')

    const summary = buildAgentDashboardFromWorktrees({
      defaultHostId: 'host-1',
      worktrees: [],
      botNeedsYouItems: bot1Items,
      botNeedsYouFallbacks: [
        { bot: bots[0]!, count: 1 },
        { bot: bots[1]!, count: 2 }
      ],
      now: NOW
    })

    expect(summary.counts['needs-you']).toBe(2)
    expect(summary.indicator).toBe('needs-you')
    const needsYouCards = summary.columns[0]?.cards ?? []
    const itemCard = needsYouCards.find((c) => c.paneKey === 'bot-item:item-uid-69')
    expect(itemCard).toBeDefined()
    expect(itemCard?.worktreeId).toBe('folder:fw-1')
    expect(itemCard?.workspaceName).toBe('Release Bot')
    expect(itemCard?.title).toBe('#69 Board jump verification')
    expect(itemCard?.statusText).toBe('Confirm build 12 rollout?')
    expect(itemCard?.itemKind).toBe('bot-item')
    expect(itemCard?.sessionId).toBeNull()

    // Bot 2 had no loaded item list yet -> fallback card opens items list
    const fallbackCard = needsYouCards.find((c) => c.botItem === 'list')
    expect(fallbackCard).toBeDefined()
    expect(fallbackCard?.worktreeId).toBe('folder:fw-2')
  })
})
