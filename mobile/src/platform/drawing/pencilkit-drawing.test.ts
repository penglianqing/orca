import { describe, expect, it, vi } from 'vitest'
import { MOBILE_WEB_PAGE_ROUTES } from '../../../../config/scripts/build/mobile-web-app/mobile-web-page-routes.mjs'
import {
  BRIDGE_MEDIA_ANNOTATE_VERB,
  BRIDGE_MEDIA_DRAW_VERB,
  mediaPickResultSchema,
  mediaReleaseResultSchema
} from '../../mobile-web-shell/bridge/native-capabilities/bridge-media-verbs'
import { BridgeNativeVerbRefusedError } from '../../mobile-web-shell/host-bridge/bridge-host-errors'
import { MediaHandleRegistry } from '../../mobile-web-shell/native-capabilities/media-handle-registry'
import { routeViewOf } from '../../mobile-web-shell/routing/page-route-policy'
import type { Translate } from '../../i18n/mobile-i18n'
import {
  DRAWING_CANVAS_LOGICAL_SIZE,
  annotationAspectFitRect,
  annotationCanonicalSize,
  annotationCenteredOffset,
  annotationExportSize,
  annotationOverlayContentScaleFactor,
  annotationOverscrollInsets,
  annotationZoomRange,
  drawingCenteredOffset,
  drawingExportBounds,
  drawingOverscrollInsets,
  isSignificantAnnotationArrow,
  localToNormalizedAnnotationPoint,
  normalizedToLocalAnnotationPoint,
  reprojectCanonicalPoint
} from './annotation-geometry'
import { createCompatDrawingArm } from './compat-drawing-arm'
import { resolveCompatDrawingConfig } from './compat-drawing-config'
import { createCompatPickedFileCache } from './compat-picked-file-cache'
import {
  isPencilKitAnnotationAvailable,
  isPencilKitDrawingAvailable
} from './pencilkit-availability'

vi.mock('expo-file-system', () => ({ FileMode: { ReadOnly: 'r' } }))
vi.mock('react-native', () => ({ Platform: { OS: 'ios', isPad: false } }))

import { withSupportedDrawing } from './native-pencilkit'
import { createNativeMediaVerbServer } from '../media-picking/native-media'

function fakeFile(size: number) {
  return {
    size,
    open: () => ({
      offset: 0,
      readBytes: async () => new Uint8Array(0),
      close: () => {}
    })
  }
}

describe('isPencilKitDrawingAvailable', () => {
  it('returns true only on iPad when the native PencilKit module is present and supported', () => {
    expect(
      isPencilKitDrawingAvailable({ OS: 'ios', isPad: true }, { isSupported: () => true })
    ).toBe(true)
  })

  it('returns false on iPhone, Android, web, or when the native module is absent or unsupported', () => {
    expect(
      isPencilKitDrawingAvailable({ OS: 'ios', isPad: false }, { isSupported: () => true })
    ).toBe(false)
    expect(
      isPencilKitDrawingAvailable({ OS: 'android', isPad: true }, { isSupported: () => true })
    ).toBe(false)
    expect(
      isPencilKitDrawingAvailable({ OS: 'web', isPad: true }, { isSupported: () => true })
    ).toBe(false)
    expect(isPencilKitDrawingAvailable({ OS: 'ios', isPad: true }, null)).toBe(false)
    expect(
      isPencilKitDrawingAvailable({ OS: 'ios', isPad: true }, { isSupported: () => false })
    ).toBe(false)
    expect(
      isPencilKitDrawingAvailable(
        { OS: 'ios', isPad: true },
        {
          isSupported: () => {
            throw new Error('module broken')
          }
        }
      )
    ).toBe(false)
  })
})

describe('withSupportedDrawing', () => {
  it('keeps native.media.draw and native.media.annotate on iPad with PencilKit and strips them everywhere else', () => {
    const raw = routeViewOf(MOBILE_WEB_PAGE_ROUTES, '/h/h1/session/w1')
    expect(raw.routeGrants).toContain(BRIDGE_MEDIA_DRAW_VERB)
    expect(raw.routeGrants).toContain(BRIDGE_MEDIA_ANNOTATE_VERB)

    const enabled = withSupportedDrawing(raw, true, true)
    expect(enabled.routeGrants).toContain(BRIDGE_MEDIA_DRAW_VERB)
    expect(enabled.routeGrants).toContain(BRIDGE_MEDIA_ANNOTATE_VERB)
    expect(
      enabled.pageRouteGrants.find((route) => route.pathname === '/h/[hostId]/session/[worktreeId]')
        ?.grants
    ).toContain(BRIDGE_MEDIA_ANNOTATE_VERB)

    const disabled = withSupportedDrawing(raw, false, false)
    expect(disabled.routeGrants).not.toContain(BRIDGE_MEDIA_DRAW_VERB)
    expect(disabled.routeGrants).not.toContain(BRIDGE_MEDIA_ANNOTATE_VERB)
    expect(disabled.routeGrants).toContain('native.media.pick')
    expect(
      disabled.pageRouteGrants.every(
        (route) =>
          !route.grants.includes(BRIDGE_MEDIA_DRAW_VERB) &&
          !route.grants.includes(BRIDGE_MEDIA_ANNOTATE_VERB)
      )
    ).toBe(true)
  })
})

describe('native.media.draw bridge verb', () => {
  it('stages an exported PNG drawing and cleans up its temp file on handle release', async () => {
    const discarded: string[] = []
    const registry = new MediaHandleRegistry({
      now: () => 1_000,
      discard: (uri) => discarded.push(uri)
    })
    const launchDrawing = vi.fn(async () => ({
      uri: 'file:///tmp/orca-pencilkit-drawings/drawing-1.png',
      mimeType: 'image/png',
      width: 640,
      height: 480
    }))
    const server = createNativeMediaVerbServer({
      registry,
      launchLibrary: async () => ({ canceled: true, assets: [] }),
      launchFiles: async () => ({ canceled: true, assets: [] }),
      launchDrawing,
      readClipboardImage: async () => null,
      stageBase64: () => 'file:///clip.png',
      openFile: () => fakeFile(2048),
      ownsStagedUri: (uri) => uri.startsWith('file:'),
      copyIntoCache: (uri) => uri,
      discard: (uri) => discarded.push(uri),
      reportsSkipped: () => true
    })

    const result = mediaPickResultSchema.parse(
      await server(BRIDGE_MEDIA_DRAW_VERB, {
        title: '创建手绘',
        cancelLabel: '取消',
        doneLabel: '完成'
      })
    )
    expect(launchDrawing).toHaveBeenCalledWith({
      title: '创建手绘',
      cancelLabel: '取消',
      doneLabel: '完成'
    })
    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({
      mime: 'image/png',
      byteLength: 2048,
      width: 640,
      height: 480
    })
    expect(discarded).toEqual([])

    const released = mediaReleaseResultSchema.parse(
      await server('native.media.release', { handle: result.items[0]!.handle })
    )
    expect(released.released).toBe(true)
    expect(discarded).toEqual(['file:///tmp/orca-pencilkit-drawings/drawing-1.png'])
  })

  it('returns an empty list when the user cancels the drawing canvas', async () => {
    const registry = new MediaHandleRegistry({ now: () => 1_000, discard: () => {} })
    const server = createNativeMediaVerbServer({
      registry,
      launchLibrary: async () => ({ canceled: true, assets: [] }),
      launchFiles: async () => ({ canceled: true, assets: [] }),
      launchDrawing: async () => null,
      readClipboardImage: async () => null,
      stageBase64: () => 'file:///clip.png',
      openFile: () => fakeFile(0),
      ownsStagedUri: (uri) => uri.startsWith('file:'),
      copyIntoCache: (uri) => uri,
      discard: () => {},
      reportsSkipped: () => true
    })

    const result = mediaPickResultSchema.parse(await server(BRIDGE_MEDIA_DRAW_VERB, {}))
    expect(result.items).toEqual([])
  })

  it('refuses native.media.draw when the device has no drawing launcher', async () => {
    const registry = new MediaHandleRegistry({ now: () => 1_000, discard: () => {} })
    const server = createNativeMediaVerbServer({
      registry,
      launchLibrary: async () => ({ canceled: true, assets: [] }),
      launchFiles: async () => ({ canceled: true, assets: [] }),
      readClipboardImage: async () => null,
      stageBase64: () => 'file:///clip.png',
      openFile: () => fakeFile(0),
      ownsStagedUri: (uri) => uri.startsWith('file:'),
      copyIntoCache: (uri) => uri,
      discard: () => {},
      reportsSkipped: () => true
    })

    await expect(server(BRIDGE_MEDIA_DRAW_VERB, {})).rejects.toBeInstanceOf(
      BridgeNativeVerbRefusedError
    )
  })
})

describe('legacy desktop bundle compat drawing bridge', () => {
  const zhTranslate = ((key: string, fallback?: string, params?: Record<string, unknown>) => {
    const map: Record<string, string> = {
      'chat.composer.addToMessage': '添加到消息',
      'session.nativeChatAttachActions.photos': '照片',
      'session.nativeChatAttachActions.files': '文件',
      'session.nativeChatAttachActions.createDrawing': '创建手绘',
      'chat.composerAttachments.annotateImage': '标注',
      'chat.composerAttachments.removeImage': '移除图片',
      'chat.composerAttachments.removeFile': `移除 ${String(params?.name ?? '')}`,
      'chat.composerAttachments.uploadingImage': '正在上传图片',
      'chat.composerAttachments.uploadingFile': `正在上传 ${String(params?.name ?? '')}`
    }
    return map[key] ?? fallback ?? key
  }) as Translate

  it('activates compat drawing config only when iPad PencilKit is supported and the loaded desktop bundle lacks draw or annotate', () => {
    expect(
      resolveCompatDrawingConfig({
        drawingSupported: true,
        annotateSupported: true,
        routeGrants: ['native.media.pick', 'native.media.read', 'native.media.release'],
        t: zhTranslate
      })
    ).toEqual({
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
    })

    // Only annotate compat stays active if host already grants draw natively.
    expect(
      resolveCompatDrawingConfig({
        drawingSupported: true,
        annotateSupported: true,
        routeGrants: ['native.media.pick', BRIDGE_MEDIA_DRAW_VERB],
        t: zhTranslate
      })
    ).toMatchObject({
      enableCreateDrawing: '0',
      enableAnnotate: '1'
    })

    // Dormant when the desktop bundle already grants both draw and annotate natively.
    expect(
      resolveCompatDrawingConfig({
        drawingSupported: true,
        annotateSupported: true,
        routeGrants: ['native.media.pick', BRIDGE_MEDIA_DRAW_VERB, BRIDGE_MEDIA_ANNOTATE_VERB],
        t: zhTranslate
      })
    ).toBeNull()

    // Dormant on iPhone / Android / builds without PencilKit.
    expect(
      resolveCompatDrawingConfig({
        drawingSupported: false,
        annotateSupported: false,
        routeGrants: ['native.media.pick'],
        t: zhTranslate
      })
    ).toBeNull()

    // Dormant on routes without media picking.
    expect(
      resolveCompatDrawingConfig({
        drawingSupported: true,
        annotateSupported: true,
        routeGrants: ['navigate', 'storage'],
        t: zhTranslate
      })
    ).toBeNull()
  })

  it('arms once with TTL and disarms cleanly on direct Photos taps', () => {
    let clock = 10_000
    const arm = createCompatDrawingArm({ now: () => clock, ttlMs: 2500 })

    expect(arm.consume()).toBe(false)

    arm.arm()
    clock += 500
    expect(arm.consume()).toBe(true)
    // One-shot: second consume is false.
    expect(arm.consume()).toBe(false)

    arm.arm()
    arm.disarm()
    expect(arm.consume()).toBe(false)

    arm.arm()
    clock += 3000
    expect(arm.consume()).toBe(false)
  })

  it('routes armed native.media.pick library calls to PencilKit and leaves normal library picks untouched', async () => {
    let clock = 1_000
    const arm = createCompatDrawingArm({ now: () => clock, ttlMs: 2500 })
    const registry = new MediaHandleRegistry({ now: () => 1_000, discard: () => {} })
    const launchLibrary = vi.fn(async () => ({
      canceled: false,
      assets: [{ uri: 'file:///photo.jpg', mimeType: 'image/jpeg' }]
    }))
    const launchDrawing = vi.fn<
      () => Promise<{ uri: string; mimeType: string; width: number; height: number } | null>
    >(async () => ({
      uri: 'file:///tmp/orca-pencilkit-drawings/compat-1.png',
      mimeType: 'image/png',
      width: 500,
      height: 400
    }))

    const server = createNativeMediaVerbServer({
      registry,
      launchLibrary,
      launchFiles: async () => ({ canceled: true, assets: [] }),
      launchDrawing,
      consumeCompatDrawing: arm.consume,
      defaultDrawingLabels: () => ({ title: '创建手绘', cancelLabel: '取消', doneLabel: '完成' }),
      readClipboardImage: async () => null,
      stageBase64: () => 'file:///clip.png',
      openFile: () => fakeFile(1024),
      ownsStagedUri: (uri) => uri.startsWith('file:'),
      copyIntoCache: (uri) => uri,
      discard: () => {},
      reportsSkipped: () => true
    })

    // Armed: routes library pick to PencilKit canvas.
    arm.arm()
    const drawn = mediaPickResultSchema.parse(
      await server('native.media.pick', { source: 'library', multiple: true })
    )
    expect(launchDrawing).toHaveBeenCalledTimes(1)
    expect(launchLibrary).not.toHaveBeenCalled()
    expect(drawn.items).toHaveLength(1)
    expect(drawn.items[0]).toMatchObject({ mime: 'image/png', width: 500, height: 400 })

    // Next pick is unarmed: goes to regular photo library.
    const picked = mediaPickResultSchema.parse(
      await server('native.media.pick', { source: 'library', multiple: true })
    )
    expect(launchLibrary).toHaveBeenCalledTimes(1)
    expect(picked.items[0]).toMatchObject({ mime: 'image/jpeg' })

    // Armed + cancelled drawing returns empty without opening Photos.
    launchDrawing.mockResolvedValueOnce(null)
    arm.arm()
    clock += 100
    const cancelled = mediaPickResultSchema.parse(
      await server('native.media.pick', { source: 'library', multiple: true })
    )
    expect(cancelled.items).toEqual([])
    expect(launchLibrary).toHaveBeenCalledTimes(1)
  })
})

describe('native.media.annotate bridge verb and availability', () => {
  it('detects annotation availability only on iPad with annotateImage exported', () => {
    expect(
      isPencilKitAnnotationAvailable(
        { OS: 'ios', isPad: true },
        { isSupported: () => true, annotateImage: async () => ({ cancelled: true }) }
      )
    ).toBe(true)
    expect(
      isPencilKitAnnotationAvailable({ OS: 'ios', isPad: true }, { isSupported: () => true })
    ).toBe(false)
    expect(
      isPencilKitAnnotationAvailable(
        { OS: 'ios', isPad: false },
        { isSupported: () => true, annotateImage: async () => ({ cancelled: true }) }
      )
    ).toBe(false)
  })

  it('stages source image chunks, invokes annotateImage, mints result handle, and cleans up staged source', async () => {
    const discarded: string[] = []
    const registry = new MediaHandleRegistry({
      now: () => 1_000,
      discard: (uri) => discarded.push(uri)
    })
    const launchAnnotate = vi.fn(async () => ({
      uri: 'file:///tmp/orca-pencilkit-drawings/orca-annotated-1.png',
      mimeType: 'image/png',
      width: 1200,
      height: 900
    }))
    const server = createNativeMediaVerbServer({
      registry,
      launchLibrary: async () => ({ canceled: true, assets: [] }),
      launchFiles: async () => ({ canceled: true, assets: [] }),
      launchAnnotate,
      readClipboardImage: async () => null,
      stageBase64: () => 'file:///tmp/staged-annotate-src.png',
      openFile: () => fakeFile(4096),
      ownsStagedUri: (uri) => uri.startsWith('file:'),
      copyIntoCache: (uri) => uri,
      discard: (uri) => discarded.push(uri),
      reportsSkipped: () => true
    })

    const chunk1 = Buffer.from('hello ').toString('base64')
    const chunk2 = Buffer.from('world!').toString('base64')
    await server(BRIDGE_MEDIA_ANNOTATE_VERB, { action: 'stage', offset: 0, base64: chunk1 })
    await server(BRIDGE_MEDIA_ANNOTATE_VERB, { action: 'stage', offset: 6, base64: chunk2 })

    const result = mediaPickResultSchema.parse(
      await server(BRIDGE_MEDIA_ANNOTATE_VERB, {
        action: 'run',
        byteLength: 12,
        mime: 'image/png',
        title: '标注',
        penLabel: '画笔',
        arrowLabel: '箭头',
        textLabel: '文字'
      })
    )

    expect(launchAnnotate).toHaveBeenCalledWith({
      sourceUri: 'file:///tmp/staged-annotate-src.png',
      title: '标注',
      penLabel: '画笔',
      arrowLabel: '箭头',
      textLabel: '文字'
    })
    expect(result.items).toHaveLength(1)
    expect(result.items[0]).toMatchObject({
      mime: 'image/png',
      byteLength: 4096,
      width: 1200,
      height: 900
    })
    // Staged input source is cleaned up immediately after annotate finishes.
    expect(discarded).toEqual(['file:///tmp/staged-annotate-src.png'])
  })

  it('tracks picked image files per session with HEIC-to-JPG alias and clears temp copies on session end', async () => {
    const discarded: string[] = []
    let copySeq = 0
    const cache = createCompatPickedFileCache({
      copyToCache: (src) => `${src}.copy-${++copySeq}`,
      discard: (uri) => discarded.push(uri)
    })

    await cache.remember('screenshot.png', 'image/png', 'file:///cache/s1.png')
    await cache.remember('IMG_001.HEIC', 'image/heic', 'file:///cache/s2.heic')
    await cache.remember('notes.pdf', 'application/pdf', 'file:///cache/notes.pdf')

    expect(cache.resolve('screenshot.png')).toBe('file:///cache/s1.png.copy-1')
    expect(cache.resolve('IMG_001.heic')).toBe('file:///cache/s2.heic.copy-2')
    expect(cache.resolve('IMG_001.jpg')).toBe('file:///cache/s2.heic.copy-2')
    expect(cache.resolve('notes.pdf')).toBeNull()

    cache.clear()
    expect(cache.resolve('screenshot.png')).toBeNull()
    expect(discarded).toEqual(['file:///cache/s1.png.copy-1', 'file:///cache/s2.heic.copy-2'])
  })
})

describe('annotation coordinate mapping across rotation and Split View resize', () => {
  it('maintains zero coordinate drift for arrows, text anchors, and canonical PencilKit strokes across repeated rotations', () => {
    const imageSize = { width: 1600, height: 1000 }
    const canonical = annotationCanonicalSize(imageSize)
    expect(canonical).toEqual({ width: 1000, height: 625 })

    const portraitRect = annotationAspectFitRect(imageSize, {
      x: 16,
      y: 16,
      width: 736,
      height: 980
    })
    const landscapeRect = annotationAspectFitRect(imageSize, {
      x: 16,
      y: 16,
      width: 1162,
      height: 680
    })
    const splitViewRect = annotationAspectFitRect(imageSize, {
      x: 16,
      y: 16,
      width: 340,
      height: 760
    })

    // Anchor a UI button located at (35%, 62%) of the screenshot.
    const originalAnchor = { x: 0.35, y: 0.62 }
    const ptInPortrait = normalizedToLocalAnnotationPoint(originalAnchor, portraitRect)
    const backToNormalized = localToNormalizedAnnotationPoint(ptInPortrait, portraitRect)
    expect(Math.abs(backToNormalized.x - originalAnchor.x)).toBeLessThan(1e-12)
    expect(Math.abs(backToNormalized.y - originalAnchor.y)).toBeLessThan(1e-12)

    // Reproject canonical PencilKit stroke point across Portrait -> Landscape -> Split View -> Portrait.
    const ptInLandscape = reprojectCanonicalPoint(
      ptInPortrait,
      portraitRect,
      canonical,
      landscapeRect
    )
    const expectedLandscape = normalizedToLocalAnnotationPoint(originalAnchor, landscapeRect)
    expect(Math.abs(ptInLandscape.x - expectedLandscape.x)).toBeLessThan(1e-10)
    expect(Math.abs(ptInLandscape.y - expectedLandscape.y)).toBeLessThan(1e-10)

    const ptInSplit = reprojectCanonicalPoint(
      ptInLandscape,
      landscapeRect,
      canonical,
      splitViewRect
    )
    const expectedSplit = normalizedToLocalAnnotationPoint(originalAnchor, splitViewRect)
    expect(Math.abs(ptInSplit.x - expectedSplit.x)).toBeLessThan(1e-10)
    expect(Math.abs(ptInSplit.y - expectedSplit.y)).toBeLessThan(1e-10)

    const ptBackInPortrait = reprojectCanonicalPoint(
      ptInSplit,
      splitViewRect,
      canonical,
      portraitRect
    )
    expect(Math.abs(ptBackInPortrait.x - ptInPortrait.x)).toBeLessThan(1e-10)
    expect(Math.abs(ptBackInPortrait.y - ptInPortrait.y)).toBeLessThan(1e-10)
  })

  it('filters micro-tap arrows and sizes exports <= 2048px without upscaling small images', () => {
    const viewSize = { width: 800, height: 600 }
    expect(isSignificantAnnotationArrow({ x: 0.5, y: 0.5 }, { x: 0.505, y: 0.505 }, viewSize)).toBe(
      false
    )
    expect(isSignificantAnnotationArrow({ x: 0.2, y: 0.3 }, { x: 0.4, y: 0.5 }, viewSize)).toBe(
      true
    )

    expect(annotationExportSize({ width: 800, height: 600 })).toEqual({ width: 800, height: 600 })
    expect(annotationExportSize({ width: 4000, height: 3000 })).toEqual({
      width: 2048,
      height: 1536
    })
    expect(annotationExportSize({ width: 1500, height: 3000 })).toEqual({
      width: 1024,
      height: 2048
    })
  })

  it('evaluates arrow significance in screen visual points across zoom scales', () => {
    const canonicalSize = { width: 1000, height: 750 }
    // 5 canonical units (~3.5pt at fitScale=0.7) is filtered out at 1x fit zoom...
    expect(
      isSignificantAnnotationArrow({ x: 0.5, y: 0.5 }, { x: 0.505, y: 0.5 }, canonicalSize, 14, 0.7)
    ).toBe(false)
    // ...but at 4x zoom (zoomScale=2.8), 5 canonical units spans 14pt on screen and is accepted.
    expect(
      isSignificantAnnotationArrow({ x: 0.5, y: 0.5 }, { x: 0.505, y: 0.5 }, canonicalSize, 14, 2.8)
    ).toBe(true)
    // Tiny micro-tap (<14pt even at 4x zoom) is still rejected.
    expect(
      isSignificantAnnotationArrow(
        { x: 0.5, y: 0.5 },
        { x: 0.501, y: 0.501 },
        canonicalSize,
        14,
        2.8
      )
    ).toBe(false)
  })

  it('crops big 2400x2400 canvas exports tightly around stroke bounds with 28pt padding and <= 2000px cap', () => {
    // Stroke drawn slightly right of center on the 2400x2400 canvas: x=1100..1450, y=1050..1300
    const compact = drawingExportBounds({ x: 1100, y: 1050, width: 350, height: 250 }, 2)
    expect(compact.cropRect).toEqual({
      x: 1072,
      y: 1022,
      width: 406,
      height: 306
    })
    expect(compact.pixelSize).toEqual({ width: 812, height: 612 })

    // Large drawing spanning 1800x1200pt is still capped at <= 2000px on its longest edge.
    const large = drawingExportBounds({ x: 300, y: 600, width: 1800, height: 1200 }, 2)
    expect(large.pixelSize.width).toBeLessThanOrEqual(2000)
    expect(large.pixelSize.height).toBeLessThanOrEqual(2000)
    expect(large.pixelSize.width).toBe(2000)
  })

  it('centers initial 2400x2400 viewport and provides overscroll insets for edge drawing', () => {
    const viewport = { width: 1133, height: 680 }
    const clearance = 108
    const insets = drawingOverscrollInsets(viewport, clearance, 1)
    expect(insets.left).toBeGreaterThanOrEqual(200)
    expect(insets.right).toBeGreaterThanOrEqual(200)
    expect(insets.top).toBeGreaterThanOrEqual(180)
    expect(insets.bottom).toBeGreaterThanOrEqual(240)

    const center = {
      x: DRAWING_CANVAS_LOGICAL_SIZE.width * 0.5,
      y: DRAWING_CANVAS_LOGICAL_SIZE.height * 0.5
    }
    const offset = drawingCenteredOffset(center, viewport, clearance, insets, 1)
    // Logical center (1200, 1200) projects to screen horizontal center and unobstructed vertical center.
    expect(center.x - offset.x).toBeCloseTo(viewport.width * 0.5, 5)
    expect(center.y - offset.y).toBeCloseTo((viewport.height - clearance) * 0.5, 5)
  })

  it('supports 0.75x-6.0x annotation zoom with overscroll allowing bottom-right corner to reach screen center', () => {
    const canonical = annotationCanonicalSize({ width: 1600, height: 1000 })
    const viewport = { width: 1133, height: 650 }
    const safeTop = 16
    const safeBottom = 108
    const fitBounds = {
      x: 16,
      y: safeTop,
      width: viewport.width - 32,
      height: viewport.height - safeTop - safeBottom
    }
    const fitted = annotationAspectFitRect(canonical, fitBounds)
    const fitScale = fitted.width / canonical.width
    const range = annotationZoomRange(fitScale)
    expect(range.minZoom).toBeCloseTo(fitScale * 0.75, 6)
    expect(range.maxZoom).toBeCloseTo(fitScale * 6, 6)

    const insets = annotationOverscrollInsets(viewport, safeTop, safeBottom)
    const centeredAtFit = annotationCenteredOffset(canonical, fitScale, fitBounds)
    const scaledFitW = canonical.width * fitScale
    const scaledFitH = canonical.height * fitScale
    expect(centeredAtFit.x).toBeGreaterThanOrEqual(-insets.left)
    expect(centeredAtFit.x).toBeLessThanOrEqual(scaledFitW - viewport.width + insets.right)
    expect(centeredAtFit.y).toBeGreaterThanOrEqual(-insets.top)
    expect(centeredAtFit.y).toBeLessThanOrEqual(scaledFitH - viewport.height + insets.bottom)

    // At 2.5x zoom, bottom-right corner (scaledW, scaledH) can scroll to the visible center above PKToolPicker.
    const zoom25 = fitScale * 2.5
    const scaledW = canonical.width * zoom25
    const scaledH = canonical.height * zoom25
    const visibleCenterY = (viewport.height - safeBottom) * 0.5
    const neededOffsetX = scaledW - viewport.width * 0.5
    const neededOffsetY = scaledH - visibleCenterY
    const maxOffsetX = scaledW - viewport.width + insets.right
    const maxOffsetY = scaledH - viewport.height + insets.bottom
    expect(neededOffsetX).toBeLessThanOrEqual(maxOffsetX + 1e-6)
    expect(neededOffsetY).toBeLessThanOrEqual(maxOffsetY + 1e-6)

    // Overlay contentScaleFactor scales crisply up to 3x relative zoom (capped at 6).
    expect(annotationOverlayContentScaleFactor(2, fitScale, fitScale)).toBeCloseTo(2, 5)
    expect(annotationOverlayContentScaleFactor(2, fitScale * 2.5, fitScale)).toBeCloseTo(5, 5)
    expect(annotationOverlayContentScaleFactor(2, fitScale * 6, fitScale)).toBeCloseTo(6, 5)
  })
})
