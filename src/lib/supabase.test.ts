import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { AuthApiError, AuthRetryableFetchError } from '@supabase/supabase-js'

// Statt eines echten Clients (der einen Auto-Refresh-Timer startete) ein Fake mit den beiden
// Auth-Aufrufen, die der Bootstrap braucht.
const getSession = vi.fn()
const signInAnonymously = vi.fn()

vi.mock('@supabase/supabase-js', async (importActual) => {
  const actual = await importActual<typeof import('@supabase/supabase-js')>()
  return {
    ...actual,
    createClient: () => ({ auth: { getSession, signInAnonymously } }),
  }
})

// supabase.ts liest die Env beim Import – darum je Test frisch laden.
async function loadModule() {
  vi.resetModules()
  return import('./supabase')
}

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co')
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key')
  getSession.mockReset()
  signInAnonymously.mockReset()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('ensureAnonymousSession', () => {
  it('nutzt die vorhandene Session', async () => {
    getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } }, error: null })
    const { ensureAnonymousSession } = await loadModule()
    await expect(ensureAnonymousSession()).resolves.toBe('u1')
    expect(signInAnonymously).not.toHaveBeenCalled()
  })

  it('meldet sich anonym an, wenn es keine Session gibt', async () => {
    getSession.mockResolvedValue({ data: { session: null }, error: null })
    signInAnonymously.mockResolvedValue({ data: { user: { id: 'neu' } }, error: null })
    const { ensureAnonymousSession } = await loadModule()
    await expect(ensureAnonymousSession()).resolves.toBe('neu')
  })

  it('legt bei wiederholbarem Netzfehler KEINE neue Identität an (CS-06)', async () => {
    const netz = new AuthRetryableFetchError('Failed to fetch', 0)
    getSession.mockResolvedValue({ data: { session: null }, error: netz })
    const { ensureAnonymousSession } = await loadModule()
    await expect(ensureAnonymousSession()).rejects.toBe(netz)
    expect(signInAnonymously).not.toHaveBeenCalled()
  })

  it('ein erneuter Versuch nach dem Netzfehler läuft wieder an', async () => {
    getSession
      .mockResolvedValueOnce({
        data: { session: null },
        error: new AuthRetryableFetchError('Failed to fetch', 0),
      })
      .mockResolvedValueOnce({ data: { session: { user: { id: 'u1' } } }, error: null })
    const { ensureAnonymousSession } = await loadModule()
    await expect(ensureAnonymousSession()).rejects.toBeTruthy()
    await expect(ensureAnonymousSession()).resolves.toBe('u1')
  })

  it('andere getSession-Fehler verhalten sich wie bisher: anonym anmelden', async () => {
    getSession.mockResolvedValue({
      data: { session: null },
      error: new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found'),
    })
    signInAnonymously.mockResolvedValue({ data: { user: { id: 'neu' } }, error: null })
    const { ensureAnonymousSession } = await loadModule()
    await expect(ensureAnonymousSession()).resolves.toBe('neu')
  })

  it('ohne Konfiguration eine verständliche Meldung', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '')
    const { ensureAnonymousSession } = await loadModule()
    await expect(ensureAnonymousSession()).rejects.toThrow(/nicht konfiguriert/)
    expect(getSession).not.toHaveBeenCalled()
  })
})
