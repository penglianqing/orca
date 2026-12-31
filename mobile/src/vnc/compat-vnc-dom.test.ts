// @vitest-environment happy-dom
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CompatVncConfig } from './compat-vnc-config'

function loadVncCompatScript(): string {
  const swiftPath = path.resolve(
    import.meta.dirname,
    '../../modules/orca-mobile-web-shell/ios/MobileWebShellVncCompat.swift'
  )
  const source = fs.readFileSync(swiftPath, 'utf8')
  const match = /static let installerScript = #"""\n([\s\S]*?)\n\s*"""#/.exec(source)
  if (!match?.[1]) {
    throw new Error('Could not extract installerScript from MobileWebShellVncCompat.swift')
  }
  return match[1]
}

type VncCompatEvent =
  | { action: 'openVnc' | 'activateVnc' | 'deactivateVnc' | 'closeVnc' | 'openVncMenu' }
  | {
      action: 'openWorkspaceVnc'
      workspaceKey: string
      hostId: string
      executionHost: string
      worktreeId: string
    }
  | {
      action: 'layout'
      left: number
      top: number
      width: number
      height: number
      overlayBlocked: boolean
    }

type VncCompatGlobal = typeof globalThis & {
  __orcaVncCompat?: {
    configure: (config: CompatVncConfig | null) => void
  }
}

function setRect(el: Element, rect: { left: number; top: number; width: number; height: number }) {
  const domRect = {
    x: rect.left,
    y: rect.top,
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    toJSON: () => ({})
  }
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => domRect
  })
}

const ZH_BASE_CONFIG: CompatVncConfig = {
  enabled: '1',
  inSession: '1',
  hostId: 'host-1',
  activeWorkspaceKey: 'orca.mobile.vnc.url.v1:host-1::wt-alpha',
  boundWorkspacesJson: '[]',
  newTabTitle: '新标签页',
  browserLabel: '浏览器',
  terminalLabel: '终端',
  vncLabel: 'VNC',
  moreActionsLabel: '更多会话操作',
  oneTabLabel: '1 个标签页',
  tabCountPrefix: '',
  tabCountSuffix: ' 个标签页',
  closeTabPrefix: '关闭 ',
  closeTabSuffix: '',
  closeVncLabel: '关闭 VNC',
  dismissDrawerLabel: '关闭抽屉',
  backToPrefix: '返回 ',
  backToSuffix: '',
  vncOpen: '1',
  vncActive: '1',
  boundHostLabel: 'vnc.example.com',
  workspaceName: 'WorkspaceA'
}

function attachMockFiber(el: Element, fiber: Record<string, unknown>) {
  Object.defineProperty(el, '__reactFiber$test123', {
    configurable: true,
    enumerable: true,
    value: fiber
  })
}

function buildLeftWorkspaceRow(args: {
  name: string
  subtitle: string
  worktreeId: string
  executionHost?: string
  botFacts?: boolean
  agentTitle?: string
  onRowClick?: () => void
  onAgentClick?: () => void
}) {
  const row = document.createElement('div')
  row.setAttribute('tabindex', '0')
  row.style.display = 'flex'
  row.style.flexDirection = 'row'
  setRect(row, { left: 0, top: 200, width: 260, height: 64 })
  if (args.onRowClick) {
    row.addEventListener('click', args.onRowClick)
  }

  const indicator = document.createElement('div')
  setRect(indicator, { left: 8, top: 208, width: 16, height: 16 })
  row.appendChild(indicator)

  const main = document.createElement('div')
  setRect(main, { left: 28, top: 204, width: 220, height: 56 })

  const title = document.createElement('div')
  title.textContent = args.name
  main.appendChild(title)

  const meta = document.createElement('div')
  meta.textContent = args.subtitle
  main.appendChild(meta)

  const rowFiber = {
    memoizedProps: {
      item: {
        worktreeId: args.worktreeId,
        hostId: args.executionHost,
        displayName: args.name
      },
      view: args.botFacts ? { botFacts: { line: {} } } : {}
    },
    return: null
  }
  attachMockFiber(row, { memoizedProps: {}, return: rowFiber })

  let agentBtn: HTMLDivElement | null = null
  if (args.agentTitle) {
    agentBtn = document.createElement('div')
    agentBtn.setAttribute('role', 'button')
    agentBtn.setAttribute('tabindex', '0')
    agentBtn.textContent = args.agentTitle
    setRect(agentBtn, { left: 28, top: 238, width: 210, height: 20 })
    if (args.onAgentClick) {
      agentBtn.addEventListener('click', (ev) => {
        ev.stopPropagation()
        args.onAgentClick?.()
      })
    }
    attachMockFiber(agentBtn, {
      memoizedProps: { agent: { paneKey: 'chat:agent-1' } },
      return: rowFiber
    })
    main.appendChild(agentBtn)
  }

  row.appendChild(main)
  document.body.appendChild(row)
  return { row, main, agentBtn }
}

function buildHeaderDom(args: { count: number; ariaLabel: string }) {
  const header = document.createElement('div')
  setRect(header, { left: 280, top: 0, width: 740, height: 60 })

  const titleBtn = document.createElement('div')
  titleBtn.setAttribute('role', 'button')
  setRect(titleBtn, { left: 520, top: 10, width: 240, height: 40 })
  const titleInner = document.createElement('div')
  titleInner.textContent = '..ocuments/WorkspaceA'
  titleBtn.appendChild(titleInner)
  header.appendChild(titleBtn)

  const tabsBtn = document.createElement('div')
  tabsBtn.setAttribute('role', 'button')
  tabsBtn.setAttribute('aria-label', args.ariaLabel)
  setRect(tabsBtn, { left: 960, top: 16, width: 36, height: 36 })
  const countBox = document.createElement('div')
  const countText = document.createTextNode(String(args.count))
  countBox.appendChild(countText)
  tabsBtn.appendChild(countBox)
  header.appendChild(tabsBtn)

  document.body.appendChild(header)
  return { header, titleBtn, tabsBtn, countText }
}

function buildSidebarStageDom(args: {
  docked: boolean
  hostTabTitle: string
  withCloseButton?: boolean
  onHostRowClick?: () => void
  onCoverClose?: () => void
}) {
  const stage = document.createElement('div')
  setRect(stage, { left: 280, top: 0, width: 740, height: 768 })

  const panelLayer = document.createElement('div')
  panelLayer.setAttribute('aria-modal', args.docked ? 'false' : 'true')
  setRect(panelLayer, { left: args.docked ? 700 : 380, top: 0, width: 360, height: 768 })

  const sidebarPanel = document.createElement('div')
  setRect(sidebarPanel, { left: args.docked ? 700 : 380, top: 0, width: 360, height: 768 })

  const scrollContent = document.createElement('div')
  const places = document.createElement('div')
  const filesRow = document.createElement('div')
  filesRow.setAttribute('role', 'button')
  filesRow.setAttribute('aria-selected', 'false')
  filesRow.setAttribute('aria-label', '文件')
  filesRow.textContent = '文件'
  places.appendChild(filesRow)
  scrollContent.appendChild(places)

  const hostRowBtn = document.createElement('button')
  hostRowBtn.setAttribute('role', 'button')
  hostRowBtn.setAttribute('aria-label', args.hostTabTitle)
  if (args.onHostRowClick) {
    hostRowBtn.addEventListener('click', args.onHostRowClick)
  }

  const hostMotionInner = document.createElement('div')
  hostMotionInner.style.backgroundColor = 'rgba(0, 0, 0, 0.08)'
  const hostTitle = document.createElement('div')
  hostTitle.textContent = args.hostTabTitle
  hostMotionInner.appendChild(hostTitle)

  if (args.withCloseButton !== false) {
    const closeHostBtn = document.createElement('div')
    closeHostBtn.setAttribute('role', 'button')
    closeHostBtn.setAttribute('aria-label', `关闭 ${args.hostTabTitle}`)
    closeHostBtn.textContent = '×'
    hostMotionInner.appendChild(closeHostBtn)
  }
  hostRowBtn.appendChild(hostMotionInner)
  scrollContent.appendChild(hostRowBtn)
  sidebarPanel.appendChild(scrollContent)

  const newTabPill = document.createElement('div')
  newTabPill.setAttribute('role', 'button')
  newTabPill.textContent = '新标签页'
  setRect(newTabPill, { left: 600, top: 700, width: 120, height: 48 })
  sidebarPanel.appendChild(newTabPill)

  panelLayer.appendChild(sidebarPanel)
  stage.appendChild(panelLayer)

  let coverBtn: HTMLDivElement | null = null
  if (!args.docked) {
    coverBtn = document.createElement('div')
    coverBtn.setAttribute('role', 'button')
    coverBtn.setAttribute('aria-label', '返回 WorkspaceA')
    setRect(coverBtn, { left: 280, top: 0, width: 100, height: 768 })
    coverBtn.addEventListener('click', () => {
      args.onCoverClose?.()
      panelLayer.remove()
      coverBtn?.remove()
    })
    stage.appendChild(coverBtn)
  }

  document.body.appendChild(stage)
  return { stage, panelLayer, sidebarPanel, scrollContent, hostRowBtn, hostMotionInner, coverBtn }
}

afterEach(() => {
  ;(globalThis as VncCompatGlobal).__orcaVncCompat?.configure(null)
  document.body.innerHTML = ''
})

describe('MobileWebShellVncCompat DOM script', () => {
  const events: VncCompatEvent[] = []
  const win = window as unknown as {
    webkit?: {
      messageHandlers?: {
        orcaVncCompat?: { postMessage: (msg: VncCompatEvent) => void }
      }
    }
  }
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 })
  win.webkit = {
    messageHandlers: {
      orcaVncCompat: {
        postMessage: (msg: VncCompatEvent) => {
          events.push(msg)
        }
      }
    }
  }

  new Function(loadVncCompatScript())()
  const compat = (globalThis as VncCompatGlobal).__orcaVncCompat!

  it('computes tab count badge from authoritative aria-label across 0 -> 1 -> 2 host transitions while VNC is open', () => {
    events.length = 0
    const { tabsBtn, countText } = buildHeaderDom({ count: 0, ariaLabel: '0 个标签页' })

    // Initial load while VNC is already open on the workspace: 0 + 1 = 1.
    compat.configure({ ...ZH_BASE_CONFIG, vncOpen: '1', vncActive: '1' })
    expect(countText.nodeValue).toBe('1')

    // Host snapshot arrives with 1 tab: React updates aria-label & text to "1".
    // Regression: previously cached baseStr="0" collided with rendered="1" and stayed stuck at "1".
    tabsBtn.setAttribute('aria-label', '1 个标签页')
    countText.nodeValue = '1'
    compat.configure({ ...ZH_BASE_CONFIG, vncOpen: '1', vncActive: '1' })
    expect(countText.nodeValue).toBe('2')

    // Second host tab opens with a needs-you suffix: 2 + 1 = 3.
    tabsBtn.setAttribute('aria-label', '2 个标签页, 1 个需要你')
    countText.nodeValue = '2'
    compat.configure({ ...ZH_BASE_CONFIG, vncOpen: '1', vncActive: '1' })
    expect(countText.nodeValue).toBe('3')

    // Closing VNC restores authoritative host count.
    compat.configure({ ...ZH_BASE_CONFIG, vncOpen: '0', vncActive: '0' })
    expect(countText.nodeValue).toBe('2')
  })

  it('injects VNC row as a sibling of host rows, switches away on host tap, and closes slide-over drawer when tapping VNC to return', () => {
    events.length = 0
    const onHostRowClick = vi.fn()
    const onCoverClose = vi.fn()
    buildHeaderDom({ count: 1, ariaLabel: '1 个标签页' })
    const { scrollContent, hostRowBtn, hostMotionInner } = buildSidebarStageDom({
      docked: false,
      hostTabTitle: '..ocuments/WorkspaceA',
      onHostRowClick,
      onCoverClose
    })

    compat.configure({ ...ZH_BASE_CONFIG, vncOpen: '1', vncActive: '1' })

    const vncRow = scrollContent.querySelector('[data-orca-vnc-compat="sidebar-row"]') as HTMLElement
    expect(vncRow).not.toBeNull()
    // Must be a direct sibling of hostRowBtn, NEVER nested inside hostRowBtn!
    expect(vncRow.parentElement).toBe(scrollContent)
    expect(hostRowBtn.contains(vncRow)).toBe(false)
    // Exclusive selection highlight: VNC highlighted, host row dimmed while VNC is active.
    expect(vncRow.style.backgroundColor).toContain('rgba(128, 128, 128')
    expect(hostMotionInner.style.backgroundColor).toBe('transparent')

    // Switch away to host tab -> emits deactivateVnc.
    hostRowBtn.click()
    expect(events.some((e) => e.action === 'deactivateVnc')).toBe(true)
    expect(onHostRowClick).toHaveBeenCalledTimes(1)

    // Configure inactive state (after switching to host tab) -> host highlight restored.
    events.length = 0
    compat.configure({ ...ZH_BASE_CONFIG, vncOpen: '1', vncActive: '0' })
    expect(vncRow.style.backgroundColor).toBe('transparent')
    expect(hostMotionInner.style.backgroundColor).toContain('rgba(0, 0, 0')

    // Tap VNC row in slide-over drawer -> emits activateVnc, does NOT fire hostRowBtn, and closes drawer via cover button!
    const pickArea = vncRow.querySelector('[role="button"][aria-label="VNC"]') as HTMLElement
    pickArea.click()
    expect(events.some((e) => e.action === 'activateVnc')).toBe(true)
    expect(onHostRowClick).toHaveBeenCalledTimes(1)
    expect(onCoverClose).toHaveBeenCalledTimes(1)
  })

  it('keeps docked sidebar open when tapping VNC row', () => {
    events.length = 0
    const onCoverClose = vi.fn()
    buildHeaderDom({ count: 1, ariaLabel: '1 个标签页' })
    const { scrollContent } = buildSidebarStageDom({
      docked: true,
      hostTabTitle: '..ocuments/WorkspaceA',
      onCoverClose
    })

    compat.configure({ ...ZH_BASE_CONFIG, vncOpen: '1', vncActive: '0' })
    const pickArea = scrollContent.querySelector(
      '[data-orca-vnc-compat="sidebar-row"] [role="button"][aria-label="VNC"]'
    ) as HTMLElement
    expect(pickArea).not.toBeNull()
    pickArea.click()

    expect(events.some((e) => e.action === 'activateVnc')).toBe(true)
    expect(onCoverClose).not.toHaveBeenCalled()
    expect(scrollContent.isConnected).toBe(true)
  })

  it('injects VNC row and supports click-away deactivation in Bot workspaces whose Home tab has no close button', () => {
    events.length = 0
    buildHeaderDom({ count: 1, ariaLabel: '1 个标签页' })
    const { scrollContent, hostRowBtn } = buildSidebarStageDom({
      docked: false,
      hostTabTitle: 'Assistant Home',
      withCloseButton: false
    })

    compat.configure({ ...ZH_BASE_CONFIG, vncOpen: '1', vncActive: '1' })
    const vncRow = scrollContent.querySelector('[data-orca-vnc-compat="sidebar-row"]')
    expect(vncRow).not.toBeNull()
    expect(vncRow?.parentElement).toBe(scrollContent)

    hostRowBtn.click()
    expect(events.some((e) => e.action === 'deactivateVnc')).toBe(true)
  })

  it('closes VNC tab via sidebar × button without triggering host row and decrements badge', () => {
    events.length = 0
    const onHostRowClick = vi.fn()
    const { countText } = buildHeaderDom({ count: 1, ariaLabel: '1 个标签页' })
    const { scrollContent } = buildSidebarStageDom({
      docked: false,
      hostTabTitle: '..ocuments/WorkspaceA',
      onHostRowClick
    })

    compat.configure({ ...ZH_BASE_CONFIG, vncOpen: '1', vncActive: '0' })
    expect(countText.nodeValue).toBe('2')

    const closeBtn = scrollContent.querySelector(
      '[data-orca-vnc-compat="sidebar-row"] [role="button"][aria-label="关闭 VNC"]'
    ) as HTMLElement
    expect(closeBtn).not.toBeNull()
    closeBtn.click()

    expect(events.some((e) => e.action === 'closeVnc')).toBe(true)
    expect(onHostRowClick).not.toHaveBeenCalled()

    compat.configure({ ...ZH_BASE_CONFIG, vncOpen: '0', vncActive: '0' })
    expect(countText.nodeValue).toBe('1')
    expect(scrollContent.querySelector('[data-orca-vnc-compat="sidebar-row"]')).toBeNull()
  })

  it('injects left-sidebar VNC child rows only for bound workspaces (local & remote), skips bots/unbound, and removes on unbind', () => {
    events.length = 0
    const orcaKey = 'orca.mobile.vnc.url.v1:host-1::wt-orca'
    const cpuKey = 'orca.mobile.vnc.url.v1:host-1:runtime%3Acpu-1:wt-codex'

    const macRow = buildLeftWorkspaceRow({
      name: 'Orca',
      subtitle: 'Local Mac',
      worktreeId: 'wt-orca',
      agentTitle: 'Agent task'
    })
    const cpuRow = buildLeftWorkspaceRow({
      name: 'codex_workspace',
      subtitle: 'cpu',
      worktreeId: 'wt-codex',
      executionHost: 'runtime:cpu-1'
    })
    const unboundRow = buildLeftWorkspaceRow({
      name: 'Notes',
      subtitle: 'Local Mac',
      worktreeId: 'wt-unbound'
    })
    const botRow = buildLeftWorkspaceRow({
      name: 'Assistant Bot',
      subtitle: 'Idle',
      worktreeId: 'wt-orca',
      botFacts: true
    })

    const boundWorkspaces = [
      {
        key: orcaKey,
        hostId: 'host-1',
        executionHost: '',
        worktreeId: 'wt-orca',
        hostLabel: 'mac.example.com'
      },
      {
        key: cpuKey,
        hostId: 'host-1',
        executionHost: 'runtime:cpu-1',
        worktreeId: 'wt-codex',
        hostLabel: 'cpu.example.com'
      }
    ]

    compat.configure({
      ...ZH_BASE_CONFIG,
      activeWorkspaceKey: orcaKey,
      vncOpen: '1',
      vncActive: '1',
      boundWorkspacesJson: JSON.stringify(boundWorkspaces)
    })

    const macVnc = macRow.main.querySelector('[data-orca-vnc-compat="workspace-vnc-row"]') as HTMLElement
    const cpuVnc = cpuRow.main.querySelector('[data-orca-vnc-compat="workspace-vnc-row"]') as HTMLElement
    expect(macVnc).not.toBeNull()
    expect(cpuVnc).not.toBeNull()
    expect(macVnc.textContent).toContain('VNC')
    expect(macVnc.textContent).toContain('mac.example.com')
    expect(macVnc.getAttribute('data-orca-vnc-active')).toBe('1')
    expect(macVnc.style.backgroundColor).toContain('rgba(56, 139, 253')

    expect(cpuVnc.textContent).toContain('VNC')
    expect(cpuVnc.textContent).toContain('cpu.example.com')
    expect(cpuVnc.getAttribute('data-orca-vnc-active')).toBe('0')
    expect(cpuVnc.style.backgroundColor).toBe('transparent')

    // Unbound workspace and Bot row must NEVER get a VNC child row.
    expect(unboundRow.row.querySelector('[data-orca-vnc-compat="workspace-vnc-row"]')).toBeNull()
    expect(botRow.row.querySelector('[data-orca-vnc-compat="workspace-vnc-row"]')).toBeNull()
    // Existing agent child row stays intact.
    expect(macRow.agentBtn?.isConnected).toBe(true)

    // Unbind cpu workspace -> its VNC child row disappears immediately while Orca stays.
    compat.configure({
      ...ZH_BASE_CONFIG,
      activeWorkspaceKey: orcaKey,
      vncOpen: '1',
      vncActive: '0',
      boundWorkspacesJson: JSON.stringify([boundWorkspaces[0]])
    })
    expect(macRow.main.querySelector('[data-orca-vnc-compat="workspace-vnc-row"]')?.getAttribute('data-orca-vnc-active')).toBe('0')
    expect(cpuRow.main.querySelector('[data-orca-vnc-compat="workspace-vnc-row"]')).toBeNull()

    // Unbind all -> all left-sidebar VNC rows removed.
    compat.configure({
      ...ZH_BASE_CONFIG,
      activeWorkspaceKey: orcaKey,
      vncOpen: '0',
      vncActive: '0',
      boundWorkspacesJson: '[]'
    })
    expect(document.querySelectorAll('[data-orca-vnc-compat="workspace-vnc-row"]')).toHaveLength(0)
  })

  it('handles same-workspace tap without re-clicking parent row, and cross-workspace 1-tap with parent navigation', () => {
    events.length = 0
    const orcaKey = 'orca.mobile.vnc.url.v1:host-1::wt-orca'
    const botKey = 'orca.mobile.vnc.url.v1:host-1::folder%3Abot-1'
    const onOrcaClick = vi.fn()
    const onAgentClick = vi.fn()

    const macRow = buildLeftWorkspaceRow({
      name: 'Orca',
      subtitle: 'Local Mac',
      worktreeId: 'wt-orca',
      agentTitle: 'Agent task',
      onRowClick: onOrcaClick,
      onAgentClick
    })

    const boundJson = JSON.stringify([
      {
        key: orcaKey,
        hostId: 'host-1',
        executionHost: '',
        worktreeId: 'wt-orca',
        hostLabel: 'mac.example.com'
      }
    ])

    // Currently on Bot chat -> tapping Orca's VNC row emits openWorkspaceVnc AND triggers Orca navigation click.
    compat.configure({
      ...ZH_BASE_CONFIG,
      activeWorkspaceKey: botKey,
      vncOpen: '0',
      vncActive: '0',
      boundWorkspacesJson: boundJson
    })
    const macVnc = macRow.main.querySelector('[data-orca-vnc-compat="workspace-vnc-row"]') as HTMLElement
    macVnc.click()
    expect(events).toContainEqual({
      action: 'openWorkspaceVnc',
      workspaceKey: orcaKey,
      hostId: 'host-1',
      executionHost: '',
      worktreeId: 'wt-orca'
    })
    expect(onOrcaClick).toHaveBeenCalledTimes(1)

    // Now on Orca (with VNC closed/inactive) -> tapping Orca's VNC row emits openWorkspaceVnc WITHOUT re-clicking parent row.
    events.length = 0
    compat.configure({
      ...ZH_BASE_CONFIG,
      activeWorkspaceKey: orcaKey,
      vncOpen: '1',
      vncActive: '0',
      boundWorkspacesJson: boundJson
    })
    macVnc.click()
    expect(events).toContainEqual({
      action: 'openWorkspaceVnc',
      workspaceKey: orcaKey,
      hostId: 'host-1',
      executionHost: '',
      worktreeId: 'wt-orca'
    })
    expect(onOrcaClick).toHaveBeenCalledTimes(1)

    // While Orca VNC is active, tapping Orca's existing agent child row deactivates VNC and still fires onAgentClick!
    events.length = 0
    compat.configure({
      ...ZH_BASE_CONFIG,
      activeWorkspaceKey: orcaKey,
      vncOpen: '1',
      vncActive: '1',
      boundWorkspacesJson: boundJson
    })
    macRow.agentBtn!.click()
    expect(events.some((e) => e.action === 'deactivateVnc')).toBe(true)
    expect(onAgentClick).toHaveBeenCalledTimes(1)
  })

  it('renders left-sidebar VNC child rows on host list screen (inSession=0) without injecting session chrome', () => {
    events.length = 0
    const orcaKey = 'orca.mobile.vnc.url.v1:host-1::wt-orca'
    const onOrcaClick = vi.fn()
    const macRow = buildLeftWorkspaceRow({
      name: 'Orca',
      subtitle: 'Local Mac',
      worktreeId: 'wt-orca',
      onRowClick: onOrcaClick
    })

    compat.configure({
      ...ZH_BASE_CONFIG,
      inSession: '0',
      activeWorkspaceKey: '',
      vncOpen: '0',
      vncActive: '0',
      boundWorkspacesJson: JSON.stringify([
        {
          key: orcaKey,
          hostId: 'host-1',
          executionHost: '',
          worktreeId: 'wt-orca',
          hostLabel: 'mac.example.com'
        }
      ])
    })

    const macVnc = macRow.main.querySelector('[data-orca-vnc-compat="workspace-vnc-row"]') as HTMLElement
    expect(macVnc).not.toBeNull()
    macVnc.click()
    expect(events).toContainEqual({
      action: 'openWorkspaceVnc',
      workspaceKey: orcaKey,
      hostId: 'host-1',
      executionHost: '',
      worktreeId: 'wt-orca'
    })
    expect(onOrcaClick).toHaveBeenCalledTimes(1)
  })
})
