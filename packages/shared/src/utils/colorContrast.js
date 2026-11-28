/**
 * Readable colours (v1360, WCAG 2.x contrast).
 *
 * Menu colours and organisation branding are data, so a chosen background can be too light for white text
 * (e.g. #3B82F6 behind white is 3.7:1; AA needs 4.5:1). readableBackground keeps the hue and darkens the colour only
 * as much as needed.
 */

function parseHex(hex) {
  const m = String(hex || '').trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (!m) return null
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1]
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))
}

const toHex = (rgb) => `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`

function luminance([r, g, b]) {
  const lin = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** Contrast ratio between two hex colours (1–21), or null when either is not a hex colour. */
export function contrastRatio(a, b) {
  const x = parseHex(a)
  const y = parseHex(b)
  if (!x || !y) return null
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p)
  return (hi + 0.05) / (lo + 0.05)
}

/**
 * The background, darkened in small steps until text in `foreground` reaches `min` contrast. Colours that already
 * pass, and values that are not hex colours (CSS names, variables), are returned unchanged.
 */
export function readableBackground(background, foreground = '#ffffff', min = 4.5) {
  const rgb = parseHex(background)
  if (!rgb) return background
  let current = rgb
  for (let i = 0; i < 40; i += 1) {
    const hex = toHex(current)
    if ((contrastRatio(hex, foreground) ?? 21) >= min) return i === 0 ? background : hex
    current = current.map((v) => v * 0.94)
  }
  return toHex(current)
}
