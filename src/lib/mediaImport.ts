export function isLikelyVideoFilename(name: string) {
  return /\.(mp4|mov|webm|mkv|avi|m4v|wmv|mpeg|mpg)$/i.test(name)
}

export function isLikelyImageFilename(name: string) {
  return /\.(png|jpe?g|webp|gif|bmp|avif|svg)(?:[?#].*)?$/i.test(name)
}

export function inferVideoMimeType(name: string) {
  const extension = name.split('.').pop()?.toLowerCase()

  switch (extension) {
    case 'mp4':
    case 'm4v':
      return 'video/mp4'
    case 'mov':
      return 'video/quicktime'
    case 'webm':
      return 'video/webm'
    case 'mkv':
      return 'video/x-matroska'
    case 'avi':
      return 'video/x-msvideo'
    case 'wmv':
      return 'video/x-ms-wmv'
    case 'mpeg':
    case 'mpg':
      return 'video/mpeg'
    default:
      return ''
  }
}

export function inferImageMimeType(name: string) {
  const extension = name.split('.').pop()?.toLowerCase()

  switch (extension) {
    case 'png':
      return 'image/png'
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'webp':
      return 'image/webp'
    case 'gif':
      return 'image/gif'
    case 'bmp':
      return 'image/bmp'
    case 'avif':
      return 'image/avif'
    case 'svg':
      return 'image/svg+xml'
    default:
      return ''
  }
}

export function isVideoFileLike(file: File | null | undefined) {
  if (!file) {
    return false
  }

  return file.type.startsWith('video/') || isLikelyVideoFilename(file.name)
}

export function isImageFileLike(file: File | null | undefined) {
  if (!file) {
    return false
  }

  return file.type.startsWith('image/') || isLikelyImageFilename(file.name)
}

export function getDroppedFiles(items: DataTransferItemList, files: FileList) {
  const directFiles = Array.from(files)

  if (directFiles.length > 0) {
    return directFiles
  }

  return Array.from(items)
    .filter((item) => item.kind === 'file')
    .map((item) => item.getAsFile())
    .filter((file): file is File => file instanceof File)
}

export function getVideoDragPayload(items: DataTransferItemList, files: FileList) {
  const directFiles = getDroppedFiles(items, files).filter((file) => isVideoFileLike(file))

  if (directFiles.length > 0) {
    return directFiles
  }

  return []
}

export function getImageDragPayload(items: DataTransferItemList, files: FileList) {
  const directFiles = getDroppedFiles(items, files).filter((file) => isImageFileLike(file))

  if (directFiles.length > 0) {
    return directFiles
  }

  return []
}

export function pickImportableVideoFiles(files: File[]) {
  const seen = new Set<string>()

  return files.filter((file) => {
    if (!isVideoFileLike(file)) {
      return false
    }

    const signature = `${file.name}:${file.size}:${file.lastModified}`

    if (seen.has(signature)) {
      return false
    }

    seen.add(signature)
    return true
  })
}

export function pickImportableImageFiles(files: File[]) {
  const seen = new Set<string>()

  return files.filter((file) => {
    if (!isImageFileLike(file)) {
      return false
    }

    const signature = `${file.name}:${file.size}:${file.lastModified}`

    if (seen.has(signature)) {
      return false
    }

    seen.add(signature)
    return true
  })
}

export function isLikelyImageUrl(value: string) {
  return /^data:image\//i.test(value) || /^https?:\/\//i.test(value) || isLikelyImageFilename(value)
}

export function extractImageUrlsFromHtml(html: string) {
  if (typeof DOMParser === 'undefined' || !html.trim()) {
    return [] as string[]
  }

  const document = new DOMParser().parseFromString(html, 'text/html')
  return Array.from(document.images)
    .map((image) => image.currentSrc || image.src)
    .filter((src): src is string => typeof src === 'string' && src.trim().length > 0)
}

export function getDraggedImageUrls(dataTransfer: DataTransfer) {
  const sources = new Set<string>()
  const uriList = dataTransfer.getData('text/uri-list')
  const plainText = dataTransfer.getData('text/plain')
  const html = dataTransfer.getData('text/html')

  for (const line of uriList.split(/\r?\n/)) {
    const trimmed = line.trim()

    if (!trimmed || trimmed.startsWith('#') || !isLikelyImageUrl(trimmed)) {
      continue
    }

    sources.add(trimmed)
  }

  if (plainText.trim() && isLikelyImageUrl(plainText.trim())) {
    sources.add(plainText.trim())
  }

  for (const src of extractImageUrlsFromHtml(html)) {
    if (isLikelyImageUrl(src)) {
      sources.add(src)
    }
  }

  return Array.from(sources)
}

export const imageFileAccept = '.png,.jpg,.jpeg,.webp,.gif,.bmp,.avif,.svg,image/*'
export const videoFileAccept = '.mp4,.mov,.webm,.mkv,.avi,.m4v,.wmv,.mpeg,.mpg,video/*'
