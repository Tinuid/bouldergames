import { useEffect, useRef, useState } from 'react'
import { computePoints, countsAttempts, normalizeResult } from '../lib/scoring'
import {
  addMiss as nextAddMiss,
  missesOf,
  removeMiss as nextRemoveMiss,
  tapStatus,
  type ResultInput,
} from '../lib/resultInput'
import { createSaveQueue, type SaveQueue } from '../lib/saveQueue'
import { gameModeInfo } from '../lib/gameModes'
import type { Result, ResultStatus, ScoringConfig } from '../types'
import { Bolt, Check, Minus, Plus } from './icons'

const INACTIVE_CLS = 'border-border-strong bg-surface-2 text-ink'
const FLASH_ACTIVE_CLS = 'border-accent bg-accent text-accent-ink'
// Das Emoji 🪂 folgt currentColor nicht – der aktive Zustand läuft über Hintergrund und Rahmen.
const NOPE_ACTIVE_CLS = 'border-bad bg-bad-soft text-bad'

// Nur noch die beiden Erfolgs-Zustände haben einen eigenen Knopf. "Nicht geschafft"
// ergibt sich aus gezählten Fehlversuchen ohne Top – siehe Zähl-Control unten.
// Ausnahme: ein Versuch pro Boulder („Nur Flash“) – dort Flash oder Nope (selectSingle).
const OPTIONS: {
  status: Extract<ResultStatus, 'flash' | 'top'>
  label: string
  icon: React.ReactNode
  // aktive Variante (inaktiv = neutral)
  activeCls: string
}[] = [
  {
    status: 'flash',
    label: 'Flash',
    icon: <Bolt />,
    activeCls: FLASH_ACTIVE_CLS,
  },
  { status: 'top', label: 'Top', icon: <Check />, activeCls: 'border-ok bg-ok text-white' },
]

export default function ResultEditor({
  result,
  scoring,
  difficulty = null,
  weekBonus = false,
  onSave,
  label,
  compact = false,
  lockedReason,
}: {
  result: Result | undefined
  scoring: ScoringConfig
  // Schwierigkeitsgrad des Boulders – im Multiplikator-Modus der Punkte-Faktor.
  difficulty?: number | null
  // Boulder der Woche ⇒ die Punkte-Vorschau zählt doppelt (wie beim Speichern).
  weekBonus?: boolean
  // Speichert den Stand. Muss bei einem Fehler ablehnen – dann springt der Editor auf den
  // Stand aus der Datenbank (`result`) zurück.
  onSave: (status: ResultStatus, attempts: number) => Promise<void>
  // Kompakte Variante für Fremd-Zeilen (Ergebnis für andere eintragen): Name links,
  // platzsparende Icon-Buttons rechts, ohne Punkte-Vorschau.
  label?: string
  compact?: boolean
  // Eingabe gesperrt (z.B. „Die Challenge ist beendet“): das Ergebnis wird nur angezeigt.
  // Später auch für „Zeit ist um“ oder „ausgeschieden“. Der Text erscheint als Tooltip.
  lockedReason?: string
}) {
  const [status, setStatus] = useState<ResultStatus>(result?.status ?? 'open')
  const [attempts, setAttempts] = useState<number>(result?.attempts ?? 1)

  // Aktuelle Props für die Queue-Callbacks (die Queue lebt so lange wie der Editor).
  const onSaveRef = useRef(onSave)
  const resultRef = useRef(result)
  useEffect(() => {
    onSaveRef.current = onSave
    resultRef.current = result
  })
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // Höchstens ein Speichern gleichzeitig, danach nur der zuletzt gewünschte Stand (UI-01,
  // CS-05). Scheitert es, zurück auf den Stand aus der Datenbank (CS-04). Wird der Editor
  // währenddessen ausgehängt (z.B. „Erledigte ausblenden“), läuft das Speichern trotzdem zu
  // Ende – nur der State wird nicht mehr gesetzt.
  const queueRef = useRef<SaveQueue<ResultInput> | null>(null)
  if (queueRef.current == null) {
    queueRef.current = createSaveQueue<ResultInput>(
      (v) => onSaveRef.current(v.status, v.attempts),
      (settled) => {
        if (settled.ok || !mountedRef.current) return
        // Nach Erfolg bleibt der lokale Stand stehen: die Props können noch den Stand vor dem
        // Speichern zeigen; das Nachladen danach bringt den gespeicherten und synchronisiert.
        setStatus(resultRef.current?.status ?? 'open')
        setAttempts(resultRef.current?.attempts ?? 1)
      },
    )
  }
  const queue = queueRef.current

  // Mit Realtime-Updates synchronisieren (z.B. Host-Korrektur, anderes Gerät) – aber nicht,
  // solange eigene Speicherungen laufen: ein Nachladen dazwischen zeigte einen Zwischenstand
  // und setzte schnelle Taps zurück.
  useEffect(() => {
    if (queue.busy) return
    setStatus(result?.status ?? 'open')
    setAttempts(result?.attempts ?? 1)
  }, [queue, result?.id, result?.status, result?.attempts])

  function apply(next: ResultInput) {
    const norm = normalizeResult(next.status, next.attempts)
    setStatus(norm.status)
    setAttempts(norm.attempts)
    queue.push(norm)
  }

  const misses = missesOf(status, attempts)
  // Kosten Fehlversuche keine Punkte (oder „Nur Flash“), gibt es nichts zu zählen –
  // dann fällt der Knopf weg.
  const showCounter = countsAttempts(scoring)

  function selectStatus(s: 'flash' | 'top') {
    // Toggle-Regeln siehe tapStatus (lib/resultInput.ts).
    apply(tapStatus({ status, attempts }, s, showCounter))
  }

  function addMiss() {
    apply(nextAddMiss({ status, attempts }))
  }

  function removeMiss() {
    apply(nextRemoveMiss({ status, attempts }))
  }

  // Ein Versuch pro Boulder („Nur Flash“): nur Flash oder Nope, kein Top, kein Zähler.
  const single = gameModeInfo(scoring.gameMode).singleAttempt
  // Nope ist aktiv bei jedem eingetragenen Nicht-Flash – auch bei einem alten Top oder einem
  // Fail mit mehreren Versuchen aus der Zeit, bevor die Session auf diesen Modus umgestellt
  // wurde (beides zählt hier 0). Gespeichert wird erst beim Tippen.
  const nopeActive = status === 'top' || status === 'fail'
  // Nach der Wahl bleibt nur der gewählte Knopf (volle Breite, mit Punkten); Antippen setzt
  // den Boulder zurück auf offen, dann sind wieder beide Knöpfe da.
  const chosen: 'flash' | 'nope' | null = status === 'flash' ? 'flash' : nopeActive ? 'nope' : null

  function selectSingle(s: 'flash' | 'nope') {
    if (s === 'flash') apply({ status: 'flash', attempts: 1 })
    else apply({ status: 'fail', attempts: 1 })
  }

  function resetSingle() {
    apply({ status: 'open', attempts: 0 })
  }

  const preview = computePoints(status, attempts, scoring, difficulty, weekBonus)
  // „Nur Flash“: ein Top bleibt für die Statistik eintragbar, zählt aber 0.
  const topDoesNotCount = !gameModeInfo(scoring.gameMode).scoresTop && status === 'top'
  // Ein Top braucht seinen einen Fehlversuch; darunter geht der Zähler nicht.
  const minusDisabled = status === 'top' && misses <= 1
  const counterCls =
    misses > 0 ? 'border-bad bg-bad-soft text-bad' : 'border-border-strong bg-surface-2 text-ink'
  // Trennlinie im geteilten Knopf: Tailwind-Opacity greift auf den var(--…)-Tokens nicht.
  const dividerStyle = { borderRight: '1px solid color-mix(in srgb, var(--bad) 30%, transparent)' }
  // Screenreader-Beschriftungen nennen, was sichtbar ist (Zählerstand) und – in den kompakten
  // Zeilen – für wen eingetragen wird; sonst landen Ergebnisse leicht bei der falschen Person.
  const forWhom = compact && label ? ` für ${label}` : ''
  const addMissLabel =
    misses === 0
      ? `Fehlversuch zählen${forWhom}`
      : `${misses} ${misses === 1 ? 'Fehlversuch' : 'Fehlversuche'}${forWhom} – einen mehr`
  const removeMissLabel = `Einen Fehlversuch weniger${forWhom}`

  if (compact) {
    return (
      <fieldset
        disabled={lockedReason != null}
        title={lockedReason}
        className="m-0 min-w-0 border-0 p-0 disabled:opacity-60"
      >
        <legend className="sr-only">Ergebnis für {label}</legend>
        <div className="flex items-center gap-2 border-t border-border py-2.5">
          <span aria-hidden="true" className="min-w-0 flex-1 truncate text-[14px] font-medium">
            {label}
          </span>
          <div className="flex gap-1">
            {single && chosen ? (
              // Gewählt: ein Knopf so breit wie beide zusammen (40 + 4 + 84), Zeilen bleiben bündig.
              // Breiten und Abstand ergeben ein 44-px-Raster für die Trefferflächen (.hit).
              <button
                onClick={resetSingle}
                aria-label={
                  chosen === 'flash'
                    ? `Geflasht${forWhom} – antippen zum Zurücksetzen`
                    : `Nope${forWhom} – antippen zum Zurücksetzen`
                }
                title="Antippen zum Zurücksetzen"
                className={`hit flex h-[34px] w-[128px] items-center justify-center gap-1.5 rounded-[10px] border font-display text-[13px] font-bold transition ${
                  chosen === 'flash' ? FLASH_ACTIVE_CLS : NOPE_ACTIVE_CLS
                }`}
              >
                {chosen === 'flash' ? (
                  <Bolt className="text-[16px]" />
                ) : (
                  <span aria-hidden className="text-[16px] leading-none">
                    🪂
                  </span>
                )}
                {chosen === 'flash' ? 'Geflasht' : 'Nope'}
              </button>
            ) : single ? (
              // Gleiche Reihenfolge wie groß: Nope links, Flash rechts und doppelt so breit.
              <>
                <button
                  onClick={() => selectSingle('nope')}
                  aria-label={`Nope – nicht geflasht${forWhom}`}
                  title="Nope – nicht geflasht"
                  className={`hit flex h-[34px] w-10 items-center justify-center rounded-[10px] border text-[17px] transition ${INACTIVE_CLS}`}
                >
                  <span aria-hidden>🪂</span>
                </button>
                <button
                  onClick={() => selectSingle('flash')}
                  aria-label={`Flash${forWhom}`}
                  title="Flash"
                  className={`hit flex h-[34px] w-[84px] items-center justify-center rounded-[10px] border text-[18px] transition ${INACTIVE_CLS}`}
                >
                  <Bolt />
                </button>
              </>
            ) : (
              OPTIONS.map((o) => {
                const active = status === o.status
                return (
                  <button
                    key={o.status}
                    onClick={() => selectStatus(o.status)}
                    aria-label={`${o.label}${forWhom}`}
                    title={o.label}
                    aria-pressed={active}
                    className={`hit flex h-[34px] w-10 items-center justify-center rounded-[10px] border text-[16px] transition ${
                      active ? o.activeCls : INACTIVE_CLS
                    }`}
                  >
                    {o.icon}
                  </button>
                )
              })
            )}

            {showCounter && (
              <div
                className={`flex h-[34px] items-stretch rounded-[10px] border transition ${counterCls}`}
              >
                {misses > 0 && (
                  <button
                    onClick={removeMiss}
                    disabled={minusDisabled}
                    aria-label={removeMissLabel}
                    title="Ein Versuch weniger"
                    className="hit flex w-11 shrink-0 items-center justify-center transition disabled:opacity-35"
                    style={dividerStyle}
                  >
                    <Minus className="text-[15px]" />
                  </button>
                )}
                <button
                  onClick={addMiss}
                  aria-label={addMissLabel}
                  title="Ein Versuch mehr"
                  className="hit flex min-w-[44px] items-center justify-center px-1.5"
                >
                  {misses > 0 ? (
                    <span className="font-num text-[15px] font-bold tabular-nums">{misses}</span>
                  ) : (
                    <Plus className="text-[16px]" />
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      </fieldset>
    )
  }

  return (
    <fieldset
      disabled={lockedReason != null}
      title={lockedReason}
      className="m-0 min-w-0 border-0 p-0 disabled:opacity-60"
    >
      <legend className="sr-only">Dein Ergebnis</legend>
      <div className="flex flex-col">
        {single && chosen ? (
          // Gewählt: ein Knopf über die volle Breite, gleiche Höhe wie vorher (die Karte springt
          // nicht), Ergebnis links, Punkte rechts. Antippen setzt zurück.
          <button
            onClick={resetSingle}
            aria-label={
              chosen === 'flash'
                ? `Geflasht, ${preview} Punkte – antippen zum Zurücksetzen`
                : `Nope, ${preview} Punkte – antippen zum Zurücksetzen`
            }
            title="Antippen zum Zurücksetzen"
            className={`hit flex w-full items-center justify-between gap-2 rounded-sm2 border px-4 py-4 font-display text-[19px] font-bold transition ${
              chosen === 'flash' ? FLASH_ACTIVE_CLS : NOPE_ACTIVE_CLS
            }`}
          >
            <span className="flex items-center gap-2">
              {chosen === 'flash' ? (
                <span className="text-[26px]">
                  <Bolt />
                </span>
              ) : (
                <span aria-hidden className="text-[24px] leading-none">
                  🪂
                </span>
              )}
              {chosen === 'flash' ? 'Geflasht!' : 'Nope'}
            </span>
            <span className="font-num tabular-nums">{preview} P.</span>
          </button>
        ) : single ? (
          // 3:1 – Nope schmal links, Flash breit rechts (Rechtshänder tippen öfter Flash).
          <div className="grid grid-cols-4 gap-2">
            <button
              onClick={() => selectSingle('nope')}
              aria-label="Nope – nicht geflasht"
              title="Nope – nicht geflasht"
              className={`hit col-span-1 flex flex-col items-center justify-center gap-1 rounded-sm2 border px-1 py-2 font-display text-[13px] font-bold transition ${INACTIVE_CLS}`}
            >
              <span aria-hidden className="text-[22px] leading-none">
                🪂
              </span>
              Nope
            </button>
            <button
              onClick={() => selectSingle('flash')}
              className={`hit col-span-3 flex items-center justify-center gap-2 rounded-sm2 border px-2 py-4 font-display text-[19px] font-bold transition ${INACTIVE_CLS}`}
            >
              <span className="text-[26px]">
                <Bolt />
              </span>
              Flash!
            </button>
          </div>
        ) : (
          <div className={`grid gap-2 ${showCounter ? 'grid-cols-3' : 'grid-cols-2'}`}>
            {OPTIONS.map((o) => {
              const active = status === o.status
              return (
                <button
                  key={o.status}
                  onClick={() => selectStatus(o.status)}
                  aria-pressed={active}
                  className={`hit flex items-center justify-center gap-1.5 rounded-sm2 border px-1.5 py-2.5 font-display text-[14px] font-bold transition ${
                    active ? o.activeCls : 'border-border-strong bg-surface-2 text-ink'
                  }`}
                >
                  <span className="text-[16px]">{o.icon}</span>
                  {o.label}
                </button>
              )
            })}

            {showCounter && (
              // Zweigeteilt, optisch weiter ein Knopf im Raster: schmales Minus zum Korrigieren
              // (erst ab dem ersten Versuch), breite Plus-Hälfte als Hauptaktion.
              <div
                className={`flex items-stretch rounded-sm2 border font-display text-[14px] font-bold transition ${counterCls}`}
              >
                {misses > 0 && (
                  <button
                    onClick={removeMiss}
                    disabled={minusDisabled}
                    aria-label={removeMissLabel}
                    title="Ein Versuch weniger"
                    className="hit flex w-11 shrink-0 items-center justify-center transition disabled:opacity-35"
                    style={dividerStyle}
                  >
                    <Minus className="text-[16px]" />
                  </button>
                )}
                <button
                  onClick={addMiss}
                  aria-label={addMissLabel}
                  title="Ein Versuch mehr"
                  className="hit flex min-w-0 flex-1 items-center justify-center gap-1.5 px-1.5 py-2.5"
                >
                  {misses > 0 ? (
                    <span className="font-num text-lg font-bold tabular-nums">{misses}</span>
                  ) : (
                    <>
                      <span className="text-[16px]">
                        <Plus />
                      </span>
                      Versuch
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Bei einem Versuch pro Boulder stehen die Punkte schon im gewählten Knopf. */}
        {!single && status !== 'open' && (
          <div className="mt-2.5 text-right font-display text-[14px] font-semibold text-muted">
            Punkte:{' '}
            <span className={`ml-1 font-num font-bold ${preview < 0 ? 'text-bad' : 'text-ok'}`}>
              {preview}
            </span>
            {topDoesNotCount && <span className="ml-1.5 font-medium">· zählt nur Flash</span>}
          </div>
        )}
      </div>
    </fieldset>
  )
}
