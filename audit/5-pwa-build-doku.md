# Bahn 5 – PWA, Build, Abhängigkeiten, Tests & Doku

Stand: 2026-11-14 · `main` @ `92c287a` · Version 1.29.0 · nur lesend geprüft (kein Build/Test/Audit-Lauf; Zahlen aus
`audit/00-baseline.md`, SW-/Precache-Verhalten aus dem vorhandenen `dist/` und `node_modules/vite-plugin-pwa`,
`workbox-window` 7.4.1).

> **Achtung, Stand:** Das lokale `main` liegt **4 Commits hinter `origin/main`**. Dort sind bereits 1.30.0–1.30.2 (`753c762` … `abafe7c`),
> u. a. mit `UpdateBanner` und einer 15-Minuten-Update-Prüfung in `pwaUpdate.ts`. Geprüft wurde wie beauftragt `92c287a`. Wo der neuere
> Stand einen Fund ändert, steht das beim Fund (OPS-02, OPS-09, OPS-16, OPS-30).

Methode: Vier Finder liefen parallel (PWA/SW, Auslieferung/Bundle/Abhängigkeiten, Tooling/Tests, Doku/Hygiene/Agent-Konfiguration).
Die Skeptiker liefen **gebündelt je Finder**, nicht einzeln je Fund. Je Finder hat ein Skeptiker alle Funde ab „mittel“ einzeln mit der Linse
„Korrektheit am Code“ bewertet. Für Funde ab „hoch“ kam ein zweiter mit der Linse „tritt das real auf?“ hinzu. Ein weiterer Agent hat alle
„niedrig/Hinweis“-Funde gesammelt geprüft. Insgesamt waren es 10 Agenten, ohne Kappung. Wenn ein Skeptiker die Schwere herabgestuft hat, gilt die
herabgestufte Schwere. Ausnahme ist OPS-01, die Begründung steht dort. **Nicht** durch einen Skeptiker liefen die Doku-Abweichungen (Abschnitt 4),
OPS-31 und die Stand-Hinweise zu `origin/main`. Diese habe ich selbst an den zitierten Zeilen per `sed`/`git` nachgeprüft.

---

## 1. Kurzurteil

Auslieferung und Tooling sind für ein Vibe-Coding-Projekt bemerkenswert solide. Die PWA-Update-Logik ist durchdacht und hat keinen
Dauer-Hänger. Es landen keine Geheimnisse im Bundle. Die Tests prüfen Verhalten statt Implementierung, und CLAUDE.md stimmt mechanisch fast
vollständig mit dem Code überein. Das größte Risiko dieser Bahn liegt nicht in der App, sondern in der **Agent-Konfiguration**: Auf
diesem Rechner führt der Supabase-MCP `execute_sql` gegen die einzige (= produktive) Datenbank **ohne jede Rückfrage** aus. Ein
dokumentierter Restore-Weg fehlt, und über öffentlich beschreibbares Feedback gibt es einen Injektionspfad. Dahinter folgen drei klassische
Best-Practice-Lücken: kein Qualitäts-Gate (keine CI, Tests laufen nie automatisch), keine Security-Header in `vercel.json`, und
alte Bundles laufen nach bedeutungsändernden Migrationen eine Weile weiter. Abhängigkeiten sind ein Pflege-, kein Sicherheitsproblem.
Im Runtime-Bundle steckt nur eine nicht ausnutzbare Router-Advisory, alles Kritische ist Dev-only.

**Stärken**

- **PWA-Update sauber gebaut:** `registerType: 'prompt'` + `pwaUpdate.ts` mit Dialog-Schutz. Ein wartender Worker wird nach einem Reload
  über `wasWaitingBeforeRegister` erneut gemeldet (`workbox-window.dev.mjs:549-560` → `register.js:75`), dauerhaftes Hängenbleiben gibt
  es also nicht. `dist/sw.js` hat `cleanupOutdatedCaches()`, `skipWaiting` nur per Nachricht und **kein** Runtime-Caching. Supabase-API
  und Realtime laufen dadurch nie aus einem SW-Cache.
- **Keine Geheimnisse im Client:** Es gibt nur `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` (deckungsgleich mit `.env.example` und
  `vite-env.d.ts`). Der Service-Role-Key steckt nur in der Edge Function (`Deno.env.get`). `.env` ist nicht getrackt. Eine strikte CSP wäre ohne
  Umbau möglich: kein Inline-Script, kein `eval`, keine Dritt-Hosts (Fonts selbst gehostet).
- **Gute Tests:** Die Testnamen sind sprechend und nennen den Rechenweg, Randfälle sind abgedeckt. Logik wurde konsequent aus Hooks in reine Module gezogen
  (`mapGeometry`, `scoreSession`, `pendingDoneTicks`, `sessionPhase`). `areas.test.ts:4` prüft das CHECK-Vokabular direkt gegen
  die Migration (`?raw`) und ist damit ein vorbildliches Drift-Test-Muster.
- **CLAUDE.md ist mechanisch präzise:** Rund 470 gebacktickte Bezeichner (Funktionen, RPCs, Props, `localStorage`-Keys, Konstanten, `BCEND`)
  existieren alle. Debounce 150/500 ms, Drossel 2 s, Bildgröße 1600 px/0,82 und Cleanup-Fristen stimmen exakt, die Routenliste ist vollständig.
  Alle 24 Migrationen stehen in der Setup-Liste.
- **Disziplin ohne Werkzeugzwang:** strict + `noUnused*` sind aktiv, alle `.then`-Ketten haben ein `catch`, es gibt kein `@ts-ignore`/`as any`.
  Version und Changelog werden in jedem Release-Commit konsequent mitgezogen.

---

## 2. Funde nach Schwere

Übersicht: **0 kritisch · 1 hoch · 4 mittel · 10 niedrig · 16 Hinweis** (31 Funde; 1 widerlegt, siehe Abschnitt 6).

### hoch

#### OPS-01 · Supabase-MCP: `execute_sql` läuft unbestätigt gegen Produktion, Injektionspfad über Feedback
- **Schwere:** hoch · **Kategorie:** Sicherheit · **Konfidenz:** hoch (Konfiguration), mittel (Ausnutzbarkeit) · **Aufwand:** S · **braucht Migration:** nein
- **Ort:** `.claude/settings.local.json:7` (gitignored, nur lokal) + `.mcp.json:5` (getrackt) + `spielmodi.md:61`
- **Beleg:** `settings.local.json`: `"allow": ["mcp__supabase__execute_sql"]` (Datei vom 30.08.) ·
  `.mcp.json:5`: `…project_ref=qlxnoybvgwvdedroobst&features=docs,account,database,debugging,development,functions,branching&skip_elicitations=execute_sql,apply_migration`
  (kein `read_only`) · Commit `92c287a`: „the client's own tool approval still applies“ · `0006_feedback.sql`:
  `feedback_insert … with check (user_id = auth.uid())`, `feedback_select … using (true)`, `message text` ohne Längen-CHECK.
- **Fehlerszenario:** Der `project_ref` ist derselbe wie in `.env`, also das einzige und damit produktive Projekt. Die Aussage in `92c287a` stimmt
  für `execute_sql` auf diesem Rechner **nicht**: Der ältere lokale allow-Eintrag hebt die Client-Freigabe auf, `skip_elicitations`
  schaltet zusätzlich die Server-Rückfrage ab. Damit läuft beliebiges SQL (`DELETE`, `DROP`, `UPDATE app_config`, Lesen von
  `auth.users`) ohne jede Bestätigung. Ob `execute_sql` dabei mit einer privilegierten Rolle RLS umgeht, ist zu verifizieren, bei
  Supabase-MCP aber üblich. Zwei Wege führen zum Schaden:
  (a) Ein Agent greift daneben, etwa beim „iterativen“ Ausprobieren von DDL. Der installierte Supabase-Skill rät dazu (`SKILL.md:131`), meint dort aber eine lokale DB.
  (b) Prompt-Injection: Jeder anonyme App-Nutzer kann beliebig langen Text in `public.feedback` schreiben. `spielmodi.md:52-61` dokumentiert genau den Ablauf
  „Agent liest Feedback per MCP und löscht per `delete from public.feedback …`“, und der Remote-Branch `origin/claude/app-feedback-access-v7yur1` zeigt, dass das gelebte Praxis ist.
  Ein präparierter Eintrag erreicht so einen Agenten mit unbestätigtem Schreibzugriff auf Produktion. Ein Restore-Weg ist nicht dokumentiert (OPS-14).
- **Einordnung der Skeptiker:** Beide bestätigen den Fund. Die Korrektheits-Linse lässt „hoch“ stehen, die Realitäts-Linse würde auf „mittel“ gehen
  (Ausnutzung hängt am Modellverhalten, kleine Community, lokale Einzelkonfiguration). Ich bleibe bei **hoch**: Der Schaden wäre nicht
  rückholbar (einzige DB, kein belegter Backup-Weg), und der Fix kostet Minuten.
- **Vorschlag:**
  1. Den allow-Eintrag `mcp__supabase__execute_sql` aus `.claude/settings.local.json` entfernen. Dann braucht jeder SQL-Aufruf wieder eine Freigabe.
  2. Für den Alltag einen zweiten MCP-Eintrag `supabase-ro` mit `read_only=true` anlegen und den Schreib-Server nur bewusst
     aktivieren (`enabledMcpjsonServers`). Den Parameternamen gegen die Supabase-MCP-Doku prüfen. `features` auf `docs,database,debugging` beschränken.
  3. `skip_elicitations` zurücknehmen oder nur am Schreib-Server und nur zusammen mit einer Client-Freigabe behalten.
  4. Feedback nicht per SQL in den Agentenkontext laden, sondern über `/feedback` lesen und über die vorhandene RPC `delete_feedback` löschen;
     `spielmodi.md:61` entsprechend ändern.
  5. Mittelfristig: Für Schemaarbeit ein eigenes Dev-Projekt oder Supabase-Branching nutzen (das Feature `branching` ist schon aktiv).
  6. In CLAUDE.md eine Agentenregel ergänzen: „Supabase-MCP = Produktion: nur lesen; Schreiben nur nach ausdrücklicher Freigabe im Chat.“

### mittel

#### OPS-02 · Alte Bundles schreiben nach bedeutungsändernden Migrationen weiter (Beispiel 0024)
- **Schwere:** mittel · **Kategorie:** Korrektheit · **Konfidenz:** mittel · **Aufwand:** M · **braucht Migration:** nein (optional ja für ein Mindest-Client-Gate)
- **Ort:** `src/lib/pwaUpdate.ts:26-42`; `supabase/migrations/0024_difficulty_codes.sql:2, 15-17`
- **Beleg:** `onNeedRefresh() { updateReady = true }`, angewendet wird erst bei einem späteren `visibilitychange` auf „visible“. 1.28-Client
  (`git show 6429a42:src/lib/difficulty.ts`): `{ code: 8, label: '?', factor: 4 }`, Fallback `return code > 0 ? code : 1`.
  0024 Kopf: „VOR dem Deploy der App-Version 1.29.0“.
- **Fehlerszenario:** Zwischen Migration 0024 und dem Deploy sowie danach bis zur jeweils nächsten Rückkehr in die App laufen Clients der zuletzt
  ausgelieferten Vorversion (1.28.x) gegen die neuen Codes. Wann 0024 tatsächlich lief und wann 1.29.0 live ging, ist **zu verifizieren**.
  Belegt ist nur, dass 1.29.0 inzwischen auf `origin/main` liegt. Im Multiplikator-Modus wertet ein 1.28-Client einen `?`-Boulder (jetzt Code 11) mit Faktor 11 statt 4 und `!` (Code 12) mit 12 statt 6.
  Ein Grad-8-Boulder (jetzt Code 8) erscheint als „?“ und zählt 4 statt 8. Wählt jemand „?“ neu, wird Code 8 = Grad 8 gespeichert. Die
  falschen `results.points` bleiben stehen, bis jemand die Punkteregeln ändert. Auch bei der häufigen Rückkehr aus dem Hintergrund stößt der
  erste `visibilitychange` nur `registration.update()` an, das Update greift dann erst bei der **über**nächsten Rückkehr. Die
  Prozessregel aus CLAUDE.md („erst ausrollen, wenn die Vorversion einige Tage draußen ist“) war bei 0024 nach Commit-Zeiten nicht einhaltbar: Die Commits von 1.28.0 und 1.29.0
  liegen 25 Minuten auseinander, und es gab keine Kompatibilitäts-Zwischenversion. Die Regel ist bekannt, aber technisch nicht abgesichert.
  **Umgekehrte Richtung** (neuer Client, Migration noch nicht eingespielt): Ein Push deployt vermutlich automatisch (Vercel, zu verifizieren), die
  Migration läuft von Hand. Der einzige Schutz ist der Reihenfolge-Text je Setup-Schritt in CLAUDE.md. Das Scheitern ist dann laut, aber für Nutzer
  hart: `createSession` schlägt etwa an einer fehlenden Spalte fehl, oder ein CHECK lehnt neue Codes ab. Ein Versions-Gate gibt es in keiner Richtung.
  **Stand `origin/main` (1.30.2):** Das neue `UpdateBanner` bietet „Neu laden“ an, sobald ein Update bereitliegt. Das verkürzt das Fenster, wenn der
  Nutzer klickt, schließt es aber nicht.
- **Vorschlag:**
  1. Ein Update, das kurz nach dem Start gefunden wird (in den ersten ~10 s, kein Dialog offen), sofort anwenden, weil dann noch nichts eingegeben ist. Das wirkt erst ab der Version, die es enthält.
  2. Optional ein Mindest-Client-Gate: `min_client_version` in `app_config` (lesbar per RPC), geprüft bei Start und Rückkehr. Bei Unterschreitung das Update erzwingen bzw. Schreiben sperren.
  3. In CLAUDE.md präzisieren: Eine bedeutungsändernde Migration braucht vorher eine Version, die alte **und** neue Codes versteht.
     Ob die Punkte aus dem 0024-Fenster nachgerechnet werden sollten, steht unter „Außerhalb der Bahn“.

#### OPS-03 · `vercel.json` setzt keine Security-Header
- **Schwere:** mittel · **Kategorie:** Sicherheit · **Konfidenz:** hoch (Konfiguration), niedrig (welche Header Vercel selbst setzt) · **Aufwand:** S · **braucht Migration:** nein
- **Ort:** `vercel.json:1-4`
- **Beleg:** Nur `"rewrites": [{ "source": "/(.*)", "destination": "/index.html" }]`, kein `headers`-Block, keine CSP-Meta in `index.html`.
  Session-Token im `localStorage` (`src/lib/supabase.ts:16` `persistSession: true`).
- **Fehlerszenario:** Ohne CSP kann jede künftige XSS-Lücke oder eine kompromittierte Abhängigkeit den Supabase-Token lesen und als dieses Gerät
  handeln, etwa bei `shared_scoring` fremde Ergebnisse schreiben oder Sessions löschen. Ohne `frame-ancestors`/`X-Frame-Options` lässt sich `/s/:id`
  einbetten (Clickjacking auf „Löschen“). Heute gibt es keine XSS-Senke (kein `dangerouslySetInnerHTML`/`innerHTML`/`eval`), darum nicht „hoch“.
  Ob Vercel HSTS/`nosniff` von sich aus liefert, ist per `curl -I` zu verifizieren.
- **Vorschlag:** Einen `headers`-Block für `/(.*)` ergänzen. Die CSP zuerst als `Content-Security-Policy-Report-Only` ausrollen:
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://<ref>.supabase.co; font-src 'self' data:; connect-src 'self' https://<ref>.supabase.co wss://<ref>.supabase.co; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`.
  Belegt sind dafür 8 `data:font`-Schnitte im CSS und `URL.createObjectURL` in `BoulderPickers.tsx:129`. Dazu `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY` und `Permissions-Policy: geolocation=(), microphone=()`. Kamera erst nach einem
  Gerätetest einschränken: Der Upload nutzt `<input capture>` und nicht `getUserMedia`.

#### OPS-04 · Kein automatisches Qualitäts-Gate: keine CI, keine Hooks, kein `ci`-Skript
- **Schwere:** mittel · **Kategorie:** Robustheit · **Konfidenz:** hoch (Repo), niedrig (Vercel-Build-Command) · **Aufwand:** S · **braucht Migration:** nein
- **Ort:** `package.json:6-14`
- **Beleg:** `"build": "tsc --noEmit && vite build"`, `"test": "vitest run"`, `"lint": "eslint ."`, `"format": "prettier --write ."`. Es fehlen
  `typecheck`, `format:check` und `ci`. Kein `.github/`, `.git/hooks` enthält nur `*.sample`, `core.hooksPath` ist leer, `vercel.json` setzt keinen `buildCommand`.
- **Fehlerszenario:** Tests und Lint laufen nur, wenn jemand sie von Hand startet. Eine typkorrekte Änderung, die `computePoints` bricht (42
  Scoring-Tests rot), wird gepusht und von Vercel (Preset: `npm run build` = nur tsc + vite, zu verifizieren) deployt. Danach schreibt sie
  sofort falsche `results.points` in die Produktions-DB. Gerade bei Agenten-Sessions, die parallel arbeiten, fehlt damit die letzte
  automatische Kontrolle.
- **Vorschlag:** Skripte `typecheck`, `format:check` und `ci` (`lint --max-warnings 0 && typecheck && test`) anlegen, dazu einen minimalen
  `.github/workflows/ci.yml` (push/PR: `npm ci && npm run ci`). Optional den Vercel-Build-Command auf `npm run test && npm run build` setzen,
  dann deployen rote Tests nie.

#### OPS-05 · README.md ist stark veraltet: Setup führt zu einer DB, auf der schon das Anlegen scheitert
- **Schwere:** mittel · **Kategorie:** Doku · **Konfidenz:** hoch · **Aufwand:** S · **braucht Migration:** nein
- **Ort:** `README.md:15-17`, `README.md:37-38`, `README.md:77-86`
- **Beleg:** `## Punktesystem ("strikt bezahlen")` · „Jeder Versuch kostet Punkte – auch der erfolgreiche.“ · Setup: nur
  `supabase/migrations/0001_init.sql` ausführen · Projektstruktur: 4 Routen, `migrations/ 0001_init.sql`.
- **Fehlerszenario:** Wer nach dem README aufsetzt, führt nur 0001 aus. `createSession` schreibt aber `scoring_mode`, `penalty_mode`, `game_mode`,
  `shared_scoring`, `is_public` und `shared_control` (`api.ts:77-85`), deshalb scheitert schon die erste Challenge an unbekannten Spalten. Edge Function, Cron,
  Passwort-Hashes und Reihenfolge-Warnungen fehlen. Das beschriebene Punktesystem ist nicht der Standard (`DEFAULT_SCORING.penaltyMode = 'top_floor'`,
  `src/types.ts:38`).
- **Vorschlag:** Das README auf einen knappen Einstieg kürzen. Setup und Migrationen nur an **einer** Stelle führen (`docs/setup.md`, aus CLAUDE.md
  ausgelagert, siehe OPS-29) und dorthin verlinken. Das Punktesystem auf drei Strafmodi und zwei Wertungen bringen oder auf die App verweisen.

### niedrig

#### OPS-06 · Vitest und ESLint laufen über `.claude/worktrees/**` mit
- **Kategorie:** Robustheit · **Konfidenz:** hoch · **Aufwand:** S · **Migration:** nein
- **Ort:** `vite.config.ts:39-42`; `eslint.config.js:12`
- **Beleg:** `test: { environment: 'jsdom', globals: true }` ohne `include`/`exclude`, `ignores: ['dist', 'dev-dist', 'node_modules', 'coverage']`.
  Vitest-`defaultExclude` (`node_modules/vitest/dist/config.js:18-24`) enthält `.claude` nicht. Per ESLint-API geprüft:
  `isPathIgnored('.claude/worktrees/advisor-fable-b5ae67/src/lib/api.ts') = false`, auch `…/dist/sw.js` ist nicht ignoriert (das Muster `dist` greift nur an der Wurzel).
- **Fehlerszenario:** `npm run test`/`lint` auf `main` hängen vom Zustand paralleler Worktrees ab. Ein halbfertiger Branch macht `main` lokal rot oder
  scheinbar grün, Laufzeit und Ausgabe verdoppeln sich (Baseline: 16 statt 8 Dateien). Für Nutzer folgenlos, eine CI auf frischem Checkout wäre nicht betroffen.
- **Vorschlag:** `test.include: ['src/**/*.test.ts']` setzen. ESLint-`ignores` um `'.claude/**', '.agents/**', '**/dist', '**/dev-dist'` ergänzen.

#### OPS-07 · Kein Drift-Test zwischen TS-Katalogen und SQL-Spiegeln (Faktor-Mapping, CHECKs)
- **Kategorie:** Korrektheit · **Konfidenz:** hoch · **Aufwand:** S · **Migration:** nein
- **Ort:** `src/lib/difficulty.test.ts`; `src/lib/difficulty.ts:51-56` vs. `0024_difficulty_codes.sql:40-49, 89, 93`; `0021_game_mode.sql:18` vs. `types.ts:21`
- **Beleg:** `difficulty.ts:12`: „Neue Stufen NUR hier ergänzen … in einer neuen SQL-Migration spiegeln“. Server: `when old.difficulty between 1 and 10 then old.difficulty`.
- **Fehlerszenario:** Schon heute weichen beide Seiten ab: Der Client gibt `difficultyFactor(9|10) = 1` zurück, der Server 9/10. Das ist nur durch den CHECK unerreichbar. Erweitert eine künftige
  Migration den CHECK (z. B. Grad 9) und vergisst den Trigger, oder umgekehrt, reskaliert der Server beim Grad-Wechsel still alle Punkte des Boulders falsch.
  `difficulty.test.ts` prüft nur die TS-Seite.
- **Vorschlag:** Das Muster aus `areas.test.ts:4` übernehmen: die maßgebliche Migration per `?raw` importieren, CASE-Zweige und CHECK-Listen parsen und gegen
  `DIFFICULTIES` bzw. die `GameMode`-Werte vergleichen. Den Pfad der maßgeblichen Fassung als Konstante führen.

#### OPS-08 · Nebenläufigkeitslogik aus 1.26.2 ist eingebettet und ungetestet
- **Kategorie:** Wartbarkeit · **Konfidenz:** hoch · **Aufwand:** M · **Migration:** nein
- **Ort:** `src/hooks/useRealtimeSession.ts:60-62, 143-154`; `src/lib/api.ts:221-267`
- **Beleg:** `const n = ++seq.current[table]` / `const fresh = () => activeId.current === sid && seq.current[table] === n`;
  `const delay = Math.max(0, Math.min(DEBOUNCE_MS, firstAt + MAX_WAIT_MS - now))`; `function buildPointsPayload(` (nicht exportiert).
- **Fehlerszenario:** Anfragezähler, Debounce und Wake-Drossel schützen gegen überholte Realtime-Antworten, die Recompute-Schleife gegen verlorene Punkte.
  Das ist die Logik mit der höchsten Fehlerdichte der letzten Releases, und sie hat keinen einzigen Test. Ein Refactoring, das z. B. `++seq` vergisst,
  ließe „springende“ Ergebnisse im Gruppenspiel unbemerkt zurückkehren. Das Szenario ist hypothetisch, heute gibt es keinen Defekt.
- **Vorschlag:** Reine Funktionen herauslösen (Debounce-Planer mit injizierbarer Uhr, Staleness-Guard) und mit `vi.useFakeTimers` testen.
  `buildPointsPayload` exportieren und testen, die Wiederhol-Schleife von `recomputeSessionResults` mit `vi.mock('./supabase')`.

#### OPS-09 · Update-Aktivierung in einem Tab lädt alle anderen Tabs ohne Dialog-Prüfung neu
- **Kategorie:** Robustheit · **Konfidenz:** hoch · **Aufwand:** M · **Migration:** nein
- **Ort:** `src/lib/pwaUpdate.ts:36`; `node_modules/vite-plugin-pwa/dist/client/build/register.js:51-56, 74-75`
- **Beleg:** `wb?.addEventListener("controlling", (event) => { if (event.isUpdate) window.location.reload();`
- **Fehlerszenario:** Zwei Instanzen sind offen (Desktop, oder installierte PWA plus Browser-Tab). In Tab B läuft der `AddBoulderDialog` mit gewähltem Foto.
  Tab A wird sichtbar und ruft `updateSW(true)` auf, also `SKIP_WAITING`. Tab B hat über `waiting`/`externalwaiting` denselben `controlling`-Listener
  registriert und lädt sofort neu, der halbe Dialog ist weg. `dialogOpen()` wirkt nur im aktivierenden Tab. Das kommt selten vor.
- **Vorschlag:** Den Reload selbst steuern (`workbox-window` direkt oder ein eigener `controllerchange`-Handler) und nur neu laden, wenn das Dokument
  sichtbar und kein Dialog offen ist. Sonst bis zur nächsten Rückkehr warten. Mit einem einzigen Chunk ist das gefahrlos.
  Auf `origin/main` (1.30.2) gilt der Fund weiter: „Neu laden“ im `UpdateBanner` ruft `applyUpdate()` bewusst ohne Dialog-Prüfung auf und lädt
  damit ebenfalls alle anderen Tabs neu.

#### OPS-10 · `dialogOpen()`-Heuristik: blockiert zu grob, schützt Seitenformulare nicht
- **Kategorie:** Robustheit · **Konfidenz:** hoch · **Aufwand:** S · **Migration:** nein
- **Ort:** `src/lib/pwaUpdate.ts:18`; `src/components/lageplan/BoulderMapSheet.tsx:50`; `src/routes/FeedbackList.tsx:163-164`
- **Beleg:** `return document.querySelector('[role="dialog"]') != null`
- **Fehlerszenario:** Kein Dialog bleibt versteckt gemountet, alle geben bei `!open` `null` zurück, ein Dauer-Blocker existiert also nicht. Aber das
  nicht-modale `BoulderMapSheet` und die Vollbild-Ansichten `PlayerDetail`/`BoulderRanking` blockieren das Update, solange sie offen sind. Umgekehrt sind
  der Lösch-Dialog in `FeedbackList` (Passwortfeld, ohne `role`) und die Seitenformulare `/create` Schritt 2, `/join` und das Beitrittsformular ungeschützt.
  Wer bei `/create` kurz zu WhatsApp wechselt oder das Passwort aus dem Passwortmanager holt, verliert beim Zurückkommen alle Eingaben, sofern ein Update wartet.
- **Vorschlag:** Explizit markieren statt per Rolle: `useBlockAppUpdate(active)` setzt `data-block-update`, `dialogOpen()` prüft
  `[aria-modal="true"], [data-block-update]`. Der Lösch-Dialog bekommt `role="dialog" aria-modal="true"`.

#### OPS-11 · Precache enthält `woff` zusätzlich zu `woff2` sowie vietnamesische und latin-ext-Schnitte
- **Kategorie:** Performance · **Konfidenz:** hoch · **Aufwand:** S · **Migration:** nein
- **Ort:** `vite.config.ts:35`
- **Beleg:** `globPatterns: ['**/*.{js,css,html,svg,png,ico,woff,woff2}']`. `dist/sw.js` precacht 22 `.woff`-URLs.
  Summen in `dist/assets`: woff 350.772 B, woff2 275.280 B, vietnamese 80.544 B, latin-ext 159.640 B.
- **Fehlerszenario:** Jedes Gerät lädt beim SW-Install rund 28 % der 1,26 MB Precache für Dateien, die nie benutzt werden. `@font-face` listet woff2 zuerst,
  und alle Zielbrowser können woff2. Auf mobilen Daten in der Halle dauert es dadurch spürbar länger bis „offline bereit“.
- **Vorschlag:** `woff` aus `globPatterns` streichen (die Dateien bleiben deployt und dienen als Fallback). Optional `globIgnores: ['**/*-vietnamese-*']`.
  Das spart rund 350–430 kB.

#### OPS-12 · Nur ein SVG-Icon mit `purpose: 'any maskable'`, kein PNG, kein `apple-touch-icon`
- **Kategorie:** Robustheit · **Konfidenz:** niedrig (Geräteverhalten zu verifizieren) · **Aufwand:** S · **Migration:** nein
- **Ort:** `vite.config.ts:31`; `index.html:1-9`; `public/icon.svg:3`
- **Beleg:** `icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }]`; `icon.svg` mit eingebranntem `rx="224"`.
- **Fehlerszenario (zu verifizieren):** iOS ignoriert SVG-Manifest-Icons und nutzt ohne `apple-touch-icon` einen Screenshot bzw. ein generiertes Icon.
  Manche Android-Launcher erwarten PNG 192/512. Als „maskable“ schneidet Android die bereits gerundeten Ecken noch einmal zu. Lighthouse bemängelt die
  Kombination `any maskable`.
- **Vorschlag:** PNG 192/512 mit `purpose: 'any'` anlegen, eine randlose 512er-PNG mit `purpose: 'maskable'` und ein `apple-touch-icon` (180) in `index.html`,
  z. B. per `@vite-pwa/assets-generator`.

#### OPS-13 · MCP-Schreib-Features und Prozess-Drift: zwei Wege, das Schema zu ändern, nur einer dokumentiert
- **Kategorie:** Sicherheit/Doku · **Konfidenz:** mittel · **Aufwand:** S · **Migration:** nein
- **Ort:** `.mcp.json:5`; `CLAUDE.md:581-583`; `spielmodi.md:420`; `.agents/skills/supabase/SKILL.md:131` (lokal)
- **Beleg:** `features=…account,database,debugging,development,functions,branching`. CLAUDE.md: „werden **manuell** … im Supabase-SQL-Editor angewendet“.
  `spielmodi.md:420`: „Vor dem Push per Supabase-MCP anwenden“.
- **Fehlerszenario:** Anders als `execute_sql` braucht `apply_migration` weiterhin eine Client-Freigabe. Weitere aktive Gruppen wirken aber schreibend:
  `functions` (Edge Function überschreiben), `branching` (merge/reset) und `account` (Projekte anlegen/pausieren). In der Praxis laufen Migrationen
  inzwischen per MCP, CLAUDE.md kennt nur den SQL-Editor. Per `execute_sql` angewendete Änderungen ohne Datei in `supabase/migrations` lassen Repo und Produktion
  auseinanderlaufen, dabei gelten die Dateien als „Schema-Quelle der Wahrheit“. Die Skeptiker stufen das als Folge von OPS-01 herab.
- **Vorschlag:** Features einschränken (siehe OPS-01). In CLAUDE.md unter „Schema-Änderungen“ festhalten: Zuerst entsteht die Datei `00NN_*.sql`, das Anwenden
  per MCP läuft nur über `apply_migration` mit Freigabe, nie per `execute_sql`. Gelegentlich einen Schema-Dump als Abgleich Repo ↔ Prod ziehen.

#### OPS-14 · Kein dokumentierter Backup-, PITR- oder Restore-Weg
- **Kategorie:** Doku · **Konfidenz:** mittel (Plan und Backup-Stufe zu verifizieren) · **Aufwand:** S · **Migration:** nein
- **Ort:** `CLAUDE.md`, `README.md` (gesamt)
- **Beleg:** Keine Treffer für PITR, backup, restore, wiederherstell oder pg_dump in allen getrackten `.md`-Dateien.
- **Fehlerszenario:** Nach einem destruktiven Agenten-Aufruf (OPS-01) oder einer versehentlich erneut ausgeführten Alt-Migration (CLAUDE.md warnt mehrfach)
  muss man erst herausfinden, ob es überhaupt einen Wiederherstellungspunkt gibt. Session-Daten sind kurzlebig, langlebig sind Hallenkatalog, Ticks und Feedback.
- **Vorschlag:** Plan und Backup-Stufe dokumentieren und den Restore-Weg beschreiben. Vor bedeutungsändernden Migrationen (wie 0018/0024) einen `pg_dump` ziehen.

#### OPS-15 · CODE_REVIEW.md (Stand 1.3.1) stellt ein reales Risiko als eingedämmt dar
- **Kategorie:** Doku · **Konfidenz:** hoch · **Aufwand:** S · **Migration:** nein
- **Ort:** `CODE_REVIEW.md:3, 40-48, 75-81`
- **Beleg:** „Stand … Version 1.3.1“. Zu #1: „die **Voraussetzung** (öffentliche Liste fremder Codes auf `Home`) ist entfernt“.
- **Fehlerszenario:** Seit 0013 gibt es wieder eine öffentliche Liste (`listPublicSessions`, Channel `lobby-sessions` in `Home.tsx:42`). Wer (auch ein Agent)
  das Dokument liest, hält #1 für entschärft. Ebenfalls veraltet: „Code 8/9“, „alle 9 Migrationen“, `autoUpdate` und „keine Tests für difficulty.ts“.
- **Vorschlag:** Ein Banner „Historisch, nicht gepflegt“ einfügen und die Datei nach `docs/archive/` verschieben. Die offenen Punkte (#1–#3) in eine gepflegte Liste
  „Akzeptierte Risiken“ übernehmen und #1 mit Blick auf 0013 neu bewerten.

### Hinweis

| ID | Kategorie | Ort | Beleg → Vorschlag | Aufwand | Konfidenz | Migration |
|---|---|---|---|---|---|---|
| OPS-16 | Robustheit | `src/lib/pwaUpdate.ts:32` | Prüfen und Anwenden laufen nur bei `visibilitychange`. Es gibt keine periodische Prüfung und kein Anwenden beim Routenwechsel. Ein Tab, der nie versteckt wird, bleibt auf der alten Version. → `registration.update()` alle 30–60 min, Update bei Routenwechsel anwenden. *Stand `origin/main` (bbfe38a, 1.30.2):* Die 15-Minuten-Prüfung und ein Update-Banner sind dort schon drin, offen bleibt nur das Anwenden beim Routenwechsel. | S | hoch | nein |
| OPS-17 | Doku | `vite.config.ts:22-32`, `dist/manifest.webmanifest` | `"lang":"en"` (Plugin-Default) bei `<html lang="de">`, kein `id`. → `lang: 'de'`, `id: '/'` setzen. (`display: fullscreen` ist bewusst gewählt, Commit 3d3d260, darum kein Fund.) | S | hoch | nein |
| OPS-18 | Performance | `src/lib/images.ts:93-96` | Upload ohne `cacheControl`, storage-js setzt per Default `"3600"`. Es gibt kein Runtime-Caching für Fotos, obwohl die Pfade unveränderlich sind (uuid, `upsert:false`). → `cacheControl: '31536000'` setzen, optional Workbox `CacheFirst` nur für `/storage/v1/object/public/boulder-images/`. | S | mittel | nein |
| OPS-19 | Robustheit | `vercel.json:3` | Der Catch-all-Rewrite liefert für fehlende `/assets/*` `index.html` mit 200 statt 404. Heute ist das folgenlos (ein Chunk), **zwingend** zu lösen, sobald `lazy()` kommt (OPS-21). → Rewrite auf `/((?!assets/).*)` begrenzen (Vercel-Syntax prüfen), `vite:preloadError` → einmaliger Reload. | S | mittel | nein |
| OPS-20 | Performance | `vite.config.ts` (kein `build`) | Ein Chunk mit 600 kB, davon Vendor ≈ 63 % (React ≈ 150 kB, Router ≈ 25 kB, supabase-js ≈ 190 kB). Jedes Release lädt alles neu. → `manualChunks` für `react`/`supabase`. Workbox überspringt unveränderte `revision:null`-URLs. | S | mittel | nein |
| OPS-21 | Performance | `src/App.tsx:9`, `SessionView.tsx:52`, `Home.tsx:12` | GymMap (≈ 40 kB exklusiv), `@dnd-kit` (≈ 40–45 kB) und Changelog (≈ 10–25 kB) werden statisch importiert. `areas.ts` bleibt wegen `MiniMap` in `BoulderCard` ohnehin im Hauptchunk. `/create` und `/feedback` lohnen nicht. → `React.lazy` für diese drei, nur zusammen mit OPS-19. | M | mittel | nein |
| OPS-22 | Sicherheit | `package.json:25` | react-router(-dom) 6.30.4 hat die Advisory GHSA-wrjc-x8rr-h8h6. Sie ist **nicht ausnutzbar**: Alle `navigate()`/`<Link>`-Ziele haben feste Präfixe, `navigate(location.pathname)` in `SessionView.tsx:293` beginnt immer mit `/s/`. → Trotzdem `^6.30.6` setzen. Konvention: Ziele nie mit nutzergesteuertem Pfadanfang. | S | mittel | nein |
| OPS-23 | Wartbarkeit | `package.json` | Es gibt kein `engines`/`.nvmrc`, obwohl supabase-js 2.106 und workbox-build 7.4 `node >=20` verlangen. Die Vercel-Node-Version ist zu verifizieren. → `"engines": {"node": ">=20"}` und `.nvmrc` (22). | S | mittel | nein |
| OPS-24 | Performance | `vercel.json` | Cache-Header sind nicht explizit gesetzt, es gelten die Vercel-Defaults (zu verifizieren). → `/assets/(.*)` `immutable` setzen, `sw.js`/`index.html`/`manifest.webmanifest` `no-cache`. | S | niedrig | nein |
| OPS-25 | Wartbarkeit | `eslint.config.js:15, 25`; `package.json:12` | ESLint ist nicht type-aware (kein `no-floating-promises`/`no-misused-promises`). `exhaustive-deps` steht nur auf `warn`, `eslint .` läuft ohne `--max-warnings 0`, Warnungen ergeben also Exit 0. Es gibt 4 `eslint-disable` für exhaustive-deps. → `--max-warnings 0`, mittelfristig `recommendedTypeChecked` über `projectService`. | M | hoch | nein |
| OPS-26 | Wartbarkeit | `tsconfig.json:15-19` | `noUncheckedIndexedAccess` fehlt (grob geschätzt 50–90 Stellen, gehäuft in `mapGeometry`/`areas`/`leaderboard`). `vitest/globals` steht im App-Typraum, obwohl alle Tests explizit aus `vitest` importieren. → `vitest/globals` und `globals:true` entfernen, `noUncheckedIndexedAccess` schrittweise einführen. | M | mittel | nein |
| OPS-27 | Wartbarkeit | `tsconfig.node.json` | Toter Rest aus dem TS6310-Setup (`composite` + `noEmit`), nirgends referenziert, suggeriert eine Prüfung von `vite.config.ts`. → Löschen. (Nicht die Prüfung einführen, das widerspräche der bewussten Entscheidung.) | S | hoch | nein |
| OPS-28 | Performance | `vite.config.ts:40` | Vitest läuft global mit `jsdom`, obwohl kein Test DOM nutzt. Es gibt kein Coverage-Paket. Die Edge Function (Deno) wird weder per tsc noch per `deno check` geprüft und mit browser+node-Globals gelintet. → `environment: 'node'` als Default, `@vitest/coverage-v8`, einen eigenen Lint-Block bzw. `deno check` für `supabase/functions`. | S | hoch | nein |
| OPS-29 | Wartbarkeit | `CLAUDE.md` (600 Zeilen, 49.837 B) | Rund 12–15k Tokens in jeder Agenten-Session, und es wächst mit jedem Feature. Erste Altaussagen bleiben schon stehen (Z. 51 „zwei Dinge“ vor 26 Schritten, Z. 440 „0004/0008“). → Behalten (~150–200 Zeilen): Zweck, Befehle, Versionierung, harte Invarianten als Kurzregeln, MCP-/Produktionsregel. Auslagern: Setup-Liste → `docs/setup.md` (auch Quelle fürs README), Feature-Architektur → `docs/architecture/*.md`, mit je einem Satz und Link „vor Änderungen an X lies …“. | M | hoch | nein |
| OPS-30 | Wartbarkeit | `.git/info/exclude:7`; `git worktree list` | `.claude/worktrees/` ist nur lokal per `exclude` ausgeschlossen, nicht in `.gitignore`. `../bouldergames-design` ist seit 29.08. unberührt und 29 Commits hinter `main`. Der Worktree `advisor-fable` (1.30.0–1.30.2) ist bereits nach `origin/main` gepusht, das lokale `main` hängt 4 Commits zurück. Wer lokal auf `main` weiterarbeitet und eine eigene 1.30.0 zieht, kollidiert mit Version und Changelog. → `.claude/worktrees/` in `.gitignore` aufnehmen, lokales `main` regelmäßig nachziehen, den Design-Branch sichern und den Worktree erst nach Rückfrage entfernen. | S | hoch | nein |
| OPS-31 | Wartbarkeit | `package-lock.json:3, 9` | Die Lockfile-Root-Version ist `1.20.1`, `package.json` steht auf `1.29.0`. Die Lockfile wurde seit 0bfa084 (1.21.0) nicht angefasst, die Untergrenzen in `package.json` liegen weit hinter dem installierten Stand (`supabase-js ^2.45.4` ↔ 2.106.2). Kosmetisch, `npm ci` funktioniert. → Beim nächsten Dependency-Update mitziehen und Untergrenzen auf den getesteten Stand heben. | S | hoch | nein |

---

## 3. Update-Fahrplan für Abhängigkeiten

Grundsatz: Im Runtime-Bundle gibt es keine echte Sicherheitsdringlichkeit (OPS-22). Die kritischen und hohen Advisories hängen an der Dev-/Build-Kette
(vitest 2 → tinypool, brace-expansion, minimatch, glob, browserslist). Es gibt keine Tests für `api.ts`, Hooks oder Komponenten. Jedes Update an
supabase-js, Router oder React muss deshalb von Hand durchgeklickt werden: Anonymer Login, Beitritt, Ergebnis eintragen, Realtime auf zwei Geräten, Foto-Upload, Karte.
Vorher OPS-04 (CI) und OPS-06 (Worktree-Excludes) erledigen.

| # | Paket | jetzt → Ziel | Nutzen | Risiko | Reihenfolge |
|---|---|---|---|---|---|
| 1 | `react-router-dom` / `react-router` | 6.30.4 → **6.30.6**, Untergrenze `^6.30.6` | schließt die einzige `--omit=dev`-Advisory | sehr gering (Patch) | sofort |
| 2 | `typescript-eslint`, `prettier`, `postcss`, `autoprefixer`, `@fontsource/*` | 8.60 / 3.8 / 8.5 / 10.5 / 5.x → neuester Patch/Minor | Teile der Dev-Advisory-Kette, aktuelle Regeln | gering. Prettier-Minor kann umformatieren (eigener Commit). Fontsource ändert die Font-Hashes, alle Schnitte werden einmal neu geladen (vorher OPS-11) | sofort, gebündelt |
| 3 | `@supabase/supabase-js` | 2.106.2 → 2.119.x | Fixes in auth-js/realtime-js (Reconnect, Token-Refresh), zentral für die App | mittel: 13 Minors ohne Tests für `api.ts`. Anonymer Login, Realtime-Rejoin, Storage-Upload und RPCs manuell prüfen | bald, einzeln |
| 4 | `vitest` (+ `@vitest/coverage-v8` neu), `jsdom` | 2.1.9 / 25 → 3.2.x (bleibt auf Vite 5) | entfernt die 2 critical-Advisories (tinypool, nur Dev), ermöglicht Coverage | gering. Peer-Bereich gegen Vite 5 und tinypool-Fix-Version prüfen (zu verifizieren). Zusammen mit OPS-06/OPS-28 | bald |
| 5 | `vite` + `vite-plugin-pwa` + `@vitejs/plugin-react` | 5.4.21 / 0.20.5 / 4.7.0 → Vite 6/7 mit passendem PWA-Plugin (1.x), Vite 8 später | behebt Build-Ketten-Advisories (esbuild/browserslist), Voraussetzung für Vitest 4+ | mittel. **Blocker:** vite-plugin-pwa 0.20.5 hat den Peer `vite ^3‖^4‖^5` und muss mitgezogen werden. plugin-react 4.7 trägt bis Vite 7. `vite.config.ts` wird nicht typgeprüft, also Build plus `preview` mit SW-Update-Test (pwaUpdate, Mehr-Tab, OPS-09) | mittelfristig, als ein Schritt |
| 6 | `react-router` v7 | 6.30.6 → 7.x | weiter gepflegte Linie | gering bis mittel. Zuerst die future-Flags an `<BrowserRouter>` (`main.tsx:26`), Import auf `react-router` umstellen. Zurück-Logik mit Router-State (`/create?modus`, `?player=`) prüfen | nach 5 |
| 7 | `react`, `react-dom`, `@types/react*` | 18.3 → 19.x | aktuelle Linie, Voraussetzung für künftige Libs | mittel. `@types/react` 19 erzeugt tsc-Fehler (`useRef` braucht ein Argument, `ref` als Prop). `@dnd-kit` 6.3/10.0 deklariert `react >=16.8`, zur Laufzeit im Reorder-Dialog prüfen | nach 6, nicht mischen |
| 8 | `typescript` | 5.9.3 → 6.0.x, TS 7 später | neuere Prüfungen, TS 7 schneller | **Blocker:** typescript-eslint 8.60 hat den Peer `<6.1.0`. tsc blockiert den Deploy bei Typfehlern | nach typescript-eslint-Support |
| 9 | `eslint` (+ react-hooks, config-prettier, globals) | 9.39 → bei 9.x bleiben, 10 später | kaum Nutzen | **Blocker:** react-hooks 5.2 hat den Peer `eslint ^9`. Eine neue Hooks-Major bringt Compiler-Regeln, mit `--max-warnings 0` vorher messen | spät |
| 10 | `tailwindcss` | 3.4.19 → 4.x | schnellerer Build, kein Nutzer-Mehrwert | **hoch:** Config muss nach CSS (`@theme`) wandern, das PostCSS-Plugin wechselt, alle Screens visuell prüfen, höhere Browser-Mindestanforderungen (ältere iPhones in der Halle, zu verifizieren) | zuletzt, nur mit gutem Grund |

---

## 4. Doku-Abweichungen (Aussage → tatsächlicher Code)

**CLAUDE.md**
- Z. 51: „Backend-seitig müssen **zwei** Dinge … erledigt sein“ → Es folgen 26 Schritte.
- Abschnitt „Befehle“ (Z. 14-20) nennt `dev/build/preview/test/test:watch` → `package.json` hat zusätzlich `lint` (`eslint .`) und `format` (`prettier --write .`).
- Z. 18: `npm run test` = „Scoring-Unit-Tests“ → 8 Testdateien (areas, difficulty, gameModes, gymTickSync, leaderboard, mapGeometry, scoring, sessionPhase).
- Z. 440: Rescale-Trigger „(`0004`/`0008`)“ → Maßgeblich ist seit 0024 `0024_difficulty_codes.sql`. 0008 darf laut Schritt 26 nicht mehr laufen.
- Z. 207 / 311-312: `penaltyMode` „im `CreateSession`-Dialog wählbar“, `shared_scoring` „Toggle in `CreateSession`“ → Die Schalter liegen in
  `SessionSettingsFields.tsx:239-240` und sind nachträglich im `EditSessionDialog` änderbar (`EditSessionDialog.tsx:41, 81`).
- Z. 581-583: Migrationen „**manuell** … im Supabase-SQL-Editor“ → Praktisch auch per Supabase-MCP (`.mcp.json`, Commit `92c287a`, `spielmodi.md:61, 420`). Der MCP wird
  nirgends erwähnt (OPS-13).
- Abschnitt PWA-Update: „Migrationen, die die Bedeutung von Daten ändern, erst ausrollen, wenn die Vorversion einige Tage draußen ist“ → 0024 sollte „VOR
  dem Deploy von 1.29.0“ laufen, 25 Minuten nach 1.28.0 (OPS-02).
- „`?` zählt 4, `!` zählt 6; unbekannte Codes zählen 1 – **wie auf dem Server**“ → Für die Codes 9/10 rechnet der Client 1, der Server 9/10 (heute nur durch den CHECK unerreichbar, OPS-07).
- Backups/Restore → nicht erwähnt (OPS-14).

**Code-Kommentare**
- `src/components/VersionBadge.tsx:3`: „Nützlich bei der autoUpdate-PWA“ → `registerType` ist seit 1.26.2 `'prompt'`.
- `src/lib/scoring.ts:29-30, 89`: „Grade 1–7 = sich selbst, Grad 8 = Code 10“ → Seit 0024 gilt Code = Grad, `?` = 11, `!` = 12.
- `src/lib/scoring.ts:34`: „Der Server-Rescale (0019) bleibt dadurch korrekt“ → Maßgeblich ist 0024.
- `src/lib/difficulty.ts:51-52`: „genau wie der Rescale-Trigger auf dem Server“ → gilt nicht für die Codes 9/10 (s. o.).

**Commit-Nachricht**
- `92c287a`: „the client's own tool approval still applies“ → Für `execute_sql` gilt das auf diesem Rechner nicht (lokaler allow-Eintrag, OPS-01). Es stimmt nur für `apply_migration` bzw. frische Clones.

**README.md** (OPS-05)
- Setup = nur `0001_init.sql` → 24 Migrationen plus Edge Function, Cron und 2 Passwort-Hashes.
- „Punktesystem ("strikt bezahlen") – jeder Versuch kostet“ → Standard ist `top_floor`. `strict` ist einer von drei Strafmodi, dazu kommen Multiplikator und „Nur Flash“.
- Projektstruktur: 4 Routen, 1 Migration → zusätzlich `SessionLeaderboard`, `GymMap`, `FeedbackList`, 24 Migrationen, `supabase/functions/`.
- `npm run test # Unit-Tests (Punkteberechnung)`, `lint`/`format` fehlen.

**CODE_REVIEW.md** (OPS-15)
- #1/#3: öffentliche Liste und Lobby-Channel „entfernt“ → seit 0013 wieder vorhanden (`listPublicSessions`, `lobby-sessions`, opt-in).
- „Sonderstufen (Code 8/9)“, „alle 9 Migrationen“, `vite-plugin-pwa (autoUpdate)`, „keine Tests für difficulty.ts“ → 11/12, 24 Migrationen, `prompt`, `difficulty.test.ts` existiert.

**Sonstiges**
- `package-lock.json` Root-Version `1.20.1` ↔ `package.json` `1.29.0` (OPS-31).
- `dist/manifest.webmanifest` `"lang":"en"` ↔ deutsche App (OPS-17).

---

## 5. Bekannte Punkte – Status

- **CODE_REVIEW #13 (ESLint/Prettier):** Trägt teilweise. `eslint.config.js`, `.prettierrc.json` und die Skripte `lint`/`format` existieren, Lint ist grün.
  Aber nichts erzwingt sie: keine CI, kein Hook, kein `format:check` (OPS-04), Warnungen ergeben Exit 0 (OPS-25), und der Bestand ist nachweislich nicht
  Prettier-konform (z. B. `useRealtimeSession.ts:55`, `LageplanBase.tsx:1`, `MapDot.tsx:93-94` > 100 Zeichen). Ein späteres `prettier --check` braucht vorher
  einen einmaligen reinen Format-Commit (mit `.git-blame-ignore-revs`).
- **CODE_REVIEW Testlücken:** Teilweise überholt. Inzwischen gibt es Tests für `difficulty`, `areas`, `gameModes`, `gymTickSync`, `leaderboard`, `mapGeometry` und
  `sessionPhase`. Weiter offen: `codes.ts`, `api.ts`, Komponenten und RLS. Das RLS-Risiko ist **gewachsen**, weil 0022 (`set_result_points`), 0023
  (`left_at`, `BCEND`-Trigger, `can_control_session`) und 0024 viel neue, ungetestete Server-Logik bringen. Billigster Einstieg ohne lokales Supabase:
  pgTAP- bzw. Assert-Skripte, die im SQL-Editor in `begin … rollback` laufen, wie für `cleanup_stale_sessions` schon dokumentiert. Priorisierte Testlücken
  nach Risiko: (1) RLS/Trigger/RPCs, (2) Drift TS↔SQL (OPS-07), (3) Realtime-Staleness/Debounce (OPS-08), (4) `recomputeSessionResults`,
  (5) `upsertResult` + `isSessionEndedError`, (6) `pwaUpdate.ts` (mit `vi.mock('virtual:pwa-register')`), (7) `localHistory`, (8) `codes.ts`,
  (9) Komponenten-Smoke-Tests (dafür fehlt `@testing-library/react`).
- **Build bewusst `tsc --noEmit && vite build` ohne Projekt-Referenzen:** korrekt dokumentiert und umgesetzt. Folge: Änderungen an `vite.config.ts` (PWA-Manifest,
  `manualChunks`, Plugin-Majors) fallen nur im Build bzw. Browser auf. Ein stiller Default wie `lang: 'en'` ist so entstanden. Übrig bleibt nur die verwaiste
  `tsconfig.node.json` (OPS-27).
- **Migrationen bewusst manuell, ohne Supabase-CLI:** akzeptiert, als Risiko aber gewachsen: (a) Deploy (Vercel, automatisch) und Migration (manuell) sind
  nie atomar, alte Bundles leben weiter (OPS-02). (b) Es gibt faktisch einen zweiten, undokumentierten Anwendungsweg per MCP (OPS-13). (c) Es gibt keine
  reproduzierbare DB für Integrations- oder RLS-Tests. Billigste Absicherung: gelegentlicher Schema-Dump als Abgleich Repo ↔ Prod und der `?raw`-Drift-Test (OPS-07).

---

## 6. Widerlegte Funde

- **mockups/ und design_handoff_* getrackt, aber nirgends referenziert (Finder D8):** widerlegt. `.prettierignore:1-3` schließt die Ordner ausdrücklich aus
  („Fremdcode/Mockups, nicht Teil der App“), ESLint erfasst nur `**/*.{ts,tsx}`. Die Einordnung ist also dokumentiert, übrig bleibt eine Geschmacksfrage.
- **Teilaspekt `display: 'fullscreen'` (in OPS-17):** als Fund gestrichen. Die Entscheidung ist bewusst getroffen (Commit 3d3d260, 1.4.1).
- **Teilaspekt „Vorschlag: `vite.config.ts` per `tsconfig.node.json` prüfen“ (OPS-27):** gestrichen, das widerspricht der akzeptierten Build-Entscheidung.
  Es bleibt nur „Datei löschen“.
- **Annahme „Code-Splitting von `/karte` nimmt die Plan-Pfaddaten aus dem Hauptchunk“ (Auftrag):** widerlegt. `BoulderCard.tsx:5` → `MiniMap.tsx:2` importiert
  `HALL_AREAS`, `areas.ts`/`mapStyle.ts` bleiben im Startchunk (berücksichtigt in OPS-21).
- **Annahme „updateReady liegt nur im Speicher, ein Nutzer kann dauerhaft auf der alten Version hängen“ (Auftrag):** widerlegt. `workbox-window` meldet
  einen wartenden Worker nach jedem Laden erneut (`wasWaitingBeforeRegister`). Es gibt keinen dauerhaft gemounteten `role="dialog"`. Übrig bleiben
  begrenzte Fenster (OPS-02, OPS-16).
- **Annahme „SW-NavigationRoute ohne denylist ist ein Problem“:** kein Fund. Es gibt keine eigenen Server-Routen, `vercel.json` schreibt ohnehin alles auf `index.html` um,
  und direkt aufgerufene Dateien wie `/sw.js` sind keine Navigationen über den SW.
- **Getrackte `.mcp.json` verrät den Projekt-Ref:** kein eigener Fund. Der Ref steht ohnehin im öffentlichen Bundle und in `VITE_SUPABASE_URL`. Riskant sind nur die
  mitgelieferten Feature- und Elicitation-Einstellungen (OPS-01/13).

---

## 7. Außerhalb der Bahn

- **Daten aus dem 0024-Fenster (zu OPS-02):** Prüfen, ob `results.points` nach dem Rollout von 1.29.0 einmalig serverseitig nachgerechnet werden sollten. Ob es ein solches Fenster tatsächlich gab, hängt an den Zeitpunkten von Migration und Deploy (zu verifizieren). 1.28-Clients
  konnten im Multiplikator-Modus Faktor 11/12 statt 4/6 bzw. 4 statt 8 schreiben, und ein neu als „?“ gewählter Boulder wurde als Grad 8 gespeichert.
- **`recomputeSessionResults` (`api.ts:229-240`):** Nach dem zweiten Schreibversuch mit weiterhin übersprungenen IDs wird noch einmal geladen und dann still
  zurückgekehrt. Der Host erfährt nicht, dass Ergebnisse mit alten Punkten zurückbleiben. Der Kommentar in Z. 235 steht hinter dem `return`.
- **RLS `sessions_delete` (`0001_init.sql:161`):** Jedes aktive Mitglied darf die ganze Session per Cascade löschen. Seit 0013 sind öffentliche Sessions wieder auffindbar
  und beitretbar, die Entschärfung aus CODE_REVIEW #1 greift für sie nicht mehr. Bitte von Bahn 1 (DB) bewerten.
- **`feedback` (0006):** Inserts sind unbegrenzt, ohne Längen-CHECK auf `message`/`name` und ohne Rate-Limit. Das ist eine Spam-Quelle und zugleich der Injektionsträger für OPS-01. Die Härtung gehört zu Backend/RLS.
- **`src/vite-env.d.ts:5-6`:** Die Env-Variablen sind als `string` statt `string | undefined` typisiert, obwohl `supabase.ts` ihr Fehlen bewusst abfängt (Kleinigkeit, Client-Code).
