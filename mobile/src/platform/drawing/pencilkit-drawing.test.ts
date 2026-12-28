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
