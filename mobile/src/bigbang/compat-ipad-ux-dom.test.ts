// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

function loadIpadUxCompatInstallerScript(): string {
  const swiftPath = resolve(
    __dirname,
    '../../modules/orca-mobile-web-shell/ios/MobileWebShellIpadUxCompat.swift'
  )
  const swiftSource = readFileSync(swiftPath, 'utf8')
  const match = swiftSource.match(/static let installerScript = #"""\n([\s\S]*?)\n\s*"""#/)
  if (!match) {
    throw new Error('Could not locate MobileWebShellIpadUxCompat.installerScript')
  }
  return match[1]
}

const INSTALLER_SCRIPT = loadIpadUxCompatInstallerScript()

type PostedEvent = { action: string; text?: string }

function mockVisibleRect(el: Element, width = 120, height = 36): void {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      width,
      height,
      x: 0,
      y: 0,
      toJSON: () => ({})
    })
  })
}

function setupCompatHarness() {
  document.body.innerHTML = ''
  const posted: PostedEvent[] = []
  ;(window as unknown as Record<string, unknown>).webkit = {
    messageHandlers: {
      orcaIpadUxCompat: {
        postMessage: (payload: PostedEvent) => {
          posted.push(payload)
        }
      }
    }
  }
  const compat = (window as unknown as Record<string, unknown>).__orcaIpadUxCompat as
    | {
        configure: (cfg: Record<string, string> | null) => void
        setHardwareKeyboardConnected: (connected: boolean) => void
        extractCleanMessageText: (rowEl: Element) => string
        syncNow: () => void
      }
    | undefined
  if (!compat) {
    // Execute installer once per jsdom/happy-dom window.
    window.eval(INSTALLER_SCRIPT)
  }
  const installed = (window as unknown as Record<string, unknown>).__orcaIpadUxCompat as {
    configure: (cfg: Record<string, string> | null) => void
    setHardwareKeyboardConnected: (connected: boolean) => void
    extractCleanMessageText: (rowEl: Element) => string
    syncNow: () => void
  }
  installed.configure({
    enabled: '1',
    sendMessageLabel: 'Send message',
    copyMessageLabel: 'Copy message',
    commonCopyLabel: 'Copy',
    selectTextLabel: 'Select text',
    dismissDrawerLabel: 'Dismiss drawer',
    bigBangLabel: '大爆炸'
  })
  return { compat: installed, posted }
}

describe('MobileWebShellIpadUxCompat (stock desktop WebShell b0e4fac6907a)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('sends on plain Enter only with hardware keyboard attached; preserves Shift+Enter, Cmd+Enter, IME, suggestion popup, and touch software keyboard', () => {
    const { compat } = setupCompatHarness()

    document.body.innerHTML = `
      <div data-testid="native-chat-composer">
        <div data-native-chat-prompt-editor="true" contenteditable="true" role="textbox">Hello</div>
        <div data-testid="native-chat-composer-actions">
          <div role="button" aria-label="Send message">Send</div>
        </div>
      </div>
    `
    const editor = document.querySelector('[data-native-chat-prompt-editor="true"]') as HTMLElement
    const sendBtn = document.querySelector('[aria-label="Send message"]') as HTMLElement
    mockVisibleRect(editor, 400, 44)
    mockVisibleRect(sendBtn, 36, 36)

    let sendClicks = 0
    sendBtn.addEventListener('click', () => {
      sendClicks += 1
    })

    // 1) Hardware keyboard CONNECTED: plain Enter -> Send once & preventDefault.
    compat.setHardwareKeyboardConnected(true)
    const plainEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      keyCode: 13,
      bubbles: true,
      cancelable: true
    })
    editor.dispatchEvent(plainEnter)
    expect(plainEnter.defaultPrevented).toBe(true)
    expect(sendClicks).toBe(1)

    // Held repeat Enter -> swallowed, NO double-send.
    const repeatEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      keyCode: 13,
      repeat: true,
      bubbles: true,
      cancelable: true
    })
    editor.dispatchEvent(repeatEnter)
    expect(repeatEnter.defaultPrevented).toBe(true)
    expect(sendClicks).toBe(1)

    // 2) Shift + Enter -> passes through for newline, NO send!
    const shiftEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      keyCode: 13,
      shiftKey: true,
      bubbles: true,
      cancelable: true
    })
    editor.dispatchEvent(shiftEnter)
    expect(shiftEnter.defaultPrevented).toBe(false)
    expect(sendClicks).toBe(1)

    // 3) Cmd + Enter -> passes through to stock bundle handler (no double-send from compat).
    const cmdEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      keyCode: 13,
      metaKey: true,
      bubbles: true,
      cancelable: true
    })
    editor.dispatchEvent(cmdEnter)
    expect(cmdEnter.defaultPrevented).toBe(false)
    expect(sendClicks).toBe(1)

    // 4) IME composition (isComposing=true OR keyCode=229) -> passes through untouched!
    const imeEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      keyCode: 13,
      isComposing: true,
      bubbles: true,
      cancelable: true
    })
    editor.dispatchEvent(imeEnter)
    expect(imeEnter.defaultPrevented).toBe(false)
    expect(sendClicks).toBe(1)

    const ime229 = new KeyboardEvent('keydown', {
      key: 'Enter',
      keyCode: 229,
      bubbles: true,
      cancelable: true
    })
    editor.dispatchEvent(ime229)
    expect(ime229.defaultPrevented).toBe(false)
    expect(sendClicks).toBe(1)

    // 5) Suggestion popup visible -> Enter passes through untouched!
    const menuCard = document.createElement('div')
    menuCard.setAttribute('data-testid', 'native-chat-composer-menu-card')
    mockVisibleRect(menuCard, 300, 160)
    document.body.appendChild(menuCard)

    const popupEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      keyCode: 13,
      bubbles: true,
      cancelable: true
    })
    editor.dispatchEvent(popupEnter)
    expect(popupEnter.defaultPrevented).toBe(false)
    expect(sendClicks).toBe(1)
    menuCard.remove()

    // 6) Hardware keyboard DISCONNECTED (touch software keyboard): plain Enter passes through!
    compat.setHardwareKeyboardConnected(false)
    const touchEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      keyCode: 13,
      bubbles: true,
      cancelable: true
    })
    editor.dispatchEvent(touchEnter)
    expect(touchEnter.defaultPrevented).toBe(false)
    expect(sendClicks).toBe(1)
  })

  it('never hijacks long-press directly; injects Big Bang into the existing long-press action sheet next to Copy and keeps original options intact', () => {
    const { compat, posted } = setupCompatHarness()

    document.body.innerHTML = `
      <div data-testid="chat-row:msg-42">
        <div>
          <p id="prose-p">请查看 <a id="msg-link" href="https://orca.dev/docs">https://orca.dev/docs</a> 和 <code>MobileVncPane.tsx</code>。</p>
          <p>版本 0.0.86 已就绪。</p>
        </div>
        <div class="actions">
          <div role="button" aria-label="Copy message"><svg></svg>Copy</div>
          <div role="button" aria-label="More actions"><svg></svg>More</div>
        </div>
      </div>
    `
    compat.syncNow()

    // Inline Big Bang button injected immediately after Copy message button.
    const bigBangBtn = document.querySelector('[data-orca-bigbang-compat="inline-btn"]') as HTMLElement
    expect(bigBangBtn).not.toBeNull()
    expect(bigBangBtn.getAttribute('aria-label')).toBe('大爆炸')

    bigBangBtn.click()
    expect(posted).toHaveLength(1)
    expect(posted[0]).toEqual({
      action: 'openBigBang',
      text: '请查看 https://orca.dev/docs 和 MobileVncPane.tsx。\n版本 0.0.86 已就绪。'
    })

    // Long-pressing on prose (even past 1000ms) MUST NOT directly open Big Bang or preventDefault!
    const proseP = document.getElementById('prose-p')!
    const textNode = proseP.firstChild!
    const downEv = new MouseEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
      clientX: 100,
      clientY: 100,
      button: 0
    })
    textNode.dispatchEvent(downEv)
    vi.advanceTimersByTime(1500)
    expect(downEv.defaultPrevented).toBe(false)
    expect(posted).toHaveLength(1)

    // WebShell's own long-press menu (BottomDrawer + ActionSheetContent) opens with Copy, separator, Select text, Fork.
    const modal = document.createElement('div')
    modal.setAttribute('aria-modal', 'true')
    modal.innerHTML = `
      <div role="button" aria-label="Dismiss drawer" id="backdrop-dismiss"></div>
      <div data-testid="bottom-drawer-sheet">
        <div id="action-group">
          <div role="button" aria-label="Copy message" id="orig-copy"><svg width="16" stroke="#888"></svg><span>Copy message</span></div>
          <div class="hairline-sep"></div>
          <div role="button" aria-label="Select text" id="orig-select"><svg width="16" stroke="#888"></svg><span>Select text</span></div>
          <div class="hairline-sep"></div>
          <div role="button" aria-label="Fork from this response" id="orig-fork"><svg width="16" stroke="#888"></svg><span>Fork from this response</span></div>
        </div>
      </div>
    `
    mockVisibleRect(modal, 1024, 768)
    document.body.appendChild(modal)
    compat.syncNow()

    // Original options remain intact, and Big Bang is injected immediately after Copy message with matching separator.
    const actionGroup = document.getElementById('action-group')!
    const roleButtons = Array.from(actionGroup.querySelectorAll('[role="button"]')).map((b) =>
      b.getAttribute('aria-label')
    )
    expect(roleButtons).toEqual([
      'Copy message',
      '大爆炸',
      'Select text',
      'Fork from this response'
    ])
    const injectedSep = actionGroup.querySelector('[data-orca-bigbang-compat="sheet-sep"]')
    expect(injectedSep).not.toBeNull()

    // Clicking an original option (Copy message) fires its original handler and NEVER triggers Big Bang.
    let origCopyClicks = 0
    const origCopy = document.getElementById('orig-copy') as HTMLElement
    origCopy.addEventListener('click', () => {
      origCopyClicks += 1
    })
    origCopy.click()
    expect(origCopyClicks).toBe(1)
    expect(posted).toHaveLength(1)

    // Clicking the injected Big Bang option dismisses the sheet and opens Big Bang with the message text.
    let dismissClicks = 0
    const backdropDismiss = document.getElementById('backdrop-dismiss') as HTMLElement
    backdropDismiss.addEventListener('click', () => {
      dismissClicks += 1
    })
    const sheetBigBang = actionGroup.querySelector('[data-orca-bigbang-compat="sheet-row"]') as HTMLElement
    expect(sheetBigBang).not.toBeNull()
    sheetBigBang.click()
    expect(dismissClicks).toBe(1)
    expect(posted).toHaveLength(2)
    expect(posted[1]).toEqual({
      action: 'openBigBang',
      text: '请查看 https://orca.dev/docs 和 MobileVncPane.tsx。\n版本 0.0.86 已就绪。'
    })
  })

  it('supports user own-message Chinese action sheet (复制 + 选择文本) and ignores non-message sheets', () => {
    const { compat, posted } = setupCompatHarness()
    compat.configure({
      enabled: '1',
      sendMessageLabel: '发送消息',
      copyMessageLabel: '复制消息',
      commonCopyLabel: '复制',
      selectTextLabel: '选择文本',
      dismissDrawerLabel: '关闭抽屉',
      bigBangLabel: '大爆炸'
    })

    document.body.innerHTML = `
      <div data-testid="chat-row:user-1">
        <p id="user-text">你好，请帮我检查这段配置。</p>
      </div>
    `
    const userP = document.getElementById('user-text')!
    userP.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 50, clientY: 50 }))
    vi.advanceTimersByTime(1000)
    expect(posted).toHaveLength(0)

    // Non-message sheet (no Select text) must NOT be modified.
    const otherModal = document.createElement('div')
    otherModal.setAttribute('aria-modal', 'true')
    otherModal.innerHTML = `
      <div role="button" aria-label="复制"><span>复制</span></div>
      <div role="button" aria-label="删除"><span>删除</span></div>
    `
    mockVisibleRect(otherModal, 1024, 768)
    document.body.appendChild(otherModal)
    compat.syncNow()
    expect(otherModal.querySelector('[data-orca-bigbang-compat="sheet-row"]')).toBeNull()
    otherModal.remove()

    // User own-message sheet (复制 + 编辑 + 选择文本) gets 大爆炸 right after 复制.
    const userModal = document.createElement('div')
    userModal.setAttribute('aria-modal', 'true')
    userModal.innerHTML = `
      <div role="button" aria-label="关闭抽屉" id="zh-dismiss"></div>
      <div data-testid="bottom-drawer-sheet">
        <div id="zh-group">
          <div role="button" aria-label="复制"><svg width="16" stroke="#aaa"></svg><span>复制</span></div>
          <div class="sep"></div>
          <div role="button" aria-label="编辑"><svg width="16" stroke="#aaa"></svg><span>编辑</span></div>
          <div class="sep"></div>
          <div role="button" aria-label="选择文本"><svg width="16" stroke="#aaa"></svg><span>选择文本</span></div>
        </div>
      </div>
    `
    mockVisibleRect(userModal, 1024, 768)
    document.body.appendChild(userModal)
    compat.syncNow()

    const zhGroup = document.getElementById('zh-group')!
    const labels = Array.from(zhGroup.querySelectorAll('[role="button"]')).map((b) =>
      b.getAttribute('aria-label')
    )
    expect(labels).toEqual(['复制', '大爆炸', '编辑', '选择文本'])

    let zhDismissed = 0
    document.getElementById('zh-dismiss')!.addEventListener('click', () => {
      zhDismissed += 1
    })
    ;(zhGroup.querySelector('[data-orca-bigbang-compat="sheet-row"]') as HTMLElement).click()
    expect(zhDismissed).toBe(1)
    expect(posted).toEqual([{ action: 'openBigBang', text: '你好，请帮我检查这段配置。' }])
  })
})
