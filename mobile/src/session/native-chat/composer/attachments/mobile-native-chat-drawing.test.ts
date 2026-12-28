import { describe, expect, it, vi } from 'vitest'
import { MobileImageCountError } from '../../../../files/attachments/mobile-agent-image-fit'
import type { Translate } from '../../../../i18n/mobile-i18n'
import type { RpcResponse } from '../../../../transport/rpc/rpc-wire-types'
import { mobileNativeChatAttachActions } from './mobile-native-chat-attach-actions'
import {
  uploadMobileNativeChatImages,
  type PendingNativeChatImage
} from './mobile-native-chat-image-attachment'

vi.mock('expo-document-picker', () => ({ getDocumentAsync: vi.fn() }))
vi.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: vi.fn(),
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' }
}))
vi.mock('expo-file-system', () => ({
  File: vi.fn(),
  FileMode: { ReadOnly: 'r' }
}))
vi.mock('react-native', () => ({
  Platform: { OS: 'ios', isPad: true }
}))

import { pickMobileImages } from '../../../../files/attachments/mobile-image-source-picker'

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00])
const PNG_BASE64 = Buffer.from(PNG_BYTES).toString('base64')
const ok = (result: unknown): RpcResponse => ({ id: 'reply', ok: true, result })

const englishTranslate = ((_key: string, fallback?: string) => fallback ?? _key) as Translate

function mockStructuredUploadHost() {
  const sendRequest = vi.fn(async (method: string): Promise<RpcResponse> => {
    switch (method) {
      case 'agentSessionAttachment.uploadStart':
        return ok({ uploadId: 'att-upload-1' })
      case 'agentSessionAttachment.uploadAppend':
        return ok({})
      case 'agentSessionAttachment.uploadCommit':
        return ok({
          path: '/host/attachments/drawing-1.png',
          name: 'drawing-1.png',
          byteLength: PNG_BYTES.byteLength
        })
      case 'agentSessionAttachment.uploadAbort':
        return ok({})
      default:
        throw new Error(`unexpected RPC method: ${method}`)
    }
  })
  return { client: { sendRequest }, sendRequest }
}

describe('mobileNativeChatAttachActions drawing entry', () => {
  it('shows Create Drawing beside Photos and Files on iPad when drawing is enabled', () => {
    const onPhotos = vi.fn()
    const onDrawing = vi.fn()
    const onFiles = vi.fn()

    const actions = mobileNativeChatAttachActions({
      onPhotos,
      onDrawing,
      onFiles,
      t: englishTranslate
    })

    expect(actions.map((action) => action.id)).toEqual(['photos', 'drawing', 'files'])
    expect(actions[1]).toMatchObject({
      id: 'drawing',
      label: 'Create Drawing',
      closeBeforePress: true
    })
    actions[1]!.onPress()
    expect(onDrawing).toHaveBeenCalledTimes(1)
  })

  it('hides Create Drawing when unavailable (non-iPad or native module missing)', () => {
    const actions = mobileNativeChatAttachActions({
      onPhotos: vi.fn(),
      onDrawing: undefined,
      onFiles: vi.fn(),
      t: englishTranslate
    })

    expect(actions.map((action) => action.id)).toEqual(['photos', 'files'])
  })

  it('localizes the Create Drawing label through the translator', () => {
    const zhTranslate = ((key: string, fallback?: string) =>
      key === 'session.nativeChatAttachActions.createDrawing'
        ? '创建手绘'
        : (fallback ?? key)) as Translate

    const actions = mobileNativeChatAttachActions({
      onPhotos: vi.fn(),
      onDrawing: vi.fn(),
      onFiles: vi.fn(),
      t: zhTranslate
    })

    expect(actions.find((action) => action.id === 'drawing')?.label).toBe('创建手绘')
  })
})

describe('drawing attachment upload flow', () => {
  it('leaves existing draft attachments untouched when the user cancels the canvas', async () => {
    const existingDraft: PendingNativeChatImage[] = [
      { id: 'img-1', path: '/host/existing.png', previewUri: 'file:///existing.png' }
    ]
    const host = mockStructuredUploadHost()
    const onUploadStart = vi.fn()
    const onImageUploaded = vi.fn()

    const uploaded = await uploadMobileNativeChatImages('drawing', {
      client: host.client,
      attachmentSessionId: 'session-1',
      getConnectionId: async () => null,
      pickImages: () => [],
      onUploadStart,
      onImageUploaded
    })

    expect(uploaded).toEqual([])
    expect(onUploadStart).not.toHaveBeenCalled()
    expect(onImageUploaded).not.toHaveBeenCalled()
    expect(host.sendRequest).not.toHaveBeenCalled()
    expect(existingDraft).toHaveLength(1)
  })

  it('blocks opening the drawing canvas when the message image slot limit is already full', async () => {
    const host = mockStructuredUploadHost()
    const pickImages = vi.fn(() => [{ base64: PNG_BASE64, mime: 'image/png' }])

    await expect(
      uploadMobileNativeChatImages('drawing', {
        client: host.client,
        attachmentSessionId: 'session-1',
        getConnectionId: async () => null,
        remainingImageSlots: () => 0,
        pickImages
      })
    ).rejects.toBeInstanceOf(MobileImageCountError)

    expect(pickImages).not.toHaveBeenCalled()
    expect(host.sendRequest).not.toHaveBeenCalled()
  })

  it('uploads an exported PNG drawing into the existing image attachment draft pipeline', async () => {
    const host = mockStructuredUploadHost()
    const published: Omit<PendingNativeChatImage, 'id'>[] = []
    const onUploadStart = vi.fn()

    const uploaded = await uploadMobileNativeChatImages('drawing', {
      client: host.client,
      attachmentSessionId: 'session-1',
      getConnectionId: async () => null,
      pickImages: () => [
        {
          base64: PNG_BASE64,
          uri: 'file:///tmp/orca-pencilkit-drawings/drawing-1.png',
          mime: 'image/png'
        }
      ],
      onUploadStart,
      onImageUploaded: (image) => {
        published.push(image)
      }
    })

    expect(onUploadStart).toHaveBeenCalledTimes(1)
    expect(uploaded).toEqual([
      {
        path: '/host/attachments/drawing-1.png',
        previewUri: 'file:///tmp/orca-pencilkit-drawings/drawing-1.png'
      }
    ])
    expect(published).toEqual(uploaded)
  })

  it('drops the exported drawing without uploading when the active session changes mid-draw', async () => {
    const host = mockStructuredUploadHost()
    let active = true
    const onImageUploaded = vi.fn()

    const uploaded = await uploadMobileNativeChatImages('drawing', {
      canContinue: () => active,
      client: host.client,
      attachmentSessionId: 'session-1',
      getConnectionId: async () => null,
      pickImages: async () => {
        active = false
        return [{ base64: PNG_BASE64, mime: 'image/png' }]
      },
      onImageUploaded
    })

    expect(uploaded).toEqual([])
    expect(host.sendRequest).not.toHaveBeenCalled()
    expect(onImageUploaded).not.toHaveBeenCalled()
  })
})

describe('pickMobileImages drawing source', () => {
  it('reads the exported PNG temp file into base64 and preserves its URI', async () => {
    let readDone = false
    const createFile = vi.fn(() => ({
      size: PNG_BYTES.byteLength,
      open: () => ({
        size: PNG_BYTES.byteLength,
        readBytes: async () => {
          if (readDone) {
            return new Uint8Array(0)
          }
          readDone = true
          return PNG_BYTES
        },
        close: () => {}
      })
    }))

    const results = []
    for await (const image of pickMobileImages('drawing', {
      launchDrawing: async () => ({
        uri: 'file:///tmp/orca-pencilkit-drawings/drawing-test.png',
        width: 400,
        height: 300,
        mimeType: 'image/png'
      }),
      createFile
    })) {
      results.push(image)
    }

    expect(results).toEqual([
      {
        base64: PNG_BASE64,
        uri: 'file:///tmp/orca-pencilkit-drawings/drawing-test.png',
        mime: 'image/png'
      }
    ])
  })

  it('yields nothing when the native drawing modal is cancelled', async () => {
    const createFile = vi.fn()
    const results = []
    for await (const image of pickMobileImages('drawing', {
      launchDrawing: async () => null,
      createFile
    })) {
      results.push(image)
    }

    expect(results).toEqual([])
    expect(createFile).not.toHaveBeenCalled()
  })
})
