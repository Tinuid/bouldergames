// Rückweg Hallenkarte → Challenge (MAP-06).
//
// Früher pushte die Karte beim Zurückgehen `/s/<id>?boulder=<gym-id>`: der Stack wurde
// [/s/X, /karte…, /s/X], die Zurück-Taste führte wieder auf die Karte, die das Sheet neu
// öffnete – und jede Runde verlängerte die History. Jetzt gilt:
//
//  - Kommt man aus der Challenge (Router-State `fromSession` = Kontext-Challenge und es
//    gibt einen Eintrag davor), geht es mit navigate(-1) zurück.
//  - Sonst (Link geteilt, Reload ohne Vorgeschichte) ersetzt die Challenge die Karte
//    per `replace` – auch dann entsteht keine Schleife.
//
// navigate(-1) kann keine URL und keinen State mitnehmen. Die Karten-Boulder-Id, bei
// der die Challenge aufsetzen soll, reist darum über eine flüchtige Übergabe im Speicher
// (überlebt bewusst keinen Reload und verfällt nach kurzer Zeit).

// Router-State, den die Challenge beim Öffnen der Karte mitgibt.
export interface MapNavState {
  fromSession?: string
}

export type MapBackAction = 'back' | 'replace'

export function mapBackAction(params: {
  fromSession: string | null | undefined
  contextSessionId: string
  // `idx` aus window.history.state (react-router): 0 = erster Eintrag dieses Tabs.
  historyIdx: number | null | undefined
}): MapBackAction {
  const { fromSession, contextSessionId, historyIdx } = params
  return fromSession === contextSessionId && (historyIdx ?? 0) > 0 ? 'back' : 'replace'
}

export function mapReturnUrl(sessionId: string, gymBoulderId: string | null): string {
  return `/s/${sessionId}${gymBoulderId ? `?boulder=${encodeURIComponent(gymBoulderId)}` : ''}`
}

// Wie lange eine Übergabe gilt. Das Zurückgehen dauert Millisekunden; danach ist ein
// liegengebliebener Eintrag nur noch ein Störfaktor.
export const MAP_RETURN_TTL_MS = 30_000

let pending: { sessionId: string; gymBoulderId: string; at: number } | null = null

export function rememberMapReturn(sessionId: string, gymBoulderId: string, now = Date.now()) {
  pending = { sessionId, gymBoulderId, at: now }
}

// Nicht verbrauchend – React ruft State-Initialisierer im StrictMode doppelt auf.
// Verbraucht wird ausdrücklich über clearMapReturn().
export function peekMapReturn(sessionId: string | undefined, now = Date.now()): string | null {
  if (!pending || !sessionId) return null
  if (now - pending.at > MAP_RETURN_TTL_MS) {
    pending = null
    return null
  }
  return pending.sessionId === sessionId ? pending.gymBoulderId : null
}

export function clearMapReturn() {
  pending = null
}
