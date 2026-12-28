// @vitest-environment happy-dom
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

function loadDrawingCompatScript(): string {
  const swiftPath = path.resolve(
    import.meta.dirname,
    '../../../modules/orca-mobile-web-shell/ios/MobileWebShellDrawingCompat.swift'
  )
  const source = fs.readFileSync(swiftPath, 'utf8')
  const match = /static let installerScript = #"""\n([\s\S]*?)\n\s*"""#/.exec(source)
  if (!match?.[1]) {
    throw new Error('Could not extract installerScript from MobileWebShellDrawingCompat.swift')
  }
  return match[1]
}

type DrawingCompatGlobal = typeof globalThis & {
  __orcaDrawingCompat?: {
    configure: (
      config: {
        sheetTitle: string
        photosLabel: string
        filesLabel: string
        drawingLabel: string
      } | null
    ) => void
  }
}

function makeRow(label: string, onClick?: () => void): HTMLDivElement {
  const row = document.createElement('div')
  row.setAttribute('role', 'button')
  row.setAttribute('aria-label', label)
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  icon.setAttribute('width', '16')
  icon.setAttribute('height', '16')
  const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  icon.appendChild(rect)
  row.appendChild(icon)
  const text = document.createElement('div')
  text.textContent = label
  row.appendChild(text)
  if (onClick) {
    row.addEventListener('click', onClick)
  }
  return row
}

function makeAddToMessageSheet(args: {
  sheetTitle: string
  photosLabel: string
  filesLabel: string
  includeNativeDrawingLabel?: string
  onPhotosClick?: () => void
}) {
  const sheet = document.createElement('div')
  const heading = document.createElement('div')
  heading.setAttribute('role', 'heading')
  heading.textContent = args.sheetTitle
  sheet.appendChild(heading)

  const group = document.createElement('div')
  const photosRow = makeRow(args.photosLabel, args.onPhotosClick)
  const sep = document.createElement('div')
  sep.style.height = '1px'
  sep.style.marginLeft = '56px'
  const filesRow = makeRow(args.filesLabel)

  group.appendChild(photosRow)
  if (args.includeNativeDrawingLabel) {
    group.appendChild(sep.cloneNode(false))
    group.appendChild(makeRow(args.includeNativeDrawingLabel))
  }
  group.appendChild(sep)
  group.appendChild(filesRow)
  sheet.appendChild(group)
  document.body.appendChild(sheet)
  return { sheet, group, photosRow, filesRow }
}

afterEach(() => {
  ;(globalThis as DrawingCompatGlobal).__orcaDrawingCompat?.configure(null)
  document.body.innerHTML = ''
})

describe('MobileWebShellDrawingCompat DOM script', () => {
  const actions: string[] = []
  const win = window as unknown as {
    webkit?: { messageHandlers?: { orcaDrawingCompat?: { postMessage: (msg: string) => void } } }
  }
  win.webkit = {
    messageHandlers: {
      orcaDrawingCompat: {
        postMessage: (msg: string) => {
          actions.push(msg)
        }
      }
    }
  }
  // Execute the exact Swift-embedded installer script once into happy-dom.
  new Function(loadDrawingCompatScript())()
  const compat = (globalThis as DrawingCompatGlobal).__orcaDrawingCompat!

  it('injects 创建手绘 between 照片 and 文件 and arms drawing before triggering photos click', () => {
    actions.length = 0
    const onPhotosClick = vi.fn()
    const { group } = makeAddToMessageSheet({
      sheetTitle: '添加到消息',
      photosLabel: '照片',
      filesLabel: '文件',
      onPhotosClick
    })

    compat.configure({
      sheetTitle: '添加到消息',
      photosLabel: '照片',
      filesLabel: '文件',
      drawingLabel: '创建手绘'
    })

    const buttons = Array.from(group.querySelectorAll('[role="button"]'))
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['照片', '创建手绘', '文件'])
    expect(buttons[1]?.textContent?.trim()).toBe('创建手绘')
    expect(buttons[1]?.querySelectorAll('svg path').length).toBe(2)

    ;(buttons[1] as HTMLElement).click()
    expect(actions).toEqual(['arm'])
    expect(onPhotosClick).toHaveBeenCalledTimes(1)
  })

  it('does not inject a duplicate when the loaded desktop bundle already renders Create Drawing', () => {
    const { group } = makeAddToMessageSheet({
      sheetTitle: 'Add to message',
      photosLabel: 'Photos',
      filesLabel: 'Files',
      includeNativeDrawingLabel: 'Create Drawing'
    })

    compat.configure({
      sheetTitle: 'Add to message',
      photosLabel: 'Photos',
      filesLabel: 'Files',
      drawingLabel: 'Create Drawing'
    })

    const buttons = Array.from(group.querySelectorAll('[role="button"]'))
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Photos',
      'Create Drawing',
      'Files'
    ])
    expect(group.querySelectorAll('[data-orca-drawing-compat]').length).toBe(0)
  })

  it('removes injected rows cleanly when disabled', () => {
    const { group } = makeAddToMessageSheet({
      sheetTitle: '添加到消息',
      photosLabel: '照片',
      filesLabel: '文件'
    })

    compat.configure({
      sheetTitle: '添加到消息',
      photosLabel: '照片',
      filesLabel: '文件',
      drawingLabel: '创建手绘'
    })
    expect(group.querySelectorAll('[role="button"]').length).toBe(3)

    compat.configure(null)
    expect(group.querySelectorAll('[role="button"]').length).toBe(2)
    expect(group.querySelectorAll('[data-orca-drawing-compat]').length).toBe(0)
  })
})
