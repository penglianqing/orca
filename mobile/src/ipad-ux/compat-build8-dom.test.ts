import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Window } from 'happy-dom'
import { describe, expect, it, vi } from 'vitest'

function extractBuild8CompatScript(): string {
  const swiftPath = fileURLToPath(
    new URL(
      '../../modules/orca-mobile-web-shell/ios/MobileWebShellBuild8Compat.swift',
      import.meta.url
    )
  )
  const swiftSource = readFileSync(swiftPath, 'utf8')
  const match = swiftSource.match(/static let installerScript = #"""\n([\s\S]*?)\n\s*"""#/)
  if (!match?.[1]) {
    throw new Error('Could not extract MobileWebShellBuild8Compat.installerScript')
  }
  return match[1]
}

function createDomHarness(innerWidth = 1024, innerHeight = 768) {
  const win = new Window({ url: 'https://orca.local/', width: innerWidth, height: innerHeight })
  const posted: unknown[] = []
  ;(win as unknown as { webkit: unknown }).webkit = {
    messageHandlers: {
      orcaBuild8Compat: {
        postMessage: (payload: unknown) => posted.push(payload)
      }
    }
  }
  win.eval(extractBuild8CompatScript())
  const api = (
    win as unknown as {
      __orcaBuild8Compat: {
        configure: (cfg: Record<string, string> | null) => void
        dispatchShortcut: (action: string) => boolean
        focusComposer: () => boolean
        syncNow: () => void
      }
    }
  ).__orcaBuild8Compat
  return { win, doc: win.document, posted, api }
}

function baseConfig(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    enabled: '1',
    colorScheme: 'dark',
    botHomeChatsJson: JSON.stringify({ 'wt-bot-1': 'sess-home-1' }),
    quotaJson: JSON.stringify({
      providers: [
        {
          id: 'antigravity',
          shortName: 'AGY',
          windows: [{ key: '5h', label: '5h', remainingPercent: 82, resetLabel: '2h' }]
        },
        {
          id: 'claude',
          shortName: 'Claude',
          windows: [{ key: '5h', label: '5h', remainingPercent: 74, resetLabel: '3h' }]
        }
      ],
      updatedAt: 1700000000000
    }),
    contextJson: JSON.stringify({
      sessionId: 'sess-1',
      usedTokens: 183000,
      windowTokens: 1000000,
      percentage: 18.3,
      canCompact: true,
      compacting: false
    }),
    suppressCloseToastUntil: '0',
    otherWorkspacesLabel: '其他工作区',
    searchPlaceholder: '搜索',
    showSidebarLabel: '显示侧边栏',
    hideSidebarLabel: '隐藏侧边栏',
    dismissDrawerLabel: '关闭抽屉',
    quotaTitleLabel: '配额余量',
    quotaEmptyLabel: '暂无配额数据',
    quotaRefreshLabel: '刷新配额',
    contextTitleLabel: '上下文',
    compactLabel: '压缩',
    compactingLabel: '压缩中…',
    ...overrides
  }
}

describe('MobileWebShellBuild8Compat DOM integration', () => {
  it('P0-2: hides Other workspaces in wide layout with visible sidebar and restores when sidebar is collapsed or narrow', () => {
    const { win, doc, api } = createDomHarness(1024, 768)
    doc.body.innerHTML = `
      <div id="right-drawer">
        <div class="tabs-section">Tabs</div>
        <div class="other-section">
          <div id="other-heading">其他工作区</div>
          <div id="other-row-1" role="button">Workspace A</div>
          <div id="other-row-2" role="button">Workspace B</div>
        </div>
      </div>
    `
    api.configure(baseConfig())

    const heading = doc.getElementById('other-heading')!
    const row1 = doc.getElementById('other-row-1')!
    const row2 = doc.getElementById('other-row-2')!
    // Non-destructive hiding via display:none + data marker
    expect(heading.style.display).toBe('none')
    expect(row1.style.display).toBe('none')
    expect(row2.style.display).toBe('none')
    expect(heading.getAttribute('data-orca-compat-hidden-other-workspaces')).toBe('1')

    // Simulate left sidebar collapsed ("显示侧边栏" button appears)
    const revealBtn = doc.createElement('button')
    revealBtn.setAttribute('aria-label', '显示侧边栏')
    revealBtn.getBoundingClientRect = () =>
      ({ width: 32, height: 32, left: 8, top: 8, right: 40, bottom: 40 }) as DOMRect
    doc.body.appendChild(revealBtn)
    api.syncNow()

    expect(heading.style.display).toBe('')
    expect(row1.style.display).toBe('')
    expect(row2.style.display).toBe('')
    expect(heading.getAttribute('data-orca-compat-hidden-other-workspaces')).toBeNull()

    // Remove reveal button and test narrow viewport (< 700)
    revealBtn.remove()
    Object.defineProperty(win, 'innerWidth', { value: 520, configurable: true })
    api.syncNow()
    expect(heading.style.display).toBe('')
  })

  it('P0-4: hides bottom-left search box and renders live Token/Quota remaining bar with tap-to-refresh', () => {
    const { doc, posted, api } = createDomHarness(1024, 768)
    doc.body.innerHTML = `
      <div id="bottom-row">
        <button aria-label="Filter">F</button>
        <div id="search-pill"><input placeholder="搜索" /></div>
        <button aria-label="New">+</button>
      </div>
    `
    const row = doc.getElementById('bottom-row')!
    row.getBoundingClientRect = () =>
      ({ width: 300, height: 52, left: 10, top: 700, right: 310, bottom: 752 }) as DOMRect

    api.configure(baseConfig())

    const pill = doc.getElementById('search-pill')!
    expect(pill.style.display).toBe('none')
    expect(pill.getAttribute('data-orca-compat-hidden-search')).toBe('1')

    const quotaBar = doc.getElementById('orca-compat-quota-bar')!
    expect(quotaBar).not.toBeNull()
    expect(quotaBar.textContent).toContain('AGY')
    expect(quotaBar.textContent).toContain('82%')
    expect(quotaBar.textContent).toContain('Claude')
    expect(quotaBar.textContent).toContain('74%')

    quotaBar.click()
    expect(posted).toContainEqual({ action: 'refreshQuota' })

    // Graceful empty state fallback
    api.configure(baseConfig({ quotaJson: JSON.stringify({ providers: [], updatedAt: null }) }))
    expect(quotaBar.textContent).toContain('暂无配额数据')
  })

  it('P0-5: renders always-visible context usage bar with /compact button and compacting state', () => {
    const { doc, posted, api } = createDomHarness(1024, 768)
    doc.body.innerHTML = `
      <div id="composer" data-testid="native-chat-composer">
        <textarea data-native-chat-prompt-editor="true"></textarea>
      </div>
    `
    const composer = doc.getElementById('composer')!
    composer.getBoundingClientRect = () =>
      ({ width: 600, height: 90, left: 340, top: 650, right: 940, bottom: 740 }) as DOMRect

    api.configure(baseConfig())

    const bar = doc.getElementById('orca-compat-context-bar')!
    expect(bar).not.toBeNull()
    expect(bar.textContent).toContain('183k / 1M · 18%')

    const compactBtn = doc.getElementById('orca-compat-compact-btn') as HTMLButtonElement
    expect(compactBtn).not.toBeNull()
    expect(compactBtn.disabled).toBe(false)
    compactBtn.click()
    expect(posted).toContainEqual({ action: 'requestCompact', sessionId: 'sess-1' })

    // Compacting in-flight state disables button
    api.configure(
      baseConfig({
        contextJson: JSON.stringify({
          sessionId: 'sess-1',
          usedTokens: 183000,
          windowTokens: 1000000,
          percentage: 18.3,
          canCompact: true,
          compacting: true
        })
      })
    )
    const compactBtnBusy = doc.getElementById('orca-compat-compact-btn') as HTMLButtonElement
    expect(compactBtnBusy.disabled).toBe(true)
    expect(compactBtnBusy.textContent).toContain('压缩中…')

    // Provider supporting /compact without numeric token readout (e.g. Antigravity)
    api.configure(
      baseConfig({
        contextJson: JSON.stringify({
          sessionId: 'sess-agy',
          usedTokens: null,
          windowTokens: null,
          percentage: null,
          canCompact: true,
          compacting: false
        })
      })
    )
    const barAgy = doc.getElementById('orca-compat-context-bar')!
    expect(barAgy).not.toBeNull()
    expect(barAgy.textContent).toContain('上下文')
    expect(barAgy.textContent).toContain('/compact')
  })

  it('P0-6: supports Esc, Cmd+B/Cmd+\\, Cmd+L, Cmd+Shift+[/] with IME protection', () => {
    const { win, doc, posted, api } = createDomHarness(1024, 768)
    const sidebarClicked = vi.fn()
    const drawerDismissed = vi.fn()

    doc.body.innerHTML = `
      <button id="toggle-sidebar" aria-label="隐藏侧边栏">Hide</button>
      <button id="dismiss-drawer" aria-label="关闭抽屉">Dismiss</button>
      <div data-testid="native-chat-composer">
        <textarea id="editor" data-native-chat-prompt-editor="true"></textarea>
      </div>
    `
    const toggleBtn = doc.getElementById('toggle-sidebar')!
    toggleBtn.getBoundingClientRect = () =>
      ({ width: 32, height: 32, left: 10, top: 10, right: 42, bottom: 42 }) as DOMRect
    toggleBtn.addEventListener('click', sidebarClicked)

    const dismissBtn = doc.getElementById('dismiss-drawer')!
    dismissBtn.getBoundingClientRect = () =>
      ({ width: 40, height: 40, left: 500, top: 100, right: 540, bottom: 140 }) as DOMRect
    dismissBtn.addEventListener('click', drawerDismissed)

    const editor = doc.getElementById('editor') as HTMLTextAreaElement
    const focusSpy = vi.spyOn(editor, 'focus')

    api.configure(baseConfig())

    // IME composing Esc must NOT dismiss drawer
    win.dispatchEvent(
      new win.KeyboardEvent('keydown', {
        key: 'Escape',
        keyCode: 229,
        bubbles: true,
        cancelable: true
      })
    )
    expect(drawerDismissed).not.toHaveBeenCalled()

    // Non-composing Esc dismisses drawer and posts shortcut event
    win.dispatchEvent(
      new win.KeyboardEvent('keydown', {
        key: 'Escape',
        keyCode: 27,
        bubbles: true,
        cancelable: true
      })
    )
    expect(drawerDismissed).toHaveBeenCalledTimes(1)

    // Cmd+B toggles sidebar
    win.dispatchEvent(
      new win.KeyboardEvent('keydown', {
        key: 'b',
        code: 'KeyB',
        metaKey: true,
        bubbles: true,
        cancelable: true
      })
    )
    expect(sidebarClicked).toHaveBeenCalledTimes(1)

    // Cmd+L focuses chat composer
    win.dispatchEvent(
      new win.KeyboardEvent('keydown', {
        key: 'l',
        code: 'KeyL',
        metaKey: true,
        bubbles: true,
        cancelable: true
      })
    )
    expect(focusSpy).toHaveBeenCalled()

    // Cmd+Shift+] emits nextTab
    win.dispatchEvent(
      new win.KeyboardEvent('keydown', {
        key: ']',
        code: 'BracketRight',
        metaKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true
      })
    )
    expect(posted).toContainEqual({ action: 'shortcut', shortcut: 'nextTab' })
  })
})
