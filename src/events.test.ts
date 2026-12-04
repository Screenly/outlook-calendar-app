import {
  afterEach,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from 'bun:test'
import {
  fetchCalendarEventsFromMicrosoftAPI,
  GraphApiError,
  isAuthError,
} from './events'

const NOW = new Date('2025-02-19T21:20:00Z')
const TIMEZONE = 'America/New_York'

const realFetch = globalThis.fetch
const realDateNow = Date.now

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function mockFetch(...responses: Response[]) {
  const fn = mock(async () => {
    const next = responses.shift()
    if (!next) throw new Error('Unexpected fetch')
    return next
  })
  globalThis.fetch = fn as unknown as typeof fetch
  return fn
}

function requestedUrl(fn: ReturnType<typeof mockFetch>, call = 0): URL {
  return new URL(fn.mock.calls[call][0] as unknown as string)
}

const timed = (subject: string, start: string, end: string) => ({
  id: subject,
  subject,
  isAllDay: false,
  start: { dateTime: start, timeZone: 'UTC' },
  end: { dateTime: end, timeZone: 'UTC' },
})

beforeEach(() => {
  Date.now = () => NOW.getTime()
})

afterEach(() => {
  globalThis.fetch = realFetch
  Date.now = realDateNow
})

describe('fetchCalendarEventsFromMicrosoftAPI', () => {
  test('asks for events from now to 30 days ahead in UTC, with the token', async () => {
    const fn = mockFetch(jsonResponse({ value: [] }))

    await fetchCalendarEventsFromMicrosoftAPI('token-1', TIMEZONE, '')

    const url = requestedUrl(fn)
    expect(url.pathname).toBe('/v1.0/me/calendarview')
    expect(url.searchParams.get('startDateTime')).toBe(
      '2025-02-19T21:20:00.000Z',
    )
    expect(url.searchParams.get('endDateTime')).toBe('2025-03-21T21:20:00.000Z')
    expect(url.searchParams.get('$top')).toBe('100')
    expect(url.searchParams.get('$select')).toContain('isCancelled')

    const init = fn.mock.calls[0][1] as unknown as RequestInit
    expect(init.headers).toEqual({
      Authorization: 'Bearer token-1',
      Prefer: 'outlook.timezone="UTC"',
    })
  })

  test('encodes a calendar ID into the path', async () => {
    const fn = mockFetch(jsonResponse({ value: [] }))

    await fetchCalendarEventsFromMicrosoftAPI('t', TIMEZONE, 'AAMk/abc+=')

    expect(requestedUrl(fn).pathname).toBe(
      '/v1.0/me/calendars/AAMk%2Fabc%2B%3D/calendarview',
    )
  })

  test('follows @odata.nextLink across pages', async () => {
    const nextLink =
      'https://graph.microsoft.com/v1.0/me/calendarview?$skip=100'
    const fn = mockFetch(
      jsonResponse({
        value: [timed('A', '2025-02-20T14:00:00', '2025-02-20T15:00:00')],
        '@odata.nextLink': nextLink,
      }),
      jsonResponse({
        value: [timed('B', '2025-02-21T14:00:00', '2025-02-21T15:00:00')],
      }),
    )

    const events = await fetchCalendarEventsFromMicrosoftAPI('t', TIMEZONE, '')

    expect(events.map((event) => event.title)).toEqual(['A', 'B'])
    expect(fn).toHaveBeenCalledTimes(2)
    expect(fn.mock.calls[1][0] as unknown as string).toBe(nextLink)
  })
})

describe('fetchCalendarEventsFromMicrosoftAPI responses', () => {
  test('warns when it stops at the page cap', async () => {
    const nextLink = 'https://graph.microsoft.com/v1.0/me/calendarview?$skip=1'
    globalThis.fetch = mock(async () =>
      jsonResponse({
        value: [timed('A', '2025-02-20T14:00:00', '2025-02-20T15:00:00')],
        '@odata.nextLink': nextLink,
      }),
    ) as unknown as typeof fetch
    const warn = spyOn(console, 'warn').mockImplementation(() => {})

    const events = await fetchCalendarEventsFromMicrosoftAPI('t', TIMEZONE, '')

    expect(events).toHaveLength(100)
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  test('skips cancelled events and handles a response with no value', async () => {
    mockFetch(
      jsonResponse({
        value: [
          {
            ...timed('Gone', '2025-02-20T14:00:00', '2025-02-20T15:00:00'),
            isCancelled: true,
          },
          timed('Kept', '2025-02-20T16:00:00', '2025-02-20T17:00:00'),
        ],
      }),
    )
    const events = await fetchCalendarEventsFromMicrosoftAPI('t', TIMEZONE, '')
    expect(events.map((event) => event.title)).toEqual(['Kept'])

    mockFetch(jsonResponse({}))
    expect(
      await fetchCalendarEventsFromMicrosoftAPI('t', TIMEZONE, ''),
    ).toEqual([])
  })

  test('throws an auth error on 401 and a plain API error otherwise', async () => {
    mockFetch(jsonResponse({ error: {} }, 401))
    const unauthorized = await fetchCalendarEventsFromMicrosoftAPI(
      't',
      TIMEZONE,
      '',
    ).catch((error) => error)
    expect(unauthorized).toBeInstanceOf(GraphApiError)
    expect(isAuthError(unauthorized)).toBe(true)

    mockFetch(jsonResponse({ error: {} }, 404))
    const notFound = await fetchCalendarEventsFromMicrosoftAPI(
      't',
      TIMEZONE,
      '',
    ).catch((error) => error)
    expect(notFound.status).toBe(404)
    expect(isAuthError(notFound)).toBe(false)
  })
})
