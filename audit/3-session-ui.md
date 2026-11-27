# Audit Bahn 3 – Session-UI & React-Praxis

Stand: 2026-11-14, `main` @ `92c287a`, Version 1.29.0. Nur gelesen, kein Browser-/Gerätetest (der Dev-Server
schreibt gegen die Produktiv-DB). Umfang: `App.tsx`, `main.tsx`, die Routen `Home`, `CreateSession`,
`JoinSession`, `SessionView`, `SessionLeaderboard`, `FeedbackList`, alle `src/components/*.tsx` außer
`lageplan/`, `useDialogEscape`, `useSessionPhase`, `index.css`/`tailwind.config.js` (Kontrast/Fokus).

**Methode.** Workflow mit 11 Agenten: 4 Finder parallel (Kernscreen · übrige Routen/Dialoge · A11y/Mobile ·
Fehler/Sicherheit), danach Skeptiker mit dem Auftrag „widerlege das, im Zweifel widerlegt“. Abweichend
von der Vorgabe wurde **gebündelt je Finder** geprüft statt mit einem Skeptiker je Fund: Ein Agent prüfte
alle Funde ab „mittel“ eines Finders am Code (Linse Korrektheit), ein zweiter die Funde ab „hoch“ auf
Nutzer-Realität; „niedrig“/„Hinweis“ prüfte ein Sammelagent. Die Schweren unten sind die **geprüften**
(meist herabgestuft), nicht die der Finder – einzige Ausnahme UI-01 (begründet dort). 61 Rohfunde → 6 widerlegt → nach Zusammenführen der
Überschneidungen 35 Funde. Den hoch-Fund, die drei wichtigsten Funde, die Kontrastwerte (selbst mit Node
nachgerechnet), das Dialog-Inventar und die Navigationsziele (Router-Advisory) habe ich selbst am Code
nachgelesen. Funde, die sich nur auf einem echten Gerät endgültig belegen lassen, sind markiert
(„nur am Code geprüft“) und haben höchstens Konfidenz „mittel“.

## 1. Kurzurteil

Die Session-UI ist für ein per Vibe Coding gewachsenes Projekt erstaunlich diszipliniert: Hooks stehen
vor den frühen Returns, Effects räumen auf, Keys sind stabil, Doppel-Submit ist fast überall abgefangen,
und es gibt keine XSS- oder Open-Redirect-Fläche. Die echten Schwächen liegen an den **Fehlerpfaden**:
Der optimistische Zustand des `ResultEditor` wird nach einem fehlgeschlagenen Speichern nicht
zurückgesetzt (der in CODE_REVIEW #4 als erledigt gemeldete Fix wirkt nicht). Nach einem Teilfehler im
Einstellungsdialog bleiben Punkte dauerhaft falsch, und der Inline-Beitritt schluckt Fehler kommentarlos.
Dazu kommen typische Mobile-PWA-Lücken: Die System-Zurück-Geste schließt keine Overlays, Touch-Ziele
sind zu klein, und die Text-Tokens `--muted`/`--faint` verfehlen den Kontrast deutlich. `SessionView`
(1013 Zeilen) ist zu groß, lässt sich aber risikoarm in kleinen Schritten zerlegen (Abschnitt 3).

**Stärken**
- Saubere Hook-Hygiene im Kernscreen: alle Hooks vor den Early Returns, Cleanups für Timer, rAF und
  Nachladen (`cancelled`-Flag), stabile Keys (`b.id`, `p.id`, `d.code`) und Wertung genau einmal je Route
  per `useMemo` (`scoreSession`).
- Doppel-Submit-Schutz (`submitting`/`saving` + `disabled`) in CreateSession, JoinSession,
  EditSessionDialog, ReorderBouldersDialog, FeedbackDialog und FeedbackList; destruktive Aktionen sind
  per `confirm` mit klarem deutschem Text abgesichert.
- Spielende ist an einer Stelle gekapselt: `useSessionPhase` + `lockedReason` + `<fieldset disabled>`,
  BCEND bekommt eine eigene Meldung.
- Keine UI-Sicherheitsflächen: kein `dangerouslySetInnerHTML`/`innerHTML`/`window.open`, alle
  `navigate`/`Link`-Ziele mit festem Präfix, Farben über die Whitelist in `colorSwatch`, Bilder nur über
  `boulderImageUrl`.
- Gute Grundlagen bei A11y und PWA: `lang="de"`, `viewport-fit=cover`, globales
  `prefers-reduced-motion`, Icons `aria-hidden`, Toggles mit `aria-pressed`, Fehler-Toast mit
  `role="alert"`, Zurück-Logik über die URL für PlayerDetail (`?player=`) und die Moduswahl (`?modus=`).

## 2. Funde

Übersicht: **kritisch 0 · hoch 1 · mittel 8 · niedrig 18 · Hinweis 8** (35 Funde; der hoch-Fund UI-01
wurde von den Skeptikern überwiegend als „mittel“ eingestuft, siehe dort). Keiner braucht eine
Migration außer dem Teil (b) von UI-12.

### hoch

#### UI-01 · hoch · Korrektheit – Optimistischer Stand im ResultEditor: kein Zurücksetzen nach Fehler, Zwischenstände überschreiben schnelle Taps
- **Ort:** `src/components/ResultEditor.tsx:57-71`, `:89-100`; `src/routes/SessionView.tsx:383-416`
- **Beleg:**
  ```tsx
  useEffect(() => { setStatus(result?.status ?? 'open'); setAttempts(result?.attempts ?? 1) },
    [result?.id, result?.status, result?.attempts])            // ResultEditor 61-64
  function apply(s, a) { …; setStatus(norm.status); setAttempts(norm.attempts); onSave(norm.status, norm.attempts) }
  // SessionView 405-406: „…den optimistischen Editor-Stand via refresh() auf den echten DB-Wert zurücksetzen.“
  ```
- **Fehlerszenario:** (a) Schlechtes Hallen-WLAN, Boulder noch offen: Der Nutzer tippt „Top“, der lokale
  Stand zeigt Top samt Punkte-Vorschau, `upsertResult` scheitert, der Toast steht 5 s da. `refresh()`
  liefert dieselbe Zeile (bzw. `result` bleibt `undefined`, Hintergrund-Fehler werden still verworfen).
  Die Effect-Deps ändern sich nicht, also gibt es **kein Zurücksetzen**: Die Karte zeigt dauerhaft „Top“,
  Rangliste und „Erledigte ausblenden“ zählen es nicht. Wer nach dem Toast „noch einmal Top“ tippt,
  löst den Toggle aus (`s === status`, Z. 78). Am Code nachverfolgt: offen → „Top“ setzt lokal
  `top`/`attempts 2`, Speichern scheitert, der zweite Tipp liefert `misses = 1` →
  `apply('fail', 1)` → in der DB steht **„nicht geschafft“ mit 1 Versuch** (bei `attemptCost > 0` mit
  Minuspunkten), obwohl der Nutzer getoppt hat. Gleiches gilt für „+Versuch“
  und den BCEND-Fall: Der Editor wird gesperrt, zeigt aber den nie gespeicherten Wert. (b) Schnelles
  Hochzählen (Abstand ≈ Round-Trip): Ein `refresh()`/Realtime-Reload, das nach Upsert N startet und vor
  dem Commit von N+1 liest, setzt den Zähler auf N zurück. Der nächste Tipp rechnet von N aus, ein
  Fehlversuch geht verloren. Die Upserts laufen außerdem unserialisiert parallel.
- **Vorschlag:** `onSave` als `Promise<void>` typisieren, `handleSaveResult` wirft nach dem Toast weiter.
  Der Editor setzt bei einer Rejection explizit auf `result` zurück und ignoriert Prop-Syncs, solange
  eigene Saves laufen („pending“-Zähler). Saves je (Boulder, Teilnehmer) serialisieren und nur den
  letzten Wunschstand nachschicken. Den Kommentar in SessionView korrigieren und CODE_REVIEW #4 wieder
  öffnen.
- **Aufwand:** M · **Konfidenz:** hoch für (a), mittel für (b, Timing-Fenster) · **braucht Migration:** nein
- *Verifikation:* 4 Skeptiker-Voten, alle „nicht widerlegt“, 3 davon stuften auf „mittel“ (Toast mildert,
  keine falschen DB-Daten). Ich behalte „hoch“, weil der naheliegende Wiederholungstipp eben doch ein
  falsches Ergebnis in die DB schreibt (siehe oben). Außerdem ist es die Kerneingabe der App, das Szenario
  „schlechtes WLAN in der Halle“ nennt der Code selbst, und der Nutzer verliert faktisch einen Eintrag,
  den er für gespeichert hält.
  *(zusammengeführt: A-1, D-1, A-2)*

### mittel

#### UI-02 · mittel · Korrektheit – EditSessionDialog: nach Teilfehler rechnet „Speichern“ nie wieder neu, Punkte bleiben dauerhaft falsch
- **Ort:** `src/components/EditSessionDialog.tsx:29`, `:54-61`, `:77-91`
- **Beleg:**
  ```tsx
  const initialScoring = scoringFromSession(session)        // jedes Render aus dem Live-Prop
  const scoringChanged = values.flashPoints !== initialScoring.flashPoints || …
  await updateSession({...}); if (willRecompute) await recomputeSessionResults(...)
  ```
- **Fehlerszenario:** Der Host ändert Flash von 10 auf 20. `updateSession` gelingt,
  `recomputeSessionResults` scheitert (Funkloch), die Fehlermeldung erscheint, der Dialog bleibt offen.
  Realtime liefert die Session mit den neuen Regeln, `initialScoring` entspricht jetzt `values`,
  `willRecompute` wird `false`, und der Hinweis „werden neu berechnet“ verschwindet. Das zweite
  „Speichern“ schreibt nur noch die Session. Alle `results.points` bleiben auf den alten Regeln, die
  Rangliste ist gemischt, und kein UI-Weg stößt die Neuberechnung wieder an (außer Regeln hin- und
  zurückzuändern).
- **Vorschlag:** Den Vergleichsstand beim Mount einfrieren (`useState(() => scoringFromSession(session))`).
  Zusätzlich ein Flag `recomputePending` setzen, wenn `updateSession` gelang, die Neuberechnung aber
  nicht, und beim nächsten Speichern die Neuberechnung erzwingen (oder in der Fehlermeldung einen Knopf
  „Punkte neu berechnen“ anbieten).
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein *(B-1, D-2)*

#### UI-03 · mittel · Robustheit/UX – Inline-Beitritt in SessionView: Fehler verschluckt, Namensfeld nicht leerbar, ohne Label
- **Ort:** `src/routes/SessionView.tsx:345-378`
- **Beleg:**
  ```tsx
  const nameValue = joinName || (myFormerParticipant?.display_name ?? '')
  try { await joinSession(session!.id, userId, nameValue); refresh() } finally { setJoining(false) }  // kein catch
  <input className="input" placeholder="Dein Name" value={nameValue} … autoFocus />            // kein Label
  ```
- **Fehlerszenario:** Jemand öffnet einen geteilten `/s/:id`-Link oder tritt nach „Verlassen“ wieder bei,
  und das Netz bricht ab bzw. die Session wurde inzwischen gelöscht. `joinSession` wirft, der Knopf
  springt kommentarlos von „Trete bei …“ zurück, und in der Konsole steht eine unbehandelte Rejection.
  `JoinSession.tsx` zeigt in derselben Lage eine Meldung. Außerdem: Ein Ausgetretener, der mit neuem
  Namen beitreten will, löscht per Backspace. Bei `''` füllt der `||`-Fallback sofort wieder den alten
  Namen ein. Der Screenreader liest nur den Placeholder.
- **Vorschlag:** `catch` mit Fehler-State und Meldung unter dem Formular (wie JoinSession). Die
  Vorbelegung einmalig in den State übernehmen (`string | null`, `null` = unberührt), dazu `<label>` oder
  `aria-label="Dein Name"`. Am besten gleich als eigene `SessionJoinForm` herausziehen (Abschnitt 3).
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein *(A-4, D-5, C-8, A-5)*

#### UI-04 · mittel · UX – Android-Zurück schließt keine Overlays, sondern verlässt die Challenge
- **Ort:** `src/routes/SessionView.tsx:71-88` (alle Overlay-Flags als `useState`),
  `src/components/BoulderCard.tsx:68` (Lightbox), `src/components/AddBoulderDialog.tsx:44-55`;
  `vite.config.ts:28` `display: 'fullscreen'`
- **Beleg:** Im ganzen `src` gibt es kein `pushState`/`popstate`. Menü, Quellenwahl, AddBoulder,
  Einstellungen, Sortieren, BoulderRanking und Lightbox hängen nur an React-State.
- **Fehlerszenario:** In der Halle ein Boulder-Foto öffnen und mit der System-Zurück-Geste schließen
  wollen. Stattdessen wechselt die Route (Startseite/Join), oder die PWA schließt sich, wenn die
  Challenge der erste History-Eintrag war. Im AddBoulderDialog sind Foto, Grad und Farbe weg, und beim
  nächsten Öffnen wird zurückgesetzt. Im Fullscreen-Modus ohne Browser-UI ist die Geste der natürliche
  Weg zum Schließen.
- **Vorschlag:** Einen kleinen Hook (gut in `useDialogEscape` zu integrieren): beim Öffnen
  `history.pushState({ overlay: true })`, auf `popstate` `onClose()`, beim Schließen per X/Escape/Scrim
  `history.back()`, wenn der eigene Eintrag oben liegt. Für Vollbild-Overlays alternativ ein
  Such-Parameter wie bei `?player=`.
- **Aufwand:** M · **Konfidenz:** mittel (nur am Code geprüft, nicht auf einem Gerät) · **braucht Migration:** nein *(C-3)*

#### UI-05 · mittel · UX – Vergrößertes Foto in der Lightbox oben/links abgeschnitten und nicht erreichbar
- **Ort:** `src/components/ImageLightbox.tsx:26`, `:42-46`
- **Beleg:** Container `fixed inset-0 flex items-center justify-center overflow-auto`, gezoomtes Bild
  `max-w-none`.
- **Fehlerszenario:** Foto antippen, um Griffe im Detail zu sehen: Das Bild (bis 1600 px) läuft
  symmetrisch über, und der Überstand links/oben liegt im negativen, nicht scrollbaren Bereich
  (bekanntes Flex-Centering-Problem). Weil Pinch-Zoom global per `touch-action: pan-x pan-y` gesperrt ist
  (`index.css:48`), ist das der einzige Zoom-Weg, und der ist halb kaputt.
- **Vorschlag:** Im Zoom-Zustand die Zentrierung über `m-auto` am Bild statt `items-center
  justify-center` lösen oder `align-items: safe center; justify-content: safe center` verwenden.
- **Aufwand:** S · **Konfidenz:** hoch (CSS-Verhalten eindeutig) · **braucht Migration:** nein *(B-6)*

#### UI-06 · mittel · UX – „Challenge nicht gefunden“ auch bei Netzfehler/ungültiger Id, ohne „Erneut versuchen“; tote Einträge in „Zuletzt gespielt“
- **Ort:** `src/routes/SessionView.tsx:318-327`, `src/routes/SessionLeaderboard.tsx:81-91`,
  `src/routes/Home.tsx:87-91`
- **Beleg:**
  ```tsx
  if (notFound || (error && !session)) { <h1>Challenge nicht gefunden</h1>
    <p>{error ?? 'Der Link oder Code ist ungültig.'}</p> <Link to="/">Zur Startseite</Link> }
  ```
- **Fehlerszenario:** (a) Die PWA wird im Keller offline geöffnet, und ein Tipp auf „Zuletzt gespielt“
  zeigt „Challenge nicht gefunden – Failed to fetch“ ohne Retry. Der Nutzer hält sie für gelöscht.
  Erholung gibt es nur über ein `online`/`visibilitychange`-Ereignis, bei Captive-WLAN nie.
  (b) `/s/abc` (abgeschnittener Link) zeigt die rohe Postgres-Meldung `invalid input syntax for type
  uuid`. (c) Eine gelöschte bzw. vom Cleanup entfernte Challenge bleibt in „Zuletzt gespielt“ und führt
  jedes Mal auf „Link oder Code ungültig“, sachlich falsch, denn sie ist gelöscht.
- **Vorschlag:** Drei Zustände unterscheiden: ungültige uuid (Regex vorab) bzw. `notFound` → „gibt es
  nicht (mehr)“ plus `forgetSession(sessionId)`; Netz- und sonstige Fehler → „Verbindung fehlgeschlagen“
  mit „Erneut versuchen“; keine Rohmeldungen anzeigen. Der Auth-Fehlerschirm in `App.tsx:14-23` hat das
  Muster schon.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein *(D-8, D-11)*

#### UI-07 · mittel · A11y – `aria-label` überdeckt den sichtbaren Inhalt (Rang, Punkte, Grad, Fehlversuche, Person)
- **Ort:** `src/components/BoulderCard.tsx:107`, `src/components/Leaderboard.tsx:66`,
  `src/components/PlayerDetail.tsx:214`, `:269`, `src/components/ResultEditor.tsx:128-133`, `:159-170`,
  `:222-238`
- **Beleg:** `aria-label="Rangliste anzeigen"` auf dem Kartenkopf mit „Grad 5 · Gelb · Boulder der
  Woche“. `aria-label={`Details zu ${name}`}` auf der Ranglistenzeile mit Rang/Tops/Score.
  `aria-label="Ein Versuch mehr"` auf dem Knopf, der die Zahl der Fehlversuche zeigt. In kompakten
  Fremd-Zeilen nur `aria-label="Flash"`/`"Top"`, der Name steht in einem `<span>`, das `fieldset` hat
  keine `legend`.
- **Fehlerszenario:** Mit TalkBack/VoiceOver heißt jeder Boulder-Kopf „Rangliste anzeigen“, jede
  Ranglistenzeile nur „Details zu Anna“ ohne Platz und Punkte, und der Zähler nennt nie die aktuelle
  Zahl. Bei „für andere eintragen“ hört man pro Zeile „Flash, Top, Ein Versuch mehr“ ohne Namen.
  Ergebnisse landen leicht bei der falschen Person. `LeaderboardSummary.tsx:56-58` zeigt, wie es richtig
  geht.
- **Vorschlag:** `aria-label` weglassen und den Zweck als `sr-only`-Text anhängen, oder den Inhalt ins
  Label aufnehmen (`Platz ${rank}, ${name}, ${score} Punkte – Details`, `${misses} Fehlversuche – einen
  mehr`, `${o.label} für ${label}` bzw. `<legend className="sr-only">`).
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein *(A-7, C-2)*

#### UI-08 · mittel · A11y – Kontrast: `--muted`, `--faint`, Weiß auf `--accent` unter WCAG AA
- **Ort:** `src/index.css:18-20` (Tokens), `:88` (Placeholder), `:91-92` (`.label`), `:104`
  (`.section-label`/`.panel-title` in `text-faint`); Verwendung u. a. `FeedbackList.tsx:136`,
  `BoulderRanking.tsx:192`, `LeaderboardSummary.tsx:99`, `Home.tsx:150-154`
- **Beleg (selbst nachgerechnet):** `--muted #8c8576` erreicht 3,22 auf `--bg` / 3,54 auf `--surface` /
  3,05 auf `--surface-2`. `--faint #b6ae9e` erreicht 1,94 / 2,13 / 1,83, trägt aber Information
  (Abschnittstitel, Zeitstempel, „noch nicht versucht“, „Was ist neu?“). Weiß auf `--accent #e2522a`:
  3,84 (17px bold gilt nicht als „large text“). `--accent` als Text auf `--surface`: 3,70. Soll ist 4,5:1.
- **Fehlerszenario:** In heller Hallenbeleuchtung oder bei Blendung sind die 12px-Abschnittstitel
  („BOULDER (12)“, „ENDSTAND“) bei rund 2:1 und alle 12–13px-Hilfetexte bei rund 3:1 kaum lesbar, ebenso
  die Beschriftung der Primär-Buttons.
- **Vorschlag:** Zentral in den Tokens: `--muted` etwa `#655e50` (nachgerechnet 5,65 / 6,20 / 5,35 /
  4,92 auf bg / surface / surface-2 / surface-3; `#6b6455` läge auf surface-3 mit 4,50 genau an der
  Grenze), `--faint` nur für Deko/Chevrons und die Section-Labels auf `--muted`, für Weiß-auf-Akzent ein
  dunkleres Accent wie `#c4441f` (Weiß darauf 5,01; als Text auf surface 4,84).
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein *(B-5, C-4)*

#### UI-09 · mittel · UX – Touch-Ziele deutlich unter 44 px, eng nebeneinander, an Hauptaktionen
- **Ort:** `src/routes/SessionView.tsx:538-552` („⋯“ `h-8 w-8`, 4 px neben dem ungepolsterten
  „Verlassen“), `:674-680` („+ Hinzufügen“ 12px-Text ohne Padding), `:714` (Grad-Filter 30 px), `:753`
  (Farbfilter 24 px); `src/components/BoulderCard.tsx:140` (✎ 32 px);
  `src/components/ResultEditor.tsx:134` (kompakt 34 px), `:153` (Minus `w-7` = 28 px, bündig am Plus);
  `src/index.css:133` (`.step-btn` 32 px); `src/routes/FeedbackList.tsx:139`
- **Beleg:** siehe Klassen oben.
- **Fehlerszenario:** Mit Kreidefingern trifft man im kompakten „für andere eintragen“-Modus statt des
  28px-Minus das angrenzende Plus. Ein Fehlversuch zu viel wird gespeichert, und die Punkte des
  Mitspielers sinken. Wer „⋯“ antippt, trifft „Verlassen“ (das `confirm` fängt es ab, nervt aber). Die
  24px-Farbfilter sind kaum zu treffen.
- **Vorschlag:** Trefferflächen ≥ 44×44 px (notfalls unsichtbar per Padding/`::before`, Icon gleich groß).
  Plus und Minus im kompakten Modus mit Abstand trennen. „Verlassen“ ins Menü-Sheet verschieben oder
  polstern.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein *(C-6)*

### niedrig

#### UI-10 · niedrig · Robustheit – AddBoulder-/Feedback-Dialog: Schließen während des Speicherns, späte Callbacks, Scrim verwirft Eingaben
- **Ort:** `src/components/AddBoulderDialog.tsx:44-58`, `:78-88`, `:109`, `:156`;
  `src/components/FeedbackDialog.tsx:18-24`, `:46`, `:55`
- **Beleg:** `<div className="sheet-scrim" onClick={onClose}>`, „Abbrechen“ ohne `disabled={saving}`,
  `useDialogEscape(onClose, open)`, nach `await onSubmit(...)` folgt `onClose()`. Der Open-Effect setzt
  `error` und die Felder zurück, aber nicht `saving`.
- **Fehlerszenario:** Der Foto-Upload dauert im Hallen-WLAN, der Nutzer tippt „Abbrechen“ oder auf den
  Hintergrund. Scheitert der Upload danach, landet `setError` in einem unsichtbaren Dialog und wird beim
  nächsten Öffnen gelöscht, der Boulder fehlt ohne Meldung. Ist der Dialog inzwischen neu geöffnet, steht
  der Knopf noch auf „Speichere …“, und das späte `onClose()` schließt den halb ausgefüllten neuen Dialog.
  Unabhängig davon verwirft ein versehentlicher Tipp auf den Scrim-Streifen ein langes Feedback bzw.
  Foto, Grad und Farbe, weil beim Öffnen alles geleert wird.
- **Vorschlag:** Während `saving`/`deleting` Scrim, Escape (`useDialogEscape(onClose, open && !saving)`)
  und „Abbrechen“ sperren, wie EditSessionDialog/ReorderBouldersDialog es tun. Im Open-Effect `saving`
  zurücksetzen bzw. späte Antworten per Zähler verwerfen. Scrim-Klick bei geänderten Feldern ignorieren
  oder nachfragen.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein *(B-3, D-7, C-11)*

#### UI-11 · niedrig · Robustheit – Boulder bearbeiten: altes Foto wird gelöscht, bevor `updateBoulder` gelungen ist
- **Ort:** `src/routes/SessionView.tsx:444-455`
- **Beleg:** `imagePath = await uploadBoulderImage(…); await deleteBoulderImage(editingBoulder.image_path)`
  … erst danach `await updateBoulder(…)`
- **Fehlerszenario:** Jemand ersetzt das Foto seines eigenen Boulders, das Update scheitert (Netz,
  Boulder inzwischen gelöscht). `image_path` zeigt auf ein gelöschtes Objekt, alle sehen ein kaputtes
  Bild, und das neue Objekt verwaist. Fremde Fotos betrifft das nicht, weil die Storage-RLS das Löschen
  verhindert (siehe UI-12).
- **Vorschlag:** Hochladen → `updateBoulder` → erst bei Erfolg das alte Bild löschen; scheitert das
  Update, das neue Bild best-effort entfernen.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein *(A-3, D-4)*

#### UI-12 · niedrig · Korrektheit – Boulder bearbeiten schreibt den Schnappschuss vom Öffnen zurück; fremde Fotos verwaisen
- **Ort:** `src/routes/SessionView.tsx:431-434`, `:444-455`, `:476`;
  `supabase/migrations/0002_boulder_images.sql:38-45`
- **Beleg:** `openEditBoulder(b)` friert `b` ein; `updateBoulder` schreibt `difficulty`, `color` **und**
  `image_path` immer komplett.
- **Fehlerszenario:** (a) A öffnet den Bearbeiten-Dialog, B ergänzt währenddessen ein Foto, A ändert
  nur die Farbe: `image_path` fällt auf den alten Wert zurück, B's Foto ist weg und verwaist im Bucket.
  (b) A ersetzt oder entfernt das Foto von B oder löscht B's Boulder (seit `0009` erlaubt).
  `deleteBoulderImage` scheitert still an der Storage-RLS (nur eigener Ordner), das Objekt bleibt für
  immer liegen, weil `0012` den Pfad nicht mehr kennt.
- **Vorschlag:** Nur geänderte Felder senden, `image_path` nur bei `image`/`removeImage`. Für (b) das
  Löschen fremder Fotos serverseitig lösen (`security definer`-RPC oder Trigger, der alte Pfade zum
  Aufräumen vormerkt).
- **Aufwand:** M · **Konfidenz:** hoch · **braucht Migration:** ja, für (b) *(A-9)*

#### UI-13 · niedrig · Korrektheit – CreateSession: Fehlerpfade rund um die Karten-Vorauswahl
- **Ort:** `src/routes/CreateSession.tsx:52-72`, `:104-136`
- **Beleg:** `createSession(...)` und `addBouldersFromGym(...)` stehen im selben `try`, der `catch` setzt
  nur `error`/`submitting`. Das Laden der Vorauswahl hat `.catch(() => { /* ohne Vorauswahl
  weitermachen */ })`, der Submit ist nicht gesperrt, solange `gymBoulders` lädt.
- **Fehlerszenario:** (a) `createSession` gelingt, `addBouldersFromGym` scheitert. Der Nutzer bleibt im
  Formular, ein erneutes Absenden legt eine **zweite** Challenge an, und die erste bleibt verwaist (nicht
  im lokalen Verlauf; erreichbar nur über die Karte/„meine Challenges“, Cleanup nach 14 Tagen).
  (b) Schlägt das Laden der Vorauswahl fehl oder sendet der Nutzer vorher ab, entsteht ohne Meldung eine
  leere Challenge. (c) Nach dem Erstellen führt Zurück wieder auf `/create?modus=…` samt Router-State und
  Hinweis „N Boulder werden übernommen“ (Formularfelder sind leer, ein Duplikat braucht also bewusstes
  Neuausfüllen).
- **Vorschlag:** Die erzeugte Session in einer Ref merken: bei Folgefehler `rememberSession` +
  Navigation in die Challenge mit Hinweis „über + Hinzufügen → Vom Lageplan nachholen“. Den Submit
  sperren, solange die Vorauswahl lädt, und Ladefehler anzeigen. `navigate(…, { replace: true })` nach
  dem Erstellen.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein *(B-2, D-3, B-11)*

#### UI-14 · niedrig · A11y/Robustheit – Lösch-Sheet der Feedback-Liste ohne `role="dialog"`, `aria-modal`, Escape, Scroll-Sperre
- **Ort:** `src/routes/FeedbackList.tsx:162-164`; Folgewirkung `src/lib/pwaUpdate.ts:17-19`
- **Beleg:** `<div className="sheet-scrim" onClick={closeDelete}><div className="sheet !max-w-sm" …>`, kein
  `useDialogEscape` in der Datei.
- **Fehlerszenario:** Das einzige heutige Sheet, für das die Erledigung von CODE_REVIEW #12 nicht gilt:
  Screenreader erkennen keinen modalen Dialog, Escape schließt nicht. Weil `pwaUpdate` „Bedienung
  läuft“ nur an `[role="dialog"]` erkennt, lädt ein wartendes Update die Seite neu, wenn der Admin zum
  Passwort-Kopieren die App wechselt und zurückkommt. Sheet und gemerktes Passwort sind dann weg.
- **Vorschlag:** `role="dialog" aria-modal="true" aria-labelledby` und
  `useDialogEscape(closeDelete, pendingDelete != null)`, idealerweise als eigene kleine Komponente.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein *(B-4, C-1, D-9)*

#### UI-15 · niedrig · Robustheit – Keine Error Boundary: jeder Render-/Effekt-Fehler leert die ganze PWA
- **Ort:** `src/main.tsx:24-32`, `src/App.tsx:30-42`; ungeschützte `localStorage`-Zugriffe in Effects
  `src/routes/SessionView.tsx:172-183`, `:186-197`
- **Beleg:** `<StrictMode><BrowserRouter><AuthProvider><App/>…`. Im ganzen `src` gibt es keine
  `componentDidCatch`/`getDerivedStateFromError`.
- **Fehlerszenario:** Ein unerwarteter Laufzeitfehler (z. B. `localStorage` wirft bei gesperrten
  Website-Daten, oder ein unerwarteter Datenstand führt zu einem TypeError) unmountet den ganzen Baum. In
  der installierten PWA bleibt eine weiße Seite ohne Reload-Knopf. Ein konkreter heutiger Auslöser ist
  nicht belegt, darum „niedrig“.
- **Vorschlag:** Eine schlanke Boundary um `<Routes>` (zurücksetzbar über `key={location.pathname}`) mit
  „Neu laden“/„Zur Startseite“. Die Storage-Zugriffe in `try/catch` mit Lazy-Init
  (`useState(() => readHideOthers(id))`).
- **Aufwand:** S · **Konfidenz:** hoch (Lücke) / niedrig (Auslöser) · **braucht Migration:** nein *(B-7, D-6, A-11)*

#### UI-16 · niedrig · A11y – Dialoge ohne zugänglichen Namen und ohne Fokus-Rückgabe
- **Ort:** `src/hooks/useDialogEscape.ts:12-25`; Sheets `AddBoulderDialog.tsx:110`,
  `EditSessionDialog.tsx:97`, `ReorderBouldersDialog.tsx:98`, `ChangelogDialog.tsx:14`,
  `FeedbackDialog.tsx:56`, `ImageLightbox.tsx:25`, `PlayerDetail.tsx:167`, `BoulderRanking.tsx:114`,
  `SessionView.tsx:857`, `:899`
- **Beleg:** Alle Sheets haben `role="dialog" aria-modal="true"`, aber kein `aria-labelledby`/
  `aria-label`. Die Titel sind `<div>`s, das Menü-Sheet hat gar keinen Titel. `useDialogEscape` kennt
  nur Escape und `body.overflow`.
- **Fehlerszenario:** Der Screenreader kündigt nur „Dialog“ an. Nach dem Schließen landet der Fokus auf
  `<body>`, und man tabbt von oben neu durch die lange Boulder-Liste. Beim Wechsel „Selbst anlegen“ →
  AddBoulderDialog geht der Fokus verloren. (Die fehlende **Fokus-Falle** ist als #12 bekannt und hier
  nicht mitgezählt.)
- **Vorschlag:** `useDialogEscape` um eine optionale Container-Ref erweitern: Auslöser merken,
  ersten fokussierbaren Knoten fokussieren, beim Schließen zurückgeben (dabei gleich die Falle mitbauen).
  Titel als `<h2 id>` mit `aria-labelledby`, Menü mit `aria-label="Weitere Aktionen"`.
- **Aufwand:** M · **Konfidenz:** hoch · **braucht Migration:** nein *(C-5, A-8, Teil von B-8)*

#### UI-17 · niedrig · A11y – Escape beim Tastatur-Ziehen schließt den Sortier-Dialog und verwirft die Sortierung
- **Ort:** `src/components/ReorderBouldersDialog.tsx:61`, `:65`; `src/hooks/useDialogEscape.ts:15-18`
- **Beleg:** Der KeyboardSensor von dnd-kit bricht den Drag mit Esc ab (nur `preventDefault`), und
  `useDialogEscape` hört ebenfalls auf `document`, ohne `defaultPrevented` zu prüfen.
- **Fehlerszenario:** Ein Tastaturnutzer bricht einen einzelnen Zug mit Escape ab, und der ganze Dialog
  schließt. Alle ungespeicherten Umsortierungen sind verloren.
- **Vorschlag:** In `useDialogEscape` `if (e.defaultPrevented) return` oder im Dialog ein
  `isDragging`-Flag (`onDragStart/End/Cancel`) und `useDialogEscape(onClose, open && !isDragging)`.
- **Aufwand:** S · **Konfidenz:** mittel (am dnd-kit-Quelltext belegt, nicht ausprobiert) · **braucht Migration:** nein *(B-8, C-10)*

#### UI-18 · niedrig · UX – „Top“ antippen und zurücknehmen hinterlässt „Nicht geschafft“ statt „offen“
- **Ort:** `src/components/ResultEditor.tsx:75-87`
- **Beleg:** offen → Top speichert `attempts = 2` (ein impliziter Fehlversuch); Zurücknehmen:
  `apply(misses > 0 ? 'fail' : 'open', misses)` → `fail`/1.
- **Fehlerszenario:** Ein versehentliches „Top“ wird sofort zurückgenommen, gespeichert wird `fail`
  (bei `attemptCost > 0` mit Minuspunkten). Ist der Zähler ausgeblendet (Nur Flash, `attemptCost 0`),
  kommt der Boulder nie mehr auf „offen“ zurück, und BoulderRanking/Statistik zeigen einen Fail.
- **Vorschlag:** Beim Zurücknehmen den impliziten Fehlversuch abziehen bzw. bei ausgeblendetem Zähler
  immer auf `open` zurückfallen.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein *(A-6)*

#### UI-19 · niedrig · UX – Sortier-Dialog springt nach „Wieder öffnen“ von selbst auf
- **Ort:** `src/routes/SessionView.tsx:979-986`
- **Beleg:** `{isHost && !ended && <ReorderBouldersDialog open={reorderOpen} … />}`. Beim Spielende wird
  der Dialog ausgehängt, `reorderOpen` bleibt `true`.
- **Fehlerszenario:** Der Host sortiert gerade, ein Mitspieler beendet die Challenge (`shared_control`
  ist Standard), und die Sortierung ist verloren. Nach „Wieder öffnen“ erscheint der Dialog unvermittelt.
- **Vorschlag:** `open={reorderOpen && !ended}` und das Flag beim Spielende zurücksetzen, oder die
  Dialog-Flags in einem kleinen Reducer bündeln (Abschnitt 3).
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein *(A-10)*

#### UI-20 · niedrig · Korrektheit – Einstellungsdialog speichert geänderte Punkteregeln trotz Spielende
- **Ort:** `src/components/EditSessionDialog.tsx:32`, `:68-87`, `:112`
- **Beleg:** `ended` wird pro Render berechnet, `values` bleiben, und der Submit schickt die Scoring-Werte
  ohne Rücksicht auf `ended`.
- **Fehlerszenario:** Der Host ändert Flash-Punkte, währenddessen beendet jemand die Challenge. Die
  Regel-Panels verschwinden hinter dem Sperrhinweis, aber „Speichern“ schreibt die neuen Regeln und
  rechnet alle Ergebnisse neu (`set_result_points` ist nach Spielende erlaubt). Der Endstand verschiebt
  sich.
- **Vorschlag:** Bei `ended` die Scoring-Felder aus `session` statt aus `values` schicken und
  `willRecompute` auf `false` setzen. Mit UI-02 gemeinsam umsetzen.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein *(B-10)*

#### UI-21 · niedrig · Korrektheit – Punkte-Puls (`animate-bump`) bleibt nach doppeltem Nachladen hängen
- **Ort:** `src/components/LeaderboardSummary.tsx:27-38`, `src/components/Leaderboard.tsx:33-44`
- **Beleg:** `useEffect(() => { … setBump(true); const t = setTimeout(() => setBump(false), 650) … }, [me])`
  hängt an der Objekt-Identität.
- **Fehlerszenario:** Ein eigener Eintrag löst `refresh()` aus, der Score ändert sich, und `bump` wird
  `true`. Gut 150 ms später lädt das Realtime-Ereignis (bewusster Doppel-Fetch #11) erneut: `me` ist ein
  neues Objekt mit gleichem Score, der Cleanup löscht den Timer, der Zweig wird übersprungen, und `bump`
  bleibt `true`. Die Klasse bleibt stehen, die Animation läuft bei eigenen Einträgen nicht mehr.
- **Vorschlag:** Deps auf `me?.score` oder den Reset über `onAnimationEnd`; gemeinsamer Hook
  `useScoreBump(score)`.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein *(B-9)*

#### UI-22 · niedrig · Robustheit – „Laufende Sessions“: Spielerzahl veraltet, kein Nachladen nach dem Aufwachen
- **Ort:** `src/routes/Home.tsx:29-50`, `:137`
- **Beleg:** Der Channel `lobby-sessions` abonniert nur `sessions`. Es gibt keinen Reload bei
  `visibilitychange`/`online` und keinen Schutz der Antwort-Reihenfolge.
- **Fehlerszenario:** „3 Spieler“ bleibt bei Beitritt oder Austritt stehen. Nach Standby zeigt die Liste
  weiter beendete oder gelöschte Sessions, weil Realtime nichts nachliefert.
- **Vorschlag:** Neu laden bei `visibilitychange`/`online`, mit einfachem Anfragezähler (wie in
  `useRealtimeSession`).
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein *(B-13)*

#### UI-23 · niedrig · UX – Eingefügter Beitritts-Link wird von `maxLength={8}` zu Unsinn gekürzt
- **Ort:** `src/routes/JoinSession.tsx:81-84`, `src/lib/codes.ts:15-17`
- **Beleg:** `maxLength={8}`; `normalizeJoinCode` entfernt nur Leerzeichen; gültig ist alles ab 4 Zeichen.
- **Fehlerszenario:** Wer `https://…/join/5ZUKMJ` ins Code-Feld einfügt, bekommt „HTTPS://“ und dann
  „Keine Challenge mit diesem Code gefunden“.
- **Vorschlag:** Erst normalisieren (letztes Pfadsegment aus URLs ziehen, nur Code-Alphabet behalten),
  dann kürzen; auf genau die Code-Länge validieren.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein *(B-14)*

#### UI-24 · niedrig · A11y – Falsche bzw. kontextlose ARIA-Semantik (Stepper, Wertungswahl, Sortiergriff)
- **Ort:** `src/components/SessionSettingsFields.tsx:299-300` (`role="tab"` ohne `tablist`), `:343-353`
  (`aria-label="weniger"`/`"mehr"` dreimal identisch, Wert unverknüpft),
  `src/components/ReorderBouldersDialog.tsx:170` (`aria-label="Verschieben"` in jeder Zeile)
- **Fehlerszenario:** Der Screenreader liest dreimal „weniger/mehr“, ohne Flash/Top/Fehlversuch zu
  nennen, und sagt den neuen Wert nicht an. „Klassisch/Multiplikator“ wird als Registerkarte ohne Panel
  angekündigt. Jeder Griff heißt „Verschieben“.
- **Vorschlag:** `aria-pressed` (wie die Chips) statt `role="tab"`; `${label} verringern/erhöhen` plus
  `aria-live="polite"` für den Wert; `Boulder ${n} verschieben` und deutsche dnd-kit-`announcements`.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein *(B-15, C-9)*

#### UI-25 · niedrig · UX – Fixed-Overlays ignorieren die Safe-Area (Fullscreen-PWA mit `viewport-fit=cover`)
- **Ort:** `src/components/PlayerDetail.tsx:167`, `src/components/BoulderRanking.tsx:114`,
  `src/components/ImageLightbox.tsx:34`, `src/index.css:158-165` (`.sheet` unten fest `34px + 18px`),
  `src/routes/Home.tsx:159` (FABs), `src/routes/SessionView.tsx:1001` (Toast)
- **Beleg:** `body`-Padding mit `env(safe-area-inset-*)` greift für `position: fixed` nicht (CLAUDE.md
  sagt das selbst für GymMap, das es korrekt löst).
- **Fehlerszenario:** Auf Geräten mit Kamera-Ausschnitt liegen der Schließen-Knopf der Lightbox
  (`top-4`) und die Köpfe von PlayerDetail/BoulderRanking unter dem Cutout. FABs und Toast bei
  `bottom-5` kollidieren mit dem Home-Indikator.
- **Vorschlag:** Wie in GymMap `calc(env(safe-area-inset-top) + …)` bzw. `bottom: calc(20px +
  env(safe-area-inset-bottom))`; `.sheet` unten wie `.sheet-inline`.
- **Aufwand:** S · **Konfidenz:** mittel (nur am Code geprüft, geräteabhängig) · **braucht Migration:** nein *(C-7)*

#### UI-26 · niedrig · UX – In-App-„Zurück“-Links legen neue History-Einträge an
- **Ort:** `src/routes/SessionView.tsx:530` („Übersicht“), `src/routes/SessionLeaderboard.tsx:101-108`
  (Challenge-Name), `src/routes/FeedbackList.tsx:100` („Zurück“)
- **Beleg:** `<Link to="/">`/`<Link to={`/s/${sessionId}`}>` mit Push.
- **Fehlerszenario:** Startseite → Challenge → Rangliste → „‹ Challenge“, dann System-Zurück: Man landet
  wieder in der Rangliste, die History wächst im Kreis.
- **Vorschlag:** Wie `closePlayer` in SessionLeaderboard: bei vorhandenem App-Vorgänger
  (`location.key !== 'default'`) `navigate(-1)`, sonst `navigate(ziel, { replace: true })`.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein *(C-13)*

#### UI-27 · niedrig · Wartbarkeit – `SessionView` ist eine 1000-Zeilen-Komponente mit vermischten Verantwortungen
- **Ort:** `src/routes/SessionView.tsx:54-1013`
- **Beleg:** 14 `useState`, 9 `useEffect`, Join-Screen (343-381), 9 Mutations-Handler (383-525), drei
  Inline-Sheets (855-959), Filter-Korrektur per Effect (236-248), Sprung-Logik aus zwei Quellen
  (281-312), Toast.
- **Fehlerszenario:** Die Funde UI-01, UI-03, UI-11, UI-12 und UI-19 sitzen genau an den Nahtstellen
  (Snapshot-State, Dialog-Flags, Fehlerpfade), die in einer so großen Datei schwer zu überblicken sind.
  Die Handler sind nicht isoliert testbar.
- **Vorschlag:** siehe Abschnitt 3.
- **Aufwand:** L (in Schritten je S/M) · **Konfidenz:** hoch · **braucht Migration:** nein *(A-13)*

### Hinweis

#### UI-28 · Hinweis · Performance – Verlauf wird nach jedem Speichern neu in `localStorage` geschrieben
- **Ort:** `src/routes/SessionView.tsx:186-197`. **Beleg:** Deps `[session, myParticipant]`, und jedes
  `refresh()` liefert neue Objekte, also läuft `rememberSession` (JSON lesen und schreiben, bis 30
  Einträge) pro Tipp. **Fehlerszenario:** kein Fehler, nur unnötige synchrone Arbeit.
  **Vorschlag:** Deps auf die gemerkten Primitive. **Aufwand:** S · **Konfidenz:** hoch · **Migration:** nein *(A-12)*

#### UI-29 · Hinweis · Wartbarkeit – Doppelte Logik Create/Edit und zwischen den Overlays
- **Ort:** `src/routes/CreateSession.tsx:76-87`, `:104-119`; `src/components/EditSessionDialog.tsx:33-60`,
  `:68-84`; `STATUS_META`/`StatusBadge` identisch in `PlayerDetail.tsx:23-39` und
  `BoulderRanking.tsx:27-42`. **Fehlerszenario:** Ein neues Scoring-Feld kann in `scoringChanged`
  vergessen werden (TS meldet es nicht), dann wird nicht neu berechnet. **Vorschlag:**
  `settingsFromSession`, `scoringFromSettings`, `scoringEquals` neben `scoringFromSession`; `StatusBadge`
  als gemeinsame Komponente. **Aufwand:** S · **Konfidenz:** hoch · **Migration:** nein *(B-16)*

#### UI-30 · Hinweis · Robustheit – Keine Längenbegrenzung für Challenge-Name und Anzeigenamen
- **Ort:** `src/components/SessionSettingsFields.tsx:98-104`, `src/routes/CreateSession.tsx:207-214`,
  `src/routes/JoinSession.tsx:93-100`, `src/routes/SessionView.tsx:368`. **Fehlerszenario:** Ein
  versehentlich eingefügter Absatz landet in jeder Realtime-Payload und in der öffentlichen Lobby.
  **Vorschlag:** `maxLength` (z. B. 40/60) wie im FeedbackDialog; ein Server-CHECK wäre eine eigene
  Migration. **Aufwand:** S · **Konfidenz:** hoch · **Migration:** nein (optional ja) *(B-18)*

#### UI-31 · Hinweis · UX – Uneinheitliche Begriffe und ein veralteter Bestätigungstext
- **Ort:** `src/routes/Home.tsx:119` „Laufende Sessions“, `src/components/SessionSettingsFields.tsx:277`
  „laufende Session“ (sonst „Challenge“); `src/routes/SessionLeaderboard.tsx:112` „Leaderboard“ (sonst
  „Rangliste“); `src/routes/Home.tsx:137` „Spieler“ (sonst „Teilnehmer“);
  `src/components/ReorderBouldersDialog.tsx:105` ASCII-Anführungszeichen. Selbst ergänzt:
  `src/routes/SessionView.tsx:514` „Challenge wirklich **beenden und** löschen?“. Seit 1.27 ist
  „Beenden“ eine eigene, umkehrbare Aktion, der Text vermischt beides. **Vorschlag:** einheitlich
  „Challenge“, „Rangliste“, „Teilnehmer“, typografische „…“; Löschtext „Challenge endgültig löschen?“.
  **Aufwand:** S · **Konfidenz:** hoch · **Migration:** nein *(C-12 + eigener Fund)*

#### UI-32 · Hinweis · A11y – Pinch-Zoom global gesperrt bei vielen 10–12px-Texten in px
- **Ort:** `src/index.css:48` (`touch-action: pan-x pan-y`, laut Kommentar bewusst), Badges
  `text-[10px]` u. a. `PlayerDetail.tsx:34`, `Leaderboard.tsx:74`, `BoulderCard.tsx:129`.
  **Fehlerszenario:** Sehschwache können 10px-Badges mit geringem Kontrast nicht vergrößern.
  **Vorschlag:** Die Entscheidung kompensieren: informativer Text ≥ 12 px, Schriftgrößen in `rem`.
  **Aufwand:** M · **Konfidenz:** mittel · **Migration:** nein *(C-14)*

#### UI-33 · Hinweis · Doku – Veralteter Kommentar im FeedbackDialog
- **Ort:** `src/components/FeedbackDialog.tsx:6-8`: „per RLS nur einfügbar, nicht lesbar“. Seit `0006`
  ist die Tabelle lesbar, `/feedback` ist öffentlich. **Vorschlag:** Kommentar korrigieren.
  **Aufwand:** S · **Konfidenz:** hoch · **Migration:** nein *(B-19)*

#### UI-34 · Hinweis · UX – Bottom-Sheets mit Eingabefeldern und Bildschirmtastatur ungeprüft
- **Ort:** `src/index.css:152-165` (`.sheet-scrim` `fixed inset-0 items-end`), `FeedbackDialog.tsx:103`;
  kein `interactive-widget` im viewport-Meta. **Fehlerszenario:** Auf Chrome Android ≥ 108/iOS
  verkleinert die Tastatur nur den visuellen Viewport, und „Senden“/„Löschen“ liegen eventuell dahinter.
  **Vorschlag:** auf echten Geräten testen, bei Bedarf `interactive-widget=resizes-content` oder
  `visualViewport`. **Aufwand:** S · **Konfidenz:** niedrig (nur am Code geprüft) · **Migration:** nein *(C-15)*

#### UI-35 · Hinweis · Sicherheit – react-router-dom 6.30.4 (GHSA-wrjc-x8rr-h8h6): App **nicht betroffen**
- **Ort:** `package-lock.json` (6.30.4); alle Senken: `CreateSession.tsx:35/43/132`, `Home.tsx:91/125/162`,
  `JoinSession.tsx:44`, `SessionLeaderboard.tsx:74/103`, `SessionView.tsx:293/489/520/663/808/880/924`,
  `App.tsx:40` (`<Navigate to="/">`); zur Sicherheit auch außerhalb der Bahn nachgesehen:
  `GymMap.tsx:448/558-562/862` (ebenfalls `/create` bzw. `/s/${id}…`), `src/components/lageplan/` enthält
  keine `navigate`/`to=`/`href=`-Senke.
- **Urteil:** Ein Open Redirect per Backslash setzt voraus, dass ein nutzerkontrollierter Wert **am
  Pfadanfang** eines `to`/`navigate`-Ziels steht (z. B. `/\evil.com`). Das kommt nirgends vor: Jedes
  Ziel beginnt mit einem festen Literal (`/s/…`, `/karte?…`, `/create`, `/feedback`, `/`) oder ist nur
  `{ search }`. `sessionId` aus `useParams`, Ids aus `localStorage` und der DB landen immer hinter `/s/`
  bzw. in Query-Werten. `SessionView.tsx:293` nutzt die bereits auf `/s/:sessionId` gematchte
  `location.pathname`. Der Join-Code geht nur in einen PostgREST-Filter, nie in eine Route. Der
  Teilen-Link (`ShareSession.tsx:6`) baut auf `location.origin` + DB-Code auf. Es gibt keinen
  `redirect`/`next`-Parameter, kein `window.open`/`location.href` und kein `href` aus Nutzerdaten.
- **Vorschlag:** Bei der nächsten Abhängigkeitspflege auf 6.30.6 heben (`npm audit fix`). Die
  Konvention „Navigationsziele immer mit festem Präfix“ beibehalten.
  **Aufwand:** S · **Konfidenz:** hoch · **Migration:** nein *(D-13)*

## 3. Refactoring-Vorschlag für `SessionView`

Ziel: SessionView auf Daten-Orchestrierung + Layout (~250 Zeilen) bringen, **ohne Verhaltensänderung**,
in Schritten, die sich je einzeln reviewen lassen. Reihenfolge nach Risiko:

1. **Reine Präsentation herausziehen (sehr geringes Risiko):** `SessionJoinForm` (343-381, mit eigenem
   `joinName`/`joining`/`error`, löst UI-03 gleich mit), `SessionEndBanner` (560-612), `ScoringSummary`
   (620-657), `BoulderFilterBar` (684-788), `SessionMenuSheet` (897-959) und `AddSourceSheet` (855-895),
   die Sheets je mit eigenem `useDialogEscape`, damit UI-04/UI-16 an einer Stelle lösbar werden.
2. **Hooks für gekoppelten State (gering):** `useBoulderFilters(boulders, mine)`, das die
   Korrektur-Effects 236-248 durch Ableitung ersetzt (effektiver Filter = gewählter, falls noch
   verfügbar); `useHideOthers(sessionId)` mit Lazy-Init und `try/catch`;
   `useBoulderJump({ boulders, searchParams, location, resetFilters })` für 270-312;
   `useGymBoulderRefs(boulders)` für 118-144 (statt IIFE im JSX, 795-805).
3. **Mutationen bündeln (mittel, berührt Fehlerpfade):** `useSessionActions(session, userId,
   myParticipant, refresh)` mit `saveResult` (gibt ein Promise zurück und ist damit die Basis für UI-01),
   `submitBoulder` (korrigierte Foto-Reihenfolge UI-11, Diff-Update UI-12), `deleteBoulder`, `reorder`,
   `leave`, `setEnded`, `deleteSession` und dem Toast-State. Die Handler werden so mit gemocktem `api.ts`
   in Vitest testbar. Die Dialog-Flags in einen kleinen Reducer `useSessionDialogs`, der „nie stapeln“
   und das Zurücksetzen bei Spielende (UI-19) erzwingt.
4. **Optional, nur wenn gemessen:** `React.memo` für `BoulderCard` mit stabilen Callbacks (heute
   Inline-Closures pro Karte). Mangels Messung kein Fund.

**Risiken:** Schritt 2 hängt an der Effect-Reihenfolge resetFilters → highlight → rAF-Scroll, die
erhalten bleiben muss. Schritt 3 ändert die Signatur von `onSave` (void → Promise) in
BoulderCard/ResultEditor und gehört mit UI-01 in einen Commit, inklusive Test der Fremd-Zeilen
(`shared_scoring`). Ohne Komponenten-Tests sind die Schritte 1–2 per Sichtprüfung im Browser abzunehmen
(nicht gegen die Produktiv-DB).

## 4. Bekannte Punkte – Status

- **CODE_REVIEW #12 (Dialog-A11y) – im Kern noch zutreffend, aber eine neue Lücke.** Inventar per Grep
  (alle 9 `sheet-scrim`-Vorkommen plus die drei `fixed inset-0`-Overlays gegen `role="dialog"` abgeglichen):
  `role="dialog"` + `aria-modal` + `useDialogEscape` haben AddBoulderDialog, ChangelogDialog,
  EditSessionDialog, FeedbackDialog, ReorderBouldersDialog, ImageLightbox, PlayerDetail, BoulderRanking
  sowie Menü- und Quellen-Sheet in SessionView. **Ausnahme:** das Lösch-Sheet in `FeedbackList.tsx:162-164`
  (→ UI-14). Die fehlende Fokus-Falle bleibt wie akzeptiert offen. Neu gemeldet sind nur die fehlenden
  zugänglichen Namen und die Fokus-Rückgabe (UI-16) sowie der Escape-Konflikt im Sortier-Dialog (UI-17).
- **CODE_REVIEW #11 (doppelte Fetches) – noch zutreffend, bewusst, aber mit Nebenwirkungen:** Das zweite
  Nachladen lässt den Punkte-Puls hängen (UI-21) und vergrößert das Zeitfenster für zurückspringende
  Zähler (UI-01 b). Kein eigener Fund.
- **CODE_REVIEW #4 (Fehler-Toast + Reset via `refresh()`, „erledigt 1.3.2“) – nur halb erledigt:** Der
  Toast kommt, der Reset des optimistischen Editor-Stands wirkt nicht (→ UI-01). Der Kommentar
  `SessionView.tsx:405-406` beschreibt ein Verhalten, das es nicht gibt.
- **Bewusste UI-Entscheidungen aus CLAUDE.md – wie dokumentiert umgesetzt:** „Andere ausblenden“
  standardmäßig an (`SessionView.tsx:171`), Sortieren nur durch den Host und nur am Griff
  (`ReorderBouldersDialog.tsx:167-173`), Boulder-Liste nicht ziehbar, keine Gäste (Eingabezeilen nur für
  aktive Teilnehmer, `:154-157`), `myParticipant` nur aktiv (`:102-109`), Phase nur über
  `useSessionPhase`, Sperre über `lockedReason`/`<fieldset disabled>`, Spieler-Vergleich in `?player=`,
  Moduswahl in `?modus=`, Feedback-Passwort nur im React-State.
- **„Bewusst (noch) nicht gebaut“ – weiter zutreffend:** keine Host-Korrektur fremder Ergebnisse im UI,
  keine Pro-Boulder-Detailansicht, keine Offline-Eingabe, kein Archivieren. Jedes aktive Mitglied darf
  die Challenge löschen (mit `confirm`, siehe aber den Text in UI-31).

## 5. Widerlegte Funde

- **B-12** Scroll-Position bleibt beim Routenwechsel: Die Zielrouten rendern zuerst kurz „Lädt …“, das
  Dokument wird kürzer, und der Browser klemmt den Scroll auf 0.
- **B-17** Kopfstreifen zählt Ausgetretene: Der Zweig „{n} Teilnehmer“ in `LeaderboardSummary` ist
  unerreichbar, weil die Komponente erst nach dem Early Return für Nicht-Mitglieder rendert.
- **D-12** Kopieren/Teilen ohne Rückmeldung: Erfolg zeigt „Kopiert ✓“, das Ausbleiben ist sichtbar; die
  Fehlerfälle (HTTP im LAN) betreffen nur die Entwicklung.
- **A-14** Route `/s/:sessionId` ohne `key`: Es gibt keinen In-App-Weg direkt von `/s/A` nach `/s/B`, und
  `useRealtimeSession` verwirft fremde Antworten über `activeId`. Höchstens eine vorbeugende Empfehlung.
- **D-10** Keine Fokus-Falle/-Rückgabe: Die Falle ist bekannter Punkt #12 (→ Abschnitt 4), die Rückgabe
  steckt in UI-16.
- **D-13** Router-Advisory: kein ausnutzbarer Pfad. Als ausdrückliches Urteil in UI-35 übernommen.
- Teilwiderlegungen: **A-11 (a)** Flackern von „Andere ausblenden“ (der Effect läuft schon während
  „Lädt …“); **B-11 (a)** „ausgefülltes Formular nach Zurück“ (Felder sind leer, nur der Router-State
  bleibt); **B-2** „kommt nie zu ihr“ (über die Karte/„meine Challenges“ erreichbar); **D-7**
  Duplikat-Szenario konstruiert; Fokus-Falle in **C-5/B-8/A-8** ist bekannt (#12).

## 6. Außerhalb der Bahn

Beobachtungen der Finder, nicht weiter verifiziert, je eine Zeile:

- `src/lib/localHistory.ts:38`, `:43`: `localStorage.setItem` ohne `try/catch`, aus Effect bzw. nach
  erfolgreichem Verlassen/Löschen aufgerufen (Bezug UI-15).
- `src/hooks/useRealtimeSession.ts:173-177`: Der `sessions`-Kanal abonniert nur `UPDATE`. Eine gelöschte
  Challenge merken andere Geräte erst beim Aufwachen oder bei der nächsten Aktion (Rohfehler).
- `src/hooks/useRealtimeSession.ts:65-67`: `loadTable('session')` ignoriert `null` (gelöscht) und setzt
  kein `notFound`, nur `loadAll` erkennt es.
- `src/hooks/useRealtimeSession.ts:43-50`: Beim Wechsel der `sessionId` wird nichts zurückgesetzt, also
  kurz alte Daten unter neuer URL (heute ohne In-App-Pfad).
- `src/lib/api.ts:457-494`: `upsertResult` ohne Versions-/Reihenfolgeschutz; parallele Upserts committen
  in beliebiger Reihenfolge (Grundlage von UI-01 b).
- `src/lib/api.ts:202-207`, `:423-428`: `updateSession`/`updateBoulder` mit `.single()`. Bei 0 Zeilen
  (RLS/gelöscht) erscheint „Cannot coerce the result to a single JSON object“ statt der freundlichen
  Meldung.
- `src/lib/api.ts:159-160` und `:20-21`: veraltete Kommentare („nur Host darf löschen“, „Feedback nicht
  lesbar“).
- `src/lib/images.ts:107-114`: `storage.remove()` wirft bei RLS-Ablehnung nicht, sondern liefert
  `{ error }`. Das `try/catch` fängt nichts, abgelehnte Löschungen bleiben unsichtbar (Bezug UI-12).
- `src/lib/pwaUpdate.ts:17-19`: „Bedienung läuft“ hängt allein an `[role="dialog"]`. Halb ausgefüllte
  Formulare (CreateSession Schritt 2, JoinSession, Inline-Beitritt) verwirft der Update-Reload beim
  Zurückkehren in die App (z. B. nach dem Code-Nachschauen im Messenger). Robuster wäre ein Zähler in
  `useDialogEscape` plus „dirty“-Formulare.
- `src/lib/pwaUpdate.ts:18` + `src/components/lageplan/BoulderMapSheet.tsx:50`: Das nicht-modale
  Karten-Sheet mit `role="dialog"` blockiert Updates, solange es offen ist (Bahn 4).
- `src/routes/GymMap.tsx:869-873`: Das Menü-Sheet der Karte hat dasselbe Muster ohne Namen und ohne
  Fokus-Rückgabe (Bahn 4).
- `supabase/migrations/0006_feedback.sql`: kein Längen-CHECK auf `feedback.name`/`message`, die 60/2000
  gelten nur im UI (Bahn 1).
- `src/routes/FeedbackList.tsx:66` / `0010_feedback_admin_hash.sql:28`: Das Passwort wird clientseitig
  getrimmt, ein Passwort mit Rand-Leerzeichen ist nie eingebbar (Randfall).
