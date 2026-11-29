import { useEffect, useState, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { getGymBySlug, listGymBoulders, listMyGymTicks } from '../lib/api'
import type { Gym, GymBoulder, GymTick } from '../types'
import { errorMessage } from '../lib/errors'

interface GymData {
  gym: Gym | null
  boulders: GymBoulder[]
  ticks: GymTick[]
  loading: boolean
  error: string | null
  notFound: boolean
  // Alles sofort neu laden (nach eigenen Änderungen am Katalog).
  refresh: () => void
  // Nur die eigenen Marken neu laden (nach „erledigt“/„Projekt“, MAP-24).
  refreshTicks: () => void
  // Nach gescheitertem Laden: erneut versuchen, mit Ladeanzeige (Knopf im Fehlerbanner).
  retry: () => void
}

type Table = 'gym' | 'boulders' | 'ticks'
const TABLES: Table[] = ['gym', 'boulders', 'ticks']

// Wie in useRealtimeSession: Realtime-Ereignisse kurz sammeln, höchstens MAX_WAIT lang.
const DEBOUNCE_MS = 150
const MAX_WAIT_MS = 500
// Nachladen beim Aufwachen/Reconnect höchstens so oft.
const WAKE_THROTTLE_MS = 2000

/**
 * Lädt die Halle mitsamt Boulder-Katalog und den eigenen Marken und hält den
 * Katalog via Supabase-Realtime aktuell – gleiches Re-Fetch-Muster wie
 * useRealtimeSession (bei jeder Änderung die betroffene Tabelle komplett neu
 * laden; einfach und robust für diese Größenordnung).
 *
 * Robustheit (MAP-07, CS-11 – Muster aus useRealtimeSession):
 *  - Ein Anfragezähler je Tabelle verwirft Antworten, die von einer neueren Anfrage
 *    überholt wurden (sonst zeigte eine späte Antwort kurz die alte Position).
 *  - Nach Bildschirm-aus / Tab-Wechsel, nach Netz-Rückkehr und nach jedem
 *    (Re-)Subscribe wird alles neu geladen (gedrosselt) – Realtime liefert verpasste
 *    Ereignisse nicht nach. Diese Auslöser hängen bewusst NICHT an der geladenen Halle:
 *    scheitert schon das erste Laden (Flugmodus), holt die Rückkehr des Netzes sie nach.
 *  - Ein erfolgreiches Laden räumt den Fehler ab. Gemeldet werden Fehler nur, solange
 *    noch nichts geladen ist; Nachladen im Hintergrund scheitert still.
 *
 * Bewusst KEIN Abo auf gym_ticks: ohne Accounts ist jedes Gerät ein eigener
 * Nutzer, es gibt also keinen zweiten Client, der die eigenen Marken ändern
 * könnte. Marken-Änderungen aktualisiert der Screen optimistisch und lädt danach
 * nur die Marken nach (refreshTicks).
 */
export function useRealtimeGym(slug: string, userId: string | undefined): GymData {
  const [gym, setGym] = useState<Gym | null>(null)
  const [boulders, setBoulders] = useState<GymBoulder[]>([])
  const [ticks, setTicks] = useState<GymTick[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notFound, setNotFound] = useState(false)

  // Aktuelle Eingaben – späte Antworten zu einem anderen Stand werden verworfen.
  const activeKey = useRef(`${slug}|${userId ?? ''}`)
  activeKey.current = `${slug}|${userId ?? ''}`
  const slugRef = useRef(slug)
  slugRef.current = slug
  const userIdRef = useRef(userId)
  userIdRef.current = userId
  const gymIdRef = useRef<string | undefined>(undefined)
  const seq = useRef<Record<Table, number>>({ gym: 0, boulders: 0, ticks: 0 })
  const lastFullLoad = useRef(0)

  const loadAll = useCallback(async (report: boolean) => {
    const sl = slugRef.current
    const uid = userIdRef.current
    if (!uid) return
    const k = `${sl}|${uid}`
    lastFullLoad.current = Date.now()
    // Alle Zähler erhöhen: eine laufende Einzel-Anfrage ist damit veraltet, und dieses
    // Gesamt-Laden darf auch keine frischere Einzel-Antwort überschreiben.
    const n = { ...seq.current }
    for (const t of TABLES) n[t] = ++seq.current[t]
    const fresh = (t: Table) => activeKey.current === k && seq.current[t] === n[t]
    try {
      const g = await getGymBySlug(sl)
      if (activeKey.current !== k) return
      if (!g) {
        setNotFound(true)
        setLoading(false)
        return
      }
      const [b, t] = await Promise.all([listGymBoulders(g.id), listMyGymTicks(uid)])
      if (fresh('gym')) {
        gymIdRef.current = g.id
        setGym(g)
      }
      if (fresh('boulders')) setBoulders(b)
      if (fresh('ticks')) setTicks(t)
      // Nur das jüngste Gesamt-Laden setzt den Lade- und Fehlerzustand – eine überholte
      // Antwort darf weder ein Banner zeigen noch eines wegnehmen.
      if (fresh('gym')) {
        setNotFound(false)
        setError(null)
        setLoading(false)
      }
    } catch (err) {
      if (!fresh('gym')) return
      // Hintergrund-Nachladen über einer schon geladenen Karte scheitert still – das
      // nächste Ereignis bzw. Aufwachen versucht es wieder.
      if (report || gymIdRef.current == null) {
        setError(errorMessage(err, 'Laden fehlgeschlagen.'))
      }
      setLoading(false)
    }
  }, [])

  // Eine Tabelle neu laden; verwirft die Antwort, wenn inzwischen eine neuere Anfrage
  // für dieselbe Tabelle unterwegs ist.
  const loadTable = useCallback(async (table: 'boulders' | 'ticks') => {
    const k = activeKey.current
    const n = ++seq.current[table]
    const fresh = () => activeKey.current === k && seq.current[table] === n
    try {
      if (table === 'boulders') {
        const id = gymIdRef.current
        if (!id) return
        const b = await listGymBoulders(id)
        if (fresh()) setBoulders(b)
      } else {
        const uid = userIdRef.current
        if (!uid) return
        const t = await listMyGymTicks(uid)
        if (fresh()) setTicks(t)
      }
    } catch {
      /* Hintergrund-Nachladen: beim nächsten Ereignis / Aufwachen wieder */
    }
  }, [])

  // Nach eigenen Mutationen sofort (ohne Drossel) neu laden.
  const refresh = useCallback(() => void loadAll(false), [loadAll])
  const refreshTicks = useCallback(() => void loadTable('ticks'), [loadTable])
  const retry = useCallback(() => {
    setError(null)
    setLoading(true)
    void loadAll(true)
  }, [loadAll])

  // Gedrosseltes Komplett-Nachladen (Aufwachen, Netz zurück, Re-Subscribe).
  const wake = useCallback(() => {
    if (Date.now() - lastFullLoad.current < WAKE_THROTTLE_MS) return
    void loadAll(false)
  }, [loadAll])

  // Erstes Laden.
  useEffect(() => {
    if (!userId) return
    void loadAll(true)
  }, [slug, userId, loadAll])

  // Aufwachen und Netz-Rückkehr – unabhängig davon, ob die Halle schon geladen ist.
  useEffect(() => {
    if (!userId) return
    function onVisible() {
      if (document.visibilityState === 'visible') wake()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', wake)
    window.addEventListener('pageshow', wake)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', wake)
      window.removeEventListener('pageshow', wake)
    }
  }, [slug, userId, wake])

  // Realtime: Änderungen am Katalog (durch den Bearbeitungsmodus eines anderen
  // Geräts) sollen auf allen Karten sofort ankommen.
  const gymId = gym?.id
  useEffect(() => {
    if (!gymId) return

    let pending: { timer: ReturnType<typeof setTimeout>; firstAt: number } | null = null
    function schedule() {
      const now = Date.now()
      if (pending) clearTimeout(pending.timer)
      const firstAt = pending?.firstAt ?? now
      const delay = Math.max(0, Math.min(DEBOUNCE_MS, firstAt + MAX_WAIT_MS - now))
      const timer = setTimeout(() => {
        pending = null
        void loadTable('boulders')
      }, delay)
      pending = { timer, firstAt }
    }

    const channel = supabase
      .channel(`gym:${gymId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'gym_boulders', filter: `gym_id=eq.${gymId}` },
        schedule,
      )
      // SUBSCRIBED kommt beim ersten Beitritt und nach jedem automatischen Rejoin –
      // dazwischen verpasste Ereignisse werden nicht nachgeliefert, darum neu laden.
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') wake()
      })

    return () => {
      if (pending) clearTimeout(pending.timer)
      supabase.removeChannel(channel)
    }
  }, [gymId, loadTable, wake])

  return { gym, boulders, ticks, loading, error, notFound, refresh, refreshTicks, retry }
}
