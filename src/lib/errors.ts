// Fehler aus Supabase einheitlich behandeln.
//
// postgrest-js liefert Fehler als reines Objekt `{ code, message, details, hint }` – keine
// `Error`-Instanz. Darum wirft `api.ts` jeden Fehler über `toError`: danach ist alles ein
// `Error`, und `code` (SQLSTATE bzw. PostgREST-Code) bleibt erhalten. Angezeigt wird nur über
// `errorMessage` – nie roher englischer Postgres-Text.

// Ein Fehler mit optionalem Code (SQLSTATE, PostgREST- oder Auth-Code).
export interface CodedError extends Error {
  code?: string
  details?: string
  hint?: string
}

// Name der aus PostgREST-Objekten erzeugten Fehler – unterscheidet sie von eigenen `Error`s.
const POSTGREST_ERROR = 'PostgrestError'

// Rohen Fehler in einen `Error` verwandeln. `Error`-Instanzen bleiben unverändert (auch
// Auth- und Storage-Fehler, die schon von `Error` erben).
export function toError(e: unknown): CodedError {
  if (e instanceof Error) return e
  if (typeof e === 'object' && e !== null) {
    const o = e as { message?: unknown; code?: unknown; details?: unknown; hint?: unknown }
    const err: CodedError = new Error(
      typeof o.message === 'string' && o.message ? o.message : 'Unbekannter Fehler',
    )
    err.name = POSTGREST_ERROR
    if (typeof o.code === 'string') err.code = o.code
    if (typeof o.details === 'string') err.details = o.details
    if (typeof o.hint === 'string') err.hint = o.hint
    return err
  }
  const err = new Error(String(e))
  err.name = 'UnknownError'
  return err
}

function codeOf(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null || !('code' in err)) return undefined
  const code = (err as { code?: unknown }).code
  return typeof code === 'string' ? code : undefined
}

function messageOf(err: unknown): string {
  if (typeof err !== 'object' || err === null || !('message' in err)) return ''
  const message = (err as { message?: unknown }).message
  return typeof message === 'string' ? message : ''
}

// Sperr-Trigger trg_results_session_open (Migration 0023): die Challenge ist beendet.
export function isSessionEndedError(err: unknown): boolean {
  return codeOf(err) === 'BCEND'
}

// „Falsches Passwort“ der Admin-RPCs (0010, 0016, 0020: SQLSTATE 28000).
export function isWrongPasswordError(err: unknown): boolean {
  return codeOf(err) === '28000'
}

// Netzfehler: fetch scheitert (offline, Funkloch). postgrest-js meldet das als Objekt mit
// leerem Code und „TypeError: Failed to fetch“; Auth wirft AuthRetryableFetchError, Storage
// reicht die Meldung des TypeErrors durch.
const NETWORK_MESSAGE =
  /failed to fetch|networkerror|network request failed|load failed|fetch failed/i

export function isNetworkError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false
  const name = (err as { name?: unknown }).name
  if (name === 'AuthRetryableFetchError') return true
  return NETWORK_MESSAGE.test(messageOf(err))
}

// Codes, deren Meldung aus der App selbst stammt (deutsche Texte aus den RPCs, z.B. 0014,
// 0016) – sie werden durchgereicht.
const PASS_THROUGH = new Set(['P0001', 'P0002', 'BCEND'])

// Übersetzte Postgres-/PostgREST-Codes.
const TRANSLATED: Record<string, string> = {
  '28000': 'Falsches Passwort.',
  '42501': 'Dafür fehlt die Berechtigung.',
  '22P02': 'Ungültiger Wert – bitte Eingabe oder Link prüfen.',
  PGRST116: 'Nicht gefunden – vielleicht wurde es gelöscht, oder es fehlt die Berechtigung.',
  '23514': 'Dieser Wert ist nicht erlaubt – bitte die App neu laden und erneut versuchen.',
}

// Englische Rechte-Meldungen von Postgres/PostgREST (RLS, fehlendes GRANT).
const RLS_MESSAGE = /row-level security|permission denied|insufficient privilege/i

export const NETWORK_ERROR_TEXT = 'Keine Verbindung – bitte Netz prüfen und erneut versuchen.'

/**
 * Anzeigetext zu einem Fehler.
 * - eigene `Error`s ohne Code und die App-Codes P0001/P0002/BCEND: Meldung durchreichen;
 * - Netzfehler und bekannte Codes: deutscher Text;
 * - alles andere: `fallback` – nie roher englischer Text aus Postgres, Auth oder Storage.
 */
export function errorMessage(err: unknown, fallback: string): string {
  if (isNetworkError(err)) return NETWORK_ERROR_TEXT
  const code = codeOf(err)
  const message = messageOf(err)
  if (code != null && code !== '') {
    if (PASS_THROUGH.has(code) && message) return message
    // 42501 kommt auch aus den eigenen RPCs mit deutschem Text („Nur der Host …“, 0022/0023/
    // 0025) – den durchreichen; nur die englischen RLS-/Rechte-Meldungen übersetzen.
    if (code === '42501' && message && !RLS_MESSAGE.test(message)) return message
    return TRANSLATED[code] ?? fallback
  }
  // Eigene Fehler (`new Error('…')` in App-Code) haben den Namen 'Error'. Unterklassen wie
  // TypeError, DOMException, StorageError oder AuthError tragen englische Texte.
  if (err instanceof Error && err.name === 'Error' && message) return message
  return fallback
}

// ─── Ladefehler eines Screens ───────────────────────────────────────────────────────────

/**
 * Art eines Ladefehlers – entscheidet, was der Screen anbietet:
 * - `notFound`: die Zeile gibt es nicht (mehr), z.B. gelöscht oder vom Cleanup entfernt;
 * - `invalid`: die Id im Link ist kaputt (abgeschnitten, Tippfehler) – Postgres 22P02;
 * - `network`: keine Verbindung – „Erneut versuchen“ statt „nicht gefunden“;
 * - `other`: alles andere, ebenfalls mit „Erneut versuchen“.
 * Nur `notFound` und `invalid` sind endgültig (Eintrag aus „Zuletzt gespielt“ entfernen).
 */
export type LoadErrorKind = 'notFound' | 'invalid' | 'network' | 'other'

export function classifyLoadError(err: unknown): LoadErrorKind {
  if (isNetworkError(err)) return 'network'
  const code = codeOf(err)
  if (code === 'PGRST116') return 'notFound'
  if (code === '22P02') return 'invalid'
  return 'other'
}

// Endgültig: erneut versuchen hilft nicht.
export function isPermanentLoadError(kind: LoadErrorKind): boolean {
  return kind === 'notFound' || kind === 'invalid'
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Vorab-Prüfung einer Id aus der URL: eine kaputte Id muss nicht erst zum Server.
export function isUuid(value: string | null | undefined): boolean {
  return typeof value === 'string' && UUID_RE.test(value)
}
