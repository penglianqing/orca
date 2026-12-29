import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT } from '../../../../../../src/shared/agent-session/agent-session-attachments'
import type * as MobileAgentImageFitModule from '../../../../files/attachments/mobile-agent-image-fit'
import type { MediaPicker } from '../../../../platform/media-picking/media-picker-contract'
import type { RpcClient } from '../../../../transport/rpc/rpc-client-contract'
import type * as MobileNativeChatImageAttachmentModule from './mobile-native-chat-image-attachment'
import {
  addMobileNativeChatDraftImages,
  mobileNativeChatDraftDestination,
  readMobileNativeChatDraftInputs,
  updateMobileNativeChatDraftInputs
} from '../drafts/mobile-native-chat-draft-inputs'

vi.mock('react-native', () => ({
  Platform: { OS: 'ios', select: (spec: Record<string, unknown>) => spec.ios ?? spec.default }
}))

vi.mock('../drafts/mobile-native-chat-draft-persistence', () => ({
  saveMobileNativeChatDraft: vi.fn()
}))

const pickerState = vi.hoisted(() => ({
  current: {
    canCreateDrawing: true,
    pickImage: vi.fn(),
    pickImages: vi.fn(),
    pickFiles: vi.fn()
  } as MediaPicker
}))

vi.mock('../../../../platform/media-picking/media-picker', () => ({
  useMediaPicker: () => pickerState.current
}))
vi.mock('../../../../platform/clipboard/clipboard', () => ({
  useClipboardReader: () => ({
    contents: async () => ({ text: false, image: false }),
    readImage: async () => null
  })
}))
vi.mock('../../../../files/attachments/mobile-agent-image-fit', async () => {
  const actual = await vi.importActual<typeof MobileAgentImageFitModule>(
    '../../../../files/attachments/mobile-agent-image-fit'
  )
  return {
    ...actual,
    fitMobileAgentImage: vi.fn(async (image) => image),
    fitMobileAgentImages: vi.fn(async (image) => [image])
  }
})
vi.mock('./mobile-native-chat-image-attachment', async () => {
  const actual = await vi.importActual<typeof MobileNativeChatImageAttachmentModule>(
    './mobile-native-chat-image-attachment'
  )
  return {
    ...actual,
    saveMobileChatImage: vi.fn(async () => '/host/annotated-uploaded.png')
  }
})

import { useMobileNativeChatImageUpload } from './use-mobile-native-chat-image-upload'

type HookArgs = Parameters<typeof useMobileNativeChatImageUpload>[0]
type HookResult = ReturnType<typeof useMobileNativeChatImageUpload>

let renderer: ReactTestRenderer | undefined
let latest: HookResult | undefined

function Harness(props: { args: HookArgs }): null {
  latest = useMobileNativeChatImageUpload(props.args)
  return null
}

function mountHook(args: HookArgs): HookResult {
  act(() => {
    const el = createElement(Harness, { args })
    if (renderer) {
      renderer.update(el)
    } else {
      renderer = create(el)
    }
  })
  return latest!
}

const SCOPE = 'drawing-test-scope'

afterEach(() => {
  act(() => renderer?.unmount())
  renderer = undefined
  latest = undefined
  updateMobileNativeChatDraftInputs(SCOPE, () => ({ images: [], files: [], skills: [] }))
  vi.clearAllMocks()
})

const fakeClient = {
  sendRequest: vi.fn()
} as unknown as RpcClient

describe('useMobileNativeChatImageUpload drawing gates', () => {
  it('exposes canCreateDrawing from the active media picker', () => {
    pickerState.current = {
      ...pickerState.current,
      canCreateDrawing: true
    }
    const enabled = mountHook({
      client: fakeClient,
      activeHandleRef: { current: null },
      getActiveWorktreeConnectionId: async () => null,
      connState: 'connected',
      scopeKey: SCOPE,
      structuredNativeChat: true,
      attachmentSessionId: 'session-1',
      showToast: vi.fn(),
      onImagesUploaded: vi.fn()
    })
    expect(enabled.canCreateDrawing).toBe(true)

    pickerState.current = {
      ...pickerState.current,
      canCreateDrawing: false
    }
    const disabled = mountHook({
      client: fakeClient,
      activeHandleRef: { current: null },
      getActiveWorktreeConnectionId: async () => null,
      connState: 'connected',
      scopeKey: SCOPE,
      structuredNativeChat: true,
      attachmentSessionId: 'session-1',
      showToast: vi.fn(),
      onImagesUploaded: vi.fn()
    })
    expect(disabled.canCreateDrawing).toBe(false)
  })

  it('does not open the drawing canvas while disconnected', async () => {
    const pickImages = vi.fn()
    pickerState.current = {
      ...pickerState.current,
      canCreateDrawing: true,
      pickImages
    }
    const hook = mountHook({
      client: fakeClient,
      activeHandleRef: { current: null },
      getActiveWorktreeConnectionId: async () => null,
      connState: 'disconnected',
      scopeKey: SCOPE,
      structuredNativeChat: true,
      attachmentSessionId: 'session-1',
      showToast: vi.fn(),
      onImagesUploaded: vi.fn()
    })

    await act(async () => {
      await hook.attachImage('drawing')
    })

    expect(pickImages).not.toHaveBeenCalled()
  })

  it('refuses with toast before opening the drawing canvas when image slots are full', async () => {
    const pickImages = vi.fn()
    const showToast = vi.fn()
    const onError = vi.fn()
    pickerState.current = {
      ...pickerState.current,
      canCreateDrawing: true,
      pickImages
    }
    addMobileNativeChatDraftImages(
      mobileNativeChatDraftDestination(SCOPE),
      Array.from({ length: AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT }, (_, idx) => ({
        path: `/host/img-${idx}.png`,
        previewUri: `file:///img-${idx}.png`
      }))
    )

    const hook = mountHook({
      client: fakeClient,
      activeHandleRef: { current: null },
      getActiveWorktreeConnectionId: async () => null,
      connState: 'connected',
      scopeKey: SCOPE,
      structuredNativeChat: true,
      attachmentSessionId: 'session-1',
      showToast,
      onError,
      onImagesUploaded: vi.fn()
    })

    await act(async () => {
      await hook.attachImage('drawing')
    })

    expect(pickImages).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(showToast).toHaveBeenCalledTimes(1)
  })

  it('preserves existing draft attachments when drawing is cancelled', async () => {
    const pickImages = vi.fn(async function* () {
      // Cancelled drawing yields no images.
    })
    const onImagesUploaded = vi.fn()
    const onError = vi.fn()
    pickerState.current = {
      ...pickerState.current,
      canCreateDrawing: true,
      pickImages
    }
    addMobileNativeChatDraftImages(mobileNativeChatDraftDestination(SCOPE), [
      { path: '/host/keep-me.png', previewUri: 'file:///keep-me.png' }
    ])

    const hook = mountHook({
      client: fakeClient,
      activeHandleRef: { current: null },
      getActiveWorktreeConnectionId: async () => null,
      connState: 'connected',
      scopeKey: SCOPE,
      structuredNativeChat: true,
      attachmentSessionId: 'session-1',
      showToast: vi.fn(),
      onError,
      onImagesUploaded
    })

    await act(async () => {
      await hook.attachImage('drawing')
    })

    expect(pickImages).toHaveBeenCalledWith('drawing')
    expect(onImagesUploaded).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
    expect(readMobileNativeChatDraftInputs(SCOPE).images).toHaveLength(1)
    expect(readMobileNativeChatDraftInputs(SCOPE).images[0]?.path).toBe('/host/keep-me.png')
  })

  it('replaces the target draft image in-place after annotation while preserving other attachments, and ignores cancelled or switched-session results', async () => {
    const annotateImage = vi.fn()
    pickerState.current = {
      ...pickerState.current,
      canCreateDrawing: true,
      canAnnotateImage: true,
      annotateImage
    }
    addMobileNativeChatDraftImages(mobileNativeChatDraftDestination(SCOPE), [
      { path: '/host/first.png', previewUri: 'file:///first.png' },
      { path: '/host/second.png', previewUri: 'file:///second.png' }
    ])
    const initial = readMobileNativeChatDraftInputs(SCOPE).images
    const firstId = initial[0]!.id
    const secondId = initial[1]!.id

    const hook = mountHook({
      client: fakeClient,
      activeHandleRef: { current: null },
      getActiveWorktreeConnectionId: async () => null,
      connState: 'connected',
      scopeKey: SCOPE,
      structuredNativeChat: true,
      attachmentSessionId: 'session-1',
      showToast: vi.fn(),
      onImagesUploaded: vi.fn()
    })
    expect(hook.canAnnotateImage).toBe(true)

    // 1) Cancelled annotation leaves both images untouched.
    annotateImage.mockResolvedValueOnce(null)
    await act(async () => {
      await hook.annotateImage(firstId, 'file:///first.png')
    })
    expect(readMobileNativeChatDraftInputs(SCOPE).images.map((img) => img.path)).toEqual([
      '/host/first.png',
      '/host/second.png'
    ])

    // 2) Completed annotation replaces only the targeted image in-place.
    annotateImage.mockResolvedValueOnce({
      base64: 'iVBORw0KGgo=',
      uri: 'file:///annotated-first.png',
      mime: 'image/png'
    })
    await act(async () => {
      await hook.annotateImage(firstId, 'file:///first.png')
    })
    const afterReplace = readMobileNativeChatDraftInputs(SCOPE).images
    expect(afterReplace.map((img) => img.id)).toEqual([firstId, secondId])
    expect(afterReplace[0]).toMatchObject({
      id: firstId,
      path: '/host/annotated-uploaded.png',
      previewUri: 'file:///annotated-first.png'
    })
    expect(afterReplace[1]).toMatchObject({
      id: secondId,
      path: '/host/second.png',
      previewUri: 'file:///second.png'
    })

    // 3) Switching session before annotation finishes discards the late result.
    let resolveLate!: (val: { base64: string; uri: string; mime: string }) => void
    annotateImage.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLate = resolve
        })
    )
    let pendingPromise!: Promise<void>
    act(() => {
      pendingPromise = hook.annotateImage(secondId, 'file:///second.png')
    })
    // Switch hook to a different session scope while modal is open.
    mountHook({
      client: fakeClient,
      activeHandleRef: { current: null },
      getActiveWorktreeConnectionId: async () => null,
      connState: 'connected',
      scopeKey: 'other-session-scope',
      structuredNativeChat: true,
      attachmentSessionId: 'session-2',
      showToast: vi.fn(),
      onImagesUploaded: vi.fn()
    })
    await act(async () => {
      resolveLate({ base64: 'iVBORw0KGgo=', uri: 'file:///late.png', mime: 'image/png' })
      await pendingPromise
    })
    expect(readMobileNativeChatDraftInputs(SCOPE).images[1]?.path).toBe('/host/second.png')
    expect(readMobileNativeChatDraftInputs('other-session-scope').images).toEqual([])
  })
})
