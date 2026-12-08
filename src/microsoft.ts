import type { CalendarEvent } from '@screenly/edge-apps'
import { getDayKey } from './schedule.js'

const MS_PER_MINUTE = 60 * 1000
const MS_PER_HOUR = 60 * MS_PER_MINUTE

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
  /** The zone the event was made in: IANA or Windows name */
  originalStartTimeZone?: string
  originalEndTimeZone?: string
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
 * The first moment of an all-day date (`YYYY-MM-DD`) in the screen's
 * timezone. Reading it as UTC midnight would put it on the previous day
 * anywhere west of UTC and file the event under that day.
 */
export function zonedMidnight(date: string, timeZone: string): Date {
  let start = zonedTime(`${date}T00:00:00`, timeZone).getTime()

  // Where the clocks jump forward at midnight (e.g. America/Santiago),
  // midnight never happens and the day starts at the jump: find it to the
  // minute
  if (getDayKey(new Date(start), timeZone) !== date) {
    let before = start
    let after = start + 3 * MS_PER_HOUR
    while (after - before > MS_PER_MINUTE) {
      const middle = before + Math.floor((after - before) / 2)
      if (getDayKey(new Date(middle), timeZone) === date) after = middle
      else before = middle
    }
    start = after - (after % MS_PER_MINUTE)
  }

  return new Date(start)
}

const HALF_DAY_MS = 12 * 60 * 60 * 1000

/**
 * Windows zone names whose offset can fall outside UTC−12 to UTC+12, where
 * the nearest-UTC-midnight rule below picks the wrong date. Other Windows
 * names are left to that rule, which is right for them.
 */
const EXTREME_WINDOWS_ZONES: Record<string, string> = {
  'Dateline Standard Time': 'Etc/GMT+12',
  'New Zealand Standard Time': 'Pacific/Auckland',
  'Chatham Islands Standard Time': 'Pacific/Chatham',
  'UTC+13': 'Etc/GMT-13',
  'Tonga Standard Time': 'Pacific/Tongatapu',
  'Samoa Standard Time': 'Pacific/Apia',
  'Line Islands Standard Time': 'Pacific/Kiritimati',
}

/** An IANA zone for the zone an event was made in, if we can name one. */
export function sourceTimeZone(name: string | undefined): string | undefined {
  if (!name) return undefined
  if (Object.hasOwn(EXTREME_WINDOWS_ZONES, name)) {
    return EXTREME_WINDOWS_ZONES[name]
  }
  return isKnownTimeZone(name) ? name : undefined
}

/**
 * The date an all-day event's boundary belongs to. Graph gives it as midnight
 * in the zone the event was made in, converted to the zone we asked for
 * (UTC): an event made in Tokyo on the 20th starts at 15:00Z on the 19th.
 *
 * With that zone known, the date is read there. Otherwise the nearest UTC
 * midnight is used, which is right for every offset from UTC−11 to UTC+12.
 */
export function allDayDate(instant: Date, sourceZone?: string): string {
  if (sourceZone) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: sourceZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(instant)
  }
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
  screenTimeZone: string,
  allDaySourceZone: string | false,
): Date {
  const instant = graphInstant(time)
  if (allDaySourceZone === false) return instant

  // All-day events are dates, not instants: they start at midnight wherever
  // the screen is
  const date = allDayDate(instant, sourceTimeZone(allDaySourceZone))
  return zonedMidnight(date, screenTimeZone)
}

export function toCalendarEvent(
  item: GraphEvent,
  screenTimeZone: string,
): CalendarEvent {
  const isAllDay = Boolean(item.isAllDay)
  return {
    id: item.id,
    title: item.subject || 'Busy',
    startTime: toInstant(
      item.start,
      screenTimeZone,
      isAllDay && (item.originalStartTimeZone ?? ''),
    ).toISOString(),
    endTime: toInstant(
      item.end,
      screenTimeZone,
      isAllDay &&
        (item.originalEndTimeZone ?? item.originalStartTimeZone ?? ''),
    ).toISOString(),
    isAllDay,
  }
}
