import { describe, expect, test } from 'bun:test'
import { parseDisplay } from './display'

describe('parseDisplay', () => {
  test.each([
    ['agenda', 'agenda', 'schedule', false],
    ['agenda_weekly', 'agenda', 'weekly', false],
    ['agenda_daily', 'agenda', 'daily', false],
    ['agenda_next', 'agenda', 'schedule', true],
    ['schedule', 'classic', 'schedule', false],
    ['weekly', 'classic', 'weekly', false],
    ['daily', 'classic', 'daily', false],
  ])('%s', (value, layout, range, nextEventOnly) => {
    expect(parseDisplay(value)).toEqual({ layout, range, nextEventOnly })
  })

  test('keeps screens saved with the old values on the classic views', () => {
    expect(parseDisplay('monthly')).toEqual({
      layout: 'classic',
      range: 'schedule',
      nextEventOnly: false,
    })
  })

  test('falls back to the agenda for anything unknown or missing', () => {
    const agenda = { layout: 'agenda', range: 'schedule', nextEventOnly: false }
    expect(parseDisplay('something-else')).toEqual(agenda)
    expect(parseDisplay('')).toEqual(agenda)
    expect(parseDisplay(undefined)).toEqual(agenda)
  })

  test('falls back for keys inherited from Object', () => {
    const agenda = { layout: 'agenda', range: 'schedule', nextEventOnly: false }
    expect(parseDisplay('constructor')).toEqual(agenda)
    expect(parseDisplay('__proto__')).toEqual(agenda)
    expect(parseDisplay('toString')).toEqual(agenda)
  })
})
