import { describe, expect, test } from 'bun:test'
import {
  allDayDate,
  sourceTimeZone,
  toCalendarEvent,
  zonedMidnight,
  zonedTime,
} from './microsoft'

describe('zonedMidnight', () => {
  test('is midnight in a timezone west of UTC', () => {
    expect(zonedMidnight('2025-02-20', 'America/New_York').toISOString()).toBe(
      '2025-02-20T05:00:00.000Z',
    )
  })

  test('is midnight in a timezone east of UTC', () => {
    expect(zonedMidnight('2025-02-20', 'Asia/Tokyo').toISOString()).toBe(
      '2025-02-19T15:00:00.000Z',
    )
  })

  test('follows daylight saving time', () => {
    expect(zonedMidnight('2025-07-01', 'Europe/London').toISOString()).toBe(
      '2025-06-30T23:00:00.000Z',
    )
  })
})

describe('zonedMidnight across clock changes at midnight', () => {
  test('uses the offset in force at local midnight, not at UTC midnight', () => {
    // Santiago falls back at 00:00 on 5 Apr 2026; midnight that day is -04:00
    expect(zonedMidnight('2026-04-05', 'America/Santiago').toISOString()).toBe(
      '2026-04-05T04:00:00.000Z',
    )
  })

  test('starts the day at the jump when midnight is skipped', () => {
    // Santiago jumps from 00:00 to 01:00 on 6 Sep 2026
    expect(zonedMidnight('2026-09-06', 'America/Santiago').toISOString()).toBe(
      '2026-09-06T04:00:00.000Z',
    )
  })

  test('is still midnight on the days either side', () => {
    expect(zonedMidnight('2026-04-04', 'America/Santiago').toISOString()).toBe(
      '2026-04-04T03:00:00.000Z',
    )
    expect(zonedMidnight('2026-09-07', 'America/Santiago').toISOString()).toBe(
      '2026-09-07T03:00:00.000Z',
    )
  })

  test('is right for whole and half-hour zones far from UTC', () => {
    expect(zonedMidnight('2026-03-29', 'Asia/Kolkata').toISOString()).toBe(
      '2026-03-28T18:30:00.000Z',
    )
    expect(
      zonedMidnight('2026-04-05', 'Pacific/Kiritimati').toISOString(),
    ).toBe('2026-04-04T10:00:00.000Z')
    expect(zonedMidnight('2026-04-05', 'Pacific/Pago_Pago').toISOString()).toBe(
      '2026-04-05T11:00:00.000Z',
    )
  })
})

describe('allDayDate', () => {
  test.each([
    ['2025-02-20T00:00:00Z', '2025-02-20'], // UTC
    ['2025-02-20T05:00:00Z', '2025-02-20'], // New York
    ['2025-02-20T10:00:00Z', '2025-02-20'], // Honolulu
    ['2025-02-19T15:00:00Z', '2025-02-20'], // Tokyo
    ['2025-02-19T12:00:00Z', '2025-02-20'], // Fiji, UTC+12
  ])('%s is %s with no source zone', (instant, date) => {
    expect(allDayDate(new Date(instant))).toBe(date)
  })

  test.each([
    ['2025-02-19T11:00:00Z', 'Pacific/Auckland'], // UTC+13 in summer
    ['2025-02-19T10:00:00Z', 'Pacific/Kiritimati'], // UTC+14
    ['2025-02-20T12:00:00Z', 'Etc/GMT+12'], // UTC−12
  ])('%s in %s reads the date in that zone', (instant, zone) => {
    expect(allDayDate(new Date(instant), zone)).toBe('2025-02-20')
  })
})

describe('sourceTimeZone', () => {
  test('keeps IANA names and maps the extreme Windows ones', () => {
    expect(sourceTimeZone('Asia/Tokyo')).toBe('Asia/Tokyo')
    expect(sourceTimeZone('New Zealand Standard Time')).toBe('Pacific/Auckland')
    expect(sourceTimeZone('Line Islands Standard Time')).toBe(
      'Pacific/Kiritimati',
    )
    expect(sourceTimeZone('Dateline Standard Time')).toBe('Etc/GMT+12')
  })

  test('leaves other Windows names and blanks to the fallback', () => {
    expect(sourceTimeZone('Tokyo Standard Time')).toBeUndefined()
    expect(sourceTimeZone('')).toBeUndefined()
    expect(sourceTimeZone(undefined)).toBeUndefined()
    expect(sourceTimeZone('constructor')).toBeUndefined()
  })
})

describe('zonedTime', () => {
  test('resolves times just after a spring-forward change', () => {
    expect(
      zonedTime('2025-03-09T03:30:00', 'America/New_York').toISOString(),
    ).toBe('2025-03-09T07:30:00.000Z')
  })

  test('resolves times just after a fall-back change', () => {
    expect(
      zonedTime('2025-11-02T03:30:00', 'America/New_York').toISOString(),
    ).toBe('2025-11-02T08:30:00.000Z')
  })

  test("reads Graph's seven-digit fractions as UTC", () => {
    expect(zonedTime('2025-02-20T14:00:00.0000000', 'UTC').toISOString()).toBe(
      '2025-02-20T14:00:00.000Z',
    )
  })

  test('reads a wall-clock time in an IANA zone', () => {
    expect(
      zonedTime(
        '2025-02-20T09:00:00.0000000',
        'America/New_York',
      ).toISOString(),
    ).toBe('2025-02-20T14:00:00.000Z')
  })
})

describe('toCalendarEvent', () => {
  test('maps a timed event', () => {
    expect(
      toCalendarEvent(
        {
          id: 'a',
          subject: 'Standup',
          isAllDay: false,
          start: { dateTime: '2025-02-20T14:00:00.0000000', timeZone: 'UTC' },
          end: { dateTime: '2025-02-20T14:15:00.0000000', timeZone: 'UTC' },
        },
        'America/New_York',
      ),
    ).toEqual({
      id: 'a',
      title: 'Standup',
      startTime: '2025-02-20T14:00:00.000Z',
      endTime: '2025-02-20T14:15:00.000Z',
      isAllDay: false,
    })
  })
})

describe('toCalendarEvent all-day events', () => {
  test('maps an all-day event to local midnights and names untitled ones', () => {
    expect(
      toCalendarEvent(
        {
          isAllDay: true,
          start: { dateTime: '2025-02-20T00:00:00.0000000', timeZone: 'UTC' },
          end: { dateTime: '2025-02-21T00:00:00.0000000', timeZone: 'UTC' },
        },
        'America/New_York',
      ),
    ).toEqual({
      id: undefined,
      title: 'Busy',
      startTime: '2025-02-20T05:00:00.000Z',
      endTime: '2025-02-21T05:00:00.000Z',
      isAllDay: true,
    })
  })

  test('maps an all-day event made east of UTC to its own date', () => {
    // Made in Tokyo for the 20th: Graph returns 15:00Z on the 19th
    const event = toCalendarEvent(
      {
        isAllDay: true,
        start: { dateTime: '2025-02-19T15:00:00.0000000', timeZone: 'UTC' },
        end: { dateTime: '2025-02-20T15:00:00.0000000', timeZone: 'UTC' },
      },
      'Asia/Tokyo',
    )
    expect(event.startTime).toBe('2025-02-19T15:00:00.000Z')
    expect(event.endTime).toBe('2025-02-20T15:00:00.000Z')
  })

  test('maps an all-day event made west of UTC to its own date, seen in the east', () => {
    // Made in New York for the 20th (05:00Z), shown on a screen in Tokyo
    const event = toCalendarEvent(
      {
        isAllDay: true,
        start: { dateTime: '2025-02-20T05:00:00.0000000', timeZone: 'UTC' },
        end: { dateTime: '2025-02-21T05:00:00.0000000', timeZone: 'UTC' },
      },
      'Asia/Tokyo',
    )
    expect(event.startTime).toBe('2025-02-19T15:00:00.000Z')
  })
})

describe('toCalendarEvent time zones', () => {
  test('keeps the date of an all-day event made in New Zealand in summer', () => {
    // Auckland is UTC+13 in February: the 20th starts at 11:00Z on the 19th
    const event = toCalendarEvent(
      {
        isAllDay: true,
        originalStartTimeZone: 'New Zealand Standard Time',
        originalEndTimeZone: 'New Zealand Standard Time',
        start: { dateTime: '2025-02-19T11:00:00.0000000', timeZone: 'UTC' },
        end: { dateTime: '2025-02-20T11:00:00.0000000', timeZone: 'UTC' },
      },
      'America/New_York',
    )
    expect(event.startTime).toBe('2025-02-20T05:00:00.000Z')
    expect(event.endTime).toBe('2025-02-21T05:00:00.000Z')
  })

  test('rejects a zone Intl cannot read instead of guessing', () => {
    expect(() =>
      toCalendarEvent(
        {
          subject: 'Windows zone',
          start: {
            dateTime: '2025-02-20T09:00:00.0000000',
            timeZone: 'Eastern Standard Time',
          },
          end: {
            dateTime: '2025-02-20T10:00:00.0000000',
            timeZone: 'Eastern Standard Time',
          },
        },
        'America/New_York',
      ),
    ).toThrow(
      'Unsupported time zone from Microsoft Graph: Eastern Standard Time',
    )
  })
})
