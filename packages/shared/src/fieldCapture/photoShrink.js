/**
 * v1369 — Offline field capture: shrinking a photo on the phone (F3).
 *
 * The long side is reduced to the organisation's photo size (default 1600 px) and saved as a JPEG (quality 0.8),
 * roughly 300–500 KB. The camera's orientation (EXIF) is applied before drawing, so the photo is the right way up.
 * The full-size original is not kept.
 */

export const DEFAULT_LONG_SIDE = 1600
export const JPEG_QUALITY = 0.8

/** Size to draw at: the long side at most `maxSide`, never larger than the original. Pure. */
export function targetSize(width, height, maxSide = DEFAULT_LONG_SIDE) {
  const w = Math.max(1, Math.round(Number(width) || 1))
  const h = Math.max(1, Math.round(Number(height) || 1))
  const long = Math.max(w, h)
  if (long <= maxSide) return { width: w, height: h }
  const scale = maxSide / long
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) }
}

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      // imageOrientation 'from-image' applies the EXIF orientation.
      return await globalThis.createImageBitmap(file, { imageOrientation: 'from-image' })
    } catch {
      // fall through to <img>
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new globalThis.Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This file is not a photo the browser can read.')) }
    img.src = url
  })
}

function toBlob(canvas, quality) {
  if (typeof canvas.convertToBlob === 'function') return canvas.convertToBlob({ type: 'image/jpeg', quality })
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The photo could not be saved.'))), 'image/jpeg', quality)
  })
}

/**
 * @param {File|Blob} file the camera or gallery photo
 * @param {{ maxSide?: number, quality?: number }} [opts]
 * @returns {Promise<{ blob: Blob, width: number, height: number, bytes: number }>}
 */
export async function shrinkPhoto(file, { maxSide = DEFAULT_LONG_SIDE, quality = JPEG_QUALITY } = {}) {
  if (!file || !String(file.type || '').startsWith('image/')) throw new Error('Choose a photo (an image file).')
  const image = await decode(file)
  const { width, height } = targetSize(image.width, image.height, maxSide)
  let canvas
  if (typeof globalThis.OffscreenCanvas === 'function') canvas = new globalThis.OffscreenCanvas(width, height)
  else {
    canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
  }
  const ctx = canvas.getContext('2d')
  ctx.drawImage(image, 0, 0, width, height)
  if (typeof image.close === 'function') image.close()
  const blob = await toBlob(canvas, quality)
  return { blob, width, height, bytes: blob.size }
}
