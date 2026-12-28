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

type CompatMessage =
  | string
  | {
      action: 'annotate'
      requestId: string
      dataUrl: string
      fileName: string
    }

type CompatConfig = {
  enableCreateDrawing?: '1' | '0'
  enableAnnotate?: '1' | '0'
  sheetTitle: string
  photosLabel: string
  filesLabel: string
  drawingLabel: string
  annotateLabel?: string
  removeImageLabel?: string
  removeFilePrefix?: string
  removeFileSuffix?: string
  uploadingImageLabel?: string
  uploadingFilePrefix?: string
}

type DrawingCompatGlobal = typeof globalThis & {
  __orcaDrawingCompat?: {
    configure: (config: CompatConfig | null) => void
    completeAnnotate: (
      requestId: string,
      base64: string | null,
      mimeType: string | null
    ) => boolean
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

function makeComposerDom(args?: { readonly initialText?: string }) {
  const composer = document.createElement('div')
  composer.setAttribute('data-testid', 'native-chat-composer')

  const strip = document.createElement('div')
  composer.appendChild(strip)

  const editor = document.createElement('div')
  editor.setAttribute('role', 'textbox')
  editor.setAttribute('aria-multiline', 'true')
  editor.setAttribute('contenteditable', 'true')
  editor.textContent = args?.initialText ?? 'hello draft text'
  composer.appendChild(editor)

  document.body.appendChild(composer)
  return { composer, strip, editor }
}

function addPhotoThumb(args: {
  strip: HTMLElement
  src: string
  removeLabel: string
  uploadingLabel?: string
  nativeAnnotateLabel?: string
  onPreview?: () => void
  onRemove?: () => void
}) {
  const thumb = document.createElement('div')
  thumb.style.width = '58px'
  thumb.style.height = '58px'

  const previewBtn = document.createElement('div')
  previewBtn.setAttribute('role', 'button')
  previewBtn.setAttribute('aria-label', 'Attached image')
  if (args.onPreview) {
    previewBtn.addEventListener('click', args.onPreview)
  }
  const img = document.createElement('img')
  if (args.src) {
    img.setAttribute('src', args.src)
  }
  previewBtn.appendChild(img)
  thumb.appendChild(previewBtn)

  if (args.uploadingLabel) {
    const uploading = document.createElement('div')
    uploading.setAttribute('aria-label', args.uploadingLabel)
    thumb.appendChild(uploading)
  }

  if (args.nativeAnnotateLabel) {
    const nativeBtn = document.createElement('div')
    nativeBtn.setAttribute('role', 'button')
    nativeBtn.setAttribute('aria-label', args.nativeAnnotateLabel)
    nativeBtn.textContent = args.nativeAnnotateLabel
    thumb.appendChild(nativeBtn)
  }

  const removeBtn = document.createElement('div')
  removeBtn.setAttribute('role', 'button')
  removeBtn.setAttribute('aria-label', args.removeLabel)
  removeBtn.addEventListener('click', () => {
    args.onRemove?.()
    thumb.remove()
  })
  thumb.appendChild(removeBtn)

  args.strip.appendChild(thumb)
  return { thumb, previewBtn, removeBtn, img }
}

function addFileCard(args: {
  strip: HTMLElement
  fileName: string
  removeLabel: string
  uploadingLabel?: string
  onRemove?: () => void
}) {
  const card = document.createElement('div')
  card.style.height = '58px'

  const fileText = document.createElement('div')
  fileText.setAttribute('role', 'button')
  fileText.textContent = args.fileName
  card.appendChild(fileText)

  if (args.uploadingLabel) {
    const uploading = document.createElement('div')
    uploading.setAttribute('aria-label', args.uploadingLabel)
    card.appendChild(uploading)
  }

  const removeBtn = document.createElement('div')
  removeBtn.setAttribute('role', 'button')
  removeBtn.setAttribute('aria-label', args.removeLabel)
  removeBtn.addEventListener('click', () => {
    args.onRemove?.()
    card.remove()
  })
  card.appendChild(removeBtn)

  args.strip.appendChild(card)
  return { card, removeBtn }
}

const ZH_CONFIG: CompatConfig = {
  enableCreateDrawing: '1',
  enableAnnotate: '1',
  sheetTitle: '添加到消息',
  photosLabel: '照片',
  filesLabel: '文件',
  drawingLabel: '创建手绘',
  annotateLabel: '标注',
  removeImageLabel: '移除图片',
  removeFilePrefix: '移除 ',
  removeFileSuffix: '',
  uploadingImageLabel: '正在上传图片',
  uploadingFilePrefix: '正在上传 '
}

afterEach(() => {
  ;(globalThis as DrawingCompatGlobal).__orcaDrawingCompat?.configure(null)
  document.body.innerHTML = ''
})

describe('MobileWebShellDrawingCompat DOM script', () => {
  const messages: CompatMessage[] = []
  const win = window as unknown as {
    webkit?: {
      messageHandlers?: {
        orcaDrawingCompat?: { postMessage: (msg: CompatMessage) => void }
      }
    }
  }
  win.webkit = {
    messageHandlers: {
      orcaDrawingCompat: {
        postMessage: (msg: CompatMessage) => {
          messages.push(msg)
        }
      }
    }
  }
  // Execute the exact Swift-embedded installer script once into happy-dom.
  new Function(loadDrawingCompatScript())()
  const compat = (globalThis as DrawingCompatGlobal).__orcaDrawingCompat!

  it('injects 创建手绘 between 照片 and 文件 and arms drawing before triggering photos click', () => {
    messages.length = 0
    const onPhotosClick = vi.fn()
    const { group } = makeAddToMessageSheet({
      sheetTitle: '添加到消息',
      photosLabel: '照片',
      filesLabel: '文件',
      onPhotosClick
    })

    compat.configure(ZH_CONFIG)

    const buttons = Array.from(group.querySelectorAll('[role="button"]'))
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['照片', '创建手绘', '文件'])
    expect(buttons[1]?.textContent?.trim()).toBe('创建手绘')
    expect(buttons[1]?.querySelectorAll('svg path').length).toBe(2)

    ;(buttons[1] as HTMLElement).click()
    expect(messages).toEqual(['arm'])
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
      enableCreateDrawing: '1',
      enableAnnotate: '1',
      sheetTitle: 'Add to message',
      photosLabel: 'Photos',
      filesLabel: 'Files',
      drawingLabel: 'Create Drawing',
      annotateLabel: 'Annotate',
      removeImageLabel: 'Remove image',
      removeFilePrefix: 'Remove ',
      removeFileSuffix: ''
    })

    const buttons = Array.from(group.querySelectorAll('[role="button"]'))
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Photos',
      'Create Drawing',
      'Files'
    ])
    expect(group.querySelectorAll('[data-orca-drawing-compat]').length).toBe(0)
  })

  it('injects 标注 on photo thumbs and image file cards without breaking remove or preview, and skips non-images', () => {
    messages.length = 0
    const onPreview = vi.fn()
    const onRemovePhoto = vi.fn()
    const { strip } = makeComposerDom()

    const photo = addPhotoThumb({
      strip,
      src: 'data:image/png;base64,iVBORw0KGgo=',
      removeLabel: '移除图片',
      onPreview,
      onRemove: onRemovePhoto
    })
    const uploadingPhoto = addPhotoThumb({
      strip,
      src: 'data:image/png;base64,iVBORw0KGgo=',
      removeLabel: '移除图片',
      uploadingLabel: '正在上传图片'
    })
    const pngFile = addFileCard({
      strip,
      fileName: 'screenshot.png',
      removeLabel: '移除 screenshot.png'
    })
    const pdfFile = addFileCard({
      strip,
      fileName: 'report.pdf',
      removeLabel: '移除 report.pdf'
    })

    compat.configure(ZH_CONFIG)

    const photoBtn = photo.thumb.querySelector(
      '[data-orca-annotate-compat="btn"]'
    ) as HTMLButtonElement | null
    expect(photoBtn).not.toBeNull()
    expect(photoBtn?.textContent).toBe('标注')
    expect(photoBtn?.getAttribute('aria-label')).toBe('标注')

    // Uploading image must not receive an Annotate button yet.
    expect(uploadingPhoto.thumb.querySelector('[data-orca-annotate-compat="btn"]')).toBeNull()
    // Image file card receives Annotate; non-image PDF card does not.
    const fileBtn = pngFile.card.querySelector(
      '[data-orca-annotate-compat="btn"]'
    ) as HTMLButtonElement | null
    expect(fileBtn).not.toBeNull()
    expect(fileBtn?.textContent).toBe('标注')
    expect(pdfFile.card.querySelector('[data-orca-annotate-compat="btn"]')).toBeNull()

    // Clicking Annotate does not trigger preview or remove, and posts full dataUrl to native.
    photoBtn?.click()
    expect(onPreview).not.toHaveBeenCalled()
    expect(onRemovePhoto).not.toHaveBeenCalled()
    expect(messages).toHaveLength(1)
    expect(messages[0]).toMatchObject({
      action: 'annotate',
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      fileName: ''
    })

    // Original remove button still works independently.
    compat.completeAnnotate((messages[0] as { requestId: string }).requestId, null, null)
    photo.removeBtn.click()
    expect(onRemovePhoto).toHaveBeenCalledTimes(1)
  })

  it('keeps draft untouched on cancel and replaces only the annotated attachment while preserving text and sibling attachments on done', () => {
    messages.length = 0
    const onRemoveFirst = vi.fn()
    const onRemoveSecond = vi.fn()
    const pastedFiles: File[] = []
    const { strip, editor } = makeComposerDom({ initialText: 'Keep this message text' })

    editor.addEventListener('paste', (event) => {
      const clipboardData = (event as ClipboardEvent).clipboardData
      const item = clipboardData ? Array.from(clipboardData.items)[0] : null
      const file = item?.getAsFile()
      if (file) {
        pastedFiles.push(file)
      }
    })

    const first = addPhotoThumb({
      strip,
      src: 'data:image/png;base64,AAAA',
      removeLabel: '移除图片',
      onRemove: onRemoveFirst
    })
    const second = addPhotoThumb({
      strip,
      src: 'data:image/jpeg;base64,BBBB',
      removeLabel: '移除图片',
      onRemove: onRemoveSecond
    })
    const pdf = addFileCard({
      strip,
      fileName: 'spec.pdf',
      removeLabel: '移除 spec.pdf'
    })

    compat.configure(ZH_CONFIG)
    const firstBtn = first.thumb.querySelector(
      '[data-orca-annotate-compat="btn"]'
    ) as HTMLButtonElement

    // 1) Cancel preserves everything.
    firstBtn.click()
    const cancelReq = messages[0] as { requestId: string }
    expect(compat.completeAnnotate(cancelReq.requestId, null, null)).toBe(false)
    expect(onRemoveFirst).not.toHaveBeenCalled()
    expect(pastedFiles).toHaveLength(0)
    expect(first.thumb.isConnected).toBe(true)
    expect(editor.textContent).toBe('Keep this message text')

    // 2) Done removes only the annotated image and pastes the new PNG into the editor.
    firstBtn.click()
    const doneReq = messages[1] as { requestId: string }
    const annotatedBase64 = btoa('PNG_BYTES_OK')
    expect(compat.completeAnnotate(doneReq.requestId, annotatedBase64, 'image/png')).toBe(true)

    expect(onRemoveFirst).toHaveBeenCalledTimes(1)
    expect(first.thumb.isConnected).toBe(false)
    expect(onRemoveSecond).not.toHaveBeenCalled()
    expect(second.thumb.isConnected).toBe(true)
    expect(pdf.card.isConnected).toBe(true)
    expect(editor.textContent).toBe('Keep this message text')
    expect(pastedFiles).toHaveLength(1)
    expect(pastedFiles[0]?.type).toBe('image/png')
    expect(pastedFiles[0]?.size).toBe('PNG_BYTES_OK'.length)
  })

  it('annotates an image picked via Files and replaces it via the paste pipeline', () => {
    messages.length = 0
    const onRemoveFile = vi.fn()
    const pastedFiles: File[] = []
    const { strip, editor } = makeComposerDom({ initialText: 'Check this screenshot' })

    editor.addEventListener('paste', (event) => {
      const clipboardData = (event as ClipboardEvent).clipboardData
      const file = clipboardData ? Array.from(clipboardData.items)[0]?.getAsFile() : null
      if (file) {
        pastedFiles.push(file)
      }
    })

    const fileCard = addFileCard({
      strip,
      fileName: 'IMG_42.PNG',
      removeLabel: 'Remove IMG_42.PNG',
      onRemove: onRemoveFile
    })

    compat.configure({
      enableCreateDrawing: '0',
      enableAnnotate: '1',
      sheetTitle: 'Add to message',
      photosLabel: 'Photos',
      filesLabel: 'Files',
      drawingLabel: 'Create Drawing',
      annotateLabel: 'Annotate',
      removeImageLabel: 'Remove image',
      removeFilePrefix: 'Remove ',
      removeFileSuffix: '',
      uploadingImageLabel: 'Uploading image',
      uploadingFilePrefix: 'Uploading '
    })

    const btn = fileCard.card.querySelector(
      '[data-orca-annotate-compat="btn"]'
    ) as HTMLButtonElement
    expect(btn).not.toBeNull()
    btn.click()

    expect(messages).toHaveLength(1)
    expect(messages[0]).toMatchObject({
      action: 'annotate',
      dataUrl: '',
      fileName: 'IMG_42.PNG'
    })

    const req = messages[0] as { requestId: string }
    expect(compat.completeAnnotate(req.requestId, btoa('ANNOTATED'), 'image/png')).toBe(true)
    expect(onRemoveFile).toHaveBeenCalledTimes(1)
    expect(fileCard.card.isConnected).toBe(false)
    expect(pastedFiles).toHaveLength(1)
    expect(editor.textContent).toBe('Check this screenshot')
  })

  it('discards annotation result when the user switches session/tab before completion', () => {
    messages.length = 0
    const onRemove = vi.fn()
    const onPaste = vi.fn()
    const { strip, editor } = makeComposerDom({ initialText: 'Session A' })
    editor.addEventListener('paste', onPaste)

    const photo = addPhotoThumb({
      strip,
      src: 'data:image/png;base64,AAAA',
      removeLabel: '移除圖片',
      onRemove
    })

    compat.configure({
      enableCreateDrawing: '1',
      enableAnnotate: '1',
      sheetTitle: '加入到訊息',
      photosLabel: '照片',
      filesLabel: '檔案',
      drawingLabel: '建立手繪',
      annotateLabel: '標註',
      removeImageLabel: '移除圖片',
      removeFilePrefix: '移除 ',
      removeFileSuffix: ''
    })

    const btn = photo.thumb.querySelector('[data-orca-annotate-compat="btn"]') as HTMLButtonElement
    expect(btn.textContent).toBe('標註')
    btn.click()
    const req = messages[0] as { requestId: string }

    // Simulate switching away to another chat tab (old thumb unmounts).
    photo.thumb.remove()

    expect(compat.completeAnnotate(req.requestId, btoa('LATE_PNG'), 'image/png')).toBe(false)
    expect(onRemove).not.toHaveBeenCalled()
    expect(onPaste).not.toHaveBeenCalled()
  })

  it('does not inject duplicate Annotate button when host already renders one natively, and cleans up on disable', () => {
    const { strip } = makeComposerDom()
    const nativeThumb = addPhotoThumb({
      strip,
      src: 'data:image/png;base64,AAAA',
      removeLabel: 'Remove image',
      nativeAnnotateLabel: 'Annotate'
    })
    const compatThumb = addPhotoThumb({
      strip,
      src: 'data:image/png;base64,BBBB',
      removeLabel: 'Remove image'
    })

    compat.configure({
      enableCreateDrawing: '1',
      enableAnnotate: '1',
      sheetTitle: 'Add to message',
      photosLabel: 'Photos',
      filesLabel: 'Files',
      drawingLabel: 'Create Drawing',
      annotateLabel: 'Annotate',
      removeImageLabel: 'Remove image',
      removeFilePrefix: 'Remove ',
      removeFileSuffix: ''
    })

    expect(nativeThumb.thumb.querySelector('[data-orca-annotate-compat="btn"]')).toBeNull()
    expect(compatThumb.thumb.querySelector('[data-orca-annotate-compat="btn"]')).not.toBeNull()

    compat.configure(null)
    expect(document.querySelectorAll('[data-orca-annotate-compat]').length).toBe(0)
  })
})
