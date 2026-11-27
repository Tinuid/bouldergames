# Audit Bahn 2 – Client↔Server & Datenfluss

Stand: 14.11.2026, `main` @ `92c287a`, Version 1.29.0. Nur statisch geprüft (Code + Migrationsdateien, keine Live-DB).
Vorgehen: 4 parallele Finder (Spiegel Client↔SQL, Nebenläufigkeit/Realtime, Fehlerbehandlung/Auth/Bilder,
Punkte-/Ranglistenlogik), danach je Fund ein bis zwei unabhängige Skeptiker. 25 Agenten, 33 Rohfunde, 3 widerlegt,
danach von Hand dedupliziert und gegengelesen. **Kappung:** Je Finder wurden höchstens 3 Funde ab „mittel“ einzeln
geprüft; drei weitere liefen in der gesammelten Prüfung (Grad-Race aus der Nebenläufigkeits-Bahn = in CS-02 aufgegangen,
`useRealtimeGym` = CS-11, Beitreten ohne catch = CS-10 – Letzteren habe ich am Code selbst nachgelesen).

## 1. Kurzurteil

Der Datenzugriff ist für ein per Vibe Coding gewachsenes Projekt bemerkenswert diszipliniert: alle Queries liegen in
`api.ts`, jeder Supabase-Aufruf prüft `error`, die Punkte-Neuberechnung ist ein echtes Compare-and-set, und die
Spiegel zwischen TypeScript und SQL (RPC-Signaturen, Nullbarkeiten, CHECK-Vokabulare, BCEND) stimmen heute
vollständig. Es gibt **keinen kritischen und keinen hohen Fund**. Vier Funde starteten als „hoch“, alle Skeptiker stuften
sie einstimmig auf „mittel“ herab, weil sie ein seltenes Zusammentreffen brauchen. Die realen Schwächen liegen an den
**Rändern**: Teilfehler (Regeln gespeichert, Neuberechnung nicht; Foto gelöscht, Update nicht), optimistischer
UI-Zustand, der nach einem Fehler nicht zurückgesetzt wird, ein Grad, der aus veraltetem React-State in die Punkte
wandert, und ein Fehlerformat (PostgREST liefert Plain Objects), das die halbe Fehleranzeige der App auf Ersatztexte
reduziert. Drei Funde (CS-01, CS-02, CS-03) enden alle in dauerhaft falschen `results.points` – sie heilen sich mit
**einem** gemeinsamen Mittel: einem expliziten „Punkte neu berechnen“-Weg für den Host. **Zeitkritisch ist nur CS-03**
(Deploy-Fenster von 1.29.0 heute): die Prüfabfrage bald ausführen.

**Stärken**
- `set_result_points` (0022): Abgleich auf status/attempts/Grad, schreibt nur echte Änderungen (kein Realtime-Sturm),
  Session-Bindung trotz `security definer`, meldet nicht aktualisierte IDs zurück.
- `useRealtimeSession`: Anfragezähler je Tabelle + `activeId` verwerfen überholte Antworten sauber; `loadAll` erhöht alle
  Zähler; Debounce mit Höchstwartezeit; Cleanup räumt Timer, Listener und Kanal vollständig ab.
- `week_bonus` nur serverseitig per Trigger als Schnappschuss, danach eingefroren – der Rescale kürzt den Faktor 2 korrekt heraus.
- Spiegel Client↔SQL geprüft und deckungsgleich: alle RPC-Signaturen in `api.ts`, Nullbarkeit/Defaults in `types.ts`,
  CHECKs für `game_mode`/`scoring_mode`/`penalty_mode`/`status`/`gym_ticks.state`/Bereiche, `isSessionEndedError`
  (prüft per `.code`, funktioniert darum auch mit Plain-Object-Fehlern). `areas.test.ts` liest die Migration per `?raw` –
  vorbildliches Muster.
- Rangliste zentral in `scoreSession`; außerhalb von `leaderboard.ts` wird `results.points` nirgends summiert (per grep
  bestätigt); `difficulty` und `weekBonus` laufen an allen Schreibpfaden mit; Join-Codes aus `crypto.getRandomValues`.

**Abfragen (Schwerpunkt ohne eigenen Finder, von Hand geprüft):** Kein N+1 gefunden (Karten-Marken als Batch-Upsert,
Übernahme vom Lageplan als Mehrfach-Insert). Außerhalb von `api.ts`/`images.ts` greift niemand auf
`supabase.from/rpc/storage` zu, nur die Hooks öffnen Kanäle. `select()` ohne Spaltenliste ist durchgängig, bei den
kleinen Tabellen aber unkritisch; unbegrenzte Listen siehe CS-22.

**Generierte Supabase-Typen?** Heute keine Abweichung gefunden, darum kein Fund (siehe Widerlegte). Sinnvoll wären sie
trotzdem mittelfristig (Aufwand S–M): `createClient` hat kein `Database`-Generic, Rückgaben werden an `api.ts:275`,
`:627`, `:687`, `:713` per `as` gecastet, und die Typen in `types.ts` werden laut CLAUDE.md von Hand nachgezogen. Mit
`supabase gen types` fiele eine vergessene Spalte oder geänderte RPC-Signatur beim `tsc` auf statt erst zur Laufzeit.
Voraussetzung ist ein CLI-Zugang zum Projekt (heute nicht eingerichtet). Günstigere Zwischenlösung: Spiegeltests (§3).

## 2. Funde

Übersicht: kritisch 0 · hoch 0 · mittel 9 · niedrig 8 · Hinweis 5.
„Überschneidung Bahn 3“ = Datei gehört zur Session-UI, der Fehler entsteht aber im Datenfluss Client↔Server.

### Mittel

**CS-01 · mittel · Korrektheit · Punkte-Neuberechnung geht nach Teilfehler dauerhaft verloren** (Überschneidung Bahn 3)
- **Ort:** `src/components/EditSessionDialog.tsx:29`, `:54-61`, `:77-87`; `src/routes/SessionView.tsx:961-965`
- **Beleg:**
  ```ts
  const initialScoring = scoringFromSession(session)   // bei jedem Render aus dem Live-Prop
  const willRecompute = scoringChanged && results.length > 0
  await updateSession({...})
  if (willRecompute) { await recomputeSessionResults({ sessionId: session.id, results, boulders, scoring }) }
  ```
- **Fehlerszenario:** Host ändert Flash 30 → 40. `updateSession` gelingt, `recomputeSessionResults` scheitert (WLAN in der
  Halle). Per Realtime kommt die neue Session als Prop an; `initialScoring` ist nun 40, `willRecompute` wird `false`, der
  Hinweis „werden neu berechnet“ verschwindet. Erneutes Speichern schreibt nur die Session. Alle alten Ergebnisse
  behalten dauerhaft die alten Punkte, neue zählen nach den neuen Regeln – die Rangliste mischt zwei Regelwerke. Auch
  Schließen und Neuöffnen hilft nicht; ein Reparaturweg fehlt (außer zweimal Regeln hin- und zurückändern).
- **Vorschlag:** Ausgangsstand beim Öffnen einfrieren (`useState(() => scoringFromSession(session))`) **und** einen
  expliziten Weg „Punkte neu berechnen“ für den Host anbieten, der unabhängig von `scoringChanged` läuft (heilt auch
  CS-02/CS-03). Langfristig Regel-Update und Punkte-Schreiben in einer RPC bündeln.
- **Aufwand:** S (Snapshot) / M (Neuberechnen-Knopf) · **Konfidenz:** hoch · **braucht Migration:** nein (optional ja für die gebündelte RPC)

**CS-02 · mittel · Korrektheit · Ergebnis wird mit veraltetem Grad gerechnet; Rescale teilt danach ganzzahlig**
- **Ort:** `src/lib/api.ts:469-476`, `src/routes/SessionView.tsx:399-400`, `supabase/migrations/0024_difficulty_codes.sql:51-53`
- **Beleg:**
  ```ts
  const points = computePoints(norm.status, norm.attempts, params.scoring, params.difficulty, params.weekBonus)
  // SessionView: difficulty: boulder.difficulty   ← React-State
  ```
  ```sql
  update public.results set points = points / old_f * new_f where boulder_id = new.id;   -- int / int
  ```
- **Fehlerszenario:** Multiplikator. Gerät A ändert einen Boulder von Grad 4 auf 6; der Trigger skaliert die
  bestehenden Ergebnisse – nur in diesem Moment. Gerät B hat noch Grad 4 im State (Debounce-Fenster oder halbtoter
  Socket) und trägt einen Top mit 1 Fehlversuch ein (Defaults, `top_floor`): gespeichert wird (25−5)×4 = 80 statt 120;
  die `upsertResult`-Zeile wird serverseitig nicht gegen `boulders.difficulty` geprüft. Nach `refresh()` zeigt B Grad 6,
  die Vorschau den richtigen Wert, die Rangliste behält den falschen. Ändert später jemand auf Grad 5, rechnet der
  Trigger mit dem schon falschen Wert und schneidet ab: 80/6 = 13, ×5 = 65 statt 100.
  Eigener Pfad, nicht das akzeptierte Restrisiko (dort ändern sich die Regeln, hier der Boulder).
- **Vorschlag:** Den verwendeten Grad mitschicken und serverseitig prüfen – `before insert/update`-Trigger auf `results`
  oder RPC nach dem Muster von `set_result_points`, die bei Abweichung ablehnt (Client lädt neu, speichert erneut).
  Minimalvariante ohne Migration: Grad direkt vor dem Upsert frisch lesen (verkleinert das Fenster nur).
- **Aufwand:** M · **Konfidenz:** hoch · **braucht Migration:** ja (für die echte Lösung)

**CS-03 · mittel · Korrektheit · Deploy-Fenster von 0024: alte Bundles schreiben falsche Grad-Faktoren in die Punkte — bald prüfen**
- **Ort:** `supabase/migrations/0024_difficulty_codes.sql:2`, `:72-74`; alte Fassung `git show 6429a42:src/lib/difficulty.ts` Z. 34-36, 54
- **Beleg:**
  ```ts
  // 1.28: { code: 10, label: '8', factor: 8 }, { code: 8, label: '?', factor: 4 }, { code: 9, label: '!', factor: 6 }
  //       … unbekannte Codes: return code > 0 ? code : 1
  ```
- **Fehlerszenario:** 0024 lief vor dem Deploy von 1.29.0 (Commit `b72debe`, heute). Wegen `registerType: 'prompt'`
  läuft das alte Bundle weiter, bis die Seite einmal verborgen und wieder sichtbar war – auch beim **ersten Kaltstart**
  nach dem Deploy. Ein solches Gerät rechnet in einer Multiplikator-Session `?` (jetzt 11) mit Faktor 11 statt 4,
  `!` (12) mit 12 statt 6, Grad 8 (jetzt 8) mit 4 statt 8 (Flash 30 → 330 statt 120) und persistiert das in
  `results.points`. Ein alter Host, der im Fenster Regeln ändert, schreibt die falschen Faktoren über `set_result_points`
  sogar auf alle Ergebnisse. Nichts korrigiert das später; beendete Challenges sind für den Host gesperrt (`scoringLocked`).
- **Vorschlag:** **Bald** eine reine Lese-Abfrage im SQL-Editor: Ergebnisse in `scoring_mode = 'multiplier'`-Sessions auf
  Bouldern mit `difficulty in (8, 11, 12)` und `results.updated_at >= (select value::timestamptz from app_config where
  key = 'difficulty_codes_v2')`; je Treffer `points` gegen den mit dem richtigen Faktor gerechneten Wert vergleichen.
  Betroffene Sessions neu berechnen (Host speichert die Regeln → CS-01 beachten; beendete nur per Skript). Für künftige
  bedeutungsändernde Migrationen ein Versions-Gate (Mindest-App-Version in `app_config`, ältere Clients sperren die Eingabe)
  und das Punkte-Risiko in 0024/CLAUDE.md dokumentieren.
- **Aufwand:** M · **Konfidenz:** mittel (Mechanismus sicher, ob reale Daten betroffen sind, zeigt nur die Abfrage) · **braucht Migration:** nein

**CS-04 · mittel · Korrektheit · Fehlgeschlagenes Speichern: Editor zeigt dauerhaft den ungespeicherten Stand** (Überschneidung Bahn 3)
- **Ort:** `src/components/ResultEditor.tsx:48`, `:61-71`; `src/routes/SessionView.tsx:403-415`
- **Beleg:**
  ```ts
  onSave: (status: ResultStatus, attempts: number) => void            // kein Promise
  useEffect(() => { setStatus(result?.status ?? 'open'); setAttempts(result?.attempts ?? 1) },
    [result?.id, result?.status, result?.attempts])
  // SessionView: „… den optimistischen Editor-Stand via refresh() auf den echten DB-Wert zurücksetzen“
  ```
- **Fehlerszenario:** Tipp auf „Top“ → `apply()` setzt lokal top/2, `upsertResult` scheitert. Der Toast meldet
  „Nicht gespeichert“, `refresh()` lädt denselben DB-Stand wie vorher – die Effekt-Abhängigkeiten ändern sich nicht, der
  Effekt läuft nicht. Nach dem Toast zeigt die Karte dauerhaft „Top“ mit Punktevorschau, in der DB steht nichts. Tippt der
  Nutzer zum erneuten Speichern auf das scheinbar aktive „Top“, greift der Toggle (`ResultEditor.tsx:78-79`) und es wird
  ein „nicht geschafft“ gespeichert. Der Kommentar in SessionView beschreibt ein Zurücksetzen, das nicht stattfindet.
- **Vorschlag:** `onSave` als Promise; bei Ablehnung im Editor auf `result?.status/attempts` zurücksetzen (oder
  Revisionszähler als Prop in die Effekt-Abhängigkeiten). Kommentar anpassen.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein

**CS-05 · mittel · Korrektheit · Schnelle Stepper-Taps: Zwischen-Reload setzt den Zähler zurück, Fehlversuche gehen verloren** (Überschneidung Bahn 3)
- **Ort:** `src/components/ResultEditor.tsx:61-64`, `:89-94`; `src/routes/SessionView.tsx:391-402`; `src/lib/api.ts:477-489`
- **Beleg:**
  ```ts
  function addMiss() { … else apply('fail', misses + 1) }   // jeder Tap: eigener absoluter Upsert, danach refresh()
  ```
- **Fehlerszenario:** Drei schnelle Taps auf „+“ bei ~300 ms Latenz. Tap 1 sendet fail/1, `refresh()` (oder der durch
  Tap 1 ausgelöste Realtime-Reload) liest die DB vor dem Commit von Tap 2 und liefert fail/1; da sich `result.attempts`
  von `undefined` auf 1 ändert, setzt der Sync-Effekt den lokalen Stand zurück. Tap 3 rechnet `misses + 1 = 2`. Ergebnis
  fail/2 statt fail/3. Zusätzlich laufen die absoluten Upserts parallel – verarbeitet der Server Tap 2 nach Tap 3, gewinnt
  der ältere Stand. Der Anfragezähler hilft nicht, weil der störende Reload zu dem Zeitpunkt der neueste ist.
- **Vorschlag:** Speichern je Editor serialisieren (höchstens ein Request unterwegs, Endstand nachsenden) und eingehende
  Props ignorieren, solange ein eigener Save läuft – oder Saves 300–500 ms entprellen.
- **Aufwand:** M · **Konfidenz:** mittel · **braucht Migration:** nein

**CS-06 · mittel · Robustheit · Auth-Bootstrap ignoriert `getSession`-Fehler → neue anonyme Identität bei Netzwackler**
- **Ort:** `src/lib/supabase.ts:52`, `:56`
- **Beleg:**
  ```ts
  const { data } = await supabase.auth.getSession()        // error wird verworfen
  if (data.session?.user) return data.session.user.id
  const { data: signed, error } = await supabase.auth.signInAnonymously()
  ```
- **Fehlerszenario:** PWA nach > 1 h geöffnet, Access-Token abgelaufen. Der Refresh scheitert wiederholbar (fetch-Fehler
  oder 502/503/504); auth-js 2.106.2 behält dann die alte Session im Storage, `getSession` liefert aber
  `{ session: null, error }` (nachgeprüft in `GoTrueClient.js` `__loadSession`/`_callRefreshToken`). Der Code ruft
  `signInAnonymously()`. Trägt das Netz in genau diesem Moment wieder (Netzwechsel WLAN → LTE, kurzer Gateway-Fehler nur
  auf `/token`), überschreibt die neue Session die alte – das alte Refresh-Token ist weg. Folge für das Gerät,
  unumkehrbar: Host-Rechte weg, laufende Challenges zeigen das Beitrittsformular, `gym_ticks` verwaist. Bei echtem
  Offline passiert nichts (auch `signInAnonymously` scheitert). Selten, aber gravierend.
- **Vorschlag:** `error` prüfen; bei `isAuthRetryableFetchError` werfen (vorhandene Fehlermaske mit „Erneut versuchen“
  greift). `signInAnonymously()` nur bei `error == null && session == null`.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein

**CS-07 · mittel · Robustheit · PostgREST-Fehler sind keine `Error`-Instanzen: Passwort-Erkennung und Servermeldungen greifen nie**
- **Ort:** `src/lib/api.ts:588-590` (und alle `if (error) throw error`); Aufrufer z. B. `src/routes/FeedbackList.tsx:81`,
  `src/routes/GymMap.tsx:288`, `:524`, `:699`, `src/components/ReorderBouldersDialog.tsx:90`, `src/components/lageplan/AdminUnlockSheet.tsx:47`
- **Beleg:**
  ```ts
  return err instanceof Error && /passwort/i.test(err.message)
  // postgrest-js 2.106.2 dist/index.mjs:373  error = JSON.parse(body)
  //                                   :386  if (error && _this2.shouldThrowOnError) throw new PostgrestError(error)
  ```
  (von mir in `node_modules` nachgeprüft; `throwOnError` wird in `src` nirgends genutzt.)
- **Fehlerszenario:** `api.ts` wirft das rohe Objekt `{code, message, details, hint}`. Damit ist `isWrongPasswordError`
  für Serverfehler immer `false`, und jede Anzeige nach dem Muster `err instanceof Error ? err.message : '…'` zeigt nur
  den Ersatztext: Feedback mit falschem Passwort löschen → „Löschen fehlgeschlagen.“ statt „Falsches Passwort.“;
  wird das Lageplan-Passwort serverseitig geändert, während jemand entsperrt ist, wird der Schlüssel nie verworfen und
  der Nutzer sieht bei jedem Speichern nur „… fehlgeschlagen.“; die gezielte Meldung „Reihenfolge veraltet …“ aus
  `reorder_boulders` (0014) kommt nie an; „Nicht gespeichert: …“ beim Ergebnis zeigt nie den Grund. Nicht betroffen:
  Auth- und Storage-Fehler (erben von `Error`) und `isSessionEndedError` (prüft `.code`).
- **Vorschlag:** Zentraler Helfer in `api.ts` (`throw toError(error)` = `Object.assign(new Error(error.message), error)`)
  oder konsequent `.throwOnError()` (dann Stellen prüfen, die `error.code` auswerten, z. B. `api.ts:104`, `:783`).
  `isWrongPasswordError` auf einen SQLSTATE-Code umstellen statt Text-Regex.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein

**CS-08 · mittel · Robustheit · `localStorage` ohne try/catch → weißer Bildschirm bzw. doppelt angelegte Challenge**
- **Ort:** `src/lib/localHistory.ts:38`, `:43`; `src/routes/SessionView.tsx:174`, `:180`, `:186-190`; `src/routes/CreateSession.tsx:125`
- **Beleg:**
  ```ts
  const v = localStorage.getItem(`bg:hideOthers:${sessionId}`)   // SessionView, in useEffect
  localStorage.setItem(KEY, JSON.stringify(next))                 // rememberSession / forgetSession
  ```
- **Fehlerszenario:** Browser mit gesperrten Websitedaten (Chrome „Cookies blockieren“ → `SecurityError` beim Zugriff).
  supabase-js fällt still auf In-Memory-Storage zurück, die App startet. (1) Beim Öffnen von `/s/:id` werfen die Effekte;
  ohne ErrorBoundary hängt React den ganzen Baum ab – weißer Bildschirm. (2) In `CreateSession` wirft `rememberSession`
  erst **nach** erfolgreichem Anlegen; der Nutzer sieht einen Fehler, tippt erneut und legt eine zweite Challenge an.
  (3) `handleDelete`/`handleLeave` melden Fehler, obwohl die Aktion durch ist. `getHistory` und `gymTickSync` sind bereits
  abgesichert – die Absicherung ist also nur unvollständig.
- **Vorschlag:** Kleiner Wrapper `safeStorage.get/set` in `src/lib`, alle Zugriffe darüber; zusätzlich eine ErrorBoundary
  um die Routen.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein

**CS-09 · mittel · Robustheit · Beitreten über geteilten Link: Fehler ohne catch, keine Rückmeldung** (Überschneidung Bahn 3)
- **Ort:** `src/routes/SessionView.tsx:346-356`
- **Beleg:**
  ```ts
  setJoining(true)
  try { await joinSession(session!.id, userId, nameValue); refresh() }
  finally { setJoining(false) }
  ```
- **Fehlerszenario:** Wer per Link kommt und bei schlechtem Netz auf „Beitreten“ tippt, sieht nichts: der Button wird
  wieder aktiv, der Fehler endet als unhandled rejection in der Konsole. `JoinSession.tsx` fängt denselben Fehler sauber ab.
- **Vorschlag:** catch-Zweig mit Fehlertext unter dem Formular, analog `JoinSession.tsx:45-46` (Meldung nach CS-07).
- **Aufwand:** S · **Konfidenz:** hoch (am Code nachgelesen) · **braucht Migration:** nein

### Niedrig

**CS-10 · niedrig · Robustheit · Neuladen nach Reconnect wird gedrosselt: Ereignisse in der Lücke fehlen**
- **Ort:** `src/hooks/useRealtimeSession.ts:93`, `:157-159`, `:182-184`
- **Beleg:** `function wake() { if (Date.now() - lastFullLoad.current < WAKE_THROTTLE_MS) return … }` · `if (status === 'SUBSCRIBED') wake()`
- **Fehlerszenario:** Netz kommt zurück → `online` → `loadAll` (Zeitpunkt T). Der Websocket ist erst bei T+1,5 s wieder
  `SUBSCRIBED`; `wake()` wird gedrosselt. Änderungen zwischen Snapshot und aktivem Abo fehlen; bei `results` heilt das
  das nächste Ereignis, ein verpasstes `sessions`-UPDATE („beendet“) bleibt bis zum nächsten Aufwachen bzw. bis ein
  eigenes Speichern mit BCEND scheitert und `refresh()` läuft. Gleiches beim ersten Öffnen (SUBSCRIBED fast immer < 2 s).
- **Vorschlag:** Reload bei `SUBSCRIBED` nicht drosseln (er ist selten) oder die Drossel nur gegen Ladevorgänge messen,
  die nach dem letzten SUBSCRIBED begannen.
- **Aufwand:** S · **Konfidenz:** mittel · **braucht Migration:** nein

**CS-11 · niedrig · Robustheit · `useRealtimeGym` folgt nicht dem Muster von `useRealtimeSession`**
- **Ort:** `src/hooks/useRealtimeGym.ts:57-60`, `:76-86`; `src/lib/api.ts:759-777`; `src/routes/GymMap.tsx:721`
- **Beleg:**
  ```ts
  .on('postgres_changes', { … table: 'gym_boulders', filter: `gym_id=eq.${gymId}` },
      () => listGymBoulders(gymId).then(setBoulders).catch(() => {}))
  .subscribe()
  // loadAll: catch → setError(...) – setError(null) gibt es nirgends
  ```
- **Fehlerszenario:** (a) Kein Neuladen bei SUBSCRIBED/visibilitychange/online/pageshow und kein Anfragezähler: nach
  20 min gesperrtem Handy zeigt die Karte abgeschraubte Boulder und den Stern am alten Boulder der Woche; ein im
  Auswahlmodus gewählter abgeschraubter Boulder wird per `addBouldersFromGym` ohne `removed_at`-Prüfung in die Challenge
  übernommen. (b) Ein einziger gescheiterter `refresh()` (z. B. nach fehlgeschlagener Marke) setzt `error`; jeder spätere
  Erfolg lässt das rote Banner stehen, bis der Screen verlassen wird.
- **Vorschlag:** Wake-/Zähler-Muster aus `useRealtimeSession` übernehmen; `setError(null)` bei Erfolg, Hintergrund-Reloads
  setzen keinen Fehlerzustand; in `addBouldersFromGym` abgeschraubte herausfiltern.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein

**CS-12 · niedrig · Korrektheit · Boulder bearbeiten: altes Foto wird gelöscht, bevor `updateBoulder` gespeichert ist** (Überschneidung Bahn 3)
- **Ort:** `src/routes/SessionView.tsx:447-455`
- **Beleg:**
  ```ts
  imagePath = await uploadBoulderImage(image, userId)
  await deleteBoulderImage(editingBoulder.image_path) // altes Bild best-effort aufräumen
  …
  await updateBoulder({ boulderId: editingBoulder.id, difficulty, color, imagePath })
  ```
- **Fehlerszenario:** Upload und Löschen klappen, `updateBoulder` scheitert (Netz, oder in anderem Tab verlassen). Bricht
  der Nutzer ab, zeigt `boulders.image_path` auf ein gelöschtes Objekt (kaputtes Bild auf allen Geräten) und das neue Foto
  liegt verwaist im Bucket. Ein erneutes Speichern behebt es. `GymMap.tsx:517-518` macht es richtig herum.
- **Vorschlag:** Erst `updateBoulder`, danach `if (old && old !== imagePath) deleteBoulderImage(old)`; bei Fehlschlag das
  frisch hochgeladene Objekt best-effort entfernen.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein

**CS-13 · niedrig · Korrektheit · `createSession`: Rollback-Delete greift wegen RLS nie**
- **Ort:** `src/lib/api.ts:94-98`; Policy `sessions_delete` (`0001_init.sql:161-162`, Funktion seit 0023)
- **Beleg:**
  ```ts
  } catch (joinErr) {
    await supabase.from('sessions').delete().eq('id', data.id)   // kein .select('id'), kein Fehlercheck
    throw joinErr
  }
  ```
- **Fehlerszenario:** Session-Insert gelingt, `joinSession` scheitert. Der Rollback läuft unter `is_session_member(id)` –
  der Host ist gerade **nicht** Teilnehmer geworden, also 0 Zeilen, ohne Fehler. Eine leere öffentliche Session steht bis
  zum nächtlichen Cleanup unter „Laufende Sessions“; ein erneuter Versuch legt eine zweite an.
- **Vorschlag:** Session + Host-Teilnahme atomar in einer `security definer`-RPC anlegen, oder `sessions_delete` um
  `host_id = auth.uid()` erweitern und das Ergebnis per `.select('id')` prüfen.
- **Aufwand:** M · **Konfidenz:** hoch · **braucht Migration:** ja

**CS-14 · niedrig · Robustheit · Karten-Abgleich: zweiter Top während laufender Anfrage bleibt liegen**
- **Ort:** `src/hooks/useGymTickSync.ts:48`, `:57-60`, `:68-70`
- **Beleg:** `if (!sessionId || !userId || !pendingKey || sendingRef.current) return` · `const next = [...new Set([...synced, ...ids])]`
- **Fehlerszenario:** Lauf 1 (Boulder A) ist unterwegs; ein Top auf B ändert `pendingKey` auf „A,B“. Cleanup setzt
  `cancelled`, Lauf 2 kehrt wegen `sendingRef` sofort zurück. Lauf 1 schreibt nur A in den Vermerk und ruft wegen
  `cancelled` kein `setSynced` – keine Abhängigkeit ändert sich mehr, B wird erst beim nächsten Öffnen markiert.
- **Vorschlag:** Nach Abschluss immer `setSynced` (Funktionsform) aufrufen bzw. einen Re-Run anstoßen; kein Effekt-Abbruch
  über `cancelled` für den Vermerk.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein

**CS-15 · niedrig · Wartbarkeit · `.single()` macht die 0-Zeilen-Prüfung zu totem Code**
- **Ort:** `src/lib/api.ts:202-208` (`updateSession`), `:423-429` (`updateBoulder`)
- **Beleg:** `.select().single<Session>()` … `if (!data) { throw new Error('Nichts geändert – nur der Host …') }`
- **Fehlerszenario:** Ein per RLS blockiertes Update liefert 0 Zeilen → PostgREST antwortet mit PGRST116 („Cannot coerce
  the result to a single JSON object“), `if (error) throw error` greift zuerst. Die gut formulierte deutsche Meldung kommt
  nie; wegen CS-07 sieht der Nutzer nur den Ersatztext.
- **Vorschlag:** `.maybeSingle()` verwenden (dann greift `if (!data)`), wie bei den Delete-Funktionen mit `.select('id')`.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein

**CS-16 · niedrig · Robustheit · Nicht dekodierbare Bildformate liefern rohe englische Fehlermeldung**
- **Ort:** `src/lib/images.ts:44-46`, `:90-91`; `src/components/BoulderPickers.tsx:125-126`
- **Beleg:** `return await createImageBitmap(file, { imageOrientation: 'from-image' })`
- **Fehlerszenario:** Android-Galerie liefert ein HEIC (Samsung mit HEIF-Speicherung); Chrome kann es nicht dekodieren.
  Die Vorschau fällt aufs Original zurück und zeigt ein kaputtes Bild, beim Speichern erscheint „The source image could
  not be decoded.“ (Speicherbedarf großer Fotos wurde geprüft, aber ohne belegte Folge – nicht Teil des Funds.)
- **Vorschlag:** Fehler abfangen und übersetzen („Dieses Bildformat wird nicht unterstützt – bitte JPEG/PNG wählen“).
- **Aufwand:** S · **Konfidenz:** mittel · **braucht Migration:** nein

**CS-17 · niedrig · Doku · Veraltete Kommentare zu Grad-Codes und Lösch-Rechten**
- **Ort:** `src/types.ts:92`, `:154`; `src/lib/scoring.ts:29-30`, `:34`, `:89`; `src/lib/api.ts:20-21`, `:159`
- **Beleg:** `types.ts`: „1–7 = Grad, 8 = "?", 9 = "!", 10 = Grad 8“ · `scoring.ts`: „Grad 8 = Code 10“, „Server-Rescale (0019)“ ·
  `api.ts:20`: Feedback „per RLS für Clients nicht wieder lesbar“ · `api.ts:159`: Löschen „nur Host“
- **Fehlerszenario:** Seit 0024 gilt Code = Grad (`?` = 11, `!` = 12), maßgeblich ist 0024; Feedback ist seit 0006 lesbar;
  `sessions_delete` erlaubt jedem aktiven Mitglied. Wer nach den Kommentaren eine Migration oder einen Faktor-Spiegel
  schreibt, baut das alte Mapping wieder ein.
- **Vorschlag:** Kommentare auf den Stand von `difficulty.ts`/CLAUDE.md bringen.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein

### Hinweis

**CS-18 · Hinweis · Robustheit · `userId` im React-State folgt keinen Auth-Änderungen**
- **Ort:** `src/hooks/useAuth.tsx:15-33` · **Beleg:** einmaliges `ensureAnonymousSession().then(…)`, kein `onAuthStateChange`.
- **Fehlerszenario:** (a) Refresh scheitert zur Laufzeit nicht-wiederholbar → auth-js entfernt die Session (SIGNED_OUT),
  alle Requests laufen als `anon`, jede Eingabe scheitert ohne Hinweis bis zum Reload. (b) Allererster Start in zwei Tabs
  gleichzeitig → zwei anonyme User, der zuletzt gespeicherte gewinnt den Storage; im anderen Tab passen JWT und State nicht
  (403 bei `participants_insert`) – das StrictMode-Problem aus `supabase.ts:22-26`, nur tabübergreifend.
- **Vorschlag:** `onAuthStateChange` abonnieren; bei SIGNED_OUT Fehlerzustand mit „Erneut versuchen“.
- **Aufwand:** S · **Konfidenz:** mittel · **braucht Migration:** nein

**CS-19 · Hinweis · Wartbarkeit · Codes 9/10: Client-Faktor 1, Server-Faktor 9/10 – Paritätskommentar stimmt nicht**
- **Ort:** `src/lib/difficulty.ts:51-56`; `supabase/migrations/0024_difficulty_codes.sql:41`, `:46`
- **Beleg:** TS `BY_CODE.get(code)?.factor ?? 1` vs. SQL `when old.difficulty between 1 and 10 then old.difficulty`
- **Fehlerszenario:** Heute verdeckt der CHECK (`1–8, 11, 12`) die Abweichung. Wer die reservierten Grade 9/10 freischaltet
  und nur den CHECK erweitert, bekommt Client ×1, Server-Rescale ×9/×10. Der Kommentar „genau wie der Rescale-Trigger“ ist falsch.
- **Vorschlag:** Spiegeltest (§3, Test 1) und Kommentar korrigieren; Mapping beim Freischalten in beiden Welten gleich setzen.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein (erst beim Freischalten)

**CS-20 · Hinweis · Robustheit · Unbekannter `game_mode` fällt still auf Standard zurück**
- **Ort:** `src/lib/gameModes.ts:122`, `src/lib/scoring.ts:54`, `src/types.ts:189`
- **Beleg:** `gameModeInfo` → `GAME_MODES[0]`; `computePoints` kennt nur `'flash_only'`.
- **Fehlerszenario:** Kommt ein neuer Modus samt Migration, schreibt ein noch laufendes altes Bundle (Prompt-Update, siehe
  CS-03) in Sessions des neuen Modus Standardpunkte. Dasselbe Muster wie CS-03 – nur vorbeugend.
- **Vorschlag:** Unbekannte Modi im Client erkennen und Eingabe sperren („App aktualisieren“) statt still zu rechnen; Versions-Gate wie in CS-03.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein

**CS-21 · Hinweis · Robustheit · Gefilterte DELETE-Ereignisse in Realtime – Verhalten ungeklärt**
- **Ort:** `src/hooks/useRealtimeSession.ts:164-172` (`filter: session_id=eq.…`), `src/hooks/useRealtimeGym.ts:80`
- **Beleg:** Alle Abos nutzen `event: '*'` mit Spaltenfilter; die Migrationen setzen `replica identity full`.
- **Fehlerszenario:** Ob Supabase Realtime DELETE-Ereignisse mit Spaltenfilter zustellt, ist statisch nicht entscheidbar.
  Falls nicht, käme das Löschen eines Boulders/Teilnehmers bei anderen Geräten erst beim nächsten anderen Ereignis bzw.
  Aufwachen an. **Nicht verifiziert.**
- **Vorschlag:** Zwei-Geräte-Test: auf A einen Boulder löschen, auf B (Bildschirm an, keine eigene Aktion) beobachten, ob er
  verschwindet. Falls nicht: DELETE ungefiltert abonnieren und clientseitig filtern, oder nach DELETE-fähigem Ereignis neu laden.
- **Aufwand:** S · **Konfidenz:** niedrig · **braucht Migration:** nein

**CS-22 · Hinweis · Performance · Unbegrenzte Listen und clientseitige Filter**
- **Ort:** `src/lib/api.ts:37-44` (`listFeedback`), `:116-136` (`listPublicSessions`), `:701-722` (`listMySessions`), `:759` (`addBouldersFromGym` lädt alle Boulder-Spalten)
- **Beleg:** `listPublicSessions`: `.select('*, participants(count)')` und danach `.filter((row) => sessionPhase(row) !== 'ended')`
- **Fehlerszenario:** Keine akute Folge bei heutigen Mengen. Beendete öffentliche Sessions werden bis zum Cleanup (≤ 6 Wochen)
  mitgeladen und erst im Client verworfen; `listFeedback` wächst ohne Grenze; Realtime-Re-Fetch multipliziert das.
- **Vorschlag:** Beendete serverseitig filtern (`ends_at is null or ends_at > now()`), `.limit()` bzw. Paging für Feedback,
  in `addBouldersFromGym` nur `gym_boulder_id` selektieren.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein

Zusätzlich gesehen, ohne eigenen Fund (bekannt bzw. geplant): Die Spielphase hängt an der Geräte-Uhr
(`sessionPhase.ts:21`) – heute folgenlos, weil `ends_at` nur Serverzeit ist und der Server per BCEND sperrt; für ein
künftiges Zeitlimit (Time Attack) braucht es einen Server-Zeitabgleich.

## 3. Empfohlene Tests (nach Nutzen)

Hinweis: `jsdom` ist installiert, `@testing-library/react` **nicht** – Hook-/Komponententests brauchen eine neue
Dev-Abhängigkeit. Darum stehen reine `src/lib`-Tests und SQL-Spiegeltests vorn.

1. **Spiegeltest Grad-Codes ↔ 0024** (Muster `areas.test.ts` mit `?raw`): CHECK-Liste == `DIFFICULTIES`-Codes; die CASE-Zweige
   der Rescale-Funktion == `difficultyFactor` für 0–13 und `null`. Deckt CS-19 heute schon auf.
2. **Spiegeltest Vokabulare**: `game_mode`-CHECK (0021) == `GAME_MODES`, `penalty_mode`/`scoring_mode`/`gym_ticks.state` == TS-Unions.
3. **Eigenschaftstest `computePoints`** über status × penaltyMode × mode × gameMode × difficulty (null, 1–8, 11, 12, 99) × weekBonus:
   ganzzahlig, im Multiplikator durch `difficultyFactor` teilbar (Invariante des Rescale-Triggers), `flash_only` und
   `top_floor`-Erfolge nie negativ; dazu `trunc(p/f_old)*f_new == computePoints(neu)`.
4. **`recomputeSessionResults` / `buildPointsPayload`** mit gemocktem `supabase.rpc`: leere Rückgabe → kein Reload; Rest → genau
   ein Reload; Payload trägt unnormalisierte DB-Werte als Vergleichsstand, normalisierte Punkte, Ergebnisse ohne Boulder fehlen.
5. **Fehlerformat**: `isWrongPasswordError`/`isSessionEndedError` mit Plain-Object-Fehlern (`{code:'BCEND'}`,
   `{code:'28000', message:'Falsches Passwort'}`) – hätte CS-07 sofort gezeigt.
6. **`bootstrapAnonymousSession`** mit gemocktem `getSession() → { session: null, error: AuthRetryableFetchError }`:
   wirft, `signInAnonymously` wird nicht aufgerufen (CS-06).
7. **`localHistory`** mit `localStorage`-Stub, der `SecurityError` wirft: `rememberSession`/`forgetSession` werfen nicht (CS-08).
8. **ResultEditor-Übergänge als reine Funktion** herausziehen und Rundreisen testen (offen→Top→Top = offen;
   Fail(n)→Top→Top = Fail(n); Speichern scheitert → DB-Stand) – sichert CS-04 und den Fund in „Außerhalb der Bahn“.
9. **`useRealtimeSession`** mit Fake-Timern und steuerbaren Promises (braucht Testing Library): ältere Antwort nach neuerem
   `loadAll` wird verworfen, Burst → ein Reload nach ≤ 500 ms, SUBSCRIBED kurz nach dem Erstladen lädt trotzdem (CS-10).
10. **`useGymTickSync`** (renderHook): zweiter pending-Boulder während laufender Anfrage wird im selben Besuch markiert (CS-14).

## 4. Bekannte Punkte – Status

- **CODE_REVIEW #2 (Punkte client-seitig berechnet):** noch zutreffend (`api.ts:469-476`). Nicht neu gemeldet. CS-02 und
  CS-03 sind davon abgegrenzt – es geht nicht um Cheating, sondern darum, dass auch ehrliche Clients mit veraltetem
  Grad bzw. altem Bundle falsche Punkte persistieren und der Server das nicht bemerkt. Das macht #2 faktisch etwas schwerer.
- **CODE_REVIEW #11 (doppelte Fetches `refresh()` + Realtime):** noch zutreffend, bewusst. Nebenwirkung: der
  Zwischen-Reload ist Teil der Ursache von CS-05.
- **Realtime per kompletten Re-Fetch:** unverändert, bewusst. Die Robustheitslogik von 1.26.2 ist sauber umgesetzt (nur CS-10 als Lücke);
  `useRealtimeGym` hat diese Logik nicht übernommen (CS-11).
- **Restrisiko `recomputeSessionResults` (zeitgleich mit alten Regeln gespeichert):** noch zutreffend wie dokumentiert.
  Ergänzend: Bleiben nach dem zweiten Versuch IDs übrig, kehrt die Funktion still zurück (`api.ts:229-240`, der letzte
  Re-Fetch ist dann verschwendet) – fällt unter dasselbe Restrisiko. **Nicht** darunter fällt CS-01 (Teilfehler).
- **Keine Offline-Eingabe:** unverändert; CS-04 zeigt, dass schon der Online-Fehlerfall den UI-Stand nicht sauber zurücksetzt.
- **„Bewusst (noch) nicht gebaut“:** unverändert. Doku-Abweichung: CLAUDE.md und Policy sagen „Löschen durch jeden aktiven
  Teilnehmer“, `api.ts:159` noch „nur Host“ (CS-17).
- **StrictMode-Doppel-User:** erledigt durch die modulweite Deduplizierung in `supabase.ts:27-43`; tabübergreifend offen (CS-18).

## 5. Widerlegte Funde

- **Keine generierten Supabase-Typen (als Fund):** Fakten stimmen, aber kein konkretes Fehlerszenario – alle Signaturen und
  Spalten sind heute deckungsgleich. Als Empfehlung im Kurzurteil beantwortet.
- **`addBouldersFromGym`: eine Kollision lässt den ganzen Mehrfach-Insert scheitern:** stimmt technisch, ist aber
  selbstheilend ohne Datenverlust (Fehlermeldung, Auswahl bleibt, zweiter Versuch filtert den Doppelten vorab heraus).
- **Verwaiste Storage-Objekte, wenn nach dem Upload `addBoulder`/`upsertGymBoulder` scheitert:** bewusst akzeptiert
  (`images.ts:104-105`: „Ein verwaistes Objekt im öffentlichen Bucket ist unkritisch“), keine nutzerseitige Folge.
- Herabgestuft statt widerlegt: CS-01, CS-03, CS-04, CS-06 (je von „hoch“ auf „mittel“, einstimmig);
  CS-11, CS-12 (von „mittel“ auf „niedrig“); CS-18 (von „niedrig“ auf „Hinweis“).

## 6. Außerhalb der Bahn

- **Bahn 3 (Session-UI):** „Top“ zurücknehmen erzeugt „nicht geschafft“ mit 1 Fehlversuch statt „offen“
  (`ResultEditor.tsx:78-79` + `:85`), bei ausgeblendetem Zähler unsichtbar und später per Neuberechnung mit Minuspunkten –
  bestätigt (mittel); Details in den gemeinsamen Notizen `bahn2-uebergabe-resulteditor.md`.
- **Bahn 1 (DB):** Rescale-Trigger rechnet mit Ganzzahl-Division `points / old_f * new_f` (0024:52) – korrekt nur, solange
  `points` durch `old_f` teilbar ist (siehe CS-02).
- **Bahn 1 (DB):** `sessions_delete` erlaubt jedem aktiven Mitglied das Löschen der ganzen Challenge – Absicht bitte bestätigen.
- **Bahn 3 / PWA:** `useRealtimeSession` setzt beim Wechsel der `sessionId` die States nicht zurück; heute führt keine Route
  direkt von `/s/A` nach `/s/B`, darum kein Fund.
- **Bahn 5 (PWA/Build):** `localStorage`-Schlüssel `bg:hideOthers:<id>` und `bg:gymTicks:<id>` werden nie aufgeräumt
  (klein, akut unkritisch).
- **Bahn 5 (PWA/Build):** Das Prompt-Update-Verhalten (`pwaUpdate.ts`) lässt das alte Bundle bis zur ersten Rückkehr in die
  App laufen – auch beim ersten Kaltstart nach einem Deploy. Grundlage von CS-03/CS-20; für Migrationen, die die Bedeutung
  von Daten ändern, ein Versions-Gate erwägen.
