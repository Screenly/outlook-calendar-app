import type {
  DailyCalendarView,
  ScheduleCalendarView,
  WeeklyCalendarView,
} from '@screenly/edge-apps/components'
import {
  getCalendarDateRange,
  getSettingWithDefault,
  initCalendarApp,
  setupTheme,
} from '@screenly/edge-apps'
import { withAccessToken } from './auth.js'
import type { Display } from './display.js'
import { fetchCalendarEventsFromMicrosoftAPI } from './events.js'

type ClassicView = ScheduleCalendarView | WeeklyCalendarView | DailyCalendarView

const VIEW_IDS = {
  schedule: 'schedule-calendar',
  weekly: 'weekly-calendar',
  daily: 'daily-calendar',
} as const

/**
 * The original Outlook Calendar layout: a schedule list or a daily or weekly
 * time grid.
 */
export async function startClassic(display: Display): Promise<void> {
  setupTheme()

  const calendarId = getSettingWithDefault('calendar_id', '')
  const activeEl = document.getElementById(
    VIEW_IDS[display.range],
  ) as ClassicView
  activeEl.classList.add('active')

  // The grids show the whole day or week, including what has passed
  await initCalendarApp(activeEl, (timezone) =>
    withAccessToken((token) => {
      const { startDate, endDate } = getCalendarDateRange(timezone)
      return fetchCalendarEventsFromMicrosoftAPI(token, timezone, calendarId, {
        start: startDate,
        end: endDate,
      })
    }),
  )
}
