import type { CalendarEvent } from '@screenly/edge-apps'

interface GraphDateTime {
  /** Wall-clock time without an offset, e.g. `2025-02-20T09:00:00.0000000` */
  dateTime: string
  /** The zone `dateTime` is in. We ask Graph for UTC, so this is normally UTC. */
  timeZone?: string
}

export interface GraphEvent {
  id?: string
  subject?: string
  isAllDay?: boolean
  isCancelled?: boolean
  start: GraphDateTime
  end: GraphDateTime
}

export interface GraphEventsResponse {
  value?: GraphEvent[]
  '@odata.nextLink'?: string
}

function wallClockParts(instant: Date, timeZone: string) {
  return Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(instant)
      .map(({ type, value }) => [type, Number(value)]),
  )
}

/**
 * The instant a wall-clock time (`YYYY-MM-DDTHH:mm:ss`) falls on in a
 * timezone. Graph's values carry no offset, so they cannot be passed to
 * `new Date()` as they are.
 */
export function zonedTime(wallClock: string, timeZone: string): Date {
  const asUtc = new Date(`${wallClock.slice(0, 19)}Z`)
  if (timeZone === 'UTC') return asUtc

  const parts = wallClockParts(asUtc, timeZone)
  const shown = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  )
  const offset = shown - asUtc.getTime()
  return new Date(asUtc.getTime() - offset)
}

/**
 * Midnight at the start of an all-day date (`YYYY-MM-DD`) in the screen's
 * timezone. Reading it as UTC midnight would put it on the previous day
 * anywhere west of UTC and file the event under that day.
 */
export function zonedMidnight(date: string, timeZone: string): Date {
  return zonedTime(`${date}T00:00:00`, timeZone)
}

function isKnownTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone })
    return true
  } catch {
    return false
  }
}

function toInstant(
  time: GraphDateTime,
  isAllDay: boolean,
  screenTimeZone: string,
): Date {
  // All-day events are dates, not instants: they start at midnight wherever
  // the screen is, whatever zone Graph labels them with
  if (isAllDay) return zonedMidnight(time.dateTime.slice(0, 10), screenTimeZone)

  // Graph may name a Windows zone ("Eastern Standard Time") if the
  // Prefer header is ignored; Intl cannot read those, so fall back to UTC
  const zone =
    time.timeZone && isKnownTimeZone(time.timeZone) ? time.timeZone : 'UTC'
  return zonedTime(time.dateTime, zone)
}

export function toCalendarEvent(
  item: GraphEvent,
  screenTimeZone: string,
): CalendarEvent {
  const isAllDay = Boolean(item.isAllDay)
  return {
    id: item.id,
    title: item.subject || 'Busy',
    startTime: toInstant(item.start, isAllDay, screenTimeZone).toISOString(),
    endTime: toInstant(item.end, isAllDay, screenTimeZone).toISOString(),
    isAllDay,
  }
}
