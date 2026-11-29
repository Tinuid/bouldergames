import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useParams, useSearchParams, Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { useRealtimeSession } from '../hooks/useRealtimeSession'
import SessionLoadError from '../components/SessionLoadError'
import { useDialogEscape } from '../hooks/useDialogEscape'
import { useGymTickSync } from '../hooks/useGymTickSync'
import { useSessionPhase } from '../hooks/useSessionPhase'
import {
  addBoulder,
  deleteBoulder,
  deleteSession,
  joinSession,
  leaveSession,
  listGymBouldersByIds,
  reorderBoulders,
  setSessionEnd,
  updateBoulder,
  upsertResult,
} from '../lib/api'
import {
  canControlSession,
  canDeleteSession,
  canReopenSession,
  isActiveParticipant,
  isSessionHost,
  leaveConfirmText,
} from '../lib/sessionPhase'
import { scoreSession } from '../lib/leaderboard'
import { gameModeInfo, isDefaultGameMode } from '../lib/gameModes'
import { GAME_MODE_ICONS } from '../components/gameModeIcons'
import { deleteBoulderImage, uploadBoulderImage } from '../lib/images'
import { forgetSession, rememberSession } from '../lib/localHistory'
import { safeGet, safeSet } from '../lib/safeStorage'
import { DIFFICULTIES } from '../lib/difficulty'
import { countsAttempts, isResultDone } from '../lib/scoring'
import { BOULDER_COLORS, colorSwatch } from '../lib/colors'
import {
  scoringFromSession,
  type Boulder,
  type GymBoulder,
  type PenaltyMode,
  type ResultStatus,
} from '../types'
import type { BoulderFormValues } from '../components/AddBoulderDialog'
import { Bolt, Check, ChevronLeft, Edit, Flag, More, Plan, Plus, Trash } from '../components/icons'
import RankMedal from '../components/RankMedal'
import { errorMessage, isSessionEndedError } from '../lib/errors'

const PENALTY_LABELS: Record<PenaltyMode, string> = {
  top_floor: 'Top nie negativ',
  strict: 'strikt',
  misses: 'nur Fehlversuche',
}
import LeaderboardSummary from '../components/LeaderboardSummary'
import BoulderCard from '../components/BoulderCard'
import BoulderRanking from '../components/BoulderRanking'
import AddBoulderDialog from '../components/AddBoulderDialog'
import ShareSession from '../components/ShareSession'
import EditSessionDialog from '../components/EditSessionDialog'
import ReorderBouldersDialog from '../components/ReorderBouldersDialog'
import SessionJoinForm from '../components/SessionJoinForm'
import { clearMapReturn, peekMapReturn, type MapNavState } from '../lib/mapReturn'

export default function SessionView() {
  const { sessionId } = useParams()
  // Rückkehr von der Karte: dort steht die Id des KARTEN-Boulders, hier suchen wir
  // den Session-Boulder, der von ihm abstammt, und springen ihn an.
  const [searchParams, setSearchParams] = useSearchParams()
  const returnToGymBoulder = searchParams.get('boulder')
  // Dasselbe auf dem Rückweg per navigate(-1): der kann keine URL mitnehmen, die Karte
  // legt die Id darum in eine flüchtige Übergabe (src/lib/mapReturn.ts, MAP-06).
  const [mapReturnGymBoulder, setMapReturnGymBoulder] = useState(() => peekMapReturn(sessionId))
  const navigate = useNavigate()
  // Rückkehr von der Ranglisten-Seite: dort steht die Id des SESSION-Boulders im
  // Router-State (nicht in der URL – der Sprung ist flüchtig und muss keinen Reload
  // überleben; ?boulder= ist bereits mit der Karten-Boulder-Id belegt).
  const location = useLocation()
  const routeState = location.state as { highlightBoulderId?: string; notice?: string } | null
  const returnToBoulderId = routeState?.highlightBoulderId
  // Hinweis aus CreateSession (z.B. Lageplan-Boulder nicht übernommen) – einmal als Meldung zeigen.
  const routeNotice = routeState?.notice
  const { userId } = useAuth()
  const { session, participants, boulders, results, loading, error, errorKind, retry, refresh } =
    useRealtimeSession(sessionId)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingBoulder, setEditingBoulder] = useState<Boulder | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [addSourceOpen, setAddSourceOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [reorderOpen, setReorderOpen] = useState(false)
  const closeMenu = useCallback(() => setMenuOpen(false), [])
  // Escape schließt das Menü-Sheet, Body-Scroll sperren – nur solange offen.
  const menuRef = useRef<HTMLDivElement>(null)
  const menuTitleId = useId()
  useDialogEscape(closeMenu, menuOpen, false, menuRef)
  const closeAddSource = useCallback(() => setAddSourceOpen(false), [])
  // Nie stapeln (siehe Kommentar am Menü) – daher ist immer höchstens eins offen.
  const addSourceRef = useRef<HTMLDivElement>(null)
  const addSourceTitleId = useId()
  useDialogEscape(closeAddSource, addSourceOpen, false, addSourceRef)
  const [filterDifficulty, setFilterDifficulty] = useState<number | null>(null)
  const [filterColor, setFilterColor] = useState<string | null>(null)
  const [hideDone, setHideDone] = useState(false)
  const [rankingBoulder, setRankingBoulder] = useState<Boulder | null>(null)
  const [highlightBoulderId, setHighlightBoulderId] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  // Fehler-Toast nach kurzer Zeit automatisch ausblenden.
  useEffect(() => {
    if (!saveError) return
    const t = setTimeout(() => setSaveError(null), 5000)
    return () => clearTimeout(t)
  }, [saveError])

  // Nur als AKTIVER Teilnehmer ist man dabei. Wer verlassen hat (left_at, Migration 0023),
  // sieht wieder das Beitrittsformular – vorbelegt mit dem alten Namen; seine Ergebnisse
  // sind noch da und gehören nach dem Wiederbeitritt wieder ihm.
  const myParticipant = useMemo(
    () => participants.find((p) => p.user_id === userId && isActiveParticipant(p)) ?? null,
    [participants, userId],
  )
  const myFormerParticipant = useMemo(
    () => participants.find((p) => p.user_id === userId && !isActiveParticipant(p)) ?? null,
    [participants, userId],
  )
  const phase = useSessionPhase(session)
  const ended = phase === 'ended'
  // Endet die Challenge, während die Quellenwahl offen ist, verschwindet sie – sonst
  // führte „Vom Lageplan“ in eine beendete Challenge (MAP-04).
  useEffect(() => {
    if (ended) setAddSourceOpen(false)
  }, [ended])

  // Karten-Boulder zu allen übernommenen Bouldern (Migration 0017): liefert das Foto
  // – die tragen bewusst keinen eigenen image_path, sonst löschte das nächtliche
  // Aufräumen dieser Session das Bild im Katalog mit – und die Position für die
  // Mini-Karte. Einmalig nachgeladen, kein Realtime-Abo: Änderungen im Katalog
  // ziehen beim nächsten Laden nach.
  const [gymByBoulder, setGymByBoulder] = useState<Map<string, GymBoulder>>(new Map())
  const gymRefKey = useMemo(
    () =>
      boulders
        .map((b) => b.gym_boulder_id)
        .filter((id): id is string => id != null)
        .sort()
        .join(','),
    [boulders],
  )
  useEffect(() => {
    if (!gymRefKey) {
      setGymByBoulder(new Map())
      return
    }
    let cancelled = false
    listGymBouldersByIds(gymRefKey.split(','))
      .then((rows) => {
        if (!cancelled) setGymByBoulder(new Map(rows.map((r) => [r.id, r])))
      })
      .catch(() => {
        /* ohne Foto weiter – die Karte zeigt dann nur Grad und Farbe */
      })
    return () => {
      cancelled = true
    }
  }, [gymRefKey])

  // Alle Teilnehmer, ich zuerst, dann die übrigen (Beitritts-Reihenfolge) – für Ranglisten,
  // dort erscheinen auch Ausgetretene (ausgegraut).
  const orderedParticipants = useMemo(() => {
    if (!myParticipant) return participants
    return [myParticipant, ...participants.filter((p) => p.id !== myParticipant.id)]
  }, [participants, myParticipant])
  // Nur aktive Teilnehmer – für die Eingabezeilen („für andere eintragen“): wer verlassen
  // hat, bekommt keine Ergebnisse mehr.
  const activeParticipants = useMemo(
    () => orderedParticipants.filter(isActiveParticipant),
    [orderedParticipants],
  )

  // Endstand für die beendete Challenge: die ersten drei (inkl. Ausgetretener, wenn sie
  // vorne liegen – ihre Ergebnisse zählen weiter).
  // Wertung einmal je Route (lib/leaderboard.ts) – Streifen, Endstand und Boulder-Rangliste
  // lesen nur dieses Ergebnis.
  const scored = useMemo(
    () => scoreSession({ session, participants, boulders, results }),
    [session, participants, boulders, results],
  )
  const podium = useMemo(() => scored.rows.filter((r) => r.rank <= 3), [scored])

  // "andere ausblenden" – gerätelokaler Toggle pro Session (Default an = aufgeräumte Ansicht,
  // identisch zum Verhalten ohne shared_scoring). Wer für andere einträgt, blendet sie ein.
  const [hideOthers, setHideOthers] = useState(true)
  useEffect(() => {
    if (!sessionId) return
    const v = safeGet(`bg:hideOthers:${sessionId}`)
    if (v != null) setHideOthers(v === '1')
  }, [sessionId])
  const toggleHideOthers = useCallback(() => {
    setHideOthers((v) => {
      const next = !v
      if (sessionId) safeSet(`bg:hideOthers:${sessionId}`, next ? '1' : '0')
      return next
    })
  }, [sessionId])

  // Session im gerätelokalen Verlauf merken, sobald sie geladen ist. Abhängig nur von den
  // gemerkten Werten – jedes Nachladen liefert neue Objekte, und der Verlauf soll nicht nach
  // jedem Tipp neu geschrieben werden (UI-28).
  const historyId = session?.id
  const historyCode = session?.join_code
  const historyName = session?.name
  const historyGameMode = session?.game_mode
  const historyEndedAt = session?.ends_at
  const historyDisplayName = myParticipant?.display_name
  useEffect(() => {
    if (
      historyId == null ||
      historyCode == null ||
      historyName == null ||
      historyDisplayName == null
    ) {
      return
    }
    rememberSession({
      sessionId: historyId,
      code: historyCode,
      name: historyName,
      displayName: historyDisplayName,
      gameMode: historyGameMode,
      endedAt: historyEndedAt,
    })
  }, [historyId, historyCode, historyName, historyDisplayName, historyGameMode, historyEndedAt])

  // Index: (boulderId+participantId) -> Result für mich, und
  // boulderId -> (participantId -> Result) für die Pro-Spieler-Eingabe (shared_scoring)
  // sowie für die Rangliste eines Boulders.
  const { mine, byBoulderParticipant } = useMemo(() => {
    const mine = new Map<string, (typeof results)[number]>()
    const byBoulderParticipant = new Map<string, Map<string, (typeof results)[number]>>()
    for (const r of results) {
      let perP = byBoulderParticipant.get(r.boulder_id)
      if (!perP) {
        perP = new Map()
        byBoulderParticipant.set(r.boulder_id, perP)
      }
      perP.set(r.participant_id, r)
      if (myParticipant && r.participant_id === myParticipant.id) {
        mine.set(r.boulder_id, r)
      }
    }
    return { mine, byBoulderParticipant }
  }, [results, myParticipant])

  // Geflashte/getoppte Boulder, die von der Hallenkarte stammen, dort als "erledigt"
  // markieren – einmal pro Boulder und Gerät, still im Hintergrund.
  useGymTickSync({ sessionId, userId, boulders, myResults: mine })

  // Nur die Grade/Farben als Filter-Optionen anbieten, die in der Session vorkommen –
  // in der Reihenfolge der zentralen Quellen (difficulty.ts / colors.ts).
  const availableDifficulties = useMemo(() => {
    const present = new Set(boulders.map((b) => b.difficulty).filter((d): d is number => d != null))
    return DIFFICULTIES.filter((d) => present.has(d.code))
  }, [boulders])
  const availableColors = useMemo(() => {
    const present = new Set(boulders.map((b) => b.color).filter((c): c is string => c != null))
    return BOULDER_COLORS.filter((c) => present.has(c.name))
  }, [boulders])

  // Aktiven Filter zurücksetzen, sobald seine Option nicht mehr vorkommt
  // (Boulder gelöscht/umgestuft) – verhindert eine leere Liste ohne sichtbaren Grund.
  useEffect(() => {
    if (
      filterDifficulty != null &&
      !availableDifficulties.some((d) => d.code === filterDifficulty)
    ) {
      setFilterDifficulty(null)
    }
  }, [filterDifficulty, availableDifficulties])
  useEffect(() => {
    if (filterColor != null && !availableColors.some((c) => c.name === filterColor)) {
      setFilterColor(null)
    }
  }, [filterColor, availableColors])

  // Sichtbare Boulder nach Grad-/Farb-Auswahl und Filter "erledigte ausblenden".
  // "Erledigt" entscheidet isResultDone: normal Flash/Top, bei einem Versuch pro Boulder
  // („Nur Flash“) auch ein Nope.
  const gameModeValue = session?.game_mode ?? 'standard'
  const visibleBoulders = useMemo(() => {
    return boulders.filter((b) => {
      if (hideDone && isResultDone(mine.get(b.id)?.status, { gameMode: gameModeValue })) {
        return false
      }
      if (filterDifficulty != null && b.difficulty !== filterDifficulty) return false
      if (filterColor != null && b.color !== filterColor) return false
      return true
    })
  }, [boulders, filterDifficulty, filterColor, hideDone, mine, gameModeValue])
  const filtering = filterDifficulty != null || filterColor != null || hideDone
  const resetFilters = useCallback(() => {
    setFilterDifficulty(null)
    setFilterColor(null)
    setHideDone(false)
  }, [])

  // Zu einem Boulder springen (aus der Spieler-Detailansicht der Ranglisten-Seite oder von
  // der Karte): Filter zurücksetzen (sonst ist der Boulder evtl. ausgeblendet und nicht im
  // DOM), dann markieren.
  const goToBoulder = useCallback(
    (boulderId: string) => {
      resetFilters()
      setHighlightBoulderId(boulderId)
    },
    [resetFilters],
  )

  useEffect(() => {
    const gymBoulderId = returnToGymBoulder ?? mapReturnGymBoulder
    if (!gymBoulderId || boulders.length === 0) return
    const target = boulders.find((b) => b.gym_boulder_id === gymBoulderId)
    // Parameter bzw. Übergabe in jedem Fall verbrauchen, sonst springt ein Reload oder
    // der nächste Besuch erneut dorthin.
    if (returnToGymBoulder) setSearchParams({}, { replace: true })
    if (mapReturnGymBoulder) {
      clearMapReturn()
      setMapReturnGymBoulder(null)
    }
    if (target) goToBoulder(target.id)
  }, [returnToGymBoulder, mapReturnGymBoulder, boulders, goToBoulder, setSearchParams])

  useEffect(() => {
    if (!returnToBoulderId || boulders.length === 0) return
    const exists = boulders.some((b) => b.id === returnToBoulderId)
    // State in jedem Fall leeren, sonst springt ein erneutes Rendern wieder dorthin.
    navigate(location.pathname, { replace: true, state: null })
    if (exists) goToBoulder(returnToBoulderId)
  }, [returnToBoulderId, boulders, goToBoulder, navigate, location.pathname])

  // Erst zeigen, wenn die Challenge geladen ist – sonst liefe der Toast unter „Lädt …“ ab.
  const sessionLoaded = session != null
  useEffect(() => {
    if (!routeNotice || !sessionLoaded) return
    setSaveError(routeNotice)
    navigate(location.pathname, { replace: true, state: null })
  }, [routeNotice, sessionLoaded, navigate, location.pathname])

  // Nach dem Anspringen zum Boulder scrollen und das Aufleuchten nach der Animation wieder
  // zurücknehmen (damit die animate-bump-Klasse beim nächsten Mal erneut auslösen kann).
  useEffect(() => {
    if (!highlightBoulderId) return
    const raf = requestAnimationFrame(() => {
      // Sofort (ohne Smooth-Scroll) auf die richtige Höhe – das Hinunterscrollen war anstrengend.
      document
        .getElementById(`boulder-card-${highlightBoulderId}`)
        ?.scrollIntoView({ block: 'center' })
    })
    const t = setTimeout(() => setHighlightBoulderId(null), 1200)
    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(t)
    }
  }, [highlightBoulderId])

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
  const scoring = scoringFromSession(session)
  // Eigenschaften des Modus aus dem Katalog – statt Abfragen auf einzelne Modus-Werte.
  const gameMode = gameModeInfo(scoring.gameMode)
  const sharedScoring = session.shared_scoring
  // Host und noch dabei (ab Migration 0026 auch serverseitig so). Ohne aktive Teilnahme
  // erscheint ohnehin unten das Beitrittsformular.
  const isHost = isSessionHost(session, userId, myParticipant)
  const showOthers = sharedScoring && !hideOthers
  // Beenden: Host oder – bei shared_control – jeder. Wieder öffnen und Löschen: nur der Host.
  const canControl = canControlSession(session, userId, myParticipant)
  const canReopen = canReopenSession(session, userId, myParticipant)
  const canDelete = canDeleteSession(session, userId, myParticipant)
  // Gesperrte Eingabe nach Spielende; der Server lehnt Änderungen ohnehin ab (BCEND).
  const lockedReason = ended ? 'Die Challenge ist beendet.' : undefined
  // Die Karte erkennt daran, dass sie per navigate(-1) hierher zurück darf (MAP-06).
  const mapNavState: MapNavState = { fromSession: session.id }

  // Noch nicht beigetreten (z.B. über geteilten Link geöffnet) oder verlassen -> Name abfragen.
  if (!myParticipant) {
    const sessionIdForJoin = session.id
    return (
      <SessionJoinForm
        key={session.id}
        sessionName={session.name}
        formerName={myFormerParticipant?.display_name ?? null}
        onJoin={async (name) => {
          if (!userId) throw new Error('Nicht angemeldet – bitte die App neu laden.')
          await joinSession(sessionIdForJoin, userId, name)
          refresh()
        }}
      />
    )
  }

  async function handleSaveResult(
    boulder: Boulder,
    participantId: string,
    status: ResultStatus,
    attempts: number,
  ) {
    if (!myParticipant) return
    try {
      await upsertResult({
        sessionId: session!.id,
        boulderId: boulder.id,
        participantId,
        status,
        attempts,
        scoring,
        // Im Multiplikator-Modus der Punkte-Faktor; Boulder der Woche zählt doppelt.
        difficulty: boulder.difficulty,
        weekBonus: boulder.week_bonus,
      })
      refresh()
    } catch (err) {
      console.error('Ergebnis speichern fehlgeschlagen', err)
      // Nutzer informieren (z.B. schlechtes WLAN in der Halle). Den Editor setzt der Fehler
      // selbst zurück (er wird unten weitergeworfen); refresh() holt den echten DB-Stand.
      const reason = errorMessage(err, '')
      setSaveError(
        isSessionEndedError(err)
          ? 'Die Challenge ist beendet – Ergebnisse lassen sich nicht mehr ändern.'
          : reason
            ? `Nicht gespeichert: ${reason}`
            : 'Ergebnis konnte nicht gespeichert werden – bitte erneut versuchen.',
      )
      refresh()
      throw err
    }
  }

  // Beide Hinzufügen-Knöpfe öffnen erst die Quellenwahl: selbst anlegen oder vom
  // Lageplan holen. Der zweite Weg führt auf die Karte im Auswahlmodus für genau
  // diese Challenge.
  function openAddBoulder() {
    if (ended) return
    setAddSourceOpen(true)
  }

  function openManualBoulder() {
    setAddSourceOpen(false)
    setEditingBoulder(null)
    setDialogOpen(true)
  }

  function openEditBoulder(b: Boulder) {
    setEditingBoulder(b)
    setDialogOpen(true)
  }

  function closeBoulderDialog() {
    setDialogOpen(false)
    setEditingBoulder(null)
  }

  async function handleSubmitBoulder(values: BoulderFormValues) {
    if (!userId) throw new Error('Nicht angemeldet – bitte die App neu laden.')
    const { difficulty, color, image, removeImage } = values
    // Reihenfolge (UI-11, CS-12): erst das neue Foto hochladen, dann den Boulder schreiben, erst
    // danach das alte Foto löschen. Scheitert das Schreiben, wird das neue Foto wieder entfernt
    // – sonst zeigte der Boulder auf ein gelöschtes Bild, und das neue läge verwaist im Bucket.
    const uploaded = image ? await uploadBoulderImage(image, userId) : null
    try {
      if (editingBoulder) {
        // Bearbeiten: Bild ggf. ersetzen/entfernen, sonst vorhandenes behalten.
        const oldPath = editingBoulder.image_path
        const imagePath = uploaded ?? (removeImage ? null : oldPath)
        // Im Multiplikator-Modus rechnet ein DB-Trigger die Punkte bei Grad-Änderung neu.
        await updateBoulder({ boulderId: editingBoulder.id, difficulty, color, imagePath })
        // Altes Bild best-effort aufräumen (fremde Fotos lässt die Storage-Policy stehen).
        if (oldPath && oldPath !== imagePath) await deleteBoulderImage(oldPath)
      } else {
        // Anlegen: Bild zuerst hochladen (verkleinert), damit der Pfad direkt am Boulder hängt.
        await addBoulder({
          sessionId: session!.id,
          userId,
          difficulty,
          color,
          imagePath: uploaded,
        })
      }
    } catch (err) {
      await deleteBoulderImage(uploaded)
      throw err
    }
    refresh()
  }

  // Neue Boulder-Reihenfolge speichern (nur Host, atomar via RPC – siehe 0014).
  // Fehler wandern zum Dialog (Inline-Anzeige, Dialog bleibt offen).
  async function handleReorder(orderedIds: string[]) {
    await reorderBoulders(session!.id, orderedIds)
    refresh()
  }

  async function handleDeleteBoulder() {
    if (!editingBoulder) return
    const b = editingBoulder
    await deleteBoulder(b.id)
    // Bild best-effort aufräumen (Storage hängt nicht am DB-Cascade).
    await deleteBoulderImage(b.image_path)
    refresh()
  }

  async function handleLeave() {
    if (!myParticipant) return
    const confirmed = window.confirm(leaveConfirmText(isHost, session!.shared_control))
    if (!confirmed) return
    try {
      await leaveSession(myParticipant.id)
      forgetSession(session!.id)
      navigate('/')
    } catch (err) {
      console.error('Challenge verlassen fehlgeschlagen', err)
      alert(errorMessage(err, 'Verlassen fehlgeschlagen.'))
    }
  }

  async function handleSetEnded(end: boolean) {
    if (end) {
      const confirmed = window.confirm(
        canReopen
          ? 'Challenge beenden? Danach lassen sich keine Ergebnisse mehr eintragen – der Endstand steht fest. Du kannst sie später wieder öffnen.'
          : 'Challenge beenden? Danach lassen sich keine Ergebnisse mehr eintragen – der Endstand steht fest. Wieder öffnen kann sie nur der Host.',
      )
      if (!confirmed) return
    }
    try {
      await setSessionEnd(session!.id, end)
      refresh()
    } catch (err) {
      console.error('Challenge beenden/öffnen fehlgeschlagen', err)
      alert(errorMessage(err, 'Das hat nicht geklappt.'))
    }
  }

  async function handleDelete() {
    const confirmed = window.confirm(
      'Challenge wirklich beenden und löschen? Alle Boulder und Ergebnisse gehen unwiderruflich verloren.',
    )
    if (!confirmed) return
    try {
      await deleteSession(session!.id)
      forgetSession(session!.id)
      navigate('/')
    } catch (err) {
      console.error('Challenge löschen fehlgeschlagen', err)
      alert(errorMessage(err, 'Löschen fehlgeschlagen.'))
    }
  }

  return (
    <div className="animate-screen-in mx-auto flex min-h-full max-w-md flex-col px-5 pb-11 pt-14">
      <div className="mb-3.5 flex items-center justify-between">
        <Link
          to="/"
          className="hit inline-flex items-center gap-0.5 text-[15px] font-semibold text-muted hover:text-ink"
        >
          <ChevronLeft className="text-[18px]" />
          Übersicht
        </Link>
        <div className="flex items-center gap-3">
          <button
            className="hit text-[15px] font-semibold text-muted hover:text-ink"
            onClick={handleLeave}
          >
            Verlassen
          </button>
          <button
            type="button"
            className="hit flex h-8 w-8 items-center justify-center rounded-[9px] text-muted transition hover:bg-surface-2 hover:text-ink"
            onClick={() => setMenuOpen(true)}
            aria-label="Weitere Aktionen"
            title="Weitere Aktionen"
          >
            <More className="text-[20px]" />
          </button>
        </div>
      </div>

      <h1 className="mb-4 font-display text-[34px] font-extrabold leading-none tracking-[-0.025em]">
        {session.name}
      </h1>

      {ended && (
        <div className="card mb-4 !p-0">
          <div className="flex items-center justify-between gap-3 border-b border-border px-[14px] py-3">
            <div className="flex min-w-0 items-center gap-2">
              <Flag className="shrink-0 text-[17px] text-accent-text" />
              <div className="min-w-0">
                <div className="font-display text-[15px] font-bold">Challenge beendet</div>
                {session.ends_at && (
                  <div className="text-[12px] text-muted">
                    {new Date(session.ends_at).toLocaleString('de-DE', {
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                )}
              </div>
            </div>
            {canReopen && (
              <button
                type="button"
                className="hit shrink-0 text-[13px] font-bold text-accent-text"
                onClick={() => handleSetEnded(false)}
              >
                Wieder öffnen
              </button>
            )}
          </div>
          <div className="px-[14px] pb-3 pt-2.5">
            <div className="section-label mb-2">Endstand</div>
            {podium.length === 0 ? (
              <p className="text-[13px] text-muted">Keine Ergebnisse.</p>
            ) : (
              <ol className="flex flex-col gap-1.5">
                {podium.map((row) => (
                  <li
                    key={row.participant.id}
                    className={`flex items-center gap-3 ${row.inactive ? 'opacity-50' : ''}`}
                  >
                    <RankMedal rank={row.rank} />
                    <span className="min-w-0 flex-1 truncate font-display text-[15px] font-bold">
                      {row.participant.display_name}
                    </span>
                    <span className="font-num text-[18px] font-bold tabular-nums">{row.score}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}

      {!ended && (
        <div className="mb-4">
          <ShareSession code={session.join_code} />
        </div>
      )}

      <div className="mb-[22px] flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] leading-relaxed text-muted">
        {!isDefaultGameMode(scoring.gameMode) && (
          <>
            <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 font-semibold text-accent-text">
              <span className="text-[13px]">{GAME_MODE_ICONS[gameMode.value]}</span>
              {gameMode.title}
            </span>
            <span className="text-faint">·</span>
          </>
        )}
        {scoring.mode === 'multiplier' && (
          <>
            <span className="font-num font-bold text-accent-text">×Grad</span>
            <span className="text-faint">·</span>
          </>
        )}
        <span className="inline-flex items-center gap-1">
          <Bolt className="text-[14px] text-accent-text" />
          {scoring.flashPoints} Flash
        </span>
        <span className="text-faint">·</span>
        {gameMode.scoresTop ? (
          <span className="inline-flex items-center gap-1">
            <Check className="text-[14px] text-ok" />
            {scoring.topPoints} Top
          </span>
        ) : gameMode.singleAttempt ? (
          <span>1 Versuch pro Boulder</span>
        ) : (
          <span>Top zählt 0</span>
        )}
        {gameMode.usesMisses && (
          <>
            <span className="text-faint">·</span>
            <span>−{scoring.attemptCost}/Fehlversuch</span>
            <span className="text-faint">·</span>
            <span className="font-semibold text-ok">{PENALTY_LABELS[scoring.penaltyMode]}</span>
          </>
        )}
      </div>

      <div className="mb-[26px]">
        <LeaderboardSummary
          rows={scored.rows}
          currentUserId={userId}
          onOpen={() => navigate(`/s/${sessionId}/rangliste`)}
        />
      </div>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="section-label">
            Boulder (
            {filtering ? `${visibleBoulders.length} / ${boulders.length}` : boulders.length})
          </h2>
          {!ended && (
            <button
              className="hit flex items-center gap-1 text-[12px] font-bold text-accent-text"
              onClick={openAddBoulder}
            >
              <Plus className="text-[15px]" />
              Hinzufügen
            </button>
          )}
        </div>

        {boulders.length > 0 && (
          <div className="flex flex-col gap-3">
            {availableDifficulties.length > 0 && (
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-display text-[13px] font-semibold text-muted">Grad</span>
                  {filtering && (
                    <button
                      type="button"
                      className="hit text-[13px] font-semibold text-accent-text"
                      onClick={resetFilters}
                    >
                      Zurücksetzen
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-3">
                  {availableDifficulties.map((d) => {
                    const selected = filterDifficulty === d.code
                    return (
                      <button
                        key={d.code}
                        type="button"
                        onClick={() => setFilterDifficulty(selected ? null : d.code)}
                        aria-pressed={selected}
                        aria-label={
                          d.label === '?' || d.label === '!'
                            ? `Schwierigkeit ${d.label}`
                            : `Grad ${d.label}`
                        }
                        className={`hit flex h-8 w-8 items-center justify-center rounded-lg border font-num text-[14px] font-bold transition active:scale-90 ${
                          selected
                            ? 'border-accent bg-accent text-accent-ink'
                            : 'border-border-strong bg-surface-2 text-ink'
                        }`}
                      >
                        {d.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {availableColors.length > 0 && (
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-display text-[13px] font-semibold text-muted">Farbe</span>
                  {filtering && availableDifficulties.length === 0 && (
                    <button
                      type="button"
                      className="hit text-[13px] font-semibold text-accent-text"
                      onClick={resetFilters}
                    >
                      Zurücksetzen
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-4">
                  {availableColors.map((c) => {
                    const selected = filterColor === c.name
                    return (
                      <button
                        key={c.name}
                        type="button"
                        onClick={() => setFilterColor(selected ? null : c.name)}
                        title={c.name}
                        aria-label={c.name}
                        aria-pressed={selected}
                        className={`hit h-7 w-7 rounded-full transition active:scale-90 ${
                          selected
                            ? 'scale-110 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.14),0_0_0_2px_var(--surface),0_0_0_4px_var(--accent)]'
                            : 'shadow-[inset_0_0_0_1px_rgba(0,0,0,0.14)]'
                        }`}
                        style={{ background: colorSwatch(c.name) }}
                      />
                    )
                  })}
                </div>
              </div>
            )}

            <button
              type="button"
              className={`chip hit flex-row items-center justify-center gap-2 py-2.5 text-[13px] font-semibold ${hideDone ? 'is-active' : ''}`}
              onClick={() => setHideDone((v) => !v)}
              aria-pressed={hideDone}
            >
              {hideDone && <Check className="text-[15px]" />}
              Erledigte ausblenden
            </button>

            {sharedScoring && (
              <button
                type="button"
                className={`chip hit flex-row items-center justify-center gap-2 py-2.5 text-[13px] font-semibold ${hideOthers ? 'is-active' : ''}`}
                onClick={toggleHideOthers}
                aria-pressed={hideOthers}
              >
                {hideOthers && <Check className="text-[15px]" />}
                Andere ausblenden
              </button>
            )}
          </div>
        )}

        {visibleBoulders.map((b) => {
          return (
            <BoulderCard
              key={b.id}
              boulder={b}
              fallbackImagePath={
                b.gym_boulder_id ? (gymByBoulder.get(b.gym_boulder_id)?.image_path ?? null) : null
              }
              gymPosition={
                b.gym_boulder_id
                  ? (() => {
                      const g = gymByBoulder.get(b.gym_boulder_id)
                      return g ? { x: g.x, y: g.y } : null
                    })()
                  : null
              }
              onOpenMap={
                b.gym_boulder_id
                  ? () =>
                      navigate(`/karte?session=${session.id}&boulder=${b.gym_boulder_id}`, {
                        state: mapNavState,
                      })
                  : undefined
              }
              myResult={mine.get(b.id)}
              scoring={scoring}
              onSaveResult={(status, attempts) =>
                handleSaveResult(b, myParticipant.id, status, attempts)
              }
              onEdit={ended ? undefined : () => openEditBoulder(b)}
              onOpenRanking={() => setRankingBoulder(b)}
              highlight={b.id === highlightBoulderId}
              participants={activeParticipants}
              resultsByParticipant={byBoulderParticipant.get(b.id)}
              myParticipantId={myParticipant.id}
              showOthers={showOthers}
              onSaveResultFor={(participantId, status, attempts) =>
                handleSaveResult(b, participantId, status, attempts)
              }
              lockedReason={lockedReason}
            />
          )
        })}

        {boulders.length > 0 && visibleBoulders.length === 0 && (
          <p className="px-0.5 py-2 text-[14px] text-muted">Keine Boulder passen zum Filter.</p>
        )}

        {!ended && (
          <button
            className="flex w-full items-center justify-center gap-2 rounded-card border-[1.5px] border-dashed border-border-strong bg-transparent p-[15px] font-display text-[15px] font-bold text-muted transition hover:border-accent hover:text-accent-text"
            onClick={openAddBoulder}
          >
            <Plus className="text-[18px]" />
            Boulder hinzufügen
          </button>
        )}
      </section>

      <AddBoulderDialog
        open={dialogOpen}
        onClose={closeBoulderDialog}
        onSubmit={handleSubmitBoulder}
        onDelete={editingBoulder ? handleDeleteBoulder : undefined}
        boulder={editingBoulder}
        requireDifficulty={scoring.mode === 'multiplier' || gameMode.requiresDifficulty}
      />

      {addSourceOpen && !ended && (
        <div className="sheet-scrim" onClick={() => setAddSourceOpen(false)}>
          <div
            ref={addSourceRef}
            className="sheet outline-none"
            role="dialog"
            aria-modal="true"
            aria-labelledby={addSourceTitleId}
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-grip" />
            <h2
              id={addSourceTitleId}
              className="font-display text-[21px] font-extrabold tracking-[-0.02em]"
            >
              Boulder hinzufügen
            </h2>
            <button
              type="button"
              className="mt-[18px] flex w-full items-center gap-2.5 rounded-btn px-1 py-3.5 text-[16px] font-semibold transition hover:bg-surface-2"
              onClick={openManualBoulder}
            >
              <Plus className="text-[20px]" />
              Selbst anlegen
            </button>
            <button
              type="button"
              className="flex w-full items-center gap-2.5 rounded-btn px-1 py-3.5 text-[16px] font-semibold transition hover:bg-surface-2"
              onClick={() => {
                setAddSourceOpen(false)
                navigate(`/karte?session=${session.id}&pick=1`, { state: mapNavState })
              }}
            >
              <Plan className="text-[20px]" />
              Vom Lageplan
            </button>
            <button
              type="button"
              className="btn-secondary mt-1 w-full"
              onClick={() => setAddSourceOpen(false)}
            >
              Abbrechen
            </button>
          </div>
        </div>
      )}

      {menuOpen && (
        <div className="sheet-scrim" onClick={closeMenu}>
          <div
            ref={menuRef}
            className="sheet outline-none"
            role="dialog"
            aria-modal="true"
            aria-labelledby={menuTitleId}
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-grip" />
            <h2 id={menuTitleId} className="sr-only">
              Weitere Aktionen
            </h2>
            {isHost && (
              <button
                type="button"
                className="flex w-full items-center gap-2.5 rounded-btn px-1 py-3.5 text-[16px] font-semibold transition hover:bg-surface-2"
                onClick={() => {
                  closeMenu()
                  setSettingsOpen(true)
                }}
              >
                <Edit className="text-[20px]" />
                Einstellungen bearbeiten
              </button>
            )}
            <button
              type="button"
              className="flex w-full items-center gap-2.5 rounded-btn px-1 py-3.5 text-[16px] font-semibold transition hover:bg-surface-2"
              onClick={() => {
                closeMenu()
                navigate(`/karte?session=${session.id}`, { state: mapNavState })
              }}
            >
              <Plan className="text-[20px]" />
              Auf der Karte zeigen
            </button>
            {(ended ? canReopen : canControl) && (
              <button
                type="button"
                className="flex w-full items-center gap-2.5 rounded-btn px-1 py-3.5 text-[16px] font-semibold transition hover:bg-surface-2"
                onClick={() => {
                  closeMenu()
                  handleSetEnded(!ended)
                }}
              >
                <Flag className="text-[20px]" />
                {ended ? 'Challenge wieder öffnen' : 'Challenge beenden'}
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                className="flex w-full items-center gap-2.5 rounded-btn px-1 py-3.5 text-[16px] font-semibold text-bad transition hover:bg-surface-2"
                onClick={() => {
                  closeMenu()
                  handleDelete()
                }}
              >
                <Trash className="text-[20px]" />
                Challenge löschen
              </button>
            )}
            <button type="button" className="btn-secondary mt-1 w-full" onClick={closeMenu}>
              Abbrechen
            </button>
          </div>
        </div>
      )}

      {settingsOpen && isHost && (
        <EditSessionDialog
          session={session}
          boulders={boulders}
          results={results}
          onClose={() => setSettingsOpen(false)}
          onSaved={() => {
            setSettingsOpen(false)
            refresh()
          }}
          onReorderBoulders={() => {
            // Einstellungs-Sheet schließen, Sortier-Sheet öffnen (kein Stacking).
            setSettingsOpen(false)
            setReorderOpen(true)
          }}
        />
      )}

      {isHost && !ended && (
        <ReorderBouldersDialog
          open={reorderOpen}
          boulders={boulders}
          onClose={() => setReorderOpen(false)}
          onSave={handleReorder}
        />
      )}

      {rankingBoulder && (
        <BoulderRanking
          boulder={rankingBoulder}
          participants={orderedParticipants}
          resultsByParticipant={byBoulderParticipant.get(rankingBoulder.id)}
          pointsByResult={scored.pointsByResult}
          currentUserId={userId}
          showAttempts={countsAttempts(scoring)}
          onClose={() => setRankingBoulder(null)}
        />
      )}

      {saveError && (
        <div className="fixed inset-x-0 bottom-5 z-[70] flex justify-center px-5">
          <div
            role="alert"
            className="flex max-w-md items-center gap-2 rounded-btn border border-bad/40 bg-bad-soft px-4 py-3 text-[14px] font-semibold text-bad shadow-lg"
            onClick={() => setSaveError(null)}
          >
            {saveError}
          </div>
        </div>
      )}
    </div>
  )
}
