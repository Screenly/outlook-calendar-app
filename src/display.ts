import type { TimeRange } from './schedule.js'

export type Layout = 'agenda' | 'classic'

export interface Display {
  layout: Layout
  /** Agenda: how far ahead to look. Classic: which view to show. */
  range: TimeRange
  /** Agenda only: show just the current or next event. */
  nextEventOnly: boolean
}

export const DEFAULT_DISPLAY = 'agenda'

/**
 * Every choice in the Display dropdown (the `calendar_mode` setting). The
 * classic values are the ones this setting had before the agenda layout, so
 * screens that already chose one keep the view they had.
 */
const DISPLAYS: Record<string, Display> = {
  agenda: { layout: 'agenda', range: 'schedule', nextEventOnly: false },
  agenda_weekly: { layout: 'agenda', range: 'weekly', nextEventOnly: false },
  agenda_daily: { layout: 'agenda', range: 'daily', nextEventOnly: false },
  agenda_next: { layout: 'agenda', range: 'schedule', nextEventOnly: true },
  schedule: { layout: 'classic', range: 'schedule', nextEventOnly: false },
  weekly: { layout: 'classic', range: 'weekly', nextEventOnly: false },
  daily: { layout: 'classic', range: 'daily', nextEventOnly: false },
  // Replaced by the schedule view long ago, but may still be saved on a screen
  monthly: { layout: 'classic', range: 'schedule', nextEventOnly: false },
}

export function parseDisplay(value: string | undefined): Display {
  // Own keys only, so a value like 'constructor' falls back too
  return value && Object.hasOwn(DISPLAYS, value)
    ? DISPLAYS[value]
    : DISPLAYS[DEFAULT_DISPLAY]
}
