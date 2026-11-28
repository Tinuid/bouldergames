import { afterEach, describe, it, expect, vi } from 'vitest'
import { safeGet, safeRemove, safeSet } from './safeStorage'
import { forgetSession, getHistory, rememberSession } from './localHistory'

// Ein localStorage im Speicher.
function memoryStorage(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  }
}

// Gesperrte Website-Daten: jede Methode wirft.
function throwingStorage(): Storage {
  const fail = () => {
    throw new DOMException('The operation is insecure.', 'SecurityError')
  }
  return {
    length: 0,
    clear: fail,
    getItem: fail,
    key: fail,
    removeItem: fail,
    setItem: fail,
  }
}

// Gesperrt schon beim Zugriff auf `localStorage` selbst (Chrome „Cookies blockieren“).
function stubThrowingGetter() {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      throw new DOMException('Access is denied for this document.', 'SecurityError')
    },
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
  // stubThrowingGetter legt die Eigenschaft direkt an – wieder entfernen.
  delete (globalThis as { localStorage?: Storage }).localStorage
})

const entry = {
  sessionId: 's1',
  code: 'ABCD',
  name: 'Dienstag',
  displayName: 'Alex',
}

describe('safeStorage', () => {
  it('liest und schreibt normal', () => {
    vi.stubGlobal('localStorage', memoryStorage())
    expect(safeSet('a', '1')).toBe(true)
    expect(safeGet('a')).toBe('1')
    safeRemove('a')
    expect(safeGet('a')).toBeNull()
  })

  it('wirft nicht, wenn jede Methode wirft', () => {
    vi.stubGlobal('localStorage', throwingStorage())
    expect(safeGet('a')).toBeNull()
    expect(safeSet('a', '1')).toBe(false)
    expect(() => safeRemove('a')).not.toThrow()
  })

  it('wirft nicht, wenn schon der Zugriff auf localStorage wirft', () => {
    stubThrowingGetter()
    expect(safeGet('a')).toBeNull()
    expect(safeSet('a', '1')).toBe(false)
    expect(() => safeRemove('a')).not.toThrow()
  })

  it('wirft nicht ohne localStorage', () => {
    vi.stubGlobal('localStorage', undefined)
    expect(safeGet('a')).toBeNull()
    expect(safeSet('a', '1')).toBe(false)
  })
})

describe('localHistory mit gesperrtem Speicher', () => {
  it('merken, lesen und vergessen werfen nicht', () => {
    vi.stubGlobal('localStorage', throwingStorage())
    expect(() => rememberSession(entry)).not.toThrow()
    expect(getHistory()).toEqual([])
    expect(() => forgetSession('s1')).not.toThrow()
  })

  it('funktioniert mit gesperrtem Getter', () => {
    stubThrowingGetter()
    expect(() => rememberSession(entry)).not.toThrow()
    expect(getHistory()).toEqual([])
  })

  it('merkt und vergisst mit funktionierendem Speicher', () => {
    vi.stubGlobal('localStorage', memoryStorage())
    rememberSession(entry)
    expect(getHistory().map((e) => e.sessionId)).toEqual(['s1'])
    forgetSession('s1')
    expect(getHistory()).toEqual([])
  })

  it('verkraftet einen kaputten Eintrag', () => {
    const s = memoryStorage()
    s.setItem('boulder.history.v1', '{kaputt')
    vi.stubGlobal('localStorage', s)
    expect(getHistory()).toEqual([])
  })
})
