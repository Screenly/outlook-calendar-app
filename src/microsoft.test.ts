import { describe, expect, test } from 'bun:test'
import { toCalendarEvent, zonedMidnight, zonedTime } from './microsoft'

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

describe('zonedTime', () => {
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

  test('falls back to UTC for a zone Intl does not know', () => {
    const event = toCalendarEvent(
      {
        subject: 'Windows zone',
        start: {
          dateTime: '2025-02-20T14:00:00.0000000',
          timeZone: 'Eastern Standard Time',
        },
        end: {
          dateTime: '2025-02-20T15:00:00.0000000',
          timeZone: 'Eastern Standard Time',
        },
      },
      'America/New_York',
    )
    expect(event.startTime).toBe('2025-02-20T14:00:00.000Z')
  })
})
