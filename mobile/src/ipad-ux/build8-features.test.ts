import { describe, expect, it, vi } from 'vitest'
import { Alert } from 'react-native'
import { chatPaneKey } from '#shared/agent-session/view/chat-pane-address'
import type { AccountsSnapshot } from '../accounts/accounts-snapshot'
import {
  extractAgentSessionIdFromPaneKey,
  extractBotHomeChatMap,
  extractCompactSupportFromPayload,
  extractCompactingStateFromPayload,
  extractContextUsageFromPayload,
  extractSessionModelFromPayload,
  extractWorktreeIdFromPathname,
  parseSessionHref,
  rewriteBotMainRowRouteHref
} from './build8-context-tap'
import { formatCompactResetCountdown, selectCompactHostQuota } from '../quota/compact-host-quota'
import {
  extractRuntimeFenceFromPayload,
  extractSessionModelCatalogFromPayload
} from './compat-model-options'
import {
  isTabNotFoundCloseError,
  isUnsavedDraftCloseError,
  promptUnsavedDraftCloseConfirm,
  saveMarkdownTabBeforeClose
} from '../session/tabs/unsaved-draft-close-confirm'
import { closeFailureMessage } from '../session/tabs/use-mobile-session-close-actions'
import { formatCompactContextReadout } from '../session/native-chat/composer/commands/MobileNativeChatContextUsage'

vi.mock('react-native', () => ({
  Alert: { alert: vi.fn() },
  Keyboard: { dismiss: vi.fn() },
  Platform: { OS: 'ios', select: (spec: Record<string, unknown>) => spec.ios ?? spec.default },
  ActivityIndicator: 'ActivityIndicator',
  Pressable: 'Pressable',
  StyleSheet: { create: <T>(s: T): T => s, hairlineWidth: 0.5 },
  Text: 'Text',
  View: 'View'
}))

const t = (_key: string, fallback: string, params?: Record<string, unknown>): string => {
  if (!params) {
    return fallback
  }
  return fallback.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(params[k] ?? ''))
}

describe('Build 8 P0-1: Bot main row -> Home Chat mapping & route rewrite', () => {
  it('extracts folderWorkspaceId -> chatSessionId and ignores bots without chatSessionId', () => {
    const map = extractBotHomeChatMap({
      bots: [
        { id: 'bot-a', folderWorkspaceId: 'wt-bot-a', chatSessionId: 'sess-home-a' },
        { id: 'bot-b', workspaceId: 'wt-bot-b', chatSessionId: '' },
        { id: 'bot-c', homeWorktreeId: 'wt-bot-c', chatSessionId: 'sess-home-c' }
      ]
    })
    expect(map).toEqual({
      'wt-bot-a': 'sess-home-a',
      'folder:wt-bot-a': 'sess-home-a',
      'wt-bot-c': 'sess-home-c',
      'folder:wt-bot-c': 'sess-home-c'
    })
  })

  it('rewrites paneKey to Home Chat on main row click, preserves child row clicks & non-bot workspaces', () => {
    const map = { 'wt-bot-a': 'sess-home-a' }
    const expectedHomePane = chatPaneKey('sess-home-a')
    const sideHref = '/h/h1/session/wt-bot-a?paneKey=agent-session%3Asess-side-9'

    // Main row click rewrites to canonical Home Chat chatPaneKey
    expect(rewriteBotMainRowRouteHref(sideHref, map, true)).toBe(
      `/h/h1/session/wt-bot-a?paneKey=${encodeURIComponent(expectedHomePane)}`
    )
    // Expanded child row click stays on side chat
    expect(rewriteBotMainRowRouteHref(sideHref, map, false)).toBe(sideHref)
    // Regular workspace stays untouched
    const normalHref = '/h/h1/session/wt-regular?paneKey=agent-session%3Asess-1'
    expect(rewriteBotMainRowRouteHref(normalHref, map, true)).toBe(normalHref)

    // Pathname and canonical paneKey parsing
    expect(extractWorktreeIdFromPathname('/h/h1/session/wt-bot-a')).toBe('wt-bot-a')
    expect(extractAgentSessionIdFromPaneKey(expectedHomePane)).toBe('sess-home-a')
    expect(
      parseSessionHref(`/h/h1/session/wt-bot-a?paneKey=${encodeURIComponent(expectedHomePane)}`)
    ).toEqual({
      worktreeId: 'wt-bot-a',
      paneKey: expectedHomePane,
      agentSessionId: 'sess-home-a'
    })
  })
})

describe('Build 8 P0-3: Unsaved draft close confirmation & exact error messages', () => {
  it('classifies editor_tab_has_unsaved_draft and session_tab_not_found distinctly', () => {
    const unsavedErr = { code: 'runtime_error', message: 'editor_tab_has_unsaved_draft' }
    const notFoundErr = { code: 'runtime_error', message: 'session_tab_not_found' }
    expect(isUnsavedDraftCloseError(unsavedErr)).toBe(true)
    expect(isTabNotFoundCloseError(notFoundErr)).toBe(true)
    expect(closeFailureMessage(unsavedErr)).toContain('unsaved')
    expect(closeFailureMessage(notFoundErr)).toContain('already closed')
  })

  it('presents 3 options (Save & Close, Discard & Close, Cancel) before force closing', async () => {
    const alertSpy = vi.mocked(Alert.alert)
    alertSpy.mockImplementation((_title, _msg, buttons) => {
      expect(buttons?.length).toBe(3)
      buttons?.[1]?.onPress?.()
    })
    const choice = await promptUnsavedDraftCloseConfirm({ tabTitle: 'notes.md' })
    expect(choice).toBe('discard')
  })

  it('saves editable markdown tab via markdown.saveTab before closing', async () => {
    const sendRequest = vi.fn(async (method: string) => {
      if (method === 'markdown.readTab') {
        return {
          ok: true,
          result: { content: '# Hello', version: 'v1', isDirty: true, editable: true }
        }
      }
      return {
        ok: true,
        result: { content: '# Hello', version: 'v2', isDirty: false, editable: true }
      }
    })
    const ok = await saveMarkdownTabBeforeClose({ sendRequest } as never, 'id:wt-1', 'tab-md-1')
    expect(ok).toBe(true)
    expect(sendRequest).toHaveBeenCalledWith('markdown.saveTab', {
      worktree: 'id:wt-1',
      tabId: 'tab-md-1',
      baseVersion: 'v1',
      content: '# Hello'
    })
  })
})

describe('Build 8 P0-4: Compact host quota summary', () => {
  it('formats reset countdowns cleanly', () => {
    const now = 1_700_000_000_000
    expect(formatCompactResetCountdown(now + 45 * 60_000, now)).toBe('45m')
    expect(formatCompactResetCountdown(now + (3 * 60 + 15) * 60_000, now)).toBe('3h15m')
    expect(formatCompactResetCountdown(now + (2 * 24 + 5) * 60 * 60_000, now)).toBe('2d5h')
    expect(formatCompactResetCountdown(now - 1000, now)).toBeNull()
  })

  it('extracts remaining % for Antigravity, Claude, and Codex without leaking emails', () => {
    const now = 1_700_000_000_000
    const snapshot = {
      claude: { accounts: [], activeAccountId: null },
      codex: { accounts: [], activeAccountId: null },
      rateLimits: {
        claudeTarget: { runtime: 'host', wslDistro: null },
        codexTarget: { runtime: 'host', wslDistro: null },
        antigravityTarget: { runtime: 'host', wslDistro: null },
        inactiveClaudeAccounts: [],
        inactiveCodexAccounts: [],
        antigravity: {
          provider: 'antigravity',
          status: 'ok',
          session: {
            usedPercent: 18,
            windowMinutes: 300,
            resetsAt: now + 2 * 60 * 60_000,
            resetDescription: null
          },
          weekly: {
            usedPercent: 32,
            windowMinutes: 10080,
            resetsAt: now + 4 * 24 * 60 * 60_000,
            resetDescription: null
          },
          updatedAt: now
        },
        claude: {
          provider: 'claude',
          status: 'ok',
          session: {
            usedPercent: 25,
            windowMinutes: 300,
            resetsAt: now + 90 * 60_000,
            resetDescription: null
          },
          weekly: { usedPercent: 40, windowMinutes: 10080, resetsAt: null, resetDescription: null },
          updatedAt: now
        },
        codex: {
          provider: 'codex',
          status: 'ok',
          session: { usedPercent: 85, windowMinutes: 300, resetsAt: null, resetDescription: null },
          weekly: null,
          updatedAt: now
        }
      }
    } as unknown as AccountsSnapshot

    const summary = selectCompactHostQuota(snapshot, now, t)
    // Desktop worst-first sorting: Codex (85% used) -> Claude (40% used) -> AGY (32% used)
    expect(summary.providers.map((p) => p.shortName)).toEqual(['Codex', 'Claude', 'AGY'])
    // Each provider computes its tightest primary headline matching desktop (`68% wk`, `15% 5h`, etc.)
    const agy = summary.providers.find((p) => p.id === 'antigravity')!
    expect(agy.headline).toMatchObject({
      remainingPercent: 68,
      usedPercent: 32,
      windowTag: 'wk'
    })
    expect(agy.windows[0]).toMatchObject({
      label: '5h',
      remainingPercent: 82,
      resetLabel: '2h'
    })
    expect(summary.providers.find((p) => p.id === 'claude')?.headline.remainingPercent).toBe(60)
    expect(summary.providers.find((p) => p.id === 'codex')?.headline.remainingPercent).toBe(15)
    expect(JSON.stringify(summary)).not.toContain('@')
  })

  it('prefers weekly (7d) headline over tighter 5h window and extracts live model catalog & runtimeFence', () => {
    const now = 1_700_000_000_000
    const snapshot = {
      claude: { accounts: [], activeAccountId: null },
      codex: { accounts: [], activeAccountId: null },
      rateLimits: {
        claudeTarget: { runtime: 'host', wslDistro: null },
        codexTarget: { runtime: 'host', wslDistro: null },
        antigravityTarget: { runtime: 'host', wslDistro: null },
        inactiveClaudeAccounts: [],
        inactiveCodexAccounts: [],
        antigravity: {
          provider: 'antigravity',
          status: 'ok',
          // 5h is tighter (71% left) than 7d (75% left), but Build 10 prefers weekly 7d for headline!
          session: { usedPercent: 29, windowMinutes: 300, resetsAt: null, resetDescription: null },
          weekly: { usedPercent: 25, windowMinutes: 10080, resetsAt: null, resetDescription: null },
          updatedAt: now
        }
      }
    } as unknown as AccountsSnapshot

    const summary = selectCompactHostQuota(snapshot, now, t)
    expect(summary.providers[0]?.headline.remainingPercent).toBe(75)
    expect(summary.providers[0]?.headline.windowTag).toBe('wk')

    const catalog = extractSessionModelCatalogFromPayload({
      agent: 'antigravity',
      current: { model: 'gemini-4-neon', effort: 'high' },
      models: [
        {
          id: 'gemini-4-neon',
          label: 'Antigravity · Gemini Neon',
          efforts: [
            { value: 'medium', label: 'Medium' },
            { value: 'high', label: 'High' }
          ]
        },
        { id: 'hidden-model', label: 'Hidden', hidden: true, efforts: [] }
      ]
    })
    expect(catalog).toEqual({
      agentLabel: 'Antigravity',
      currentModelId: 'gemini-4-neon',
      currentEffortId: 'high',
      models: [
        {
          id: 'gemini-4-neon',
          label: 'Gemini Neon',
          efforts: [
            { id: 'medium', label: 'Medium' },
            { id: 'high', label: 'High' }
          ]
        }
      ]
    })
    expect(extractRuntimeFenceFromPayload({ record: { lease: { runtimeFence: 4 } } })).toBe(4)
  })

  it('gracefully returns empty providers when snapshot is null', () => {
    expect(selectCompactHostQuota(null, Date.now(), t)).toEqual({
      providers: [],
      updatedAt: null
    })
  })
})

describe('Build 8 P0-5: Context usage extraction & formatting', () => {
  it('formats token counts + percentage when available and falls back to % when tokens are null', () => {
    expect(
      formatCompactContextReadout(
        {
          usedTokens: 183_000,
          windowTokens: 1_000_000,
          percentage: 18.3,
          estimated: false,
          rows: []
        },
        t
      )
    ).toBe('183k / 1M · 18%')

    expect(
      formatCompactContextReadout(
        {
          usedTokens: null,
          windowTokens: null,
          percentage: 42,
          estimated: true,
          rows: []
        },
        t
      )
    ).toBe('42% used')
  })

  it('extracts context usage, compacting status, and compact support from host payloads', () => {
    // Legacy flat shape
    expect(
      extractContextUsageFromPayload({
        page: {
          contextUsage: { usedTokens: 120_000, windowTokens: 200_000, percentage: 60 }
        }
      })
    ).toEqual({ usedTokens: 120_000, windowTokens: 200_000, percentage: 60 })

    // 1.4.330 structured agentSession.options estimate shape
    expect(
      extractContextUsageFromPayload({
        contextUsage: {
          current: {
            used: {
              kind: 'estimate',
              usage: { inputTokens: 100_000, cacheReadTokens: 80_000, outputTokens: 3_000 }
            },
            window: { tokens: 1_000_000 }
          }
        }
      })
    ).toEqual({ usedTokens: 183_000, windowTokens: 1_000_000, percentage: 18 })

    // 1.4.330 structured report shape inside history items
    expect(
      extractContextUsageFromPayload({
        items: [
          {
            body: {
              contextUsage: {
                used: { kind: 'report', usedTokens: 45_000, windowTokens: 200_000, percentage: 23 }
              }
            }
          }
        ]
      })
    ).toEqual({ usedTokens: 45_000, windowTokens: 200_000, percentage: 23 })

    expect(extractCompactingStateFromPayload({ activity: 'Compacting the conversation' })).toBe(
      true
    )
    expect(extractCompactingStateFromPayload({ type: 'compaction' })).toBe(false)
    expect(extractCompactSupportFromPayload({ conversationCommands: ['compact', 'clear'] })).toBe(
      true
    )
    expect(extractCompactSupportFromPayload({ conversationCommands: ['clear'] })).toBe(false)
  })

  it('extracts human-readable current model and effort from agentSession.options without exposing raw IDs', () => {
    expect(
      extractSessionModelFromPayload({
        models: [
          {
            id: 'gemini-4-neon',
            label: 'Google · Gemini Neon',
            efforts: [{ value: 'high', label: 'High' }]
          },
          { id: 'gpt-5.4', label: 'GPT-5.4', efforts: [] }
        ],
        current: { model: 'gemini-4-neon', effort: 'high' }
      })
    ).toEqual({
      modelLabel: 'Gemini Neon',
      effortLabel: 'High',
      displayLabel: 'Gemini Neon (High)',
      canSwitch: true
    })

    // Unknown raw model ID not in catalog must NOT leak raw slug
    expect(
      extractSessionModelFromPayload({
        models: [{ id: 'gpt-5.4', label: 'GPT-5.4' }],
        current: { model: 'internal-unmapped-slug-v9' }
      })
    ).toBeNull()
  })
})
