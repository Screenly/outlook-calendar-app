import { expect, test, type Page, type Request } from '@playwright/test'
import {
  createMockScreenlyForScreenshots,
  FIXED_SCREENSHOT_DATE,
  setupScreenlyJsMock,
} from '@screenly/edge-apps/test/screenshots'

// Behaviour checks against the production build, with Microsoft Graph mocked.
// FIXED_SCREENSHOT_DATE = Wed 19 Feb 2025, 4:20 PM in America/New_York.

const GRAPH_EVENTS =
  /graph\.microsoft\.com\/v1\.0\/me\/(calendars\/[^/]+\/)?calendarview/
const OAUTH_URL = 'https://oauth.test/tokens/'

type Item = Record<string, unknown>

// Graph answers in UTC (we send Prefer: outlook.timezone="UTC"), with
// seven-digit fractions and no offset
const graphTime = (iso: string) => ({
  dateTime: iso.replace(/Z$/, '.0000000'),
  timeZone: 'UTC',
})

const timed = (subject: string, start: string, end: string): Item => ({
  id: subject,
  subject,
  isAllDay: false,
  start: graphTime(start),
  end: graphTime(end),
})

const allDay = (subject: string, start: string, end: string): Item => ({
  id: subject,
  subject,
  isAllDay: true,
  start: graphTime(`${start}T00:00:00Z`),
  end: graphTime(`${end}T00:00:00Z`),
})

const ITEMS: Item[] = [
  timed('Morning Session', '2025-02-19T16:00:00Z', '2025-02-19T19:00:00Z'),
  timed('Ongoing Meeting', '2025-02-19T20:00:00Z', '2025-02-19T22:00:00Z'),
  timed('Design Review', '2025-02-19T21:30:00Z', '2025-02-19T22:30:00Z'),
  timed('Client Call', '2025-02-19T23:00:00Z', '2025-02-20T00:00:00Z'),
  timed('Tomorrow Standup', '2025-02-20T14:00:00Z', '2025-02-20T15:00:00Z'),
]

interface Setup {
  settings?: Record<string, string>
  graph?: (request: Request) => { status: number; body: unknown } | 'abort'
  oauthToken?: string
}

interface Harness {
  graphRequests: Request[]
  oauthRequests: Request[]
  errors: string[]
}

async function open(page: Page, setup: Setup = {}): Promise<Harness> {
  const harness: Harness = {
    graphRequests: [],
    oauthRequests: [],
    errors: [],
  }

  const { screenlyJsContent } = createMockScreenlyForScreenshots(
    { coordinates: [40.7128, -74.006], location: 'New York, NY' },
    {
      access_token: 'valid-token',
      calendar_id: '',
      calendar_mode: 'agenda',
      display_errors: 'false',
      override_locale: 'en',
      override_timezone: 'America/New_York',
      screenly_app_auth_token: 'app-auth-token',
      screenly_oauth_tokens_url: OAUTH_URL,
      ...setup.settings,
    },
  )
  await setupScreenlyJsMock(
    page,
    `${screenlyJsContent}
    window.__readyCount = 0;
    window.screenly.signalReadyForRendering = () => { window.__readyCount++ };`,
  )

  page.on('pageerror', (error) => harness.errors.push(error.message))

  await page.route(`${OAUTH_URL}**`, async (route) => {
    harness.oauthRequests.push(route.request())
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ token: setup.oauthToken ?? 'fresh-token' }),
    })
  })

  await page.route(GRAPH_EVENTS, async (route) => {
    harness.graphRequests.push(route.request())
    const reply = setup.graph?.(route.request()) ?? {
      status: 200,
      body: { value: ITEMS },
    }
    if (reply === 'abort') return route.abort()
    await route.fulfill({
      status: reply.status,
      contentType: 'application/json',
      body: JSON.stringify(reply.body),
    })
  })

  await page.goto('/')
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __readyCount: number }).__readyCount,
      ),
    )
    .toBe(1)
  return harness
}

const nextTitle = (page: Page) => page.locator('[data-next-title]')
const laterTitles = (page: Page) => page.locator('.agenda-event-title')
const status = (page: Page) => page.locator('[data-status]')

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: FIXED_SCREENSHOT_DATE })
})

test.describe('rendering', () => {
  test('shows the ongoing event big and the rest grouped by day', async ({
    page,
  }) => {
    const { errors, graphRequests } = await open(page)

    await expect(nextTitle(page)).toHaveText('Ongoing Meeting')
    await expect(page.locator('[data-next-when]')).toHaveText('now')
    await expect(page.locator('[data-next-time]')).toHaveText('3:00 – 5:00 PM')
    await expect(page.locator('[data-next]')).toHaveClass(/is-now/)
    await expect(page.locator('.agenda-day-label')).toHaveText([
      'today',
      'tomorrow',
    ])
    // Morning Session finished at 2 PM, so it is gone
    await expect(laterTitles(page)).toHaveText([
      'Design Review',
      'Client Call',
      'Tomorrow Standup',
    ])
    await expect(page.locator('[data-date]')).toHaveText(
      'Wednesday, February 19, 2025',
    )
    await expect(page.locator('[data-clock]')).toHaveText('04:20 PM')
    await expect(status(page)).toBeHidden()

    expect(graphRequests).toHaveLength(1)
    expect(graphRequests[0].headers().authorization).toBe('Bearer valid-token')
    expect(errors).toEqual([])
  })

  test('counts down to the next event when nothing is on now', async ({
    page,
  }) => {
    await open(page, {
      graph: () => ({
        status: 200,
        body: {
          value: [
            timed('Later', '2025-02-19T21:45:00Z', '2025-02-19T22:00:00Z'),
          ],
        },
      }),
    })

    await expect(nextTitle(page)).toHaveText('Later')
    await expect(page.locator('[data-next-when]')).toHaveText('in 25 minutes')
    await expect(page.locator('[data-next]')).not.toHaveClass(/is-now/)
    await expect(page.locator('.agenda-later')).toBeHidden()
  })

  test('files all-day events under their own day in the screen timezone', async ({
    page,
  }) => {
    await open(page, {
      graph: () => ({
        status: 200,
        body: {
          value: [
            allDay('Company Holiday', '2025-02-20', '2025-02-21'),
            ...ITEMS,
          ],
        },
      }),
    })

    const tomorrow = page.locator('.agenda-day').nth(1)
    await expect(tomorrow.locator('.agenda-day-label')).toHaveText('tomorrow')
    await expect(tomorrow.locator('.agenda-event').first()).toHaveText(
      'All dayCompany Holiday',
    )
    await expect(
      page.locator('.agenda-day').first().getByText('Company Holiday'),
    ).toHaveCount(0)
  })
})

test.describe('all-day events and the featured event', () => {
  const HOLIDAY = allDay('Company Holiday', '2025-02-19', '2025-02-20')

  test('features the meeting going on now, not an all-day event', async ({
    page,
  }) => {
    await open(page, {
      graph: () => ({ status: 200, body: { value: [HOLIDAY, ...ITEMS] } }),
    })

    await expect(nextTitle(page)).toHaveText('Ongoing Meeting')
    await expect(laterTitles(page).first()).toHaveText('Company Holiday')
  })

  test('a room panel shows the meeting, not the all-day event', async ({
    page,
  }) => {
    await open(page, {
      settings: { calendar_mode: 'agenda_next' },
      graph: () => ({ status: 200, body: { value: [HOLIDAY, ...ITEMS] } }),
    })

    await expect(nextTitle(page)).toHaveText('Ongoing Meeting')
  })
})

test.describe('settings', () => {
  test('daily mode shows only today', async ({ page }) => {
    await open(page, { settings: { calendar_mode: 'agenda_daily' } })

    await expect(nextTitle(page)).toHaveText('Ongoing Meeting')
    await expect(laterTitles(page)).toHaveText(['Design Review', 'Client Call'])
  })

  test('next event only hides the list', async ({ page }) => {
    await open(page, { settings: { calendar_mode: 'agenda_next' } })

    await expect(nextTitle(page)).toHaveText('Ongoing Meeting')
    await expect(page.locator('.agenda-later')).toBeHidden()
  })

  test('shrinks long titles', async ({ page }) => {
    const title =
      'Quarterly planning review with the regional operations and finance teams'
    await open(page, {
      graph: () => ({
        status: 200,
        body: {
          value: [timed(title, '2025-02-19T21:00:00Z', '2025-02-19T22:00:00Z')],
        },
      }),
    })

    await expect(nextTitle(page)).toHaveText(title)
    await expect(nextTitle(page)).toHaveClass(/is-long/)
  })

  test('uses the locale setting', async ({ page }) => {
    await open(page, { settings: { override_locale: 'fr' } })

    await expect(page.locator('[data-next-when]')).toHaveText('maintenant')
    await expect(page.locator('.agenda-day-label').first()).toHaveText(
      'aujourd’hui',
    )
  })
})

test.describe('Microsoft Graph requests', () => {
  test('requests the default calendar in UTC when no ID is set', async ({
    page,
  }) => {
    const { graphRequests } = await open(page)

    const url = new URL(graphRequests[0].url())
    expect(url.pathname).toBe('/v1.0/me/calendarview')
    // The clock runs, so only the minute is fixed
    expect(url.searchParams.get('startDateTime')).toMatch(/^2025-02-19T21:20:/)
    expect(url.searchParams.get('endDateTime')).toMatch(/^2025-03-21T21:20:/)
    expect(graphRequests[0].headers().prefer).toBe('outlook.timezone="UTC"')
  })

  test('requests the configured calendar, encoded', async ({ page }) => {
    const { graphRequests } = await open(page, {
      settings: { calendar_id: 'AAMkAD/team+cal=' },
    })

    const url = new URL(graphRequests[0].url())
    expect(url.pathname).toBe(
      '/v1.0/me/calendars/AAMkAD%2Fteam%2Bcal%3D/calendarview',
    )
  })
})

test.describe('Microsoft Graph responses', () => {
  test('leaves out cancelled events', async ({ page }) => {
    await open(page, {
      graph: () => ({
        status: 200,
        body: {
          value: [
            {
              ...timed(
                'Cancelled Sync',
                '2025-02-19T21:00:00Z',
                '2025-02-19T22:00:00Z',
              ),
              isCancelled: true,
            },
            ...ITEMS,
          ],
        },
      }),
    })

    await expect(nextTitle(page)).toHaveText('Ongoing Meeting')
    await expect(page.getByText('Cancelled Sync')).toHaveCount(0)
  })

  test('reads every page of results', async ({ page }) => {
    const { graphRequests } = await open(page, {
      graph: (request) =>
        new URL(request.url()).searchParams.get('$skip')
          ? {
              status: 200,
              body: {
                value: [
                  timed(
                    'From Page Two',
                    '2025-02-20T16:00:00Z',
                    '2025-02-20T17:00:00Z',
                  ),
                ],
              },
            }
          : {
              status: 200,
              body: {
                value: ITEMS,
                '@odata.nextLink':
                  'https://graph.microsoft.com/v1.0/me/calendarview?$skip=100',
              },
            },
    })

    await expect(laterTitles(page).last()).toHaveText('From Page Two')
    expect(graphRequests).toHaveLength(2)
  })

  test('says so when there is nothing coming up', async ({ page }) => {
    await open(page, { graph: () => ({ status: 200, body: { value: [] } }) })

    await expect(status(page)).toHaveText('Nothing scheduled')
    await expect(status(page)).toBeVisible()
  })

  test('says the calendar is unavailable when Graph fails, and still signals ready', async ({
    page,
  }) => {
    const { errors } = await open(page, {
      graph: () => ({ status: 500, body: {} }),
    })

    await expect(status(page)).toHaveText('Calendar unavailable')
    expect(errors).toEqual([])
  })
})

test.describe('access token', () => {
  test('fetches a token from Screenly when none is set', async ({ page }) => {
    const { oauthRequests, graphRequests } = await open(page, {
      settings: { access_token: '' },
    })

    await expect(nextTitle(page)).toHaveText('Ongoing Meeting')
    expect(oauthRequests).toHaveLength(1)
    expect(oauthRequests[0].url()).toBe(`${OAUTH_URL}access_token/`)
    expect(oauthRequests[0].headers().authorization).toBe(
      'Bearer app-auth-token',
    )
    expect(graphRequests[0].headers().authorization).toBe('Bearer fresh-token')
  })

  test('gets a fresh token and retries when Graph rejects the current one', async ({
    page,
  }) => {
    const { oauthRequests, graphRequests } = await open(page, {
      settings: { access_token: 'expired-token' },
      graph: (request) =>
        request.headers().authorization === 'Bearer fresh-token'
          ? { status: 200, body: { value: ITEMS } }
          : { status: 401, body: {} },
    })

    await expect(nextTitle(page)).toHaveText('Ongoing Meeting')
    expect(oauthRequests).toHaveLength(1)
    expect(graphRequests).toHaveLength(2)
  })

  test('shows unavailable when no token can be had', async ({ page }) => {
    const { graphRequests } = await open(page, {
      settings: { access_token: '' },
      oauthToken: '',
    })

    await expect(status(page)).toHaveText('Calendar unavailable')
    expect(graphRequests).toHaveLength(0)
  })
})

test.describe('over time', () => {
  test('moves on when the current event ends', async ({ page }) => {
    await open(page)
    await expect(nextTitle(page)).toHaveText('Ongoing Meeting')

    // 5:01 PM: Ongoing Meeting is over, Design Review (4:30–5:30) is on
    await page.clock.runFor('41:00')

    await expect(nextTitle(page)).toHaveText('Design Review')
    await expect(page.locator('[data-next-when]')).toHaveText('now')
    await expect(page.locator('[data-clock]')).toHaveText('05:01 PM')
  })

  test('picks up new events within a minute', async ({ page }) => {
    let booked = false
    await open(page, {
      graph: () => ({
        status: 200,
        body: {
          value: booked
            ? [
                ...ITEMS,
                timed(
                  'Room Booked',
                  '2025-02-19T23:30:00Z',
                  '2025-02-20T00:00:00Z',
                ),
              ]
            : ITEMS,
        },
      }),
    })
    await expect(laterTitles(page)).not.toContainText(['Room Booked'])

    booked = true
    await page.clock.runFor('01:01')

    await expect(laterTitles(page)).toContainText(['Room Booked'])
  })

  test('keeps showing the last events when a refresh fails', async ({
    page,
  }) => {
    let offline = false
    await open(page, {
      graph: () =>
        offline ? 'abort' : { status: 200, body: { value: ITEMS } },
    })
    await expect(nextTitle(page)).toHaveText('Ongoing Meeting')

    offline = true
    await page.clock.runFor('02:01')

    await expect(nextTitle(page)).toHaveText('Ongoing Meeting')
    await expect(status(page)).toBeHidden()
  })

  test('rolls over to the next day at midnight', async ({ page }) => {
    await open(page, { settings: { calendar_mode: 'agenda_daily' } })
    await expect(laterTitles(page)).not.toContainText(['Tomorrow Standup'])

    // 7:40 hours later it is 12:00 AM Thursday in New York
    await page.clock.fastForward('07:40:30')

    await expect(page.locator('[data-date]')).toHaveText(
      'Thursday, February 20, 2025',
    )
    await expect(nextTitle(page)).toHaveText('Tomorrow Standup')
    await expect(page.locator('[data-next-when]')).toHaveText('in 9 hours')
  })
})

test.describe('display setting', () => {
  test('defaults to the agenda layout', async ({ page }) => {
    await open(page, { settings: { calendar_mode: '' } })

    await expect(page.locator('body')).toHaveClass(/layout-agenda/)
    await expect(page.locator('.agenda')).toBeVisible()
    await expect(page.locator('#app')).toHaveCount(0)
    await expect(page.locator('auto-scaler')).toHaveCount(1)
  })

  test('falls back to agenda for an unknown value', async ({ page }) => {
    await open(page, { settings: { calendar_mode: 'something-else' } })

    await expect(page.locator('.agenda')).toBeVisible()
  })

  test('keeps a legacy monthly value on the classic schedule', async ({
    page,
  }) => {
    await open(page, { settings: { calendar_mode: 'monthly' } })

    await expect(page.locator('body')).toHaveClass(/layout-classic/)
    await expect(page.locator('#schedule-calendar')).toBeVisible()
  })
})

test.describe('classic layout', () => {
  const PAST_THIS_WEEK = timed(
    'Monday Call',
    '2025-02-17T19:00:00Z',
    '2025-02-17T20:00:00Z',
  )

  test('shows the weekly grid with the whole week', async ({ page }) => {
    const { graphRequests, errors } = await open(page, {
      settings: { calendar_mode: 'weekly' },
      graph: () => ({
        status: 200,
        body: { value: [PAST_THIS_WEEK, ...ITEMS] },
      }),
    })

    await expect(page.locator('body')).toHaveClass(/layout-classic/)
    await expect(page.locator('.agenda')).toHaveCount(0)
    await expect(page.locator('auto-scaler')).toHaveCount(1)
    await expect(page.locator('#weekly-calendar')).toHaveClass(/active/)
    await expect(page.locator('#weekly-calendar')).toBeVisible()
    await expect(page.locator('#daily-calendar')).toBeHidden()
    // Already over, but still part of this week's grid
    await expect(page.getByText('Monday Call')).toBeVisible()
    await expect(page.getByText('Ongoing Meeting')).toBeVisible()

    // Sunday 16 Feb, midnight in New York, to the next Sunday
    const url = new URL(graphRequests[0].url())
    expect(url.searchParams.get('startDateTime')).toBe(
      '2025-02-16T05:00:00.000Z',
    )
    expect(url.searchParams.get('endDateTime')).toBe('2025-02-23T05:00:00.000Z')
    expect(errors).toEqual([])
  })
})

test.describe('classic layout views', () => {
  test('shows the daily and schedule views', async ({ page }) => {
    await open(page, {
      settings: { calendar_mode: 'daily' },
    })
    await expect(page.locator('#daily-calendar')).toBeVisible()
    await expect(page.getByText('Design Review')).toBeVisible()

    await open(page, {
      settings: { calendar_mode: 'schedule' },
    })
    await expect(page.locator('#schedule-calendar')).toBeVisible()
    await expect(page.getByText('Tomorrow Standup')).toBeVisible()
  })

  test('gets a fresh token and retries when Graph rejects the current one', async ({
    page,
  }) => {
    const { oauthRequests } = await open(page, {
      settings: { calendar_mode: 'schedule', access_token: 'expired-token' },
      graph: (request) =>
        request.headers().authorization === 'Bearer fresh-token'
          ? { status: 200, body: { value: ITEMS } }
          : { status: 401, body: {} },
    })

    await expect(page.getByText('Ongoing Meeting')).toBeVisible()
    expect(oauthRequests).toHaveLength(1)
  })

  test('still signals ready when Graph fails', async ({ page }) => {
    const { errors } = await open(page, {
      settings: { calendar_mode: 'schedule' },
      graph: () => ({ status: 500, body: {} }),
    })

    await expect(page.locator('#schedule-calendar')).toBeVisible()
    expect(errors).toEqual([])
  })
})

test.describe('slow refreshes', () => {
  test('never start a refresh while the last one is still waiting', async ({
    page,
  }) => {
    await open(page)
    await expect(nextTitle(page)).toHaveText('Ongoing Meeting')

    let started = 0
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route(GRAPH_EVENTS, async (route) => {
      started++
      await held
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ value: ITEMS }),
      })
    })

    // Graph hangs for four refresh intervals
    await page.clock.runFor('04:30')
    expect(started).toBe(1)

    release()
    await expect(nextTitle(page)).toHaveText('Ongoing Meeting')
    await page.clock.runFor('01:00')
    await expect.poll(() => started).toBe(2)
  })
})
