import './css/classic.css'
import './css/agenda.css'

import {
  getSettingWithDefault,
  setupErrorHandling,
  setupSentry,
  signalReady,
} from '@screenly/edge-apps'
// Side-effect import: registers <auto-scaler> and the calendar views
import '@screenly/edge-apps/components'
import { startAgenda } from './agenda.js'
import { setupAccessToken } from './auth.js'
import { startClassic } from './classic.js'
import { DEFAULT_DISPLAY, parseDisplay, type Layout } from './display.js'

/**
 * Each layout's markup sits in its own <template>, so only the chosen one is
 * ever rendered and only one <auto-scaler> runs.
 */
function mountLayout(layout: Layout): void {
  document.body.classList.add(`layout-${layout}`)

  for (const template of document.querySelectorAll<HTMLTemplateElement>(
    'template[data-layout]',
  )) {
    if (template.dataset.layout === layout) {
      template.replaceWith(template.content.cloneNode(true))
    } else {
      template.remove()
    }
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  setupSentry('outlook-calendar-app')
  setupErrorHandling()

  // One Display setting picks the layout and its options together
  const display = parseDisplay(
    getSettingWithDefault<string>('calendar_mode', DEFAULT_DISPLAY),
  )
  const { layout } = display
  mountLayout(layout)
  setupAccessToken()

  try {
    if (layout === 'classic') {
      // Signals ready itself once the first events are in
      await startClassic(display)
      return
    }
    await startAgenda(display)
  } catch (error) {
    console.error('Failed to initialize app:', error)
  }

  signalReady()
})
