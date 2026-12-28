import { createElement } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT } from '../../../../../../src/shared/agent-session/agent-session-attachments'
import type { MediaPicker } from '../../../../platform/media-picking/media-picker-contract'
import type { RpcClient } from '../../../../transport/rpc/rpc-client-contract'
import {
  addMobileNativeChatDraftImages,
  mobileNativeChatDraftDestination,
  readMobileNativeChatDraftInputs,
  updateMobileNativeChatDraftInputs
} from '../drafts/mobile-native-chat-draft-inputs'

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
  const actual = await vi.importActual<
    typeof import('../../../../files/attachments/mobile-agent-image-fit')
  >('../../../../files/attachments/mobile-agent-image-fit')
  return {
    ...actual,
    fitMobileAgentImages: vi.fn(async (image) => [image])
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
})
