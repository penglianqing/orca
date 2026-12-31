import { describe, expect, it } from 'vitest'
import type { Translate } from '../i18n/mobile-i18n'
import {
  hasCompatVncPaneKey,
  parseCompatVncWorkspaceFromHref,
  resolveCompatVncConfig
} from './compat-vnc-config'

const t = ((_key: string, fallback: string, vars?: Record<string, string | number>) => {
  if (!vars) {
    return fallback
  }
  return fallback.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(vars[k] ?? ''))
}) as Translate

describe('parseCompatVncWorkspaceFromHref', () => {
  it('parses regular workspaces, remote executionHost workspaces, and Bot home folders', () => {
    expect(
      parseCompatVncWorkspaceFromHref('/h/host-1/session/wt-mac?name=mac', 'fallback')
    ).toEqual({
      hostId: 'host-1',
      executionHost: undefined,
      worktreeId: 'wt-mac',
      workspaceName: 'mac'
    })

    expect(
      parseCompatVncWorkspaceFromHref(
        '/h/host-1/session/wt-cpu?executionHost=remote-cpu&name=cpu',
        'fallback'
      )
    ).toEqual({
      hostId: 'host-1',
      executionHost: 'remote-cpu',
      worktreeId: 'wt-cpu',
      workspaceName: 'cpu'
    })

    expect(
      parseCompatVncWorkspaceFromHref(
        '/h/host-1/session/folder%3Abot-home?name=Assistant',
        'fallback'
      )
    ).toEqual({
      hostId: 'host-1',
      executionHost: undefined,
      worktreeId: 'folder:bot-home',
      workspaceName: 'Assistant'
    })

    expect(parseCompatVncWorkspaceFromHref('/h/host-1', 'host-1')).toBeNull()
  })

  it('detects paneKey query parameter for agent child row taps', () => {
    expect(hasCompatVncPaneKey('/h/host-1/session/wt-1?name=Orca&paneKey=chat%3A123')).toBe(true)
    expect(hasCompatVncPaneKey('/h/host-1/session/wt-1?name=Orca')).toBe(false)
    expect(hasCompatVncPaneKey(null)).toBe(false)
  })
})

describe('resolveCompatVncConfig', () => {
  it('splits count and close templates cleanly and serializes bound workspaces', () => {
    const cfg = resolveCompatVncConfig({
      enabled: true,
      inSession: true,
      hostId: 'host-1',
      activeWorkspaceKey: 'orca.mobile.vnc.url.v1:host-1::wt-mac',
      boundWorkspaces: [
        {
          key: 'orca.mobile.vnc.url.v1:host-1::wt-mac',
          hostId: 'host-1',
          executionHost: '',
          worktreeId: 'wt-mac',
          hostLabel: 'vnc.example.com'
        }
      ],
      vncOpen: true,
      vncActive: true,
      boundHostLabel: 'vnc.example.com',
      workspaceName: 'mac',
      t
    })
    expect(cfg).toMatchObject({
      enabled: '1',
      inSession: '1',
      hostId: 'host-1',
      activeWorkspaceKey: 'orca.mobile.vnc.url.v1:host-1::wt-mac',
      vncOpen: '1',
      vncActive: '1',
      boundHostLabel: 'vnc.example.com',
      workspaceName: 'mac',
      newTabTitle: 'New tab',
      browserLabel: 'Browser',
      terminalLabel: 'Terminal',
      vncLabel: 'VNC',
      tabCountPrefix: '',
      tabCountSuffix: ' tabs',
      closeTabPrefix: 'Close ',
      closeTabSuffix: '',
      closeVncLabel: 'Close VNC',
      backToPrefix: 'Back to ',
      backToSuffix: ''
    })
    expect(JSON.parse(cfg.boundWorkspacesJson)).toHaveLength(1)

    // Host list screen (inSession=false) stays enabled when at least one workspace is bound.
    const hostListCfg = resolveCompatVncConfig({
      enabled: false,
      inSession: false,
      hostId: 'host-1',
      activeWorkspaceKey: '',
      boundWorkspaces: [
        {
          key: 'orca.mobile.vnc.url.v1:host-1::wt-mac',
          hostId: 'host-1',
          executionHost: '',
          worktreeId: 'wt-mac',
          hostLabel: 'vnc.example.com'
        }
      ],
      vncOpen: false,
      vncActive: false,
      boundHostLabel: null,
      workspaceName: '',
      t
    })
    expect(hostListCfg.enabled).toBe('1')
    expect(hostListCfg.inSession).toBe('0')
  })
})
