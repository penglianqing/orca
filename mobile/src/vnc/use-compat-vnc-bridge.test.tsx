import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Translate } from '../i18n/mobile-i18n'

const mockStorage = vi.hoisted(() => new Map<string, string>())

vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  StyleSheet: {
    create: <T,>(s: T): T => s,
    absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }
  },
  View: 'View'
}))

vi.mock('lucide-react-native', () => ({
  Pencil: () => null,
  RotateCw: () => null,
  X: () => null
}))

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => mockStorage.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => {
      mockStorage.set(key, value)
    }),
    removeItem: vi.fn(async (key: string) => {
      mockStorage.delete(key)
    }),
    getAllKeys: vi.fn(async () => [...mockStorage.keys()]),
    multiGet: vi.fn(async (keys: readonly string[]) =>
      keys.map((key): [string, string | null] => [key, mockStorage.get(key) ?? null])
    )
  }
}))

vi.mock('react-native-webview', () => ({
  WebView: () => null
}))

vi.mock('../components/sheets/ActionSheetModal', () => ({
  ActionSheetModal: () => null
}))

vi.mock('./MobileVncPane', () => ({
  MobileVncPane: () => null
}))

vi.mock('./MobileVncUrlSheet', () => ({
  MobileVncUrlSheet: () => null
}))

import { Platform } from 'react-native'
import {
  clearMobileVncUrl,
  getActiveMobileVncWorkspaceKey,
  mobileVncWorkspaceKey,
  readMobileVncUrl,
  requestDeactivateMobileVnc,
  resetOpenMobileVncTabsForTests,
  saveMobileVncUrl,
  setPendingMobileVncOpen
} from './mobile-vnc-storage'
import { useCompatVncBridge } from './use-compat-vnc-bridge'

const t = ((_key: string, fallback: string, vars?: Record<string, string | number>) => {
  if (!vars) {
    return fallback
  }
  return fallback.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(vars[k] ?? ''))
}) as Translate

describe('useCompatVncBridge', () => {
  beforeEach(() => {
    mockStorage.clear()
    resetOpenMobileVncTabsForTests()
    ;(Platform as { OS: string }).OS = 'ios'
  })

  it('preserves open VNC tab across workspace switches and immediately reactivates on return', async () => {
    await saveMobileVncUrl(
      { hostId: 'host-1', executionHost: undefined, worktreeId: 'wt-alpha' },
      'https://vnc.example.com/?view=deep-connect&type=vnc'
    )

    let latest!: ReturnType<typeof useCompatVncBridge>
    function Harness() {
      latest = useCompatVncBridge({
        hostId: 'host-1',
        initialPathname: '/h/host-1/session/wt-alpha',
        initialParams: { name: 'Alpha' },
        t
      })
      return null
    }

    let renderer: ReactTestRenderer
    await act(async () => {
      renderer = create(<Harness />)
      await Promise.resolve()
    })

    // Open VNC on Alpha.
    act(() => {
      latest.handleCompatVncEvent({ action: 'openVnc' })
    })
    expect(latest.compatVncConfig?.vncOpen).toBe('1')
    expect(latest.compatVncConfig?.vncActive).toBe('1')

    // Updating workspaceName on the SAME workspace must NOT reset vncActive.
    act(() => {
      latest.recordPageLocation('/h/host-1/session/wt-alpha?name=Alpha%20Updated')
    })
    expect(latest.compatVncConfig?.vncActive).toBe('1')

    // Switch to another workspace (Bot): VNC must deactivate immediately and not show on Bot.
    act(() => {
      latest.recordPageLocation('/h/host-1/session/folder%3Abot-1?name=Bot')
    })
    expect(latest.compatVncConfig?.vncOpen).toBe('0')
    expect(latest.compatVncConfig?.vncActive).toBe('0')

    // Return to Alpha: VNC remains open in background (vncOpen='1', vncActive='0') with host label ready.
    act(() => {
      latest.recordPageLocation('/h/host-1/session/wt-alpha?name=Alpha')
    })
    expect(latest.compatVncConfig?.vncOpen).toBe('1')
    expect(latest.compatVncConfig?.vncActive).toBe('0')
    expect(latest.compatVncConfig?.boundHostLabel).toBe('vnc.example.com')

    // Tapping VNC row in drawer immediately reactivates VNC even before AsyncStorage promise settles.
    act(() => {
      latest.handleCompatVncEvent({ action: 'activateVnc' })
    })
    expect(latest.compatVncConfig?.vncOpen).toBe('1')
    expect(latest.compatVncConfig?.vncActive).toBe('1')

    // Closing VNC tab removes it from open tabs while keeping the saved URL binding.
    act(() => {
      latest.handleCompatVncEvent({ action: 'closeVnc' })
    })
    expect(latest.compatVncConfig?.vncOpen).toBe('0')
    expect(latest.compatVncConfig?.vncActive).toBe('0')

    const stillSaved = await readMobileVncUrl({
      hostId: 'host-1',
      executionHost: undefined,
      worktreeId: 'wt-alpha'
    })
    expect(stillSaved).toBe('https://vnc.example.com/?view=deep-connect&type=vnc')

    act(() => {
      renderer!.unmount()
    })
  })

  it('publishes boundWorkspacesJson reactively and performs cross-workspace 1-tap VNC activation without lingering', async () => {
    const orcaScope = { hostId: 'host-1', executionHost: undefined, worktreeId: 'wt-orca' }
    const cpuScope = { hostId: 'host-1', executionHost: 'runtime:cpu-1', worktreeId: 'wt-codex' }
    const orcaKey = mobileVncWorkspaceKey(orcaScope)
    const cpuKey = mobileVncWorkspaceKey(cpuScope)

    await saveMobileVncUrl(orcaScope, 'https://mac.example.com:33000/?type=vnc')
    await saveMobileVncUrl(cpuScope, 'https://cpu.example.com:33000/?type=vnc')

    let latest!: ReturnType<typeof useCompatVncBridge>
    function Harness() {
      latest = useCompatVncBridge({
        hostId: 'host-1',
        initialPathname: '/h/host-1/session/wt-codex',
        initialParams: { executionHost: 'runtime:cpu-1', name: 'codex_workspace' },
        t
      })
      return null
    }

    let renderer: ReactTestRenderer
    await act(async () => {
      renderer = create(<Harness />)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(JSON.parse(latest.compatVncConfig!.boundWorkspacesJson)).toHaveLength(2)

    // Activate CPU VNC on current workspace via same-workspace sidebar tap.
    act(() => {
      latest.handleCompatVncEvent({
        action: 'openWorkspaceVnc',
        workspaceKey: cpuKey,
        hostId: 'host-1',
        executionHost: 'runtime:cpu-1',
        worktreeId: 'wt-codex'
      })
    })
    expect(latest.compatVncConfig?.vncActive).toBe('1')
    expect(latest.compatVncConfig?.boundHostLabel).toBe('cpu.example.com')

    // Tap Orca's VNC child row while CPU VNC is active:
    // 1) Immediately unmounts CPU VNC WebView (vncActive becomes '0')
    act(() => {
      latest.handleCompatVncEvent({
        action: 'openWorkspaceVnc',
        workspaceKey: orcaKey,
        hostId: 'host-1',
        executionHost: '',
        worktreeId: 'wt-orca'
      })
    })
    expect(latest.compatVncConfig?.vncActive).toBe('0')

    // 2) Route settles on Orca -> immediately opens & activates Orca VNC!
    await act(async () => {
      latest.recordPageLocation('/h/host-1/session/wt-orca?name=Orca')
      await Promise.resolve()
    })
    expect(latest.compatVncConfig?.activeWorkspaceKey).toBe(orcaKey)
    expect(latest.compatVncConfig?.vncOpen).toBe('1')
    expect(latest.compatVncConfig?.vncActive).toBe('1')
    expect(latest.compatVncConfig?.boundHostLabel).toBe('mac.example.com')

    // 3) Tapping an agent child row (paneKey) on Orca exits VNC cleanly.
    act(() => {
      latest.recordPageLocation('/h/host-1/session/wt-orca?name=Orca&paneKey=chat%3A1')
    })
    expect(latest.compatVncConfig?.vncActive).toBe('0')

    // 4) Switching to Bot and back to Orca normally must NOT re-trigger the consumed one-shot pending open.
    await act(async () => {
      latest.recordPageLocation('/h/host-1/session/folder%3Abot-1?name=Bot')
      await Promise.resolve()
    })
    await act(async () => {
      latest.recordPageLocation('/h/host-1/session/wt-orca?name=Orca')
      await Promise.resolve()
    })
    expect(latest.compatVncConfig?.vncOpen).toBe('1')
    expect(latest.compatVncConfig?.vncActive).toBe('0')

    // 5) Pending target cancelled if user navigates to a different workspace instead.
    act(() => {
      latest.handleCompatVncEvent({
        action: 'openWorkspaceVnc',
        workspaceKey: cpuKey,
        hostId: 'host-1',
        executionHost: 'runtime:cpu-1',
        worktreeId: 'wt-codex'
      })
    })
    await act(async () => {
      latest.recordPageLocation('/h/host-1/session/folder%3Abot-1?name=Bot')
      await Promise.resolve()
    })
    await act(async () => {
      latest.recordPageLocation('/h/host-1/session/wt-codex?executionHost=runtime%3Acpu-1&name=codex_workspace')
      await Promise.resolve()
    })
    expect(latest.compatVncConfig?.vncActive).toBe('0')

    // 6) Clearing a binding updates boundWorkspacesJson reactively.
    await act(async () => {
      await clearMobileVncUrl(cpuScope)
      await Promise.resolve()
      await Promise.resolve()
    })
    const remaining = JSON.parse(latest.compatVncConfig!.boundWorkspacesJson) as { key: string }[]
    expect(remaining.map((entry) => entry.key)).toEqual([orcaKey])

    // 7) Hybrid native left-sidebar 1-tap (via setPendingMobileVncOpen) activates VNC and publishes active key.
    await act(async () => {
      latest.recordPageLocation('/h/host-1/session/folder%3Abot-1?name=Bot')
      await Promise.resolve()
    })
    expect(getActiveMobileVncWorkspaceKey()).toBeNull()

    act(() => {
      setPendingMobileVncOpen(orcaScope)
    })
    await act(async () => {
      latest.recordPageLocation('/h/host-1/session/wt-orca?name=Orca')
      await Promise.resolve()
    })
    expect(latest.compatVncConfig?.vncActive).toBe('1')
    expect(getActiveMobileVncWorkspaceKey()).toBe(orcaKey)

    // Tapping the active workspace card in native left sidebar deactivates VNC cleanly.
    act(() => {
      requestDeactivateMobileVnc(orcaKey)
    })
    expect(latest.compatVncConfig?.vncActive).toBe('0')
    expect(getActiveMobileVncWorkspaceKey()).toBeNull()

    act(() => {
      renderer!.unmount()
    })
  })
})
