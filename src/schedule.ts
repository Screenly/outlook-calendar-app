import type { CalendarEvent } from '@screenly/edge-apps'

export type TimeRange = 'daily' | 'weekly' | 'schedule'

export interface ScheduleEvent {
  id?: string
  title: string
  start: Date
  end: Date
  isAllDay: boolean
}

export interface DayGroup {
  key: string
  start: Date
  events: ScheduleEvent[]
}

const ALL_DAY_LABEL = 'All day'

const MS_PER_MINUTE = 60 * 1000
const MS_PER_HOUR = 60 * MS_PER_MINUTE
const MS_PER_DAY = 24 * MS_PER_HOUR

const RANGE_DAYS: Record<Exclude<TimeRange, 'daily'>, number> = {
  weekly: 7,
  schedule: 30,
}

export const MAX_HORIZON_DAYS = RANGE_DAYS.schedule

/**
 * Long titles need a smaller size to stay readable in full on a one-event
 * screen. The thresholds are character counts, which track wrapped line count
 * closely enough for the fixed reference canvas.
 */
const LONG_TITLE_CHARS = 45
const VERY_LONG_TITLE_CHARS = 90

export function getTitleSizeClass(title: string): string {
  if (title.length > VERY_LONG_TITLE_CHARS) return 'is-very-long'
  if (title.length > LONG_TITLE_CHARS) return 'is-long'
  return ''
}

export function toScheduleEvent(event: CalendarEvent): ScheduleEvent {
  return {
    id: event.id,
    title: event.title,
    start: new Date(event.startTime),
    end: new Date(event.endTime),
    isAllDay: event.isAllDay,
  }
}

/**
 * Calendar day an instant falls on, as `YYYY-MM-DD` in the screen's timezone.
 * `en-CA` is used because it is the one common locale that formats dates in
 * that order, which makes the key sortable as a string.
 */
const dayKeyFormatters = new Map<string, Intl.DateTimeFormat>()

export function getDayKey(date: Date, timeZone: string): string {
  // Building a formatter is slow and this runs for every event on every
  // render, so keep one per timezone
  let formatter = dayKeyFormatters.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
    dayKeyFormatters.set(timeZone, formatter)
  }
  return formatter.format(date)
}

/**
 * The calendar day after a day key. Done on the date itself, because adding
 * 24 hours to an instant can skip or repeat a local day around a DST change.
 */
export function nextDayKey(dayKey: string): string {
  const [year, month, day] = dayKey.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10)
}

export function isOngoing(event: ScheduleEvent, now: Date): boolean {
  return event.start.getTime() <= now.getTime() && event.end > now
}

/**
 * The moment an event belongs to on screen. Something that began on an
 * earlier day and is still going on is filed under today, not under the day
 * it started, which has already gone.
 */
function displayStart(event: ScheduleEvent, now?: Date): Date {
  return now && event.start < now ? now : event.start
}

function isWithinRange(
  event: ScheduleEvent,
  now: Date,
  range: TimeRange,
  timeZone: string,
): boolean {
  if (isOngoing(event, now)) return true

  if (range === 'daily') {
    return getDayKey(event.start, timeZone) === getDayKey(now, timeZone)
  }

  return event.start.getTime() < now.getTime() + RANGE_DAYS[range] * MS_PER_DAY
}

/**
 * Events still worth showing, soonest first. Anything that has already
 * finished is dropped, so the top of the list is always what happens next.
 * All-day events sort ahead of timed ones because they frame the whole day.
 */
export function selectUpcoming(
  events: ScheduleEvent[],
  now: Date,
  range: TimeRange,
  timeZone: string,
): ScheduleEvent[] {
  // Each day key is worked out once, not twice per comparison while sorting
  return events
    .filter((event) => event.end > now)
    .filter((event) => isWithinRange(event, now, range, timeZone))
    .map((event) => ({
      event,
      day: getDayKey(displayStart(event, now), timeZone),
    }))
    .sort((a, b) => {
      if (a.day !== b.day) return a.day < b.day ? -1 : 1
      if (a.event.isAllDay !== b.event.isAllDay) {
        return a.event.isAllDay ? -1 : 1
      }
      return a.event.start.getTime() - b.event.start.getTime()
    })
    .map(({ event }) => event)
}

/**
 * Splits upcoming events into the one to feature and the rest. A timed event
 * is featured ahead of an all-day one: on a room panel, the meeting going on
 * now matters more than a holiday or reminder that runs all day. All-day
 * events stay in the list under their day, and are featured only when no
 * timed event is left.
 */
export function pickNext(upcoming: ScheduleEvent[]): {
  next: ScheduleEvent | undefined
  later: ScheduleEvent[]
} {
  const index = Math.max(
    upcoming.findIndex((event) => !event.isAllDay),
    0,
  )
  return {
    next: upcoming[index],
    later: upcoming.filter((_, i) => i !== index),
  }
}

export function groupByDay(
  events: ScheduleEvent[],
  timeZone: string,
  now?: Date,
): DayGroup[] {
  const groups: DayGroup[] = []

  for (const event of events) {
    const start = displayStart(event, now)
    const key = getDayKey(start, timeZone)
    const current = groups.at(-1)

    if (current?.key === key) {
      current.events.push(event)
      continue
    }

    groups.push({ key, start, events: [event] })
  }

  return groups
}

function timeFormatter(locale: string, timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function formatEventTime(
  event: ScheduleEvent,
  locale: string,
  timeZone: string,
): string {
  if (event.isAllDay) return ALL_DAY_LABEL

  // Spanning days: the dates matter, but the year and seconds do not
  const lastMoment = new Date(event.end.getTime() - 1)
  if (getDayKey(event.start, timeZone) !== getDayKey(lastMoment, timeZone)) {
    return new Intl.DateTimeFormat(locale, {
      timeZone,
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).formatRange(event.start, event.end)
  }

  const formatter = timeFormatter(locale, timeZone)

  // Ending at midnight: formatRange would print both dates for it
  if (getDayKey(event.start, timeZone) !== getDayKey(event.end, timeZone)) {
    return `${formatter.format(event.start)} – ${formatter.format(event.end)}`
  }

  return formatter.formatRange(event.start, event.end)
}

export function formatStartTime(
  event: ScheduleEvent,
  locale: string,
  timeZone: string,
): string {
  if (event.isAllDay) return ALL_DAY_LABEL

  return timeFormatter(locale, timeZone).format(event.start)
}

/**
 * How far away an event is, in words, for anything starting within a day.
 * Returns an empty string further out, where the day label says it better.
 */
export function formatCountdown(
  event: ScheduleEvent,
  now: Date,
  locale: string,
): string {
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })

  if (isOngoing(event, now)) return relative.format(0, 'second')

  const millisecondsAway = event.start.getTime() - now.getTime()
  if (millisecondsAway >= MS_PER_DAY) return ''

  if (millisecondsAway < MS_PER_HOUR) {
    return relative.format(
      Math.round(millisecondsAway / MS_PER_MINUTE),
      'minute',
    )
  }

  return relative.format(Math.round(millisecondsAway / MS_PER_HOUR), 'hour')
}

export function formatDayLabel(
  date: Date,
  now: Date,
  locale: string,
  timeZone: string,
): string {
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const dayKey = getDayKey(date, timeZone)
  const todayKey = getDayKey(now, timeZone)

  if (dayKey === todayKey) return relative.format(0, 'day')
  if (dayKey === nextDayKey(todayKey)) return relative.format(1, 'day')

  return new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(date)
}
