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

function offsetAt(instant: Date, timeZone: string): number {
  const parts = wallClockParts(instant, timeZone)
  const shown = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  )
  return shown - instant.getTime()
}

/**
 * The instant a wall-clock time (`YYYY-MM-DDTHH:mm:ss`) falls on in a
 * timezone. Graph's values carry no offset, so they cannot be passed to
 * `new Date()` as they are.
 */
export function zonedTime(wallClock: string, timeZone: string): Date {
  const asUtc = new Date(`${wallClock.slice(0, 19)}Z`)
  if (timeZone === 'UTC') return asUtc

  // The offset is first read at a guess that can sit on the other side of a
  // DST change from the real instant, so read it again at the first answer
  const guess = asUtc.getTime() - offsetAt(asUtc, timeZone)
  return new Date(asUtc.getTime() - offsetAt(new Date(guess), timeZone))
}

/**
 * Midnight at the start of an all-day date (`YYYY-MM-DD`) in the screen's
 * timezone. Reading it as UTC midnight would put it on the previous day
 * anywhere west of UTC and file the event under that day.
 */
export function zonedMidnight(date: string, timeZone: string): Date {
  return zonedTime(`${date}T00:00:00`, timeZone)
}

const HALF_DAY_MS = 12 * 60 * 60 * 1000

/**
 * The date an all-day event's boundary belongs to. Graph gives it as midnight
 * in the zone the event was made in, converted to the zone we asked for
 * (UTC): an event made in Tokyo on the 20th starts at 15:00Z on the 19th.
 * Every real offset is within 12 hours of UTC midnight (bar UTC+13 and +14),
 * so the nearest UTC midnight is the date the organiser meant.
 */
export function allDayDate(instant: Date): string {
  return new Date(instant.getTime() + HALF_DAY_MS).toISOString().slice(0, 10)
}

function isKnownTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone })
    return true
  } catch {
    return false
  }
}

/** The instant Graph means, in whatever zone it labelled the value with. */
function graphInstant(time: GraphDateTime): Date {
  const zone = time.timeZone || 'UTC'
  if (zone === 'UTC' || isKnownTimeZone(zone)) {
    return zonedTime(time.dateTime, zone)
  }

  // We send Prefer: outlook.timezone="UTC", and Graph's default is UTC too,
  // so a Windows zone name ("Eastern Standard Time") should never come back.
  // Intl cannot read one, so fail loudly rather than show shifted times.
  throw new Error(`Unsupported time zone from Microsoft Graph: ${zone}`)
}

function toInstant(
  time: GraphDateTime,
  isAllDay: boolean,
  screenTimeZone: string,
): Date {
  const instant = graphInstant(time)

  // All-day events are dates, not instants: they start at midnight wherever
  // the screen is
  return isAllDay ? zonedMidnight(allDayDate(instant), screenTimeZone) : instant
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
