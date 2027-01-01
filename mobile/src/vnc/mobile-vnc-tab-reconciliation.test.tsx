import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveActiveSessionTab } from '../session/tabs/active-session-tab'
import { hostListedTabs } from '../session/tabs/unlisted-created-tab'
import type { MobileSessionTab } from '../session/tabs/mobile-session-tabs'
import { useMobileSessionTabSwitching } from '../session/tabs/use-mobile-session-tab-switching'
import { useMobileSessionCloseActions } from '../session/tabs/use-mobile-session-close-actions'
import {
  getOpenMobileVncUrl,
  readMobileVncUrl,
  resetOpenMobileVncTabsForTests,
  saveMobileVncUrl,
  setOpenMobileVncUrl
} from './mobile-vnc-storage'
import {
  createMobileLocalVncTab,
  mergeOpenLocalVncTab,
  mobileLocalVncTabId
} from './mobile-vnc-tab'

const activateMobileSessionTabMock = vi.hoisted(() => vi.fn())
const sessionTabCloseRequestMock = vi.hoisted(() => vi.fn())
const asyncStore = vi.hoisted(() => new Map<string, string>())

vi.mock('react-native', () => ({
  Keyboard: { dismiss: vi.fn() },
  Platform: { OS: 'ios', select: (spec: Record<string, unknown>) => spec.ios ?? spec.default }
}))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => asyncStore.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      asyncStore.set(key, value)
    },
    removeItem: async (key: string) => {
      asyncStore.delete(key)
    }
  }
}))

vi.mock('../session/tabs/mobile-session-tab-activation', () => ({
  activateMobileSessionTab: activateMobileSessionTabMock
}))

vi.mock('../session/tabs/mobile-session-tab-write-operations', () => ({
  sessionTabClose: {
    request: sessionTabCloseRequestMock,
    interpret: vi.fn()
  }
}))

vi.mock('../query/host-mutation', () => ({
  defineHostMutation: <T,>(spec: T) => spec,
  useHostMutation: () => ({ mutate: vi.fn(), blockedOffline: false })
}))

vi.mock('../worktree/execution-hosts/use-route-capability', () => ({
  useOptionalRouteCapability: () => false
}))

function terminalTab(id: string, isActive = false): MobileSessionTab {
  return {
    type: 'terminal',
    id,
    title: id,
    terminal: `term-${id}`,
    isActive
  }
}

describe('local VNC tab reconciliation and host RPC isolation', () => {
  beforeEach(() => {
    asyncStore.clear()
    resetOpenMobileVncTabsForTests()
    activateMobileSessionTabMock.mockReset()
    sessionTabCloseRequestMock.mockReset()
  })

  it('preserves open and active local VNC tab across periodic host snapshots', () => {
    const worktreeId = 'wt-mac'
    const hostSnapshotTabs: MobileSessionTab[] = [
      terminalTab('term-1', true),
      terminalTab('term-2', false)
    ]
    const vncTab = createMobileLocalVncTab(worktreeId, 'https://vnc.example.com/?view=deep-connect')

    const merged = mergeOpenLocalVncTab(hostSnapshotTabs, vncTab)
    expect(merged.map((tab) => tab.id)).toEqual([
      'term-1',
      'term-2',
      mobileLocalVncTabId(worktreeId)
    ])

    // Host snapshots must not kick the user off an actively viewed local VNC tab.
    const resolved = resolveActiveSessionTab(merged, {
      pendingActiveSessionTabId: null,
      selectedSessionTabId: vncTab.id
    })
    expect(resolved.activeTab?.id).toBe(vncTab.id)
    expect(resolved.selectionSource).toBe('selected-tab')

    // Host caches and recovery helpers must exclude client-only local VNC tabs.
    expect(hostListedTabs(merged, null).map((tab) => tab.id)).toEqual(['term-1', 'term-2'])
  })

  it('switches to local VNC with zero host activate RPCs and clears local selection on switch away', () => {
    const worktreeId = 'wt-mac'
    const term1 = terminalTab('term-1', true)
    const vncTab = createMobileLocalVncTab(worktreeId, 'https://vnc.example.com/desktop')
    const sessionTabs: MobileSessionTab[] = [term1, vncTab]

    let activeSessionTabId: string | null = 'term-1'
    const activeSessionTabIdRef = { current: 'term-1' as string | null }
    const selectedSessionTabIdRef = { current: 'term-1' as string | null }
    const activeHandleRef = { current: 'term-term-1' as string | null }
    const activeSessionTabTypeRef = { current: 'terminal' as MobileSessionTab['type'] | null }
    const pendingSelectionRef = { current: null as unknown }
    const unsubscribeTerminal = vi.fn()
    const subscribeToTerminal = vi.fn()
    const setActiveHandle = vi.fn((next: string | null) => {
      activeHandleRef.current = next
    })
    const setActiveSessionTabId = vi.fn((next: string | null) => {
      activeSessionTabId = next
      activeSessionTabIdRef.current = next
    })

    activateMobileSessionTabMock.mockResolvedValue({ ok: true, result: {} })

    let api!: ReturnType<typeof useMobileSessionTabSwitching>
    function Harness() {
      api = useMobileSessionTabSwitching({
        route: { hostId: 'host-1', worktreeId },
        connection: { client: { getState: () => 'connected' } },
        tabState: {
          sessionTabs,
          activeSessionTabId,
          setActiveHandle,
          setActiveSessionTabId,
          activeSessionTabIdRef,
          selectedSessionTabIdRef,
          tabSwitchSeqRef: { current: 0 }
        },
        documents: { markdownDocs: new Map(), fileDocs: new Map() },
        creation: { pendingTab: null, setPendingTab: vi.fn() },
        panes: {
          setSplitTerminalHandles: vi.fn(),
          visibleTerminalHandlesRef: { current: [] }
        },
        streams: {
          terminalUnsubsRef: { current: new Map() },
          subscribingHandlesRef: { current: new Set() },
          terminalDiagnosticsRef: { current: { tabSwitch: vi.fn() } }
        },
        selection: {
          activeHandleRef,
          pendingBrowserFocusPageIdRef: { current: null },
          linkTabRef: { current: { pageId: null, onShow: null } },
          activeSessionTabTypeRef,
          pendingSelectionRef,
          switchSessionTabRef: { current: null }
        },
        feedback: { showToast: vi.fn() },
        subscriptions: {
          awaitingInitialRouteOpenRef: { current: false },
          unsubscribeTerminal
        },
        terminalSubscriber: { subscribeToTerminal },
        tabApplication: { orphanedMarkdownTabIdsRef: { current: new Set() } },
        documentReaders: { readMarkdownTab: vi.fn(), readFileTab: vi.fn() },
        tabReconciliation: { fetchSessionTabs: vi.fn() }
      } as never)
      return null
    }

    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(<Harness />)
    })

    act(() => {
      api.switchSessionTab(vncTab)
    })

    expect(activateMobileSessionTabMock).not.toHaveBeenCalled()
    expect(activeSessionTabId).toBe(vncTab.id)
    expect(selectedSessionTabIdRef.current).toBe(vncTab.id)
    expect(activeSessionTabTypeRef.current).toBe('local-vnc')
    expect(activeHandleRef.current).toBeNull()
    expect(unsubscribeTerminal).toHaveBeenCalledWith('term-term-1')

    // Re-render with updated activeSessionTabId then switch away to terminal tab.
    act(() => {
      renderer.update(<Harness />)
    })
    act(() => {
      api.switchSessionTab(term1)
    })

    expect(selectedSessionTabIdRef.current).toBeNull()
    expect(activeSessionTabId).toBe('term-1')
    expect(activateMobileSessionTabMock).toHaveBeenCalledTimes(1)
    expect(subscribeToTerminal).toHaveBeenCalledWith('term-term-1', { intent: 'user' })
    act(() => {
      renderer.unmount()
    })
  })

  it('closes local VNC locally with zero host RPCs and preserves the saved URL binding', async () => {
    const scope = { hostId: 'host-1', worktreeId: 'wt-mac' }
    const savedUrl = 'https://vnc.example.com:33000/?view=deep-connect'
    await saveMobileVncUrl(scope, savedUrl)
    setOpenMobileVncUrl(scope, savedUrl)

    const term1 = terminalTab('term-1', false)
    const vncTab = createMobileLocalVncTab(scope.worktreeId, savedUrl, true)
    const sessionTabsRef = { current: [term1, vncTab] as MobileSessionTab[] }
    const setSessionTabs = vi.fn((next: MobileSessionTab[]) => {
      sessionTabsRef.current = next
    })
    const activeSessionTabIdRef = { current: vncTab.id as string | null }
    const selectedSessionTabIdRef = { current: vncTab.id as string | null }
    const switchSessionTab = vi.fn()

    let closeApi!: ReturnType<typeof useMobileSessionCloseActions>
    function CloseHarness() {
      closeApi = useMobileSessionCloseActions({
        route: scope,
        connection: { client: null },
        tabState: {
          setSessionTabs,
          sessionTabsRef,
          closedTabTombstonesRef: { current: new Map() },
          setActiveHandle: vi.fn(),
          setActiveSessionTabId: vi.fn(),
          activeSessionTabIdRef,
          selectedSessionTabIdRef
        },
        terminalState: {
          setTerminals: vi.fn(),
          terminalsRef: { current: [] },
          closingTerminalTabsRef: { current: new Set() },
          terminalRowHandlesRef: { current: new Map() }
        },
        documents: {
          setFileDocs: vi.fn(),
          setMarkdownDocs: vi.fn(),
          setDiscardMarkdownTarget: vi.fn()
        },
        sheets: { renameTarget: null, setRenameTarget: vi.fn() },
        streams: { terminalRefs: { current: new Map() } },
        selection: {
          activeHandleRef: { current: null },
          activeSessionTabTypeRef: { current: 'local-vnc' },
          pendingSelectionRef: { current: null },
          pendingBrowserFocusPageIdRef: { current: null },
          switchSessionTabRef: { current: switchSessionTab }
        },
        feedback: { scheduleDelayedAction: vi.fn(), showToast: vi.fn() },
        subscriptions: { unsubscribeTerminal: vi.fn() },
        terminalSubscriber: { subscribeToTerminal: vi.fn() },
        terminalList: { fetchTerminals: vi.fn() },
        tabApplication: { orphanedMarkdownTabIdsRef: { current: new Set() } },
        tabReconciliation: { forgetLastSessionTab: vi.fn(), fetchSessionTabs: vi.fn() },
        tabSwitching: { switchSessionTab }
      } as never)
      return null
    }

    let renderer!: ReactTestRenderer
    act(() => {
      renderer = create(<CloseHarness />)
    })
    let closed = false
    await act(async () => {
      closed = await closeApi.handleCloseSessionTab(vncTab)
    })

    expect(closed).toBe(true)
    expect(sessionTabCloseRequestMock).not.toHaveBeenCalled()
    expect(sessionTabsRef.current.map((tab) => tab.id)).toEqual(['term-1'])
    expect(switchSessionTab).toHaveBeenCalledWith(term1)
    expect(getOpenMobileVncUrl(scope)).toBeNull()
    // Saved binding MUST remain persisted so reopening from New tab -> VNC works immediately.
    expect(await readMobileVncUrl(scope)).toBe(savedUrl)
    act(() => {
      renderer.unmount()
    })
  })
})
