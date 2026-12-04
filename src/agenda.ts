import {
  formatLocalizedDate,
  formatTime,
  getLocale,
  getSettingWithDefault,
  getTimeZone,
  isLightColor,
  isPortrait,
  setupBrandingLogo,
  setupTheme,
} from '@screenly/edge-apps'
import { withAccessToken } from './auth.js'
import { parseHexColor, readableAccent, type Rgb } from './contrast.js'
import type { Display } from './display.js'
import { fetchCalendarEventsFromMicrosoftAPI } from './events.js'
import {
  formatCountdown,
  formatDayLabel,
  formatEventTime,
  formatStartTime,
  getTitleSizeClass,
  groupByDay,
  isOngoing,
  pickNext,
  selectUpcoming,
  toScheduleEvent,
  type ScheduleEvent,
  type TimeRange,
} from './schedule.js'

// Often enough that a room booked a minute ago shows up on the panel outside it
const EVENTS_REFRESH_MS = 60 * 1000
const TICK_MS = 30 * 1000
const LATER_CAPACITY_LANDSCAPE = 6
const LATER_CAPACITY_PORTRAIT = 9

const EMPTY_MESSAGE = 'Nothing scheduled'
const UNAVAILABLE_MESSAGE = 'Calendar unavailable'

let dateEl: Element | null
let clockEl: Element | null
let logoEl: HTMLImageElement | null
let nextEl: Element | null
let nextWhenEl: Element | null
let nextTimeEl: Element | null
let nextTitleEl: Element | null
let laterEl: Element | null
let statusEl: Element | null

let events: ScheduleEvent[] = []
let range: TimeRange = 'schedule'
let nextEventOnly = false
let timezone = 'UTC'
let locale = 'en'
let hasLoaded = false
let calendarId = ''

function laterCapacity(): number {
  return isPortrait() ? LATER_CAPACITY_PORTRAIT : LATER_CAPACITY_LANDSCAPE
}

function createEventEntry(event: ScheduleEvent, now: Date): HTMLLIElement {
  const entry = document.createElement('li')
  entry.className = 'agenda-event'
  entry.classList.toggle('is-now', isOngoing(event, now))

  const time = document.createElement('span')
  time.className = 'agenda-event-time'
  time.textContent = formatStartTime(event, locale, timezone)

  const title = document.createElement('span')
  title.className = 'agenda-event-title'
  title.textContent = event.title

  entry.append(time, title)
  return entry
}

function createDaySection(
  label: string,
  dayEvents: ScheduleEvent[],
  now: Date,
): HTMLElement {
  const section = document.createElement('div')
  section.className = 'agenda-day'

  const heading = document.createElement('p')
  heading.className = 'agenda-day-label'
  heading.textContent = label

  const list = document.createElement('ul')
  list.className = 'agenda-day-events'
  list.append(...dayEvents.map((event) => createEventEntry(event, now)))

  section.append(heading, list)
  return section
}

function renderNext(event: ScheduleEvent, now: Date): void {
  nextEl?.classList.toggle('is-now', isOngoing(event, now))

  if (nextWhenEl) {
    nextWhenEl.textContent =
      formatCountdown(event, now, locale) ||
      formatDayLabel(event.start, now, locale, timezone)
  }

  if (nextTimeEl) {
    nextTimeEl.textContent = formatEventTime(event, locale, timezone)
  }

  if (nextTitleEl) {
    nextTitleEl.textContent = event.title
    nextTitleEl.className =
      `agenda-next-title ${getTitleSizeClass(event.title)}`.trim()
  }
}

function fillLater(upcoming: ScheduleEvent[], now: Date, count: number): void {
  if (!laterEl) return

  const visible = upcoming.slice(0, count)
  const sections = groupByDay(visible, timezone, now).map((group) =>
    createDaySection(
      formatDayLabel(group.start, now, locale, timezone),
      group.events,
      now,
    ),
  )
  laterEl.replaceChildren(...sections)

  const hidden = upcoming.length - visible.length
  if (hidden <= 0) return

  const more = document.createElement('p')
  more.className = 'agenda-more'
  more.textContent = `+${hidden} more`
  laterEl.append(more)
}

function laterOverflows(): boolean {
  return Boolean(laterEl && laterEl.scrollHeight > laterEl.clientHeight + 1)
}

function renderLater(upcoming: ScheduleEvent[], now: Date): void {
  document.body.classList.toggle('has-nothing-later', upcoming.length === 0)

  // Long titles wrap onto a second line, so the capacity is only a ceiling:
  // drop events from the end until the list fits on screen
  let count = Math.min(upcoming.length, laterCapacity())
  fillLater(upcoming, now, count)
  while (count > 1 && laterOverflows()) {
    count--
    fillLater(upcoming, now, count)
  }
}

function renderHeader(now: Date): void {
  if (dateEl) {
    dateEl.textContent = formatLocalizedDate(now, locale, {
      timeZone: timezone,
      weekday: 'long',
    })
  }

  if (!clockEl) return

  const time = formatTime(now, locale, timezone)
  const period = time.dayPeriod ? ` ${time.dayPeriod}` : ''
  clockEl.textContent = `${time.hour}:${time.minute}${period}`
}

function setStatus(message: string): void {
  document.body.classList.toggle('has-status', Boolean(message))
  if (statusEl) {
    statusEl.textContent = message
  }
}

function render(): void {
  const now = new Date()
  renderHeader(now)

  const upcoming = selectUpcoming(events, now, range, timezone)
  const { next, later } = pickNext(upcoming)

  if (!next) {
    setStatus(hasLoaded ? EMPTY_MESSAGE : UNAVAILABLE_MESSAGE)
    return
  }

  setStatus('')
  renderNext(next, now)

  // A room panel shows one event and nothing else
  if (nextEventOnly) return

  renderLater(later, now)
}

async function fetchEvents(): Promise<ScheduleEvent[]> {
  const calendarEvents = await withAccessToken((token) =>
    fetchCalendarEventsFromMicrosoftAPI(token, timezone, calendarId),
  )
  return calendarEvents.map(toScheduleEvent)
}

let pendingRefresh: Promise<void> | null = null

async function refresh(): Promise<void> {
  try {
    events = await fetchEvents()
    hasLoaded = true
  } catch (error) {
    console.error('Failed to fetch calendar events:', error)
  }
}

async function setupLogo(): Promise<void> {
  if (!logoEl) return

  logoEl.onerror = () => {
    console.error('Failed to load branding logo')
    logoEl?.classList.add('is-hidden')
  }
  logoEl.src = await setupBrandingLogo()
}

function cacheElements(): void {
  dateEl = document.querySelector('[data-date]')
  clockEl = document.querySelector('[data-clock]')
  logoEl = document.querySelector('[data-logo]')
  nextEl = document.querySelector('[data-next]')
  nextWhenEl = document.querySelector('[data-next-when]')
  nextTimeEl = document.querySelector('[data-next-time]')
  nextTitleEl = document.querySelector('[data-next-title]')
  laterEl = document.querySelector('[data-later]')
  statusEl = document.querySelector('[data-status]')
}

// Keep in step with --agenda-canvas and --agenda-ink in css/agenda.css
const DARK_PALETTE: { canvas: Rgb; ink: Rgb } = {
  canvas: [8, 8, 13],
  ink: [255, 255, 255],
}
const LIGHT_PALETTE: { canvas: Rgb; ink: Rgb } = {
  canvas: [246, 246, 248],
  ink: [10, 10, 15],
}

/**
 * Day labels and the current event's time are drawn in the brand colour, so
 * make sure that colour is readable whatever brand a screen has.
 */
function applyReadableAccent(primary: string, isLightBrand: boolean): void {
  const accent = parseHexColor(primary)
  if (!accent) return

  const { canvas, ink } = isLightBrand ? LIGHT_PALETTE : DARK_PALETTE
  const [red, green, blue] = readableAccent(accent, ink, canvas)
  document.body.style.setProperty(
    '--agenda-accent-ink',
    `rgb(${red} ${green} ${blue})`,
  )
}

/**
 * Skips a tick while the last refresh is still waiting on Graph, so a slow
 * response can never land after a newer one and put older events back.
 */
function refreshAndRender(): void {
  if (pendingRefresh) return

  pendingRefresh = refresh()
    .then(render)
    .catch((error) => console.error('Failed to refresh calendar:', error))
    .finally(() => {
      pendingRefresh = null
    })
}

export async function startAgenda(display: Display): Promise<void> {
  const { primary } = setupTheme()
  const isLightBrand = isLightColor(primary)
  document.body.classList.toggle('is-light-brand', isLightBrand)
  applyReadableAccent(primary, isLightBrand)

  cacheElements()

  range = display.range
  nextEventOnly = display.nextEventOnly
  calendarId = getSettingWithDefault('calendar_id', '')
  document.body.classList.toggle('is-next-only', nextEventOnly)
  timezone = await getTimeZone()
  locale = await getLocale()

  await setupLogo()
  await refresh()

  render()
  setInterval(render, TICK_MS)
  setInterval(refreshAndRender, EVENTS_REFRESH_MS)
}
