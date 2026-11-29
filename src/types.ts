// Domänen-Typen, passend zum Postgres-Schema (supabase/migrations/0001_init.sql).

export type ResultStatus = 'open' | 'flash' | 'top' | 'fail'

// Spielmodus:
//  'classic'    – feste Punkte (Flash/Top minus Versuchskosten), Grad ist nur Info.
//  'multiplier' – der Schwierigkeitsgrad multipliziert das klassische Ergebnis
//                 (z.B. Flash auf Grad 4 = (flashPoints − Kosten) × 4). Grad ist Pflicht.
export type ScoringMode = 'classic' | 'multiplier'

// Strafmodus – wie Versuchskosten/Minuspunkte wirken (pro Session beim Erstellen wählbar):
//  'top_floor' – erfolgreicher Zug gratis; Flash/Top nie < 0 (Fail bleibt negativ).
//  'strict'    – jeder Versuch kostet (auch der erfolgreiche); Top kann negativ werden.
//  'misses'    – erfolgreicher Zug gratis; nur Fehlversuche kosten (Top kann negativ werden).
export type PenaltyMode = 'top_floor' | 'strict' | 'misses'

// Spielmodus (sessions.game_mode, Migration 0021) – unabhängig von der Wertung:
//  'standard'   – Flash, Top und Fehlversuche wie gewohnt.
//  'flash_only' – „Nur Flash“: nur ein Flash bringt Punkte, alles andere zählt 0.
// Anzeige-Texte und Reihenfolge liegen in src/lib/gameModes.ts.
// Laufzeit-Liste aller Werte – der Drift-Test (schemaDrift.test.ts) vergleicht sie mit dem
// CHECK sessions_game_mode_check. Ein neuer Modus kommt hier UND per Migration dazu.
export const GAME_MODE_VALUES = ['standard', 'flash_only'] as const
export type GameMode = (typeof GAME_MODE_VALUES)[number]

export interface ScoringConfig {
  mode: ScoringMode
  flashPoints: number
  topPoints: number
  // Kosten pro Fehlversuch (im 'strict'-Modus kostet auch der erfolgreiche Zug).
  attemptCost: number
  penaltyMode: PenaltyMode
  gameMode: GameMode
}

export const DEFAULT_SCORING: ScoringConfig = {
  mode: 'classic',
  flashPoints: 30,
  topPoints: 25,
  attemptCost: 5,
  penaltyMode: 'top_floor',
  gameMode: 'standard',
}

export interface Session {
  id: string
  join_code: string
  name: string
  host_id: string
  scoring_mode: ScoringMode
  flash_points: number
  top_points: number
  attempt_cost: number
  penalty_mode: PenaltyMode
  // Spielmodus (Migration 0021). Default 'standard'.
  game_mode: GameMode
  // true: jeder Teilnehmer darf Ergebnisse für ALLE Mitspieler eintragen/ändern
  // (RLS-Funktion can_score_others, Migration 0011). Default false.
  shared_scoring: boolean
  // true: erscheint auf der Startseite in der Liste laufender Sessions und ist dort
  // ohne Code beitretbar (Migration 0013). Default false.
  is_public: boolean
  // true: alle aktiven Teilnehmer dürfen die Challenge beenden (Migration 0023, RLS
  // can_control_session). false: nur der Host. Neue Challenges legt die App seit 1.32.0 mit
  // false an. Wieder öffnen und löschen darf ab Migration 0026 immer nur der Host.
  shared_control: boolean
  // Spielende (Migration 0023): Zeitpunkt, ab dem die Challenge beendet ist. null = offen.
  // Phase immer über sessionPhase() (src/lib/sessionPhase.ts) abfragen.
  ends_at: string | null
  // Ungenutzt – das Spielende hängt an ends_at (siehe sessionPhase.ts).
  status: 'active' | 'archived'
  created_at: string
}

export interface Participant {
  id: string
  session_id: string
  user_id: string
  display_name: string
  joined_at: string
  // Challenge verlassen (Migration 0023): die Zeile bleibt, die Ergebnisse auch; ohne
  // Schreibrechte. null = aktiv. Ein erneuter Beitritt setzt wieder null.
  left_at: string | null
}

export interface Boulder {
  id: string
  session_id: string
  seq: number
  // Herkunft: aus welchem Karten-Boulder wurde dieser übernommen (Migration 0017).
  // null = frei angelegt. Bewusst nur Provenienz, kein Spiegel: Grad und Farbe sind
  // KOPIEN und hier frei änderbar. Nur das Foto wird über die Referenz aufgelöst,
  // weil es keine Wertung beeinflusst – und weil ein geteilter image_path vom
  // nächtlichen Aufräumen mitgelöscht würde.
  gym_boulder_id: string | null
  // Schwierigkeits-Code (siehe src/lib/difficulty.ts): 1–7 = Grad, 8 = "?", 9 = "!", 10 = Grad 8.
  // null = ohne Grad. Anzeige via difficultyLabel, Wertungs-Faktor via difficultyFactor.
  difficulty: number | null
  color: string | null
  // Objekt-Pfad im Storage-Bucket 'boulder-images' (nicht die volle URL), z.B.
  // "<user_id>/<uuid>.jpg". null = kein Bild. Siehe src/lib/images.ts.
  image_path: string | null
  // Boulder der Woche (Migration 0020): true, wenn er übernommen wurde, während sein
  // Karten-Boulder markiert war ⇒ zählt in dieser Challenge doppelt. Setzt nur der
  // DB-Trigger beim Insert; danach unveränderlich (Schnappschuss, kein Spiegel).
  week_bonus: boolean
  created_by: string
  created_at: string
}

export interface Result {
  id: string
  session_id: string
  boulder_id: string
  participant_id: string
  status: ResultStatus
  attempts: number
  points: number
  updated_at: string
}

export interface Feedback {
  id: string
  user_id: string | null
  name: string
  message: string
  created_at: string
}

// ── Hallenkarte / Lageplan (supabase/migrations/0015_gym_map.sql) ────────────
// Der Hallen-Katalog lebt bewusst NEBEN dem Session-Modell: Session-Boulder
// werden vom nächtlichen Cleanup mitgelöscht, Karten-Boulder sind der Bestand.

export type GymTickState = 'done' | 'project'

export interface Gym {
  id: string
  // Stabiler Schlüssel, über den der Client die Halle auflöst (src/lib/gyms.ts).
  slug: string
  name: string
  // Grundriss, in dessen Koordinatensystem die gym_boulders-Positionen gespeichert
  // sind. Muss LAGEPLAN_MAP_KEY (src/lib/areas.ts) entsprechen, sonst sperrt die Karte
  // das Bearbeiten ('lageplan' = Vorgänger-Plan, 'lageplan-v2' = seit Migration 0018).
  map_key: string
  created_at: string
}

export interface GymBoulder {
  id: string
  gym_id: string
  // Position im SVG-User-Space des Lageplans (Grundriss LAGEPLAN_MAP_KEY, Ausschnitt
  // LAGEPLAN_VIEWBOX in src/lib/areas.ts).
  x: number
  y: number
  // Bereichs-Id aus src/lib/areas.ts, beim Setzen aus x/y vorbelegt und danach
  // gespeichert. null = außerhalb aller Flächen.
  area: string | null
  // Code wie boulders.difficulty: 1–7 = Grad, 8 = "?", 9 = "!", 10 = Grad 8.
  difficulty: number
  // Farbname aus src/lib/colors.ts.
  color: string
  // Früher eine optionale freie Hallen-Kennzeichnung. Wird von der App nicht mehr
  // gesetzt oder angezeigt; die Spalte steht nur noch in der Datenbank.
  label: string | null
  image_path: string | null
  // Gesetzt = abgeschraubt: nicht mehr auf der Karte, Marken bleiben.
  removed_at: string | null
  // Gesetzt = Boulder der Woche (höchstens einer pro Halle, Migration 0020). Aktiv nur,
  // solange er nicht abgeschraubt ist – siehe isBoulderOfWeek in src/lib/scoring.ts.
  featured_at: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface GymTick {
  id: string
  gym_boulder_id: string
  user_id: string
  state: GymTickState
  created_at: string
  updated_at: string
}

// Hilfs-Mapper: Session-Datensatz -> ScoringConfig
export function scoringFromSession(s: Session): ScoringConfig {
  return {
    mode: s.scoring_mode ?? 'classic',
    flashPoints: s.flash_points,
    topPoints: s.top_points,
    attemptCost: s.attempt_cost,
    penaltyMode: s.penalty_mode ?? 'strict',
    gameMode: s.game_mode ?? 'standard',
  }
}
