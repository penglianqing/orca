import { describe, expect, it, vi } from 'vitest'
import { MOBILE_WEB_PAGE_ROUTES } from '../../../../config/scripts/build/mobile-web-app/mobile-web-page-routes.mjs'
import {
  BRIDGE_MEDIA_DRAW_VERB,
  mediaPickResultSchema,
  mediaReleaseResultSchema
} from '../../mobile-web-shell/bridge/native-capabilities/bridge-media-verbs'
import { BridgeNativeVerbRefusedError } from '../../mobile-web-shell/host-bridge/bridge-host-errors'
import { MediaHandleRegistry } from '../../mobile-web-shell/native-capabilities/media-handle-registry'
import { routeViewOf } from '../../mobile-web-shell/routing/page-route-policy'
import type { Translate } from '../../i18n/mobile-i18n'
import { createCompatDrawingArm } from './compat-drawing-arm'
import { resolveCompatDrawingConfig } from './compat-drawing-config'
import { isPencilKitDrawingAvailable } from './pencilkit-availability'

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
    expect(isPencilKitDrawingAvailable({ OS: 'ios', isPad: true }, { isSupported: () => true })).toBe(
      true
    )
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
  it('keeps native.media.draw on iPad with PencilKit and strips it everywhere else', () => {
    const raw = routeViewOf(MOBILE_WEB_PAGE_ROUTES, '/h/h1/session/w1')
    expect(raw.routeGrants).toContain(BRIDGE_MEDIA_DRAW_VERB)

    const enabled = withSupportedDrawing(raw, true)
    expect(enabled.routeGrants).toContain(BRIDGE_MEDIA_DRAW_VERB)
    expect(
      enabled.pageRouteGrants.find((route) => route.pathname === '/h/[hostId]/session/[worktreeId]')
        ?.grants
    ).toContain(BRIDGE_MEDIA_DRAW_VERB)

    const disabled = withSupportedDrawing(raw, false)
    expect(disabled.routeGrants).not.toContain(BRIDGE_MEDIA_DRAW_VERB)
    expect(disabled.routeGrants).toContain('native.media.pick')
    expect(
      disabled.pageRouteGrants.every((route) => !route.grants.includes(BRIDGE_MEDIA_DRAW_VERB))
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
  const zhTranslate = ((key: string, fallback?: string) => {
    const map: Record<string, string> = {
      'chat.composer.addToMessage': '添加到消息',
      'session.nativeChatAttachActions.photos': '照片',
      'session.nativeChatAttachActions.files': '文件',
      'session.nativeChatAttachActions.createDrawing': '创建手绘'
    }
    return map[key] ?? fallback ?? key
  }) as Translate

  it('activates compat drawing config only when iPad PencilKit is supported and the loaded desktop bundle lacks native.media.draw', () => {
    expect(
      resolveCompatDrawingConfig({
        drawingSupported: true,
        routeGrants: ['native.media.pick', 'native.media.read', 'native.media.release'],
        t: zhTranslate
      })
    ).toEqual({
      sheetTitle: '添加到消息',
      photosLabel: '照片',
      filesLabel: '文件',
      drawingLabel: '创建手绘'
    })

    // Dormant when the desktop bundle already grants native.media.draw natively.
    expect(
      resolveCompatDrawingConfig({
        drawingSupported: true,
        routeGrants: ['native.media.pick', BRIDGE_MEDIA_DRAW_VERB],
        t: zhTranslate
      })
    ).toBeNull()

    // Dormant on iPhone / Android / builds without PencilKit.
    expect(
      resolveCompatDrawingConfig({
        drawingSupported: false,
        routeGrants: ['native.media.pick'],
        t: zhTranslate
      })
    ).toBeNull()

    // Dormant on routes without media picking.
    expect(
      resolveCompatDrawingConfig({
        drawingSupported: true,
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
