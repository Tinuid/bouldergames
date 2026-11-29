import { useEffect, useMemo, useRef, useState } from 'react'
import type { LeaderboardRow } from '../lib/leaderboard'
import RankMedal from './RankMedal'
import type { Participant } from '../types'

/**
 * Vollständige Leaderboard-Liste. Steht seit der kompakten Kopfzeile in der Challenge
 * (LeaderboardSummary) nur noch auf der Ranglisten-Seite – dort als EINZIGE Darstellung,
 * von Platz 1 bis zum letzten. Die ersten drei Plätze tragen statt des neutralen Kreises
 * eine Medaille (RankMedal); ein eigenes Treppchen gibt es bewusst nicht mehr, es hat die
 * Information der Zeile nur doppelt und in einer zweiten Optik gezeigt.
 *
 * Bekommt die fertigen Zeilen aus scoreSession (lib/leaderboard.ts) – hier wird nichts gerechnet.
 */
export default function Leaderboard({
  rows,
  currentUserId,
  onSelectPlayer,
}: {
  rows: LeaderboardRow[]
  currentUserId: string | null
  // Optional: Klick auf eine Zeile öffnet die Detailansicht des Spielers.
  onSelectPlayer?: (participant: Participant) => void
}) {
  // Kurzer Puls auf der eigenen Zeile, wenn sich die eigene Punktzahl ändert.
  const myRow = useMemo(
    () =>
      rows.find(
        (r) => !r.inactive && currentUserId !== null && r.participant.user_id === currentUserId,
      ),
    [rows, currentUserId],
  )
  // Nur am Score hängen, nicht an der Objekt-Identität (siehe LeaderboardSummary, UI-21).
  const myScore = myRow?.score ?? null
  const prevScore = useRef<number | null>(null)
  const [bump, setBump] = useState(false)
  useEffect(() => {
    const score = myScore
    if (prevScore.current !== null && score !== null && score !== prevScore.current) {
      setBump(true)
      const t = setTimeout(() => setBump(false), 650)
      prevScore.current = score
      return () => clearTimeout(t)
    }
    prevScore.current = score
  }, [myScore])

  return (
    <div className="card !p-1.5">
      <h2 className="section-label px-3 pb-2.5 pt-3.5">Leaderboard</h2>
      <ol className="flex flex-col gap-1">
        {rows.map((row) => {
          const isMe =
            !row.inactive && currentUserId !== null && row.participant.user_id === currentUserId
          return (
            <li
              key={row.participant.id}
              className={`rounded-sm2 ${row.inactive ? 'opacity-50' : ''} ${
                isMe
                  ? 'bg-ok-soft shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--ok)_40%,transparent)]'
                  : ''
              } ${isMe && bump ? 'animate-bump' : ''}`}
            >
              <button
                type="button"
                disabled={!onSelectPlayer}
                onClick={() => onSelectPlayer?.(row.participant)}
                className="flex w-full items-center gap-3 rounded-sm2 px-3 py-2.5 text-left transition enabled:hover:bg-surface-2"
              >
                <RankMedal rank={row.rank} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 font-display text-[17px] font-bold">
                    <span className="truncate">{row.participant.display_name}</span>
                    {isMe && (
                      <span className="rounded-md bg-ok-soft px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-ok">
                        du
                      </span>
                    )}
                    {row.inactive && (
                      <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-muted">
                        hat verlassen
                      </span>
                    )}
                  </div>
                  <div className="text-[12.5px] text-muted">
                    {row.tops} Tops · {row.flashes} Flashes
                  </div>
                </div>
                <span className="font-num text-[30px] font-bold leading-none tracking-[-0.02em] tabular-nums">
                  {row.score}
                  <span className="sr-only"> Punkte{onSelectPlayer ? ' – Details anzeigen' : ''}</span>
                </span>
              </button>
            </li>
          )
        })}
        {rows.length === 0 && <li className="px-3 py-2 text-muted">Noch keine Teilnehmer.</li>}
      </ol>
    </div>
  )
}
