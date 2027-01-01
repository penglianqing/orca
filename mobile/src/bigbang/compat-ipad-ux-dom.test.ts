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

  it('injects Big Bang button next to Copy, extracts clean message text, and supports 450ms long-press cancelled on scroll/move', () => {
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

    // Long-press (~450ms) on prose opens Big Bang with clean text.
    const proseP = document.getElementById('prose-p')!
    proseP.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 100, button: 0 })
    )
    vi.advanceTimersByTime(460)
    expect(posted).toHaveLength(2)
    expect(posted[1].text).toBe(
      '请查看 https://orca.dev/docs 和 MobileVncPane.tsx。\n版本 0.0.86 已就绪。'
    )

    // Moving > 10px cancels long-press cleanly (does NOT open Big Bang).
    proseP.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 100, button: 0 })
    )
    proseP.dispatchEvent(
      new MouseEvent('pointermove', { bubbles: true, clientX: 100, clientY: 118 })
    )
    vi.advanceTimersByTime(500)
    expect(posted).toHaveLength(2)

    // Pressing on a link never triggers Big Bang long-press.
    const linkEl = document.getElementById('msg-link')!
    linkEl.dispatchEvent(
      new MouseEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 100, button: 0 })
    )
    vi.advanceTimersByTime(500)
    expect(posted).toHaveLength(2)
  })
})
