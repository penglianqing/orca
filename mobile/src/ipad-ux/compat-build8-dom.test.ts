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
          displayName: 'Antigravity',
          shortName: 'AGY',
          headline: { remainingPercent: 78, usedPercent: 22, windowTag: '周', resetLabel: '4d' },
          windows: [
            {
              key: '5h',
              label: '5h',
              fullLabel: 'Gemini 3 Pro',
              remainingPercent: 84,
              usedPercent: 16,
              resetLabel: '3h26m',
              windowTag: '5h',
              isPrimary: true
            },
            {
              key: 'wk',
              label: '7d',
              fullLabel: '每周额度',
              remainingPercent: 78,
              usedPercent: 22,
              resetLabel: '4d',
              windowTag: '周',
              isPrimary: true
            }
          ]
        },
        {
          id: 'codex',
          displayName: 'Codex',
          shortName: 'Codex',
          headline: { remainingPercent: 80, usedPercent: 20, windowTag: '周', resetLabel: '5d' },
          windows: [
            {
              key: 'wk',
              label: '7d',
              fullLabel: '7天',
              remainingPercent: 80,
              usedPercent: 20,
              resetLabel: '5d',
              windowTag: '周',
              isPrimary: true
            }
          ]
        },
        {
          id: 'claude',
          displayName: 'Claude',
          shortName: 'Claude',
          headline: { remainingPercent: 95, usedPercent: 5, windowTag: '5h', resetLabel: '4h' },
          windows: [
            {
              key: '5h',
              label: '5h',
              fullLabel: '5 小时',
              remainingPercent: 95,
              usedPercent: 5,
              resetLabel: '4h',
              windowTag: '5h',
              isPrimary: true
            }
          ]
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
      compacting: false,
      modelLabel: 'Gemini Neon (High)',
      canSwitchModel: true,
      modelCatalog: {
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
          },
          {
            id: 'gpt-5.4',
            label: 'GPT-5.4',
            efforts: [{ id: 'high', label: 'High' }]
          }
        ]
      }
    }),
    suppressCloseToastUntil: '0',
    otherWorkspacesLabel: '其他工作区',
    searchPlaceholder: '搜索',
    showSidebarLabel: '显示侧边栏',
    hideSidebarLabel: '隐藏侧边栏',
    dismissDrawerLabel: '关闭抽屉',
    quotaTitleLabel: '配额余量',
    quotaDetailTitleLabel: '配额余量详情',
    quotaEmptyLabel: '暂无配额数据',
    quotaRefreshLabel: '刷新配额',
    quotaOpenDetailsLabel: '查看配额详情',
    quotaCloseLabel: '关闭',
    quotaResetsInTemplate: '{{time}}后重置',
    modelSectionLabel: '模型',
    effortSectionLabel: '推理强度',
    doneLabel: '完成',
    dashboardJson: JSON.stringify({
      updatedAt: 1700000000000,
      totalCount: 2,
      counts: { 'needs-you': 1, working: 1, done: 0, idle: 0 },
      indicator: 'needs-you',
      columns: [
        {
          bucket: 'needs-you',
          cards: [
            {
              id: 'h1:bot-item:b1:item-69',
              hostId: 'h1',
              worktreeId: 'folder:wt-bot',
              paneKey: 'bot-item:item-69',
              botItem: null,
              executionHost: null,
              sessionId: null,
              workspaceName: 'Ops Bot',
              title: '#69 Approve deploy',
              statusText: 'Waiting for input',
              bucket: 'needs-you',
              dotState: 'waiting',
              isFailed: false,
              unread: true,
              timeAt: 1700000000000,
              ageLabel: '2m',
              agentType: null,
              isBot: true,
              itemKind: 'bot-item'
            }
          ]
        },
        {
          bucket: 'working',
          cards: [
            {
              id: 'h1:wt-app:structured-agent-session-s2:main',
              hostId: 'h1',
              worktreeId: 'wt-app',
              paneKey: 'structured-agent-session-s2:main',
              sessionId: 's2',
              workspaceName: 'feature-ui',
              title: 'Running tests',
              statusText: 'Working',
              bucket: 'working',
              dotState: 'working',
              isFailed: false,
              unread: false,
              timeAt: 1700000000000,
              ageLabel: '1m',
              agentType: 'codex',
              isBot: false
            }
          ]
        },
        { bucket: 'done', cards: [] },
        { bucket: 'idle', cards: [] }
      ]
    }),
    workspaceBoardJson: JSON.stringify({
      updatedAt: 1700000000000,
      totalCount: 1,
      statuses: [
        { id: 'todo', label: '待办', color: 'neutral' },
        { id: 'in-progress', label: '进行中', color: 'conductor-progress' },
        { id: 'in-review', label: '评审中', color: 'conductor-review' },
        { id: 'completed', label: '完成', color: 'conductor-done' }
      ],
      columns: [
        {
          status: { id: 'todo', label: '待办', color: 'neutral' },
          cards: [
            {
              id: 'h1:wt-app',
              hostId: 'h1',
              worktreeId: 'wt-app',
              displayName: 'feature-ui',
              repo: 'orca',
              branch: 'feat/ui',
              statusId: 'todo',
              statusLabel: '待办',
              statusColor: 'neutral',
              canEditStatus: true,
              unread: false,
              timeAt: 1700000000000,
              ageLabel: '5m',
              activeSummary: '工作中',
              hasNeedsYou: false,
              hasWorking: true
            }
          ]
        },
        { status: { id: 'in-progress', label: '进行中', color: 'conductor-progress' }, cards: [] },
        { status: { id: 'in-review', label: '评审中', color: 'conductor-review' }, cards: [] },
        { status: { id: 'completed', label: '完成', color: 'conductor-done' }, cards: [] }
      ]
    }),
    dashboardTitleLabel: '智能体仪表盘',
    dashboardOpenLabel: '看板（智能体 / 工作区板）',
    dashboardRefreshLabel: '刷新',
    dashboardCloseLabel: '关闭',
    dashboardEmptyLabel: '暂无智能体',
    dashboardWorkspaceEmptyLabel: '暂无工作区',
    dashboardBucketEmptyLabel: '暂无',
    dashboardFailedBadgeLabel: '失败',
    dashboardChangeStatusLabel: '更改状态',
    dashboardAgentsTabLabel: '智能体',
    dashboardWorkspacesTabLabel: '工作区板',
    dashboardNeedsYouLabel: '需要你',
    dashboardWorkingLabel: '工作中',
    dashboardDoneLabel: '已完成',
    dashboardIdleLabel: '空闲',
    contextTitleLabel: '上下文',
    compactLabel: '压缩',
    compactingLabel: '压缩中…',
    switchModelLabel: '切换模型',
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

  it('P0-4: hides bottom-left search box, renders desktop-compact single-line quota strip, refreshes separately, and toggles full detail popover with backdrop/Esc close', () => {
    const { win, doc, posted, api } = createDomHarness(1024, 768)
    doc.body.innerHTML = `
      <div id="bots-header"><button id="bots-add-btn" aria-label="New bot">+</button></div>
      <div id="bottom-row">
        <button id="filter-btn" aria-label="Filter">F</button>
        <div id="search-pill"><input placeholder="搜索" /></div>
        <button id="bottom-add-btn" aria-label="New">+</button>
      </div>
      <div id="composer" data-testid="native-chat-composer">
        <button id="composer-add-btn" aria-label="Add attachment">+</button>
      </div>
    `
    const row = doc.getElementById('bottom-row')!
    row.getBoundingClientRect = () =>
      ({ width: 300, height: 52, left: 10, top: 700, right: 310, bottom: 752 }) as DOMRect
    const filterBtn = doc.getElementById('filter-btn') as HTMLElement
    filterBtn.getBoundingClientRect = () =>
      ({ width: 44, height: 44, left: 10, top: 704, right: 54, bottom: 748 }) as DOMRect

    api.configure(baseConfig())

    const pill = doc.getElementById('search-pill')!
    expect(pill.style.display).toBe('none')
    expect(pill.getAttribute('data-orca-compat-hidden-search')).toBe('1')

    // Build 11: ONLY the sidebar bottom-left trailing blue `+` button is non-destructively hidden;
    // top Bots `+` and chat composer `+` remain untouched.
    const bottomAddBtn = doc.getElementById('bottom-add-btn')!
    expect(bottomAddBtn.style.display).toBe('none')
    expect(bottomAddBtn.getAttribute('data-orca-compat-hidden-bottom-add')).toBe('1')
    expect(doc.getElementById('bots-add-btn')!.style.display).toBe('')
    expect(doc.getElementById('composer-add-btn')!.style.display).toBe('')
    expect(filterBtn.style.display).toBe('')

    const quotaBar = doc.getElementById('orca-compat-quota-bar')!
    expect(quotaBar).not.toBeNull()
    // Build 10: fixed 128px width (never flex-stretches), equal 44px height, no external refresh button, ultra-minimal `[Icon] 78%  [Icon] 80%`
    expect(quotaBar.style.width).toBe('128px')
    expect(quotaBar.style.height).toBe('44px')
    expect(quotaBar.style.flexGrow === '0' || quotaBar.style.flex.startsWith('0 0')).toBe(true)
    expect(doc.getElementById('orca-compat-quota-refresh-btn')).toBeNull()
    expect(quotaBar.textContent).toContain('78%')
    expect(quotaBar.textContent).toContain('80%')
    expect(quotaBar.textContent).not.toContain('周')
    expect(quotaBar.textContent).not.toContain('5h')
    expect(quotaBar.textContent).not.toContain('3h26m')
    expect(quotaBar.querySelectorAll('[data-orca-quota-provider]').length).toBe(2)

    // Clicking strip opens detail popover with all 3 providers + full windows + manual refresh inside popover
    const trigger = doc.getElementById('orca-compat-quota-trigger')!
    trigger.click()
    const popover = doc.getElementById('orca-compat-quota-popover')!
    expect(popover).not.toBeNull()
    expect(popover.querySelectorAll('[data-orca-quota-detail-provider]').length).toBe(3)
    expect(popover.textContent).toContain('Gemini 3 Pro')
    expect(popover.textContent).toContain('3h26m后重置')

    // Manual refresh inside detail popover works cleanly
    doc.getElementById('orca-compat-quota-popover-refresh')!.click()
    expect(posted).toContainEqual({ action: 'refreshQuota' })

    // Esc dismisses popover cleanly
    win.dispatchEvent(
      new win.KeyboardEvent('keydown', {
        key: 'Escape',
        keyCode: 27,
        bubbles: true,
        cancelable: true
      })
    )
    expect(doc.getElementById('orca-compat-quota-popover')).toBeNull()

    // Reopen and verify backdrop click closes it
    trigger.click()
    expect(doc.getElementById('orca-compat-quota-popover')).not.toBeNull()
    doc.getElementById('orca-compat-quota-backdrop')!.click()
    expect(doc.getElementById('orca-compat-quota-popover')).toBeNull()

    // Build 9/10 Option B: Single board entry button beside quota bar matches exact 44px height
    const boardBtn = doc.getElementById('orca-compat-dashboard-btn')!
    expect(boardBtn).not.toBeNull()
    expect(boardBtn.style.height).toBe('44px')
    expect(boardBtn.style.width).toBe('44px')
    expect(doc.getElementById('orca-compat-dashboard-dot')?.getAttribute('data-indicator')).toBe(
      'needs-you'
    )
    boardBtn.click()
    expect(posted).toContainEqual({ action: 'refreshDashboard' })

    const boardModal = doc.getElementById('orca-compat-dashboard-modal')!
    expect(boardModal).not.toBeNull()
    // Default tab: Agents 4 columns
    expect(boardModal.querySelectorAll('[data-orca-dashboard-column]').length).toBe(4)
    expect(boardModal.textContent).toContain('Ops Bot')

    // Switch to Workspace board tab
    doc.getElementById('orca-compat-board-tab-workspaces')!.click()
    expect(boardModal.querySelectorAll('[data-orca-workspace-column]').length).toBe(4)
    expect(boardModal.textContent).toContain('feature-ui')

    // Change workspace status via inline status chips
    const statusBtn = boardModal.querySelector(
      '[data-orca-workspace-status-btn="wt-app"]'
    ) as HTMLButtonElement
    statusBtn.click()
    const optBtn = boardModal.querySelector(
      '[data-orca-workspace-status-opt="in-progress"]'
    ) as HTMLButtonElement
    optBtn.click()
    expect(posted).toContainEqual({
      action: 'setWorkspaceStatus',
      worktreeId: 'wt-app',
      workspaceStatus: 'in-progress'
    })

    // Click workspace card opens workspace & closes board modal
    const openWsBtn = boardModal.querySelector(
      '[data-orca-workspace-open="wt-app"]'
    ) as HTMLButtonElement
    openWsBtn.click()
    expect(posted).toContainEqual({
      action: 'openWorkspaceCard',
      worktreeId: 'wt-app',
      executionHost: ''
    })
    expect(doc.getElementById('orca-compat-dashboard-modal')).toBeNull()

    // Reopen, verify Bot needs-you item badge, click card -> posts openDashboardCard & closes modal
    boardBtn.click()
    doc.getElementById('orca-compat-board-tab-agents')!.click()
    expect(doc.querySelector('[data-orca-dashboard-bot-item-badge="1"]')).not.toBeNull()
    const agentCard = doc.querySelector('[data-orca-dashboard-card]') as HTMLButtonElement
    agentCard.click()
    expect(posted).toContainEqual({
      action: 'openDashboardCard',
      worktreeId: 'folder:wt-bot',
      paneKey: 'bot-item:item-69',
      sessionId: '',
      botItem: '',
      executionHost: ''
    })
    expect(doc.getElementById('orca-compat-dashboard-modal')).toBeNull()
  })

  it('P0-5 / Build 10: renders context usage + current model + /compact with zero-focus model picker sheet', () => {
    const { win, doc, posted, api } = createDomHarness(1024, 768)
    const editorFocused = vi.fn()
    doc.body.innerHTML = `
      <div id="composer" data-testid="native-chat-composer">
        <textarea id="chat-editor" data-native-chat-prompt-editor="true"></textarea>
      </div>
    `
    const composer = doc.getElementById('composer')!
    composer.getBoundingClientRect = () =>
      ({ width: 600, height: 90, left: 340, top: 650, right: 940, bottom: 740 }) as DOMRect
    const editor = doc.getElementById('chat-editor') as HTMLTextAreaElement
    editor.addEventListener('focus', editorFocused)

    api.configure(baseConfig())

    const bar = doc.getElementById('orca-compat-context-bar')!
    expect(bar).not.toBeNull()
    expect(bar.textContent).toContain('183k / 1M · 18%')
    expect(bar.textContent).toContain('Gemini Neon (High)')

    // Clicking model badge opens zero-focus model & effort sheet WITHOUT focusing textarea
    const modelBtn = doc.getElementById('orca-compat-context-model')!
    modelBtn.click()
    expect(editorFocused).not.toHaveBeenCalled()
    expect(doc.activeElement).not.toBe(editor)
    expect(posted).toContainEqual({ action: 'refreshModelOptions', sessionId: 'sess-1' })

    const modelModal = doc.getElementById('orca-compat-model-modal')!
    expect(modelModal).not.toBeNull()
    expect(modelModal.textContent).toContain('Antigravity')
    expect(modelModal.textContent).toContain('GPT-5.4')
    expect(modelModal.textContent).toContain('Medium')

    // Selecting effort and model posts setSessionOption without ever touching textarea
    const effortBtn = modelModal.querySelector(
      '[data-orca-effort-choice="medium"]'
    ) as HTMLButtonElement
    effortBtn.click()
    expect(posted).toContainEqual({
      action: 'setSessionOption',
      sessionId: 'sess-1',
      key: 'effort',
      value: 'medium'
    })
    const gptBtn = modelModal.querySelector(
      '[data-orca-model-choice="gpt-5.4"]'
    ) as HTMLButtonElement
    gptBtn.click()
    expect(posted).toContainEqual({
      action: 'setSessionOption',
      sessionId: 'sess-1',
      key: 'model',
      value: 'gpt-5.4'
    })

    // Esc closes model modal WITHOUT focusing textarea
    win.dispatchEvent(
      new win.KeyboardEvent('keydown', {
        key: 'Escape',
        keyCode: 27,
        bubbles: true,
        cancelable: true
      })
    )
    expect(doc.getElementById('orca-compat-model-modal')).toBeNull()
    expect(editorFocused).not.toHaveBeenCalled()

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
          compacting: true,
          modelLabel: 'Gemini Neon (High)',
          canSwitchModel: true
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
          compacting: false,
          modelLabel: null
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
