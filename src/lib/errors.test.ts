import { describe, it, expect } from 'vitest'
import {
  NETWORK_ERROR_TEXT,
  classifyLoadError,
  errorMessage,
  isPermanentLoadError,
  isUuid,
  isNetworkError,
  isSessionEndedError,
  isWrongPasswordError,
  toError,
} from './errors'

// So liefert postgrest-js Fehler: als reines Objekt.
const pg = (code: string, message: string) => ({ code, message, details: '', hint: '' })

describe('toError', () => {
  it('macht aus dem PostgREST-Objekt einen Error und behält den Code', () => {
    const err = toError(pg('28000', 'Falsches Passwort'))
    expect(err).toBeInstanceOf(Error)
    expect(err.message).toBe('Falsches Passwort')
    expect(err.code).toBe('28000')
    expect(err.name).toBe('PostgrestError')
  })

  it('lässt Error-Instanzen unverändert', () => {
    const own = new Error('eigener Text')
    expect(toError(own)).toBe(own)
  })

  it('verkraftet Werte ohne message', () => {
    expect(toError({ code: '42501' }).message).toBe('Unbekannter Fehler')
    expect(toError('kaputt').message).toBe('kaputt')
  })
})

describe('Fehler erkennen', () => {
  it('Spielende per SQLSTATE BCEND – roh und umgewandelt', () => {
    expect(isSessionEndedError(pg('BCEND', 'Die Challenge ist beendet.'))).toBe(true)
    expect(isSessionEndedError(toError(pg('BCEND', 'x')))).toBe(true)
    expect(isSessionEndedError(new Error('BCEND'))).toBe(false)
    expect(isSessionEndedError(null)).toBe(false)
  })

  it('falsches Passwort per SQLSTATE 28000, nicht per Text', () => {
    expect(isWrongPasswordError(toError(pg('28000', 'Falsches Passwort')))).toBe(true)
    expect(isWrongPasswordError(new Error('Passwort vergessen?'))).toBe(false)
  })

  it('Netzfehler aus PostgREST, Auth und fetch', () => {
    expect(isNetworkError(toError(pg('', 'TypeError: Failed to fetch')))).toBe(true)
    expect(isNetworkError(new TypeError('Load failed'))).toBe(true) // Safari
    expect(isNetworkError(new TypeError('NetworkError when attempting to fetch resource.'))).toBe(
      true,
    )
    const auth = new Error('irgendwas')
    auth.name = 'AuthRetryableFetchError'
    expect(isNetworkError(auth)).toBe(true)
    expect(isNetworkError(new Error('Nichts geändert'))).toBe(false)
  })
})

describe('errorMessage', () => {
  const FB = 'Speichern fehlgeschlagen.'

  it('reicht eigene Fehler ohne Code durch', () => {
    expect(errorMessage(new Error('Nichts geändert – nur der Host …'), FB)).toBe(
      'Nichts geändert – nur der Host …',
    )
  })

  it('reicht die deutschen RPC-Texte (P0001, P0002, BCEND) durch', () => {
    const veraltet = 'Reihenfolge veraltet – bitte die Liste neu laden und erneut versuchen.'
    expect(errorMessage(toError(pg('P0001', veraltet)), FB)).toBe(veraltet)
    expect(errorMessage(toError(pg('P0002', 'Boulder nicht gefunden.')), FB)).toBe(
      'Boulder nicht gefunden.',
    )
    expect(errorMessage(toError(pg('BCEND', 'Die Challenge ist beendet.')), FB)).toBe(
      'Die Challenge ist beendet.',
    )
  })

  it('übersetzt bekannte Codes ins Deutsche', () => {
    expect(errorMessage(toError(pg('28000', 'Falsches Passwort')), FB)).toBe('Falsches Passwort.')
    expect(
      errorMessage(toError(pg('42501', 'new row violates row-level security policy')), FB),
    ).toBe('Dafür fehlt die Berechtigung.')
    expect(errorMessage(toError(pg('42501', 'permission denied for table sessions')), FB)).toBe(
      'Dafür fehlt die Berechtigung.',
    )
    // Eigene RPC-Texte mit 42501 (0022/0023/0025) bleiben stehen.
    expect(
      errorMessage(toError(pg('42501', 'Nur der Host darf die Punkte neu berechnen.')), FB),
    ).toBe('Nur der Host darf die Punkte neu berechnen.')
    expect(errorMessage(toError(pg('22P02', 'invalid input syntax for type uuid')), FB)).toMatch(
      /^Ungültiger Wert/,
    )
    expect(
      errorMessage(toError(pg('PGRST116', 'Cannot coerce the result to a single JSON object')), FB),
    ).toMatch(/^Nicht gefunden/)
    expect(errorMessage(toError(pg('23514', 'violates check constraint')), FB)).toMatch(
      /nicht erlaubt/,
    )
  })

  it('übersetzt Netzfehler', () => {
    expect(errorMessage(toError(pg('', 'TypeError: Failed to fetch')), FB)).toBe(NETWORK_ERROR_TEXT)
    expect(errorMessage(new TypeError('Failed to fetch'), FB)).toBe(NETWORK_ERROR_TEXT)
  })

  it('zeigt sonst nie rohen englischen Text', () => {
    expect(errorMessage(toError(pg('23503', 'insert or update violates foreign key')), FB)).toBe(FB)
    expect(errorMessage(toError(pg('', 'something odd')), FB)).toBe(FB)
    expect(errorMessage(new TypeError('x is undefined'), FB)).toBe(FB)
    const storage = new Error('The resource already exists')
    storage.name = 'StorageApiError'
    expect(errorMessage(storage, FB)).toBe(FB)
    expect(errorMessage({ message: 'raw object' }, FB)).toBe(FB)
    expect(errorMessage(undefined, FB)).toBe(FB)
  })
})

describe('classifyLoadError', () => {
  it('erkennt Netzfehler (postgrest-Objekt mit leerem Code, Auth-Retry)', () => {
    expect(classifyLoadError(toError(pg('', 'TypeError: Failed to fetch')))).toBe('network')
    const auth = new Error('x')
    auth.name = 'AuthRetryableFetchError'
    expect(classifyLoadError(auth)).toBe('network')
  })

  it('erkennt „nicht gefunden“ und kaputte Ids', () => {
    expect(classifyLoadError(toError(pg('PGRST116', 'JSON object requested')))).toBe('notFound')
    expect(classifyLoadError(toError(pg('22P02', 'invalid input syntax for type uuid')))).toBe(
      'invalid',
    )
  })

  it('stuft alles andere als „other“ ein', () => {
    expect(classifyLoadError(toError(pg('42501', 'permission denied')))).toBe('other')
    expect(classifyLoadError(new Error('kaputt'))).toBe('other')
    expect(classifyLoadError('irgendwas')).toBe('other')
    expect(classifyLoadError(null)).toBe('other')
  })

  it('nur notFound und invalid sind endgültig', () => {
    expect(isPermanentLoadError('notFound')).toBe(true)
    expect(isPermanentLoadError('invalid')).toBe(true)
    expect(isPermanentLoadError('network')).toBe(false)
    expect(isPermanentLoadError('other')).toBe(false)
  })
})

describe('isUuid', () => {
  it('akzeptiert uuids in beiden Schreibweisen', () => {
    expect(isUuid('3f2b8c1e-9d4a-4b6f-8e2d-1a2b3c4d5e6f')).toBe(true)
    expect(isUuid('3F2B8C1E-9D4A-4B6F-8E2D-1A2B3C4D5E6F')).toBe(true)
  })

  it('lehnt abgeschnittene oder fremde Werte ab', () => {
    expect(isUuid('3f2b8c1e-9d4a-4b6f-8e2d-1a2b3c4d5e')).toBe(false)
    expect(isUuid('abc')).toBe(false)
    expect(isUuid('')).toBe(false)
    expect(isUuid(undefined)).toBe(false)
    expect(isUuid(null)).toBe(false)
  })
})
