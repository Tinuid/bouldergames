# Audit Bahn 4 – Hallenkarte (`/karte`)

Stand `main` @ `92c287a`, Version 1.29.0, geprüft am 14.11.2026. Nur gelesen, nichts ausgeführt außer `grep`/Lesen.

**Vorgehen.** Ein Workflow mit 9 Agenten: vier Finder liefen parallel (a: Gesten und Geometrie, b: `GymMap`, Modi, URL und Admin, c: Rendering und Performance der `lageplan/*`-Komponenten, d: A11y, Mobile und Testlücken). **Abweichung vom Muster:** Um bei rund 15 Agenten zu bleiben, gab es nicht einen Skeptiker pro Fund, sondern pro Finder. Ein unabhängiger Code-Skeptiker hat jeweils alle Funde ab „mittel“ dieses Finders einzeln zu widerlegen versucht, mit Urteil je Fund. Ein weiterer Agent hat alle 58 Funde der Stufen „niedrig“ und „Hinweis“ gesammelt geprüft. Ein Fund der Stufe kritisch oder hoch kam nicht vor, darum lief die zweite Skeptiker-Linse („echtes Handy“) nie. Kein Fund ab „mittel“ wurde widerlegt, einige wurden herabgestuft. Bei allen Funden ab „mittel“ hat der Skeptiker den Codeauszug an der genannten Zeile gefunden. Die tragenden Funde habe ich zusätzlich selbst am Code nachvollzogen:
- MAP-01: `useSvgPanZoom.ts:359–405`
- MAP-02: `GymMap.tsx:270–320`, `565–600`, `636–676`, `880–900`
- MAP-03: `api.ts:588–662` und `node_modules/@supabase/postgrest-js/dist/index.mjs:373–386`
- MAP-04: `GymMap.tsx:120–152`
- MAP-06: `GymMap.tsx:862`, `SessionView.tsx:285`, `808` **Nichts davon ist auf einem Gerät reproduziert**, weil laut Vorgabe kein Browser- oder Gerätetest erlaubt war. Wo ein Szenario Geräteverhalten annimmt, steht das dabei.

---

## 1. Kurzurteil

Die Hallenkarte ist sorgfältig gebaut: Die Geometrie steckt DOM-frei und getestet in einem eigenen Modul, Pan und Zoom laufen ohne Bibliothek, und das Admin-Passwort bleibt im React-State. Von den sieben CLAUDE.md-Invarianten hält der Code vier vollständig, eine mit Einschränkung und zwei nur teilweise, beide wegen der Zoom-Quantelung. Die eigentlichen Schwächen liegen im **Zustandsmodell von `GymMap`**: Lose Flags statt einer Modus-Maschine erlauben ungültige Kombinationen, und eine davon schreibt Daten (MAP-02). Hinzu kommt die **Fehlerbehandlung**: Supabase-Fehler sind keine `Error`-Instanzen, deshalb ist die Passwort-Erkennung tot (MAP-03). Daneben gibt es einen echten Gestenfehler (Zwei-Finger-Verschieben bewegt die Karte nicht, MAP-01), eine History-Schleife (MAP-06) und Lücken bei Tastatur und Screenreader. Kein Fund braucht eine Migration, keiner ist kritisch oder hoch.

**Stärken**
1. **Saubere Geometrie-Schicht:** `src/lib/mapGeometry.ts` ist rein und DOM-frei. Die Tests prüfen echte Eigenschaften, etwa ob jede Ecke auf jeder Zoomstufe zentrierbar ist und ob `clampView` idempotent ist (`mapGeometry.test.ts:110–144`).
2. **Robuste Gesten-Buchhaltung:** `pointercancel` räumt wie `pointerup` auf (`useSvgPanZoom.ts:452–458`), `setPointerCapture` steht wegen WebKit in `try/catch` (`:322–326`). Der Wheel-Listener ist bewusst nativ mit `passive: false` gebunden (`:489`). Beim Abräumen setzt der Hook die rAF-Handles zurück und bleibt so StrictMode-fest (`:180–193`). Alle Listener werden symmetrisch abgemeldet.
3. **Pan erzeugt keinen React-Render:** Die `viewBox` wird imperativ im rAF geschrieben (`useSvgPanZoom.ts:94–107`). `MapDot` ist `memo` mit primitiven Props. Der Tap-Handler liest über `stateRef`/`panZoomRef`, ohne den Hook neu zu binden, und der Treffer-Test rechnet auf denselben entzerrten Koordinaten, die auch gezeichnet werden (`GymMap.tsx:254–361`).
4. **Gradient-Defs ohne Kollision:** Pro Zweiton-Farbe gibt es einen Verlauf, mit eigenem Präfix aus `useId` ohne Doppelpunkte. Die große Karte und viele MiniMaps stören sich nicht (`MapDot.tsx:8–26`, `MiniMap.tsx:39`). Die Polygone werden einmal auf Modulebene geparst (`areas.ts:173`).
5. **Drift-Schutz Code ↔ DB:** `areas.test.ts:35–40` liest das CHECK-Vokabular direkt aus Migration `0018`. Asynchrone Ladepfade sind abbrechbar (`cancelled`-Flags in `GymMap.tsx:126–151` und `useRealtimeGym.ts:38–68`).

### Invarianten aus CLAUDE.md

| # | Invariante | Gehalten? | Beleg |
|---|---|---|---|
| 1 | `viewBox` imperativ, nie als React-Attribut | **ja** | `LageplanMap.tsx:61–75` (kein `viewBox` im JSX). Gesetzt nur über `useSvgPanZoom.ts:96` und vor dem ersten Paint synchron in `:155`. |
| 2 | `view.w/h` folgt dem Container-Seitenverhältnis (Resize/Rotation) | **ja** | Jeder Schreibweg läuft über `applyView` → `clampView` (`h = w/aspect`, `mapGeometry.ts:111–112`), der ResizeObserver erhält Zoom und Mitte (`useSvgPanZoom.ts:138–148`). Bei Größe 0 bricht `measure` ab (`:124`), heute nicht erreichbar. |
| 3 | Zoom nur gequantelt im State, kein setState pro Frame | **teilweise** | Pointer-Gesten committen erst in `endGesture` (`:308`). Das Wheel committet aber bei jedem Event (`:486`, MAP-17), und der lineare Schritt `ZOOM_STEP = 0.05` lässt `zoomQ` beim Pinch über Zoom ≈ 1 fast jeden Frame wechseln (MAP-08). |
| 4 | Treffer über `nearestDot`, Pan auf Punkt löst keine Auswahl aus | **ja**, mit Einschränkung | `useSvgPanZoom.ts:414–415` (Tipp nur bei `!everMulti`, ≤ 8 px, < 600 ms) und `GymMap.tsx:295–296`. Der erste Tipp eines Doppeltipps wird aber als Tipp ausgeführt (MAP-02, MAP-12). |
| 5 | Gefilterte Punkte ausgegraut statt versteckt, raus aus dem Treffer-Test | **ja** | `GymMap.tsx:235` (`dimmed`), `MapDot.tsx:78` (Opacity 0,18), `GymMap.tsx:360` (`visibleDots`). Folgeprobleme stehen in MAP-27 und MAP-28. |
| 6 | Punktebene `pointer-events: none` | **ja** | `MapDots.tsx:67`, ebenso Geist-Punkt, Labels und Titel. |
| 7 | Punkt- und Labelgröße hängen nur am gequantelten Zoom | **teilweise** (formal ja, im Zweck verfehlt) | `dotRadius(zoomQ)` in `GymMap.tsx:331`, `labelSize(zoomQ)` in `LageplanLabels.tsx:22`. Wegen des linearen Schritts trotzdem nahezu ein Render pro Pinch-Frame (MAP-08). |

### Weitere Schwerpunkte ohne eigenen Fund

- **Safe-Area bei `fixed inset-0`:** Gehalten. Der Root setzt die Safe-Area oben, links und rechts (`GymMap.tsx:548–554`), die Filterleiste unten (Home-Indicator, `MapFilterBar.tsx:84`), und `.sheet-inline` nutzt `env(safe-area-inset-bottom)`. Nur die allgemeinen `.sheet`-Dialoge haben ein festes Padding (siehe „Außerhalb der Bahn“).
- **Admin-Passwort:** Es liegt nur im React-State (`GymMap.tsx:97`) und taucht nicht in URL, Web Storage oder `console` auf. Es wird serverseitig geprüft, bevor der Modus aufgeht (`:475–482`). Offen sind die tote Erkennung eines falschen Passworts (MAP-03), das Speicherangebot des Passwortmanagers (MAP-42) und die fail-open-Sperre bei `gym == null` (MAP-40).
- **Ungültige oder unbekannte `?session=`:** Es gibt keinen Absturz. `getSessionById` liefert `null`, dann erscheinen weder Banner noch Kontext. Wirft die Abfrage, erscheint der Toast „Die Challenge konnte nicht geladen werden.“ (`GymMap.tsx:126–151`). `&pick=1` startet trotzdem den Auswahlmodus, der dann ohne Kontext die normalen Aktionen „Zu Challenge“ und „Neue Challenge“ anbietet (`GymMap.tsx:805–831`), und das ist harmlos. Problematisch sind nur gültige, aber beendete oder fremde Challenges (MAP-04).
- **Listener-Cleanup bei Unmount/Routenwechsel:** Gehalten. ResizeObserver, Wheel, `gesture*`, rAF und Long-Press-Timer werden abgeräumt (`useSvgPanZoom.ts:159, 168–171, 180–193, 490`).

---

## 2. Funde

**Übersicht:** kritisch 0 · hoch 0 · mittel 11 · niedrig 24 · Hinweis 16 (nach Dedup, aus 78 Rohfunden). Migration nötig: bei keinem.

### Mittel

#### MAP-01 · Pinch ankert an der *neuen* Fingermitte, Zwei-Finger-Verschieben bewegt die Karte nicht
- **Schwere:** mittel · **Kategorie:** Korrektheit · **Ort:** `src/hooks/useSvgPanZoom.ts:379` (dazu `:363`, `:381`)
- **Beleg:**
  ```ts
  pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })   // :363 – neue Position zuerst
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }                  // :375 – neue Mitte
  const anchor = toUser(mid.x, mid.y)                                     // :379
  pinchRef.current = { dist }                                             // :381 – keine alte Mitte
  ```
- **Fehlerszenario:** Der Anker ist der User-Punkt unter der neuen Mitte, und `viewForAnchor` legt ihn wieder auf die neue Mitte. Bei gleichem Fingerabstand gilt also `x = anchor.x − fracX·w = view.x`, und der View ändert sich nicht. Auf dem Handy heißt das: Zwei Finger parallel ziehen verschiebt die Karte nicht. Beim typischen Pinch, bei dem der Daumen steht und der Zeigefinger zieht, driftet der Punkt unter dem Daumen weg, statt am Finger zu bleiben. Der Kommentar `:376` („User-Punkt unter der *bisherigen* Fingermitte“) beschreibt das richtige Verhalten, der Code setzt es nicht um. Abgemildert wird das nur, weil Ein-Finger-Pan funktioniert.
- **Vorschlag:** `pinchRef = { dist, mid }` führen. Den Anker aus der alten Mitte bilden und an der relativen Position der neuen Mitte platzieren. Beim Übergang 1→2 (`:352`) und 3→2 die Mitte initialisieren (siehe MAP-13). Den Schritt als reine Funktion `pinchStep(view, prevA, prevB, a, b, rect)` nach `mapGeometry.ts` verlegen und testen.
- **Aufwand:** S · **Konfidenz:** hoch (Rechnung nachvollzogen, nicht auf dem Gerät reproduziert) · **Migration:** nein

#### MAP-02 · Scharfes „Verschieben“ überlebt Moduswechsel und „Bearbeitung beenden“, auch der erste Tipp eines Doppeltipps verschiebt
- **Schwere:** mittel · **Kategorie:** Korrektheit · **Ort:** `src/routes/GymMap.tsx:282` (dazu `:588–591`, `:890`, `useSvgPanZoom.ts:433–434`)
- **Beleg:**
  ```ts
  if (admin && moving && adminKey) {        // handleTap prüft das VOR dem mode-Check
    const id = moving
    setMovingId(null)
    moveGymBoulder({ key: adminKey, id, x: p.x, y: p.y, area: areaAt(p.x, p.y) })
  ```
- **Fehlerszenario:** `movingId` hängt weder an `mode` noch an `adminKey`, und nichts setzt es zurück.
  - **(a)** Ein Admin tippt bei scharfem Verschieben auf „Auswählen“. Fadenkreuz und „Hierhin“ verschwinden, das Banner sagt weiter „Neue Position antippen“. Der nächste Tipp, gedacht als Auswahl von B, setzt Boulder A auf B.
  - **(b)** Ein Admin wählt bei scharfem Verschieben im Menü „Bearbeitung beenden“ (`:890` setzt nur `adminKey` zurück). Nach dem erneuten Entsperren versetzt der erste Tipp A. Das Banner zeigt dann zwar wieder „Neue Position antippen“ (`:662`, weil `movingId` noch gesetzt ist), es ist also nicht ganz still, aber unerwartet: Wer frisch entsperrt, rechnet nicht mit einem halb erledigten Verschieben von vorhin.
  - **(c)** `onTap` feuert schon beim ersten `pointerup`, der Doppeltipp wird erst beim zweiten erkannt. Wer per Doppeltipp in die Zielgegend zoomen will, hat A beim ersten Tipp schon an eine ungenaue Stelle geschrieben.

  In allen drei Fällen geht die Änderung per Realtime an alle Geräte, und es gibt kein Rückgängig. Fehlgriffe wahrscheinlicher machen die kleinen Bedienelemente aus MAP-10. Das Verschieben per zweitem Tipp selbst ist akzeptiert, hier geht es um die Zustandsfehler.
- **Vorschlag:** `movingId`, `placeAt` und `editing` beim Wechsel in den Auswahlmodus und bei jedem Admin-Ende zurücksetzen. „Auswählen“ ausblenden, solange `movingId` gesetzt ist. Im Verschiebe-Zustand den Tipp erst nach `DOUBLE_TAP_MS` bestätigen oder dort nur „Hierhin“ zulassen. Strukturell löst das der Reducer aus Abschnitt 3.
- **Aufwand:** S (Reset) bis M (Reducer) · **Konfidenz:** hoch · **Migration:** nein

#### MAP-03 · Supabase-Fehler sind keine `Error`-Instanzen: Passwort-Erkennung tot, Fehlertexte generisch oder „[object Object]“
- **Schwere:** mittel · **Kategorie:** Korrektheit · **Ort:** `src/lib/api.ts:589` (Auswirkung in `GymMap.tsx:288, 524, 699, 810`, `AdminUnlockSheet.tsx:47`, `MapBoulderDialog.tsx:108/122`)
- **Beleg:**
  ```ts
  return err instanceof Error && /passwort/i.test(err.message)
  ```
  postgrest-js 2.106.2 baut den Fehler per `JSON.parse(body)` als Plain Object (`index.mjs:373`). Eine `PostgrestError`-Instanz entsteht nur bei `throwOnError` (`:386`), und das setzt die App nirgends.
- **Fehlerszenario:**
  1. Wer beim Entsperren ein falsches Passwort tippt, liest „Prüfung fehlgeschlagen.“ statt „Falsches Passwort“ und hält es für ein Netzproblem.
  2. Wird das Passwort geändert, während jemand bearbeitet, wird `setAdminKey(null)` nie erreicht. Jede Aktion meldet dann nur „Verschieben fehlgeschlagen.“.
  3. „Hinzufügen“ in eine fremde oder verlassene Challenge zeigt den Toast „[object Object]“ (`GymMap.tsx:810`, `String(err)`).
- **Vorschlag:** Einen zentralen Wrapper in `api.ts` bauen (`throw toError(error)` → `Object.assign(new Error(error.message), { code })`). `isWrongPasswordError` auf `code === '28000'` umstellen statt auf eine Regex über den Text. **Achtung:** Sobald der Reset greift, wird das stille `return` in `handleDialogSubmit` real (MAP-39) und muss mit behoben werden. Das Muster betrifft die ganze App, siehe „Außerhalb der Bahn“.
- **Aufwand:** S · **Konfidenz:** hoch (an `node_modules` geprüft) · **Migration:** nein

#### MAP-04 · Kontext-Challenge aus `?session=` wird weder auf Spielende noch auf Mitgliedschaft geprüft
- **Schwere:** mittel · **Kategorie:** Korrektheit · **Ort:** `src/routes/GymMap.tsx:136` (Banner und Footer `:644–655`, `:805–810`)
- **Beleg:** `if (session) setContextSession({ id: session.id, name: session.name })`
- **Fehlerszenario:** Eine Challenge ist beendet (`ends_at` gesetzt). Ein Teilnehmer nutzt „Auf der Karte zeigen“, das nicht an die Phase gebunden ist. Das Banner bietet „Boulder hinzufügen“ an, und `addBouldersFromGym` fügt ein, weil `boulders` bewusst keinen Sperr-Trigger hat. Die beendete Challenge bekommt neue Boulder, obwohl `SessionView` das Hinzufügen nach Spielende ausblendet und `listMySessions` beendete Challenges ausdrücklich herausfiltert (`api.ts:718`). Auch `&pick=1` startet direkt im Auswahlmodus. Mit der `?session=` einer verlassenen oder fremden Challenge scheitert der Insert an der RLS, und es erscheint „[object Object]“ (MAP-03).
- **Vorschlag:** Im Kontext-Effekt die ganze Session halten und `sessionPhase()` sowie die aktive Mitgliedschaft prüfen. Ist die Challenge beendet oder man ist kein Mitglied, nur „ansehen“ anbieten und `pick=1` ignorieren.
- **Aufwand:** S · **Konfidenz:** hoch · **Migration:** nein

#### MAP-05 · Verschieben überschreibt den gespeicherten, ggf. von Hand korrigierten Bereich mit dem `areaAt`-Schätzwert
- **Schwere:** mittel (ein Skeptiker: niedrig) · **Kategorie:** Korrektheit · **Ort:** `src/routes/GymMap.tsx:285` und `:696`
- **Beleg:** `moveGymBoulder({ key: adminKey, id, x: p.x, y: p.y, area: areaAt(p.x, p.y) })`. Die RPC setzt `area = p_area` ohne Bedingung (`0016_gym_admin.sql:145`).
- **Fehlerszenario:** Ein Boulder liegt in der Konkavität eines Wandbands, und sein Bereich wurde im Dialog von Hand korrigiert. Nach `0018` justiert der Admin die Position um ein paar Einheiten nach, wie CLAUDE.md es empfiehlt. Dabei landet still wieder der falsche Nachbarbereich in der Spalte, oder `null`, wenn der Punkt knapp auf der Lauffläche liegt. Sheet, aria-Label und der nächste Bearbeiten-Dialog zeigen dann den falschen Bereich, und `matchesFilter` filtert über `b.area` (`mapFilter.ts:51`). Das widerspricht der akzeptierten Regel „`areaAt` nur als Vorbelegung“, kritisiert sie also nicht.
- **Vorschlag:** Den bisherigen Bereich mitschicken und `areaAt` nur übernehmen, wenn bisher keiner gesetzt war oder der Punkt die alte Fläche deutlich verlässt. Den Wechsel dann im Banner anzeigen. Das geht rein client-seitig.
- **Aufwand:** S · **Konfidenz:** hoch · **Migration:** nein

#### MAP-06 · Rückweg zur Challenge per `push`: History-Schleife Challenge ⇄ Karte
- **Schwere:** mittel · **Kategorie:** UX · **Ort:** `src/routes/GymMap.tsx:862` (Header-Link `:557–562`)
- **Beleg:** `navigate(\`/s/${contextSession.id}?boulder=${closedId}\`)`
- **Fehlerszenario:** Android, Tipp auf die Mini-Karte. Das pusht `/karte?session=X&boulder=G`, das Schließen des Sheets pusht `/s/X?boulder=G`, und der Stack ist `[/s/X, /karte…, /s/X]`. Die Zurück-Taste führt wieder auf die Karte. `GymMap` wird neu montiert, das Sheet öffnet sich erneut (`preselectedRef` ist frisch), und das nächste Schließen pusht noch einmal. Jede Runde verlängert die History.
- **Vorschlag:** Kommt man aus der Challenge (Flag im Router-State oder `location.key !== 'default'`), mit `navigate(-1)` zurückgehen und die Boulder-Id im Router-State übergeben. Sonst `replace: true` verwenden. Den Header-Link genauso behandeln.
- **Aufwand:** S · **Konfidenz:** hoch · **Migration:** nein

#### MAP-07 · `useRealtimeGym`: Fehlerbanner bleibt stehen, kein Retry, kein Nachladen nach Rückkehr oder Reconnect
- **Schwere:** mittel · **Kategorie:** Robustheit · **Ort:** `src/hooks/useRealtimeGym.ts:59` (dazu `:76–86`)
- **Beleg:** `setError(err instanceof Error ? err.message : 'Laden fehlgeschlagen.')`. Bei Erfolg wird `error` nie auf `null` gesetzt.
- **Fehlerszenario:**
  - **(a)** Die Karte wird in der Halle bei schlechtem Empfang geöffnet, und das erste Laden scheitert. Der Nutzer sieht eine leere Karte mit Banner, ohne „Erneut versuchen“. Nachgeladen wird auch nicht bei `online` oder `visibilitychange`, also hilft nur ein Neustart der PWA.
  - **(b)** Ein einzelner gescheiterter `refresh()` nach dem Setzen einer Marke lässt das Banner dauerhaft stehen.
  - **(c)** Nach einer Pause in der Tasche fehlen Katalogänderungen bis zum Reload. `useRealtimeSession` löst das seit 1.26.2 bereits.
- **Vorschlag:** Das Muster aus `useRealtimeSession` übernehmen: bei Erfolg `setError(null)`, gedrosseltes Nachladen bei `SUBSCRIBED`, `visibilitychange`, `online` und `pageshow`, einen Anfragezähler und im Banner einen Retry-Knopf. Den Datenfluss bewertet Bahn 2, hier zählt die Auswirkung auf die Karte.
- **Aufwand:** M · **Konfidenz:** hoch · **Migration:** nein

#### MAP-08 · Linear gequantelter Zoom: beim Pinch fast in jedem Frame ein Re-Render der ganzen Punktebene
- **Schwere:** mittel (ein Skeptiker: niedrig, weil nicht gemessen) · **Kategorie:** Performance · **Ort:** `src/lib/mapGeometry.ts:49` (`quantizeZoom` `:188–190`, Folge `useSvgPanZoom.ts:98`, `GymMap.tsx:330–358`)
- **Beleg:** `export const ZOOM_STEP = 0.05`
- **Fehlerszenario:** Zwischen MIN 0,7 und MAX 8 liegen rund 146 Stufen. Bei Zoom 6 ist eine Stufe weniger als 1 % und optisch unsichtbar, trotzdem löst praktisch jeder Pinch-Frame `setZoomQ` aus. Jede Stufe rendert dann `GymMap` neu und rechnet das Punkt-Layout neu (ab 2,5 die O(n²)-Gedrängt-Prüfung plus `separateOverlaps`). Alle `MapDot`, deren `r` sich ändert, rendern neu, ebenso die sr-only-Liste mit n Buttons und das nicht memoisierte `LageplanBase`. Die Rechenkosten der Schleife sind bei ~250 Bouldern klein (< 1 ms), teuer ist die Reconciliation von rund 500 Knoten pro Frame. Das Ruckeln auf einem Mittelklasse-Android ist plausibel, aber **nicht gemessen**. Der Kommentar `mapGeometry.ts:47–48` verspricht das Gegenteil.
- **Vorschlag:** Logarithmisch quanteln, etwa `2 ** (Math.round(Math.log2(z) * 6) / 6)`, das sind rund 22 Stufen. Optional `zoomQ` während `isGesturing` einfrieren. Das Layout in einem eigenen `useMemo` nur an `boulders` und `zoomQ` hängen (siehe MAP-26) und `LageplanBase` in `memo` packen.
- **Aufwand:** S (Quantelung) bis M · **Konfidenz:** mittel · **Migration:** nein

#### MAP-09 · Tastaturweg zu den Punkten führt über eine unsichtbare Liste, das Detail-Sheet bekommt weder Fokus noch Escape
- **Schwere:** mittel · **Kategorie:** A11y · **Ort:** `src/routes/GymMap.tsx:754` (`BoulderMapSheet.tsx`)
- **Beleg:** `<ul className="sr-only">` mit einem Button je sichtbarem Boulder. Kein `focus:not-sr-only`, `BoulderMapSheet` ohne `useDialogEscape` und ohne Fokussetzung.
- **Fehlerszenario:** Ein sehender Tastaturnutzer am Desktop tabbt von der Karte in N unsichtbare Tab-Stopps, ohne sichtbaren Fokus (WCAG 2.4.7). Wählt er per Enter, öffnet sich das Sheet. Im DOM steht es hinter Liste und Filterleiste, er muss also durch alles tabben, und Escape schließt es nicht. Screenreader-Nutzer hören keine Ansage, dass sich ein Sheet geöffnet hat. Listeneinträge mit gleichem Grad, gleicher Farbe und gleichem Bereich sind wortgleich, und die Reihenfolge folgt der DB, nicht dem Raum. Die Liste ist der **einzige** Zugang für Screenreader, darum wiegt das schwer.
- **Vorschlag:** `focus:not-sr-only` auf die Buttons oder eine einblendbare Listenansicht. Beim Öffnen des Sheets den Fokus auf Überschrift oder Schließen-Knopf setzen und beim Schließen zurückgeben, dazu `useDialogEscape`. Listeneinträge unterscheidbar machen (Nummer oder Nachbarbereich) und nach Bereich sortieren.
- **Aufwand:** M · **Konfidenz:** hoch · **Migration:** nein

#### MAP-10 · Viele Bedienelemente der Karte deutlich unter 44 px Trefferfläche
- **Schwere:** mittel · **Kategorie:** A11y/UX · **Ort:** `src/routes/GymMap.tsx:798` (dazu `MapFilterBar.tsx:68/130/155`, `GymMap.tsx:599, 645–672, 557–563`, `BoulderMapSheet.tsx:90`)
- **Beleg:** `className="shrink-0 text-muted"` ist ein 16-px-Icon „Auswahl leeren“ ohne Padding. Die Farbfilter messen 22 px, die Gradfilter 28 px, die Banner-Aktionen sind unterstrichener 13-px-Text.
- **Fehlerszenario:** Handy in der Halle, Kreide an den Fingern. Nachbarfarben werden versehentlich gefiltert. Schwerer wiegt: „Abbrechen“ im Verschiebe-Banner ist schwer zu treffen, und **ein Tipp daneben auf die Karte setzt sofort die neue Position** (MAP-02).
- **Vorschlag:** Mindestens 44×44 px Trefferfläche, optisch über Padding oder ein `::before` mit `inset:-8px`. Banner-Aktionen als echte Buttons mit `min-h-[44px]`.
- **Aufwand:** S · **Konfidenz:** hoch · **Migration:** nein

#### MAP-11 · `GymMap` hat 960 Zeilen und ~18 unabhängige Zustands-Flags statt einer Modus-Maschine, Logik ist doppelt
- **Schwere:** mittel (der Skeptiker stufte als reine Wartbarkeit auf niedrig herunter; ich lasse es bei mittel, weil das Modell schon zu MAP-02 und MAP-22 geführt hat) · **Kategorie:** Wartbarkeit · **Ort:** `src/routes/GymMap.tsx:84–106`, `:693`
- **Beleg:** `mode`, `adminKey`, `movingId`, `placeAt`, `editing`, `dialogOpen`, `unlockOpen`, `menuOpen`, `pickerOpen`, `selectedId` … sind je eigene `useState`. Die Gültigkeit der Kombinationen steckt verstreut in Render-Bedingungen (`:571, 639, 659, 678, 685, 840`). Die Verschiebe-Logik samt Fehlerbehandlung steht zweimal (`:282–292` und `:693–703`), das Umschalten der Auswahl ebenfalls (`:302–307` und `:765–770`). `stateRef.boulders` ist ungenutzt, und das Menü-Sheet ist inline (`:868–911`).
- **Fehlerszenario:** Jede Modusänderung muss mehrere Stellen mitziehen. Nachweislich ging das schon schief: „Beenden“ räumt `movingId` nicht ab (MAP-02), und `backOnCloseRef` ist nicht an eine Id gebunden (MAP-22).
- **Vorschlag:** Siehe Abschnitt 3.
- **Aufwand:** L · **Konfidenz:** hoch · **Migration:** nein

### Niedrig

| ID | Kat. | Ort | Beleg (kurz) | Fehlerszenario | Vorschlag | Aufw. | Konf. |
|---|---|---|---|---|---|---|---|
| MAP-12 | UX | `src/hooks/useSvgPanZoom.ts:421–434` | `if (isDouble) … else reset(true)` | Im Auswahlmodus ab Zoom 2,5 werden zwei Nachbarpunkte schnell nacheinander angetippt (< 300 ms, < 30 px). Der zweite Tipp gilt als Doppeltipp: `onTap` läuft nicht, die Karte springt auf die Gesamtansicht, und der Punkt ist nicht gesammelt. Dasselbe passiert beim schnellen Abwählen. | Einen Doppeltipp nur werten, wenn der erste Tipp keinen Punkt getroffen hat (`onTap` gibt „consumed“ zurück), oder ihn im Auswahlmodus ganz aus. Die Klassifizierung als reine Funktion testen. | S | hoch |
| MAP-13 | Robustheit | `src/hooks/useSvgPanZoom.ts:438`, `:452–458` | `} else if (pointersRef.current.size === 1) {` | Beim Übergang 3→2 Finger bleibt `pinchRef.dist` vom alten Paar stehen, und der Zoom springt. `pointercancel` mit einem verbleibenden Finger lässt `lastPanRef` auf null. Der Pan hängt dann bis zum Loslassen. | `resyncGesture()` bei jeder Änderung der Zeigerzahl (up und cancel) aufrufen. | S | hoch |
| MAP-14 | Korrektheit | `src/routes/GymMap.tsx:497`, `:512` | `id: target?.id ?? null` | Neuer Boulder mit „Boulder der Woche“: Der Upsert klappt, `setGymBoulderFeatured` scheitert (Funkloch). Ein erneuter Tipp auf „Speichern“ lädt das Foto noch einmal hoch und legt einen **zweiten** Boulder an. Fotos aus gescheiterten Upserts bleiben verwaist, denn kein Cleanup erfasst Karten-Fotos. | Nach dem Upsert `setEditing(saved)` setzen. Im `catch` das hochgeladene Foto per best-effort löschen. | S | hoch |
| MAP-15 | Korrektheit | `src/routes/GymMap.tsx:487`, `:491` | `const position = target ? { x: target.x, y: target.y } : placeAt` | Admin 1 bearbeitet, während Admin 2 denselben Boulder verschiebt oder sein Foto tauscht. Speichert Admin 1, gehen Position und `image_path` des alten Stands zurück an den Server. Das alte Foto ist dann schon gelöscht, das Bild bricht. | Position und Foto beim Speichern aus dem aktuellen `boulders`-Eintrag lesen. | S | hoch |
| MAP-16 | UX/Doku | `src/routes/GymMap.tsx:664`; `MapBoulderDialog.tsx:22–23`; `LageplanMap.tsx:94–95` | `'Bearbeitungsmodus – auf die Karte tippen, um einen Boulder zu setzen'` | Der Admin tippt wie angewiesen auf eine freie Stelle, und nichts passiert. Gesetzt wird nur über „Hier setzen“. Im Auswahlmodus mit Admin ist das Fadenkreuz sogar ausgeblendet. Die Kommentare sind ebenfalls veraltet. Vier Finder haben das unabhängig gemeldet. | Text: „Karte unter das Fadenkreuz schieben, dann ‚Hier setzen‘“. Kommentare angleichen. | S | hoch |
| MAP-17 | Performance | `src/hooks/useSvgPanZoom.ts:486`, `:330`, `:307–308` | `applyView(…, true)` im Wheel-Handler; `setIsGesturing(true)` | Am Desktop committet jedes Wheel- oder Trackpad-Event `setView`, bei rund 60 Events pro Sekunde also 60 Voll-Renders. `isGesturing` liest niemand, es löst trotzdem bei jedem Tipp zwei Renders aus. `view` wird nur in `GymMap.tsx:691` gelesen. | Beim Wheel nicht committen (gedrosselt nachziehen). `isGesturing` entfernen. `view` durch einen Getter `getView()` auf `viewRef` ersetzen (behebt auch MAP-37). | S | hoch |
| MAP-18 | A11y | `src/routes/GymMap.tsx:629` | `else if (e.key === '+') zoomBy(1.25)` | Hat die Karte den Fokus, zoomt Strg + „+“, „−“ oder „0“ die Karte statt den Browser, und `preventDefault` blockiert den Browser-Zoom. Auf US-Layout ist „=“ nicht belegt. | Am Anfang `if (e.ctrlKey \|\| e.metaKey \|\| e.altKey) return`, dazu `'='` als Alias. | S | hoch |
| MAP-19 | Robustheit | `src/hooks/useSvgPanZoom.ts:313` | `if (disabled) return` (kein Button-Check) | Ein Rechts- oder Mittelklick gilt als Tipp: Ein Punkt wird ausgewählt bzw. das Sheet schließt, und das Kontextmenü öffnet sich trotzdem. | `if (e.pointerType === 'mouse' && e.button !== 0) return` | S | hoch |
| MAP-20 | UX | `src/hooks/useSvgPanZoom.ts:469–471` | `Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0015))` | Strg + Mausrad: Pro Raste zoomt die Karte um den Faktor ~2,7, nach zwei Rasten ist der Anschlag erreicht. `deltaMode 2` wird als Pixel gerechnet. | Delta begrenzen (±50) und `deltaMode 2` mit der Höhe umrechnen. | S | mittel |
| MAP-21 | UX | `src/routes/GymMap.tsx:372` | `if (!boulders.some((b) => b.id === contextBoulderId)) return` | Ein Challenge-Boulder wurde abgeschraubt. Der Tipp auf die Mini-Karte öffnet die Karte ohne Auswahl und ohne Hinweis, und weil `contextBoulderId` gesetzt bleibt, fehlen auch Banner, `fitTo` und „Auswählen“. | Hinweis „abgeschraubt“ zeigen und den Parameter per `setSearchParams(…, {replace:true})` entfernen. | S | hoch |
| MAP-22 | UX | `src/routes/GymMap.tsx:314`, `:369` | `setSelectedId(hit ? hit.id : null)` (`backOnCloseRef` bleibt) | Jemand kommt mit Boulder A, schließt das Sheet per Tipp ins Leere und schaut sich um. Schließt er danach das Sheet von B per X, springt die App in die Challenge mit `?boulder=B`. | Statt eines Booleans die Id merken und in `onClose` vergleichen. | S | hoch |
| MAP-23 | Robustheit | `src/routes/GymMap.tsx:810`, `:792` | `addToSession(contextSession).catch((err) => setSaveError(String(err)))` | Ein Doppeltipp auf „Hinzufügen“ startet zwei Inserts. Nach dem Erfolgs-Toast erscheint „Error: Einer der Boulder ist schon …“. `String(err)` zeigt bei RLS-Fehlern „[object Object]“. Der Zähler zählt per Realtime abgeschraubte Boulder mit. | Busy-State für den Knopf. Zähler und Übergabe aus `selectedBoulders` ableiten. Fehlertext über den Wrapper aus MAP-03. | S | hoch |
| MAP-24 | Performance | `src/hooks/useRealtimeGym.ts:51` | `Promise.all([listGymBoulders(g.id), listMyGymTicks(userId!)])` | Jede Marke („erledigt“/„Projekt“) lädt Halle, ganzen Katalog und alle Marken neu. Bei schwachem Netz in der Halle ist das teuer, und ein Fehlschlag aktiviert das hängende Banner (MAP-07). | Nach einer Marke nur die Marken neu laden oder die Zeile direkt in den State übernehmen. | S | hoch |
| MAP-25 | A11y | `src/lib/colors.ts:101` (`luminance` `:88–94`) | `return avg > 0.62 ? 'var(--ink)' : '#ffffff'` | Rec.-601-Gewichtung auf Gamma-Werten statt WCAG-Luminanz: Grün `#27B24A` und Orange `#F97316` bekommen weiße Ziffern mit ≈ 2,8:1, mit Ink wären es ≈ 5,8:1. Zweiton Holz nutzt den Mittelwert, über der hellen Hälfte ergibt das ≈ 1,9:1. | Über den WCAG-Kontrast entscheiden, bei Zweiton das Minimum über alle Stops nehmen. Mit Unit-Test über `BOULDER_COLORS`. | S | hoch |
| MAP-26 | Wartbarkeit/Korrektheit | `src/routes/GymMap.tsx:339–358` | `const p = isCrowded ? (moved.get(d.id) ?? d) : d` | Das Punkt-Layout (Gedrängt-Erkennung, O(n²), Verkleinern, Entzerren) steckt ungetestet im `useMemo` der Route. `separateOverlaps` verschiebt auch freie Punkte, `GymMap` verwirft deren Bewegung. In dichten Clustern ab Zoom 2,5 überlappen weggedrückte Nachbarn darum wieder. | Reine Funktion `layoutDots(rawDots, zoomQ)` nach `mapGeometry.ts` verschieben, die Gedrängt-Prüfung über das Gitter laufen lassen, freie Punkte fixieren und testen. Sie nur an `boulders` + `zoomQ` hängen. | M | mittel |
| MAP-27 | A11y | `src/components/lageplan/MapDot.tsx:78` | `<g … role="img" aria-label={ariaLabel}>` | VoiceOver und TalkBack lesen jeden der einige hundert Punkte als Bild vor, auch ausgefilterte (ohne Hinweis „ausgefiltert“). Danach folgt alles noch einmal als sr-only-Liste. | Die Punktebene (`MapDots.tsx:67`) mit `aria-hidden` versehen und die Liste als einzige zugängliche Repräsentation behalten. | S | hoch |
| MAP-28 | UX | `src/routes/GymMap.tsx:360` | `dots.filter((d) => !d.dimmed)` | Im Auswahlmodus werden drei Boulder gewählt, danach wird der Filter auf Grad 5 gestellt. Der gewählte Grad-4-Boulder ist gedimmt und nicht mehr antippbar, er fehlt in der Liste, wird aber mit übernommen. | Ausgewählte vom Dimmen bzw. vom Treffer-Ausschluss ausnehmen oder beim Filtern abwählen und das melden. | S | hoch |
| MAP-29 | A11y | `src/routes/GymMap.tsx:869`; `SessionPickerSheet.tsx:69`, `MapBoulderDialog.tsx:132`, `AdminUnlockSheet.tsx:57` | `<div className="sheet-scrim" onClick={() => setMenuOpen(false)}>` | Das Menü-Sheet hat `aria-modal`, aber keinen Namen, und Escape fehlt (anders als die drei anderen Sheets). Alle Sheets haben keine Fokusfalle und keine Fokus-Rückgabe. Das Muster gilt appweit. | Menü als Komponente mit `useDialogEscape`. Gemeinsamer `useDialogFocus` mit initialem Fokus, Falle oder `inert` und Rückgabe, dazu `aria-labelledby`. | S–M | hoch |
| MAP-30 | A11y | `src/components/lageplan/LageplanMap.tsx:72` | `role="group"` (ohne Beschreibung) | Pfeiltasten, `+`/`-`/`0` und der Weg über die Liste werden nirgends angekündigt. | `aria-describedby` auf einen sr-only-Hilfetext oder `aria-keyshortcuts`. | S | hoch |
| MAP-31 | A11y | `src/components/lageplan/MapFilterBar.tsx:172` | `role="radio"` | Der Screenreader sagt „Optionsfeld 1 von 4“, Pfeiltasten tun aber nichts, und jede Option ist ein eigener Tab-Stopp. | Roving Tabindex mit Pfeiltasten, oder `aria-pressed`-Buttons. | S | hoch |
| MAP-32 | A11y | `src/routes/GymMap.tsx:791`, `:742` | Zähler-`<span>` ohne `aria-live`; `role="status"` wird erst mit Text eingehängt | Änderungen „n ausgewählt“ werden nicht angesagt. Live-Regionen, die erst mit ihrem Inhalt entstehen, sagen VoiceOver und NVDA oft nicht an. | `aria-live="polite"` auf den Zähler, dazu eine dauerhaft gemountete, leere Live-Region. | S | mittel |
| MAP-33 | UX | `src/hooks/useSvgPanZoom.ts:283` | `const w = Math.max(x1 - x0, (y1 - y0) * aspectRef.current)` | „Auf der Karte zeigen“ bei einer Challenge mit einem Karten-Boulder: `w = 160` ergibt Zoom ≈ 6,9 bei einem Maximum von 8. Man sieht ein paar Meter Wand ohne Orientierung. | Mindestbreite oder Höchstzoom (≈ 3) für `fitTo`, als reine Funktion testen. | S | hoch |
| MAP-34 | Wartbarkeit (Tests) | `src/lib/mapGeometry.test.ts:147`; `src/lib/mapFilter.ts` | `describe('zoomAround', …)` | Getestet wird `zoomAround`, das nur im Test vorkommt. Das an vier Stellen produktiv genutzte `viewForAnchor` hat keinen Test, deshalb blieb MAP-01 unbemerkt. Für den Hook (Tipp/Doppeltipp-Klassifizierung, Pinch, `fitTo`, Resize) gibt es keine Tests, für `mapFilter` keine Testdatei (offen ⊃ project, Bereich `null`, Kombinationen, `toggleValue`, `activeFilterCount`). Der gespeicherte Filter wird ungeprüft gespreizt (`GymMap.tsx:161`). | `zoomAround` streichen und `viewForAnchor` testen. `pinchStep`, `classifyPointerUp`, `fitToPoints`, `resizeView` als reine Funktionen herauslösen. `mapFilter.test.ts` mit `normalizeFilter(unknown)` anlegen. | M | hoch |
| MAP-35 | A11y | `src/routes/GymMap.tsx:660`; `MapFilterBar.tsx:94` | `bg-accent … text-[13px] … text-accent-ink` | Weiß auf `#e2522a` ergibt ≈ 3,8:1, `--muted` auf Surface ≈ 3,5:1. Beides liegt bei 12–13 px unter AA (4,5:1), was bei Hallenlicht schlecht lesbar ist. Die Tokens gelten appweit. | Eine dunklere Akzent-Textvariante, `--muted` für kleine Schrift abdunkeln. | S | mittel |

### Hinweis

Alle Hinweise: keine Migration. Konfidenz hoch, außer bei MAP-37, MAP-38, MAP-41 und MAP-46 (mittel) sowie MAP-51 (niedrig: Annahme über Browserverhalten, nicht geprüft).

| ID | Kat. | Ort | Kern | Vorschlag | Aufw. |
|---|---|---|---|---|---|
| MAP-36 | Wartbarkeit | `src/hooks/useSvgPanZoom.ts:345` | `LONG_PRESS_MS` 450 < `TAP_MAX_MS` 600: Ein Druck von 450 bis 600 ms löst Long-Press **und** Tipp aus. Heute latent, `onLongPress` ist aber als Drag-Aufhänger dokumentiert. | `longPressFired`-Flag in `gestureRef`. | S |
| MAP-37 | Korrektheit | `src/routes/GymMap.tsx:691` | `const c = panZoom.view` ist der *committete* View. Wer innerhalb von 220 ms nach einem Doppeltipp oder `focusOn` „Hier setzen“/„Hierhin“ tippt, setzt bzw. **schreibt** die Mitte vor der Animation. | Getter `getView()` (siehe MAP-17). | S |
| MAP-38 | UX | `src/hooks/useSvgPanZoom.ts:165` | Auf dem Desktop blockiert Safari `gesturestart`/`gesturechange`, übersetzt sie aber nicht in Zoom. Ein Trackpad-Pinch auf dem Mac tut darum vermutlich gar nichts (nicht geprüft). | `e.scale` in einen Zoom übersetzen oder den Kommentar `:470` einschränken. | S |
| MAP-39 | Korrektheit | `src/routes/GymMap.tsx:485` | `if (!adminKey \|\| !gym \|\| !userId) return`: Danach ruft der Dialog `onClose()` auf, und die Eingaben sind weg. Heute nur latent, nach dem Fix von MAP-03 wird es real (Passwortfehler ⇒ `adminKey = null` ⇒ der zweite Tipp auf „Speichern“ schließt still). | Einen Fehler werfen bzw. die Entsperr-Abfrage öffnen. | S |
| MAP-40 | Robustheit | `src/routes/GymMap.tsx:473` | `planOutdated = gym != null && …` ist fail-open, solange `gym` lädt. Wird später ein veralteter `map_key` erkannt, entzieht das den Admin-Modus nicht. Die Sperre greift nur beim Entsperren. | Fail-closed (`gym == null \|\| …`), dazu ein Effekt, der bei `planOutdated` `adminKey`/`movingId` zurücksetzt. | S |
| MAP-41 | Korrektheit | `src/routes/GymMap.tsx:409` | Optimistische Marke bei schnellem Doppeltipp: Kommt das Delete vor dem Upsert an, zeigt die Karte bis zum Reload „offen“, obwohl der Server „erledigt“ hat. | Schreibvorgänge je Boulder serialisieren oder sperren. | S |
| MAP-42 | Sicherheit | `src/components/lageplan/AdminUnlockSheet.tsx:78` | `autoComplete="current-password"`: Der Passwortmanager bietet an, den geteilten Betreiberschlüssel dauerhaft zu speichern, entgegen der Absicht „nur im React-State“. | Bewusst entscheiden (`off`/`one-time-code` oder dokumentieren). | S |
| MAP-43 | UX | `src/routes/GymMap.tsx:722/729/740` | Drei Toasts liegen auf identischer Position (`top-3 z-[70]`). Das hängende Ladebanner (MAP-07) überlagert sich mit Meldungen. | Toast-Stack. | S |
| MAP-44 | UX | `src/components/lageplan/MiniMap.tsx:67` | Der Marker eines Boulders an der Hallenkante wird an der `viewBox` abgeschnitten (≈ 1–2 px bei 56 px Breite). | `overflow="visible"`. | S |
| MAP-45 | Korrektheit | `src/lib/mapGeometry.ts:301` | Bei Gleichstand gewinnt im Treffer-Test der Letzte in DB-Reihenfolge, gezeichnet wird nach Rang. Der Kommentar `:291` ist falsch. Betrifft nur deckungsgleiche Punkte (zweimal „Hier setzen“) unter Zoom 2,5. | Rang als Tie-Breaker nehmen, Kommentar korrigieren. | S |
| MAP-46 | UX | `src/components/lageplan/BoulderMapSheet.tsx:49` | `max-h-[52%]` wirkt nicht, weil der Wrapper `fixed bottom-0` eine auto-Höhe hat. Relevant ist das nur im Querformat (Manifest: `portrait`). | `max-h-[52dvh]`. | S |
| MAP-47 | Wartbarkeit | `src/components/lageplan/LageplanMap.tsx:130` | `animate-bump` animiert `background` und ist auf einem `<circle>` wirkungslos. | Entfernen oder eine SVG-taugliche Animation verwenden. | S |
| MAP-48 | Wartbarkeit | `src/components/lageplan/LageplanLabels.tsx:24` u. a. | Toter Code: `opacity <= 0` kommt nie vor (Minimum 0,35), die Bereichs-ids in `LageplanBase.tsx:35` sind unreferenziert, der Default `LABEL_BASE_SIZE` ist ungenutzt, und MiniMap erzeugt alle Zweiton-Verläufe. | Aufräumen. | S |
| MAP-49 | UX | `src/components/lageplan/MapBoulderDialog.tsx:184` | Der Bereichsname steht im `<select>` und darunter noch einmal. | Zeile streichen. | S |
| MAP-50 | UX | `src/routes/GymMap.tsx:83` | Die Filterleiste ist standardmäßig offen und wird nicht gemerkt. Im Querformat (Browser-Tab, iOS) bleibt für die Karte nur ein Streifen. | Bei geringer Höhe eingeklappt starten oder den Zustand merken. | S |
| MAP-51 | Robustheit | `src/components/lageplan/LageplanMap.tsx:60` | `overscroll-contain` auf einem Element, das nicht scrollt, ist wirkungslos, und `html`/`body` haben kein `overscroll-behavior`. Im **Browser-Tab** (nicht in der installierten PWA) könnte Pull-to-Refresh auf Kopf- oder Filterleiste neu laden und das Admin-Passwort verwerfen. Nicht geprüft. | `overscroll-behavior: none` auf `body`, solange `/karte` gemountet ist. | S |

---

## 3. Refactoring-Vorschlag für `GymMap`

Das Ziel ist, dass ungültige Zustände nicht mehr darstellbar sind, ohne die Kartenarchitektur (Hook, imperative `viewBox`, `nearestDot`) anzufassen. Die Datei hat heute sieben Blöcke: URL und Kontext (`:73–151`), Filter und Persistenz (`:155–218`), Punktmodell und Layout (`:222–361`), Tap-Routing (`:268–316`), Auswahl und Übernehmen (`:428–469`), Admin-Aktionen (`:473–527`) und JSX (`:548–960`).

1. **Modus als `useReducer` mit diskriminiertem Zustand** statt `mode`/`adminKey`/`movingId`/`placeAt`/`editing`/`dialogOpen`/`unlockOpen`:
   `{ kind: 'browse', selectedId? } | { kind: 'select', ids } | { kind: 'admin', key, sub: { kind: 'idle', selectedId? } | { kind: 'moving', id } | { kind: 'dialog', target: GymBoulder | null, at } }`, dazu `unlocking` als eigener Overlay-Zustand.
   Übergänge laufen als Aktionen (`START_MOVE`, `ENTER_SELECT`, `LOCK`, `PASSWORD_REJECTED`, `PLAN_OUTDATED` …). `LOCK` und `ENTER_SELECT` räumen `moving` und `dialog` damit zwangsläufig ab, das behebt MAP-02, MAP-39 und MAP-40 strukturell. `handleTap` wird ein `switch (state.kind)`.
   Die reinen Overlays (`menuOpen`, `pickerOpen`, `filterOpen`) dürfen `useState` bleiben.
2. **`useGymAdmin(gym)`**: Er kapselt `unlock`, `move(id, p, keepArea)`, `save`, `remove`, `feature` und die Fehlerbehandlung inklusive Passwort-Reset. Das löst die doppelte Verschiebe-Logik (`:282`/`:693`) und das „Setze `editing` nach dem Upsert“ (MAP-14).
3. **`useMapContext(searchParams)`**: Er liefert Kontext-Challenge (mit Phase und Mitgliedschaft, MAP-04), Vorauswahl, `backTarget` und den Rückweg (MAP-06, MAP-22), und `&boulder=`/`&pick=` werden nach dem Verbrauch per `replace` entfernt.
4. **`layoutDots(rawDots, zoomQ)`** kommt als reine, getestete Funktion nach `mapGeometry.ts` (MAP-26), der Filter als `normalizeFilter`/`useStoredFilter` (MAP-34).
5. **JSX schneiden:** `MapHeader`, `MapBanner` (ein Text pro Zustand, behebt MAP-16), `SelectFooter`, `MapMenuSheet` (mit `useDialogEscape`), `MapToasts`, `MapA11yList`. `GymMap` bliebe als Verdrahtung von etwa 250 Zeilen.

Die Reihenfolge ist so gewählt, dass jeder Schritt einzeln ausliefern kann: zuerst 2 und 3 (reines Verschieben von Code), dann 1 (behebt die Fehlerklasse), zuletzt 4 und 5.

---

## 4. Bekannte Punkte – Status

| Entscheidung | Status im Code |
|---|---|
| Setzen nur über das Fadenkreuz | **Umgesetzt** (`GymMap.tsx:311–314`, „Hier setzen“ `:705`). Banner und zwei Kommentare behaupten noch „Tippen setzt“, siehe MAP-16. |
| Keine Zoom-Knöpfe | Umgesetzt. Tastatur `+`/`-`/`0` ist vorhanden, schluckt aber den Browser-Zoom mit Strg (MAP-18) und wird nirgends angekündigt (MAP-30). |
| Verschieben per zweitem Tipp statt Drag | Umgesetzt. Das Prinzip ist in Ordnung, nur der Zustand dahinter ist undicht (MAP-02), und der erste Tipp eines Doppeltipps schreibt. `onLongPress` als Drag-Aufhänger hat einen latenten Doppelauslöser (MAP-36). |
| `areaAt` nur als Vorbelegung | Beim Anlegen eingehalten (Dialog änderbar). **Beim Verschieben verletzt**: Der Bereich wird bedingungslos neu geraten (MAP-05). |
| Stil `chalk` bewusst erhalten | Bestätigt (`mapStyle.ts`, Schraffur-`<pattern>` in `LageplanMap`). Kein Fund. |
| Marken gerätegebunden/privat | Bestätigt. Nur die optimistische Anzeige kann bei einem Rennen abweichen (MAP-41). |
| Foto referenziert statt kopiert | Bestätigt aus Kartensicht. Karten-Fotos selbst erfasst aber kein Cleanup (siehe „Außerhalb der Bahn“, MAP-14). |
| Grad/Farbe als Kopie statt Spiegel | Bestätigt (`addBouldersFromGym`), keine View liest live. Kein Fund. |

---

## 5. Widerlegte Funde

- **Pinch-Start mit Fingerabstand 0 springt auf MAX_ZOOM** (`useSvgPanZoom.ts:352`): Zwei echte Kontakte auf exakt identischen Koordinaten kommen praktisch nicht vor.
- **`content` in allen Deps, ein Inline-Objekt würde den Ausschnitt zurücksetzen** (`useSvgPanZoom.ts:160`): Der einzige Verbraucher übergibt eine Modulkonstante. Dass Options-Objekte referenzstabil sein müssen, ist übliche Hook-Konvention, höchstens eine JSDoc-Zeile wert.
- **Bei Größe 0 beim Mount startet die Karte auf fit statt cover** (`useSvgPanZoom.ts:124`): Heute nicht erreichbar. `LageplanMap` wird sofort in einem `fixed inset-0`-Layout gemountet, und `animate-screen-in` ändert die Größe nicht.
- **Ein gespeicherter Filter kann die Karte abstürzen lassen; Refs werden im Render beschrieben** (`GymMap.tsx:161`): Das setzt einen manipulierten `localStorage` voraus, weil der Schlüssel versioniert ist und die App nur gültige Filter schreibt. Die Validierung bleibt als Test-Vorschlag in MAP-34 stehen.
- **MiniMap ohne `memo` rendert viele Grundrisse neu** (`MiniMap.tsx:23`): Bei unveränderten Props gibt es keine DOM-Änderung, die Reconciliation von rund 13 Elementen pro Karte ist vernachlässigbar.
- **`parseRings`/`pointInRings` mit stillen Annahmen** (`areas.ts:213`): Die Annahmen stehen ausdrücklich im Code (`:14`, `:211`), und die Daten erfüllen sie. `areaAt` belegt nur vor.
- **Stil-Leck `var(--bg)` statt Papierfarbe im Trennring** (`MapDot.tsx:81`): `--bg` ist laut `index.css:11` das App-Papier, und der Ring liegt auf Wand- und Bodenflächen. Ein sichtbarer Fehler ist nicht belegt.
- **`areas` nur auf heutigen Daten getestet** (`areas.ts:164`): Duplikat der vorigen Zeile, zudem nur Vorbelegung.
- **NaN/Infinity-Grenzfälle in `mapGeometry`** (`mapGeometry.ts:167`): Nicht erreichbar, weil `measure()` bei Größe 0 abbricht, `rectRef` mit 1×1 startet und `dotRadius` nur einen gequantelten Zoom ≥ 0,7 bekommt. Übrig bleibt der schwache `separateOverlaps`-Test, den MAP-26 mit abdeckt.
- **Passwort-Sheet mit `autoFocus` wird von der Tastatur verdeckt** (`AdminUnlockSheet.tsx:79`): Spekulativ und vom Finder selbst nicht geprüft. iOS scrollt fokussierte Felder in den sichtbaren Bereich. Das Muster gilt appweit.

---

## 6. Außerhalb der Bahn

- **Bahn 2/appweit:** `api.ts` wirft PostgREST-Fehler als Plain Object. Dadurch zeigt `err instanceof Error ? err.message : '…'` überall nur Fallback-Texte (z. B. `AddBoulderDialog.tsx:85`, `EditSessionDialog.tsx:90`, `useRealtimeSession.ts:119`). Außerdem erkennt `FeedbackList.tsx:85` ein falsches Lösch-Passwort nie und verwirft das gemerkte nie. Ein zentraler Wrapper behebt alles (siehe MAP-03).
- **Bahn 1:** Die Admin-RPCs (`0016`/`0020`) prüfen `gyms.map_key` nicht. Die `LAGEPLAN_MAP_KEY`-Sperre ist rein client-seitig, ein altes Bundle kann im Migrationsfenster noch im falschen Koordinatensystem schreiben.
- **Bahn 1/Storage:** Karten-Fotos (`gym_boulders.image_path`) erfasst kein Cleanup. Uploads aus gescheiterten Speichervorgängen bleiben dauerhaft liegen.
- **Bahn 2:** `useRealtimeGym.ts:76–86` lädt bei jedem Ereignis ungedrosselt neu, ohne Anfragezähler. Eine überholte Antwort kann nach schnellem Verschieben kurz die alte Position zeigen.
- **Bahn 3 (Session-UI):** „Auf der Karte zeigen“ und die Mini-Karte (`SessionView.tsx:920–925`, `:808`) sind nicht an die Spielphase gebunden, das ist die Gegenseite von MAP-04. `CreateSession.tsx:55` löst `gymBoulderIds` über `listGymBouldersByIds` auf, das abgeschraubte Boulder einschließt.
- **Bahn 5/CSS:** `.sheet` hat ein festes `padding-bottom: calc(34px + 18px)` statt `env(safe-area-inset-bottom)` (`index.css:159–161`, betrifft auch `MapBoulderDialog`, `AdminUnlockSheet`, `SessionPickerSheet`). `html { touch-action: pan-x pan-y }` (`index.css:48–50`) und das dokumentweite `gesturestart`-preventDefault unterdrücken zusammen den Seitenzoom, sodass Sheets und Filterleiste nicht vergrößerbar sind. Die Kontrast-Tokens `--muted` und Weiß auf `--accent` liegen für kleine Schrift unter AA.
- **Appweit A11y:** Kein Dialog hat Fokusführung (kein `.focus()`, kein `aria-labelledby`, keine Fokusfalle). Ein gemeinsamer Hook wäre für alle Dialoge die Lösung (siehe MAP-29).
- **Fragilität `useSvgPanZoom`:** ResizeObserver und Wheel-Listener hängen an Effekten, die nicht vom Mount des `<svg>` abhängen (`:134–160`, `:462–491`). Würde das SVG erst später gemountet, fehlten die Listener. Heute nicht erreichbar.
- **UX-Entscheidung des Hooks:** Das Mausrad ohne Strg zoomt statt zu pannen (`:471`). Zwei-Finger-Scrollen auf dem Laptop-Trackpad zoomt darum.
