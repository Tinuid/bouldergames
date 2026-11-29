import { describe, it, expect } from 'vitest'
import {
  canControlSession,
  canDeleteSession,
  canReopenSession,
  isActiveParticipant,
  isSessionHost,
  leaveConfirmText,
  sessionPhase,
} from './sessionPhase'

describe('sessionPhase', () => {
  const now = Date.parse('2026-11-14T18:00:00Z')

  it('ohne ends_at läuft die Challenge', () => {
    expect(sessionPhase({ ends_at: null }, now)).toBe('running')
  })

  it('ends_at in der Vergangenheit = beendet', () => {
    expect(sessionPhase({ ends_at: '2026-11-14T17:59:59Z' }, now)).toBe('ended')
  })

  it('ends_at genau jetzt = beendet', () => {
    expect(sessionPhase({ ends_at: '2026-11-14T18:00:00Z' }, now)).toBe('ended')
  })

  it('ends_at in der Zukunft (späteres Zeitlimit) = läuft noch', () => {
    expect(sessionPhase({ ends_at: '2026-11-14T19:00:00Z' }, now)).toBe('running')
  })
})

describe('isActiveParticipant', () => {
  it('ohne left_at aktiv, mit left_at nicht', () => {
    expect(isActiveParticipant({ left_at: null })).toBe(true)
    expect(isActiveParticipant({ left_at: '2026-11-14T18:00:00Z' })).toBe(false)
  })
})

describe('canControlSession', () => {
  const session = { host_id: 'host', shared_control: true }
  const active = { left_at: null }
  const left = { left_at: '2026-11-14T18:00:00Z' }

  it('der Host darf immer steuern, solange er dabei ist', () => {
    expect(canControlSession({ ...session, shared_control: false }, 'host', active)).toBe(true)
  })

  it('ein ausgetretener Host darf ohne shared_control nicht mehr steuern (0026)', () => {
    expect(canControlSession({ ...session, shared_control: false }, 'host', left)).toBe(false)
    expect(canControlSession({ ...session, shared_control: false }, 'host', null)).toBe(false)
  })

  it('mit shared_control darf jedes aktive Mitglied steuern', () => {
    expect(canControlSession(session, 'anna', active)).toBe(true)
  })

  it('ohne shared_control nur der Host', () => {
    expect(canControlSession({ ...session, shared_control: false }, 'anna', active)).toBe(false)
  })

  it('wer verlassen hat oder nicht dabei ist, darf nicht steuern', () => {
    expect(canControlSession(session, 'anna', left)).toBe(false)
    expect(canControlSession(session, 'anna', null)).toBe(false)
  })
})

describe('isSessionHost / Wieder öffnen / Löschen', () => {
  const session = { host_id: 'host', shared_control: true }
  const active = { left_at: null }
  const left = { left_at: '2026-11-14T18:00:00Z' }

  it('nur der aktive Host', () => {
    expect(isSessionHost(session, 'host', active)).toBe(true)
    expect(isSessionHost(session, 'host', left)).toBe(false)
    expect(isSessionHost(session, 'host', null)).toBe(false)
    expect(isSessionHost(session, 'anna', active)).toBe(false)
    expect(isSessionHost(session, null, active)).toBe(false)
  })

  it('Wieder öffnen und Löschen auch bei shared_control nur für den Host', () => {
    expect(canReopenSession(session, 'anna', active)).toBe(false)
    expect(canDeleteSession(session, 'anna', active)).toBe(false)
    expect(canReopenSession(session, 'host', active)).toBe(true)
    expect(canDeleteSession(session, 'host', active)).toBe(true)
  })
})

describe('leaveConfirmText', () => {
  it('Mitspieler bekommen keine Host-Warnung', () => {
    expect(leaveConfirmText(false, false)).not.toContain('Host')
  })

  it('der Host wird gewarnt, mit „beenden“ nur ohne shared_control', () => {
    const shared = leaveConfirmText(true, true)
    expect(shared).toContain('löschen oder wieder öffnen, bis du wieder beitrittst')
    expect(shared).not.toContain('beenden')
    expect(leaveConfirmText(true, false)).toContain('die Challenge beenden, löschen oder wieder öffnen')
  })
})
