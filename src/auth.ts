import {
  getCredentials,
  getSettingWithDefault,
  initTokenRefreshLoop,
} from '@screenly/edge-apps'
import { isAuthError } from './events.js'

let accessToken: string | null = null

async function refreshToken(): Promise<void> {
  const { token } = await getCredentials()
  if (!token) throw new Error('No access token returned')
  accessToken = token
}

export function setupAccessToken(): void {
  // A token in settings is for local testing; on a screen it comes from the API
  accessToken = getSettingWithDefault('access_token', '') || null
  initTokenRefreshLoop(refreshToken)
}

/**
 * Runs a Microsoft Graph call with the current access token. With no token yet, or
 * one Graph rejects, it asks for a fresh one straight away rather than leaving
 * the screen empty until the next scheduled token refresh.
 */
export async function withAccessToken<T>(
  call: (token: string) => Promise<T>,
): Promise<T> {
  if (!accessToken) await refreshToken()

  try {
    return await call(accessToken as string)
  } catch (error) {
    if (!isAuthError(error)) throw error
    await refreshToken()
    return call(accessToken as string)
  }
}
