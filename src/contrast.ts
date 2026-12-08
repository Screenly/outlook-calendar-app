export type Rgb = [number, number, number]

/** WCAG AA for normal-size text. */
export const MIN_TEXT_CONTRAST = 4.5

/** The design's own mix: 65% brand colour, the rest text colour. */
const PREFERRED_ACCENT_PERCENT = 65
const STEP_PERCENT = 5

export function parseHexColor(color: string): Rgb | null {
  const hex = color.trim().replace(/^#/, '')
  if (!/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex)) return null

  const full =
    hex.length === 3
      ? hex
          .split('')
          .map((digit) => digit + digit)
          .join('')
      : hex
  return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16)) as Rgb
}

function channelLuminance(value: number): number {
  const channel = value / 255
  return channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4
}

function luminance([red, green, blue]: Rgb): number {
  return (
    0.2126 * channelLuminance(red) +
    0.7152 * channelLuminance(green) +
    0.0722 * channelLuminance(blue)
  )
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (lighter + 0.05) / (darker + 0.05)
}

/** The same blend as CSS `color-mix(in srgb, a percent%, b)`. */
function mix(a: Rgb, b: Rgb, percent: number): Rgb {
  return a.map((value, index) =>
    Math.round((value * percent + b[index] * (100 - percent)) / 100),
  ) as Rgb
}

/**
 * The accent colour for text: as much of the brand colour as the design asks
 * for, mixed further towards the text colour only as far as it takes to stay
 * readable on the canvas. A very pale brand on the light canvas, or a very dark
 * one on the dark canvas, would otherwise turn into faint grey text.
 */
export function readableAccent(accent: Rgb, ink: Rgb, canvas: Rgb): Rgb {
  for (
    let percent = PREFERRED_ACCENT_PERCENT;
    percent > 0;
    percent -= STEP_PERCENT
  ) {
    const candidate = mix(accent, ink, percent)
    if (contrastRatio(candidate, canvas) >= MIN_TEXT_CONTRAST) return candidate
  }
  return ink
}
