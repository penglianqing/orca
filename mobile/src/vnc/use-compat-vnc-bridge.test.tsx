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
    })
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
  readMobileVncUrl,
  resetOpenMobileVncTabsForTests,
  saveMobileVncUrl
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
})
