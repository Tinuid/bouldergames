import type { Participant, Session } from '../types'

// Phase einer Challenge – EINE Stelle, die Banner, Lesemodus, Menü und Listen fragen.
//
// Das Spielende hängt allein an `sessions.ends_at` (Migration 0023): „Challenge beenden“
// setzt die Serverzeit, „Wieder öffnen“ null. Ein späteres Zeitlimit (Time Attack)
// setzt dort einen Zeitpunkt in der Zukunft – darum ist es ein Zeitpunkt statt eines
// Flags. Die Spalte `sessions.status` ('active'/'archived') bleibt ungenutzt.
//
// Achtung Uhrzeit: verglichen wird mit der Geräte-Uhr. Geht sie nach, wirkt eine gerade
// beendete Challenge kurz noch offen – der Server lehnt Einträge trotzdem ab
// (Trigger trg_results_session_open, Fehlercode BCEND).

export type SessionPhase = 'running' | 'ended'

export function sessionPhase(
  session: Pick<Session, 'ends_at'>,
  now: number = Date.now(),
): SessionPhase {
  if (session.ends_at == null) return 'running'
  return Date.parse(session.ends_at) <= now ? 'ended' : 'running'
}

// Teilnehmer, der die Challenge nicht verlassen hat (left_at, Migration 0023).
export function isActiveParticipant(p: Pick<Participant, 'left_at'>): boolean {
  return p.left_at == null
}

// Ist dieses Gerät der Host – und noch dabei? Spiegelt die SQL-Funktion is_session_host
// ab Migration 0026: ein Host, der die Challenge verlassen hat, verliert seine Rechte, bis
// er wieder beitritt. Ohne 0026 ist der Server großzügiger; das UI bleibt so oder so streng.
export function isSessionHost(
  session: Pick<Session, 'host_id'>,
  userId: string | null,
  myParticipant: Pick<Participant, 'left_at'> | null,
): boolean {
  return (
    userId != null &&
    session.host_id === userId &&
    myParticipant != null &&
    isActiveParticipant(myParticipant)
  )
}

// Darf dieses Gerät die Challenge beenden? Spiegelt die SQL-Funktion can_control_session:
// Host ODER (aktives Mitglied UND shared_control).
export function canControlSession(
  session: Pick<Session, 'host_id' | 'shared_control'>,
  userId: string | null,
  myParticipant: Pick<Participant, 'left_at'> | null,
): boolean {
  if (isSessionHost(session, userId, myParticipant)) return true
  return session.shared_control && myParticipant != null && isActiveParticipant(myParticipant)
}

// Wieder öffnen und Löschen darf nur der Host (ab Migration 0026 auch serverseitig:
// set_session_end mit p_end = false bzw. sessions_delete).
export const canReopenSession = isSessionHost
export const canDeleteSession = isSessionHost

// Darf dieses Gerät der Challenge Boulder von der Hallenkarte hinzufügen (MAP-04)?
// Nur solange sie läuft und nur als AKTIVES Mitglied – wie das Hinzufügen in der
// Challenge selbst. Der Server sperrt Boulder nach Spielende bewusst nicht, darum muss
// die Karte das selbst prüfen; ohne aktive Teilnahme lehnte die RLS den Insert ab.
export function canAddBouldersFromMap(
  session: Pick<Session, 'ends_at'>,
  participants: readonly Pick<Participant, 'user_id' | 'left_at'>[],
  userId: string | null,
  now: number = Date.now(),
): boolean {
  if (userId == null || sessionPhase(session, now) === 'ended') return false
  return participants.some((p) => p.user_id === userId && isActiveParticipant(p))
}

// Text der Rückfrage beim Verlassen. Der Host wird gewarnt, was ohne ihn nicht mehr geht.
export function leaveConfirmText(isHost: boolean, sharedControl: boolean): string {
  const base =
    'Challenge verlassen? Deine Ergebnisse bleiben erhalten und zählen in der Rangliste weiter. Mit dem Code kannst du jederzeit wieder beitreten.'
  if (!isHost) return base
  const actions = sharedControl
    ? 'die Einstellungen ändern, die Challenge löschen oder wieder öffnen'
    : 'die Einstellungen ändern, die Challenge beenden, löschen oder wieder öffnen'
  return `${base}\n\nDu bist der Host: Ohne dich kann niemand ${actions}, bis du wieder beitrittst.`
}
