import { useId, useRef, useState } from 'react'
import { recomputeSessionFromServer, recomputeSessionResults, updateSession } from '../lib/api'
import { useDialogEscape } from '../hooks/useDialogEscape'
import { sessionPhase } from '../lib/sessionPhase'
import { willRecompute as decideRecompute } from '../lib/recompute'
import {
  scoringFromSession,
  type Boulder,
  type Result,
  type ScoringConfig,
  type Session,
} from '../types'
import SessionSettingsFields, { type SessionSettingsValues } from './SessionSettingsFields'
import GameModePicker from './GameModePicker'
import { GripVertical, Repeat } from './icons'
import { errorMessage } from '../lib/errors'

// Text, wenn nach der Neuberechnung noch Ergebnisse auf alten Punkten stehen.
function leftoverText(n: number): string {
  const what = n === 1 ? '1 Ergebnis konnte' : `${n} Ergebnisse konnten`
  return `${what} nicht neu berechnet werden – bitte „Punkte neu berechnen“ tippen.`
}

// Dialog, mit dem der Host die Spieleinstellungen einer bestehenden Session
// ändert. Vorbefüllt aus der Session; teilt das Formular mit CreateSession.
export default function EditSessionDialog({
  session,
  boulders,
  results,
  onClose,
  onSaved,
  onReorderBoulders,
}: {
  session: Session
  boulders: Boulder[]
  results: Result[]
  onClose: () => void
  onSaved: () => void
  // Öffnet den Sortier-Dialog für die Boulder-Reihenfolge (nur Host, wie dieser
  // Dialog selbst). Ungespeicherte Einstellungs-Änderungen gehen dabei verloren.
  onReorderBoulders: () => void
}) {
  // Ausgangsstand beim Öffnen EINFRIEREN: Nach einem halb gelungenen Speichern (Regeln
  // geschrieben, Neuberechnung gescheitert) bringt Realtime die Session schon mit den neuen
  // Regeln – ein Vergleich mit dem Live-Prop sähe dann keine Änderung mehr (UI-02, CS-01).
  const [initialScoring] = useState(() => scoringFromSession(session))
  // Beendete Challenge: nichts ändern, was den Endstand verschiebt (Modus, Punkteregeln,
  // Reihenfolge) – Name, Sichtbarkeit und die Haken bleiben änderbar.
  const ended = sessionPhase(session) === 'ended'
  const [values, setValues] = useState<SessionSettingsValues>({
    name: session.name,
    gameMode: initialScoring.gameMode,
    mode: initialScoring.mode,
    flashPoints: initialScoring.flashPoints,
    topPoints: initialScoring.topPoints,
    attemptCost: initialScoring.attemptCost,
    penaltyMode: initialScoring.penaltyMode,
    sharedScoring: session.shared_scoring,
    isPublic: session.is_public,
    sharedControl: session.shared_control,
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Regeln gespeichert, Neuberechnung aber gescheitert – das nächste Speichern rechnet in
  // jedem Fall neu, und der Hinweis bleibt stehen.
  const [recomputePending, setRecomputePending] = useState(false)
  // Host-Knopf „Punkte neu berechnen“.
  const [recomputing, setRecomputing] = useState(false)
  const [recomputeInfo, setRecomputeInfo] = useState<string | null>(null)
  const busy = saving || recomputing

  const dialogRef = useRef<HTMLFormElement>(null)
  const titleId = useId()
  useDialogEscape(onClose, true, busy, dialogRef)

  const patch = (p: Partial<SessionSettingsValues>) => setValues((s) => ({ ...s, ...p }))

  const formScoring: ScoringConfig = {
    mode: values.mode,
    flashPoints: values.flashPoints,
    topPoints: values.topPoints,
    attemptCost: values.attemptCost,
    penaltyMode: values.penaltyMode,
    gameMode: values.gameMode,
  }
  // Wirken sich die Änderungen auf die Punktevergabe aus? Nur dann müssen bestehende
  // Ergebnisse neu berechnet werden (Name/„für andere“ tun das nicht). Nach Spielende nie.
  const willRecompute = decideRecompute({
    initial: initialScoring,
    values: formScoring,
    ended,
    resultCount: results.length,
    pending: recomputePending,
  })

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    setSaving(true)
    setError(null)
    setRecomputeInfo(null)
    // Nach Spielende bleiben die Regeln, wie sie in der Datenbank stehen – auch wenn das
    // Formular noch andere Werte hält (die Challenge wurde beendet, während der Dialog offen
    // war). Sonst verschöbe Speichern den Endstand (UI-20).
    const scoring = ended ? scoringFromSession(session) : formScoring
    const recompute = willRecompute
    let sessionSaved = false
    try {
      await updateSession({
        sessionId: session.id,
        name: values.name,
        scoring,
        sharedScoring: values.sharedScoring,
        isPublic: values.isPublic,
        sharedControl: values.sharedControl,
      })
      sessionSaved = true
      if (recompute) {
        const left = await recomputeSessionResults({
          sessionId: session.id,
          results,
          boulders,
          scoring,
        })
        if (left > 0) {
          setRecomputePending(true)
          setError(leftoverText(left))
          setSaving(false)
          return
        }
      }
      onSaved()
    } catch (err) {
      // Regeln stehen schon in der Session, die Punkte aber noch nicht: merken.
      if (sessionSaved && recompute) setRecomputePending(true)
      setError(errorMessage(err, 'Speichern fehlgeschlagen.'))
      setSaving(false)
    }
  }

  // Alle Punkte mit den GESPEICHERTEN Regeln frisch neu rechnen – Reparaturweg, falls eine
  // Neuberechnung gescheitert ist. Auch nach Spielende erlaubt (set_result_points ändert nur
  // Punkte, der Sperr-Trigger lässt das durch).
  async function handleRecomputeNow() {
    if (busy) return
    setRecomputing(true)
    setError(null)
    setRecomputeInfo(null)
    try {
      const left = await recomputeSessionFromServer(session.id)
      if (left > 0) {
        setError(leftoverText(left))
      } else {
        setRecomputePending(false)
        setRecomputeInfo('Punkte neu berechnet.')
      }
    } catch (err) {
      setError(errorMessage(err, 'Neuberechnung fehlgeschlagen.'))
    } finally {
      setRecomputing(false)
    }
  }

  return (
    <div className="sheet-scrim" onClick={busy ? undefined : onClose}>
      <form
        ref={dialogRef}
        className="sheet outline-none"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
      >
        <div className="sheet-grip" />
        <h2
          id={titleId}
          className="mb-[18px] font-display text-[21px] font-extrabold tracking-[-0.02em]"
        >
          Einstellungen bearbeiten
        </h2>

        <SessionSettingsFields
          values={values}
          onChange={patch}
          scoringLocked={ended}
          modeSlot={
            <div className="panel mb-[18px]">
              <div className="panel-title mb-3.5">Modus</div>
              <GameModePicker
                value={values.gameMode}
                onChange={(gameMode) => patch({ gameMode })}
                showUpcoming={false}
              />
            </div>
          }
        />

        {(boulders.length >= 2 && !ended) || results.length > 0 ? (
          <div className="mb-1 mt-1 border-t border-border" />
        ) : null}

        {boulders.length >= 2 && !ended && (
          <button
            type="button"
            className="mb-2 flex w-full items-center gap-2.5 rounded-btn px-1 py-3 text-[15px] font-semibold transition hover:bg-surface-2"
            onClick={onReorderBoulders}
          >
            <GripVertical className="text-[18px]" />
            Boulder-Reihenfolge ändern
          </button>
        )}

        {results.length > 0 && (
          <div className="mb-2">
            <button
              type="button"
              className="flex w-full items-center gap-2.5 rounded-btn px-1 py-3 text-[15px] font-semibold transition hover:bg-surface-2 disabled:opacity-50"
              onClick={handleRecomputeNow}
              disabled={busy}
            >
              <Repeat className="text-[18px]" />
              {recomputing ? 'Berechne neu …' : 'Punkte neu berechnen'}
            </button>
            <p className="px-1 text-[12.5px] leading-relaxed text-muted">
              Rechnet alle Ergebnisse mit den gespeicherten Regeln neu – falls eine Neuberechnung
              unterbrochen wurde.
            </p>
          </div>
        )}

        {recomputePending && !ended ? (
          <p className="mb-3 text-[12.5px] font-semibold leading-relaxed text-bad">
            Neuberechnung ausstehend – die Regeln sind gespeichert, die Punkte noch nicht. Erneut
            speichern oder „Punkte neu berechnen“ tippen.
          </p>
        ) : (
          willRecompute && (
            <p className="mb-3 text-[12.5px] leading-relaxed text-muted">
              Die Punkteregeln haben sich geändert – alle {results.length} bereits eingetragenen
              Ergebnisse werden mit den neuen Regeln neu berechnet.
            </p>
          )
        )}

        {recomputeInfo && <p className="mb-3 text-sm font-semibold text-ok">{recomputeInfo}</p>}
        {error && <p className="mb-3 text-sm text-bad">{error}</p>}

        <div className="grid grid-cols-[1fr_1.35fr] gap-2.5">
          <button type="button" className="btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn-primary" disabled={busy || !values.name.trim()}>
            {saving ? 'Speichere …' : 'Speichern'}
          </button>
        </div>
      </form>
    </div>
  )
}
