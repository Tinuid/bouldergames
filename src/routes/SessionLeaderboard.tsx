import { useMemo } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useRealtimeSession } from '../hooks/useRealtimeSession'
import SessionLoadError from '../components/SessionLoadError'
import { scoreSession, summarizeLeaderboard } from '../lib/leaderboard'
import { countsAttempts } from '../lib/scoring'
import { isActiveParticipant } from '../lib/sessionPhase'
import { scoringFromSession, type Participant } from '../types'
import { ChevronLeft } from '../components/icons'
import Leaderboard from '../components/Leaderboard'
import RankMedal from '../components/RankMedal'
import PlayerDetail from '../components/PlayerDetail'

/**
 * Vollständige Rangliste einer Challenge – eigene Seite (/s/:sessionId/rangliste), damit
 * der Zurück-Button des Geräts funktioniert und der Ausschnitt teilbar ist. Geöffnet über
 * den kompakten Streifen im Kopf der Challenge (LeaderboardSummary).
 *
 * Lädt die Session selbst über useRealtimeSession: die Challenge-Ansicht steigt beim
 * Navigieren aus, es entsteht also kein zweites Realtime-Abo.
 *
 * Der angesehene Spieler steht in der URL (?player=<participantId>), nicht im State:
 * nur so bekommt das Öffnen einen eigenen History-Eintrag, und der Weg zurück aus einem
 * angetippten Boulder landet wieder im Vergleich statt in der nackten Liste.
 */
export default function SessionLeaderboard() {
  const { sessionId } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const { userId } = useAuth()
  const { session, participants, boulders, results, loading, error, errorKind, retry } =
    useRealtimeSession(sessionId)

  // Unbekannte Id (alter Link, Spieler ausgetreten) ⇒ kein Overlay, Liste bleibt bedienbar.
  const viewedPlayerId = searchParams.get('player')
  const viewedPlayer = useMemo(
    () => participants.find((p) => p.id === viewedPlayerId) ?? null,
    [participants, viewedPlayerId],
  )

  // Bewusst push (kein replace): der Eintrag ist genau das Ziel des Zurück-Buttons.
  function openPlayer(participant: Participant) {
    setSearchParams({ player: participant.id })
  }

  function closePlayer() {
    // Zurückgehen räumt den eigenen History-Eintrag ab, statt einen zweiten anzulegen.
    // Ist die Rangliste selbst der erste Eintrag (geteilter Link, Reload), führte das
    // aus der App heraus – dann nur den Parameter entfernen.
    if (location.key === 'default') setSearchParams({}, { replace: true })
    else navigate(-1)
  }

  // Einmal je Route gerechnet und an alle Ansichten gereicht (Liste, „Dein Platz“, Vergleich).
  const scored = useMemo(
    () => scoreSession({ session, participants, boulders, results }),
    [session, participants, boulders, results],
  )
  const rows = scored.rows
  const summary = useMemo(() => summarizeLeaderboard(rows, userId), [rows, userId])
  const myParticipant = useMemo(
    // Nur als aktiver Teilnehmer ist man „ich“ – wer verlassen hat, sieht die Rangliste
    // wie ein Zuschauer (Migration 0023).
    () => participants.find((p) => p.user_id === userId && isActiveParticipant(p)) ?? null,
    [participants, userId],
  )
  const activeCount = useMemo(() => participants.filter(isActiveParticipant).length, [participants])

  // Aus der Spieler-Detailansicht zu einem Boulder springen: zurück in die Challenge,
  // die den Boulder anhand des Router-States markiert und anspringt. Bewusst nicht der
  // vorhandene ?boulder=-Parameter – der meint die Karten-Boulder-Id (Migration 0017).
  function goToBoulder(boulderId: string) {
    navigate(`/s/${sessionId}`, { state: { highlightBoulderId: boulderId } })
  }

  if (loading) {
    return <div className="flex min-h-full items-center justify-center text-muted">Lädt …</div>
  }

  // „Gibt es nicht (mehr)“ gilt auch, wenn die Challenge während des Ansehens verschwindet;
  // Verbindungsfehler zeigen nur, solange noch nichts geladen ist.
  if (errorKind === 'notFound' || errorKind === 'invalid' || (errorKind && !session)) {
    return (
      <SessionLoadError sessionId={sessionId} kind={errorKind} message={error} onRetry={retry} />
    )
  }

  if (!session) return null

  // Seit die Liste bei Platz 1 beginnt, ist die angeheftete Leiste das einzige Element,
  // das den eigenen Platz beim Scrollen dauerhaft zeigt – also immer, sobald man dabei ist.
  const showMyBar = summary.me != null

  return (
    <div className="animate-screen-in mx-auto flex min-h-full max-w-md flex-col px-5 pb-11 pt-6">
      <div className="mb-3.5 flex items-center justify-between">
        <Link
          to={`/s/${sessionId}`}
          className="inline-flex min-w-0 items-center gap-0.5 text-[15px] font-semibold text-muted hover:text-ink"
        >
          <ChevronLeft className="shrink-0 text-[18px]" />
          <span className="truncate">{session.name}</span>
        </Link>
      </div>

      <h1 className="font-display text-[34px] font-extrabold leading-none tracking-[-0.025em]">
        Leaderboard
      </h1>
      <div className="mb-[22px] mt-[5px] text-[13px] text-muted">
        {activeCount === 1 ? '1 Teilnehmer' : `${activeCount} Teilnehmer`} ·{' '}
        {boulders.length === 1 ? '1 Boulder' : `${boulders.length} Boulder`}
      </div>

      <Leaderboard rows={rows} currentUserId={userId} onSelectPlayer={openPlayer} />

      {/* Angeheftet, damit der eigene Platz beim Scrollen durch ein großes Feld nie verschwindet.
          Der Abstandshalter mit mt-auto schiebt die Leiste ans untere Ende, solange die Liste
          kurz genug ist, um gar nicht zu scrollen. */}
      {showMyBar && summary.me && (
        <>
          <div className="mt-auto h-4 shrink-0" />
          <div className="sticky bottom-0 -mx-5 border-t border-border bg-surface px-5 pb-[calc(env(safe-area-inset-bottom)+14px)] pt-[11px] shadow-[0_-6px_18px_rgba(40,33,20,0.06)]">
            <div className="mx-auto flex max-w-md items-center gap-3">
              <RankMedal rank={summary.me.rank} />
              <div className="min-w-0 flex-1">
                <div className="font-display text-[15px] font-bold tracking-[-0.01em]">
                  Dein Platz
                </div>
                <div className="mt-px truncate text-[12px] text-muted">
                  {summary.gapToNext != null && summary.nextRank != null
                    ? `${summary.gapToNext} Punkte auf Platz ${summary.nextRank}`
                    : `Platz ${summary.me.rank} von ${summary.total}`}
                </div>
              </div>
              <span className="font-num text-[22px] font-bold leading-none tracking-[-0.02em] tabular-nums">
                {summary.me.score}
              </span>
            </div>
          </div>
        </>
      )}

      {viewedPlayer && (
        <PlayerDetail
          participant={viewedPlayer}
          meParticipant={myParticipant}
          boulders={boulders}
          results={results}
          rows={rows}
          pointsByResult={scored.pointsByResult}
          showAttempts={countsAttempts(scoringFromSession(session))}
          onClose={closePlayer}
          onSelectBoulder={goToBoulder}
        />
      )}
    </div>
  )
}
