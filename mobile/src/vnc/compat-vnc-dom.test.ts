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
})
