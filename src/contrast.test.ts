import { describe, expect, test } from 'bun:test'
import {
  contrastRatio,
  MIN_TEXT_CONTRAST,
  parseHexColor,
  readableAccent,
  type Rgb,
} from './contrast'

const DARK = { canvas: [8, 8, 13] as Rgb, ink: [255, 255, 255] as Rgb }
const LIGHT = { canvas: [246, 246, 248] as Rgb, ink: [10, 10, 15] as Rgb }

describe('parseHexColor', () => {
  test('reads long and short hex, with or without #', () => {
    expect(parseHexColor('#972EFF')).toEqual([151, 46, 255])
    expect(parseHexColor('2e8b57')).toEqual([46, 139, 87])
    expect(parseHexColor('#fff')).toEqual([255, 255, 255])
  })

  test('rejects anything else', () => {
    expect(parseHexColor('rgb(1, 2, 3)')).toBeNull()
    expect(parseHexColor('#12345')).toBeNull()
    expect(parseHexColor('')).toBeNull()
  })
})

describe('contrastRatio', () => {
  test('matches the WCAG extremes', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 1)
    expect(contrastRatio([119, 119, 119], [255, 255, 255])).toBeCloseTo(4.48, 2)
  })
})

describe('readableAccent', () => {
  test('keeps the design mix when it is already readable', () => {
    const purple = parseHexColor('#972EFF') as Rgb
    // 65% purple, 35% white
    expect(readableAccent(purple, DARK.ink, DARK.canvas)).toEqual([
      187, 119, 255,
    ])
  })

  test.each([
    ['white brand on the light canvas', '#ffffff', LIGHT],
    ['pale yellow brand on the light canvas', '#fff8b0', LIGHT],
    ['black brand on the dark canvas', '#000000', DARK],
    ['navy brand on the dark canvas', '#0f1a40', DARK],
    ['mid grey brand on the dark canvas', '#555555', DARK],
  ])('stays readable for a %s', (_, brand, { canvas, ink }) => {
    const accent = readableAccent(parseHexColor(brand) as Rgb, ink, canvas)
    expect(contrastRatio(accent, canvas)).toBeGreaterThanOrEqual(
      MIN_TEXT_CONTRAST,
    )
  })

  test('was below the minimum with the fixed 65% mix for a white brand', () => {
    // color-mix(white 65%, #0a0a0f) on #f6f6f8, as Copilot measured
    const fixedMix: Rgb = [169, 169, 171]
    expect(contrastRatio(fixedMix, LIGHT.canvas)).toBeLessThan(3)
  })
})
