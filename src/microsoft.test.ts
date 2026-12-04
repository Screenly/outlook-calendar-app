import { describe, expect, test } from 'bun:test'
import {
  allDayDate,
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

describe('allDayDate', () => {
  test.each([
    ['2025-02-20T00:00:00Z', '2025-02-20'], // UTC
    ['2025-02-20T05:00:00Z', '2025-02-20'], // New York
    ['2025-02-20T10:00:00Z', '2025-02-20'], // Honolulu
    ['2025-02-19T15:00:00Z', '2025-02-20'], // Tokyo
    ['2025-02-19T12:00:00Z', '2025-02-20'], // Auckland
  ])('%s is %s', (instant, date) => {
    expect(allDayDate(new Date(instant))).toBe(date)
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
