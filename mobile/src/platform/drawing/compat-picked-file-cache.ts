const IMAGE_FILE_EXT_RE = /\.(png|jpe?g|webp|heic|heif|gif|bmp|tiff?)$/i

export function isRasterImageFileName(name: string): boolean {
  return IMAGE_FILE_EXT_RE.test(name.trim())
}

export function isRasterImageMimeOrName(mime: string | null | undefined, name: string): boolean {
  const normalizedMime = (mime ?? '').trim().toLowerCase()
  if (normalizedMime.startsWith('image/') && !normalizedMime.includes('svg')) {
    return true
  }
  return isRasterImageFileName(name)
}

export type CompatPickedFileCache = {
  readonly remember: (name: string, mime: string, sourceUri: string) => Promise<void>
  readonly resolve: (fileName: string) => string | null
  readonly clear: () => void
}

/**
 * Per-session cache of image files picked through `native.media.pick('files')`.
 * In stock desktop bundles, Files picks render as text file cards without an <img>
 * element, and the staged pick handle is deleted right after upload. Retaining a
 * session-scoped copy allows iPad screenshot annotation to open the original image
 * at full resolution without mutating the user's file, and cleans up on session end.
 */
export function createCompatPickedFileCache(deps: {
  readonly copyToCache: (sourceUri: string, name: string) => string | Promise<string>
  readonly discard: (uri: string) => void
  readonly maxEntries?: number
}): CompatPickedFileCache {
  const maxEntries = deps.maxEntries ?? 12
  const entries = new Map<string, string>()
  const ownedUris = new Set<string>()
  const orderedKeys: string[] = []

  function normalizeKey(name: string): string {
    return name.trim().toLowerCase()
  }

  function evictOldestIfNeeded(): void {
    while (orderedKeys.length > maxEntries) {
      const oldestKey = orderedKeys.shift()
      if (!oldestKey) {
        break
      }
      const uri = entries.get(oldestKey)
      entries.delete(oldestKey)
      if (uri && ![...entries.values()].includes(uri)) {
        ownedUris.delete(uri)
        try {
          deps.discard(uri)
        } catch {
          // Best-effort temp cleanup.
        }
      }
    }
  }

  return {
    async remember(name: string, mime: string, sourceUri: string): Promise<void> {
      if (!name.trim() || !isRasterImageMimeOrName(mime, name)) {
        return
      }
      let cachedUri: string
      try {
        cachedUri = await deps.copyToCache(sourceUri, name)
      } catch {
        return
      }
      ownedUris.add(cachedUri)
      const primaryKey = normalizeKey(name)
      entries.set(primaryKey, cachedUri)
      orderedKeys.push(primaryKey)
      // HEIC/HEIF/TIFF files may be converted to .jpg by the page before rendering their card name.
      if (/\.(heic|heif|tiff?)$/i.test(name.trim())) {
        const jpgAlias = normalizeKey(`${name.trim().replace(/\.[^.]+$/, '')}.jpg`)
        entries.set(jpgAlias, cachedUri)
      }
      evictOldestIfNeeded()
    },

    resolve(fileName: string): string | null {
      const key = normalizeKey(fileName)
      return entries.get(key) ?? null
    },

    clear(): void {
      entries.clear()
      orderedKeys.length = 0
      for (const uri of ownedUris) {
        try {
          deps.discard(uri)
        } catch {
          // Best-effort temp cleanup.
        }
      }
      ownedUris.clear()
    }
  }
}
