import { File as FsFile } from 'expo-file-system'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import type { OrcaMobileWebShellViewHandle } from '../../../modules/orca-mobile-web-shell/src/index'
import type { Translate } from '../../i18n/mobile-i18n'
import {
  copyPickedMediaIntoCache,
  discardStagedMedia
} from '../media-picking/native-media-device'
import { createCompatPickedFileCache } from './compat-picked-file-cache'
import { annotateCanvasLabels } from './drawing-canvas-labels'
import { openNativePencilKitAnnotate } from './native-pencilkit'

export type CompatAnnotateRequest = {
  readonly requestId: string
  readonly dataUrl: string
  readonly fileName: string
}

/**
 * Coordinates legacy-bundle screenshot annotation inside MobileWebShellScreen:
 * caches image files picked via `Files` for the active session, opens native
 * PencilKit annotation, enforces session/route isolation, and delivers PNG bytes
 * back to the page's compat script.
 */
export function useCompatAnnotateHandler(args: {
  readonly readySessionId: string | null
  readonly routePathname: string
  readonly t: Translate
  readonly bindBridgeViewRef: (handle: OrcaMobileWebShellViewHandle | null) => void
}) {
  const { readySessionId, routePathname, t, bindBridgeViewRef } = args
  const shellViewRef = useRef<OrcaMobileWebShellViewHandle | null>(null)
  const readySessionIdRef = useRef(readySessionId)
  const routePathnameRef = useRef(routePathname)

  useLayoutEffect(() => {
    readySessionIdRef.current = readySessionId
    routePathnameRef.current = routePathname
  }, [readySessionId, routePathname])

  const pickedFileCache = useMemo(
    () =>
      createCompatPickedFileCache({
        copyToCache: (sourceUri) => copyPickedMediaIntoCache(sourceUri),
        discard: discardStagedMedia
      }),
    []
  )

  useEffect(() => {
    pickedFileCache.clear()
  }, [pickedFileCache, readySessionId])

  useEffect(() => () => pickedFileCache.clear(), [pickedFileCache])

  const setShellViewRef = useCallback(
    (handle: OrcaMobileWebShellViewHandle | null) => {
      shellViewRef.current = handle
      bindBridgeViewRef(handle)
    },
    [bindBridgeViewRef]
  )

  const rememberPickedFile = useCallback(
    (file: { readonly name: string; readonly mime: string; readonly uri: string }) =>
      pickedFileCache.remember(file.name, file.mime, file.uri),
    [pickedFileCache]
  )

  const handleCompatAnnotateRequest = useCallback(
    async (request: CompatAnnotateRequest) => {
      const expectedSessionId = readySessionIdRef.current
      const expectedPathname = routePathnameRef.current
      const isCurrentSession = (): boolean =>
        readySessionIdRef.current === expectedSessionId &&
        routePathnameRef.current === expectedPathname

      const deliver = async (base64: string | null, mimeType: string | null): Promise<void> => {
        if (!isCurrentSession()) {
          return
        }
        await shellViewRef.current
          ?.deliverCompatAnnotateResult?.(request.requestId, base64, mimeType)
          .catch(() => false)
      }

      const sourceBase64 = request.dataUrl.trim()
      const sourceUri =
        sourceBase64.length > 0
          ? undefined
          : request.fileName.trim().length > 0
            ? (pickedFileCache.resolve(request.fileName) ?? undefined)
            : undefined

      if (!sourceBase64 && !sourceUri) {
        await deliver(null, null)
        return
      }

      try {
        const result = await openNativePencilKitAnnotate({
          ...(sourceBase64 ? { sourceBase64 } : { sourceUri }),
          ...annotateCanvasLabels(t)
        })
        if (result.cancelled) {
          await deliver(null, null)
          return
        }
        if (!isCurrentSession()) {
          try {
            discardStagedMedia(result.uri)
          } catch {
            // Best-effort cleanup for discarded session output.
          }
          return
        }
        const exportedBase64 = await new FsFile(result.uri).base64()
        try {
          discardStagedMedia(result.uri)
        } catch {
          // Best-effort cleanup once bytes are in hand.
        }
        await deliver(exportedBase64, result.mimeType)
      } catch (error) {
        console.warn('[web-shell] compat image annotation failed', error)
        await deliver(null, null)
      }
    },
    [pickedFileCache, t]
  )

  return {
    setShellViewRef,
    rememberPickedFile,
    handleCompatAnnotateRequest
  }
}
