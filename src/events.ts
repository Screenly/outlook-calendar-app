import type { CalendarEvent } from '@screenly/edge-apps'
import { MAX_HORIZON_DAYS } from './schedule.js'
import { toCalendarEvent, type GraphEventsResponse } from './microsoft.js'

const MS_PER_DAY = 24 * 60 * 60 * 1000
// /calendarview defaults to 10 events a page, so ask for more and follow
// @odata.nextLink for the rest. The page cap only guards against a link that
// never ends: 10,000 events is far beyond what one screen can show.
const PAGE_SIZE = 100
const MAX_PAGES = 100

const GRAPH_BASE_URL = 'https://graph.microsoft.com/v1.0/me'

export class GraphApiError extends Error {
  constructor(readonly status: number) {
    super(
      `Failed to fetch calendar events from Microsoft Graph API (${status})`,
    )
    this.name = 'GraphApiError'
  }
}

/** The access token was rejected, so a fresh one is worth asking for. */
export function isAuthError(error: unknown): boolean {
  return error instanceof GraphApiError && error.status === 401
}

export interface DateRange {
  start: Date
  end: Date
}

/**
 * From now until the furthest range the agenda can show. Narrowing to the
 * selected range happens when rendering, so a tick past midnight never needs a
 * refetch to pick up the new day.
 */
export function upcomingRange(): DateRange {
  const now = Date.now()
  return {
    start: new Date(now),
    end: new Date(now + MAX_HORIZON_DAYS * MS_PER_DAY),
  }
}

function calendarViewUrl(calendarId: string, range: DateRange): string {
  const base = calendarId
    ? `${GRAPH_BASE_URL}/calendars/${encodeURIComponent(calendarId)}/calendarview`
    : `${GRAPH_BASE_URL}/calendarview`
  const params = new URLSearchParams({
    startDateTime: range.start.toISOString(),
    endDateTime: range.end.toISOString(),
    $select:
      'id,subject,start,end,isAllDay,isCancelled,originalStartTimeZone,originalEndTimeZone',
    $orderby: 'start/dateTime',
    $top: String(PAGE_SIZE),
  })
  return `${base}?${params}`
}

/**
 * Every event overlapping the range, recurring ones expanded. A blank
 * calendar ID means the account's default calendar.
 */
export const fetchCalendarEventsFromMicrosoftAPI = async (
  accessToken: string,
  timeZone: string,
  calendarId: string,
  range: DateRange = upcomingRange(),
): Promise<CalendarEvent[]> => {
  const events: CalendarEvent[] = []
  let url: string | undefined = calendarViewUrl(calendarId, range)

  for (let page = 0; url && page < MAX_PAGES; page++) {
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        // Times come back in UTC rather than in each event's Windows zone
        Prefer: 'outlook.timezone="UTC"',
      },
    })

    if (!response.ok) throw new GraphApiError(response.status)

    const data: GraphEventsResponse = await response.json()

    for (const item of data.value ?? []) {
      if (item.isCancelled) continue
      events.push(toCalendarEvent(item, timeZone))
    }

    url = data['@odata.nextLink']
  }

  if (url) {
    console.warn(
      `Stopped after ${MAX_PAGES} pages of Graph results; later events are missing`,
    )
  }

  return events
}
