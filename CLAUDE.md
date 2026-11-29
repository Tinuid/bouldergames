# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Was das ist

Boulder Challenges – eine installierbare PWA, um beim Bouldern in der Gruppe Challenges
in Echtzeit zu tracken (Flash/Top/nicht geschafft) mit einstellbarem Punktesystem und
Live-Leaderboard. React + Vite + TypeScript Frontend, Supabase (Postgres + Realtime +
Anonymous Auth) als Backend. UI-Texte und Kommentare sind auf Deutsch.

## Befehle

```bash
npm run dev          # Vite Dev-Server (http://localhost:5173)
npm run build        # tsc --noEmit && vite build  (Typecheck + Production-Build inkl. PWA-SW)
npm run preview      # Production-Build lokal testen (Service Worker aktiv)
npm run test         # Vitest einmalig (Unit-Tests der reinen Logik in src/**/*.test.ts)
npm run typecheck    # tsc --noEmit
npm run ci           # eslint --max-warnings 0 && tsc --noEmit && vitest run (wie die CI)
npm run test:watch   # Vitest im Watch-Modus

# Einzelnen Test / Filter:
npx vitest run src/lib/scoring.test.ts
npx vitest run -t "Flash"
```

**CI:** `.github/workflows/ci.yml` läuft auf jedem Push und Pull Request (Node 22, `npm ci && npm run ci
&& npm run build`, ohne `.env`). Jeder Commit soll damit grün sein. Tests laufen in der Umgebung `node`
(kein DOM) – Logik darum in reine Funktionen ziehen; wer `localStorage` braucht, stubbt es mit
`vi.stubGlobal`. `src/lib/schemaDrift.test.ts` liest die maßgeblichen Migrationen per `?raw` und
vergleicht CHECKs und das Faktor-CASE mit `DIFFICULTIES` bzw. `GAME_MODE_VALUES` – kommt eine neuere
Fassung von Trigger oder CHECK, dort den Import umstellen.

Build nutzt bewusst `tsc --noEmit && vite build` (keine TS-Projekt-Referenzen – die lösten
TS6310 aus, weil `tsc -b` referenzierte Projekte mit `noEmit` ablehnt). Vite kompiliert
`vite.config.ts` selbst via esbuild; diese Datei wird nicht durch `tsc` typgeprüft.

## Versionierung (bei jeder spürbaren Änderung mitziehen)

Die `version` in `package.json` wird zur Build-Zeit via `vite.config.ts` `define` eingefroren und
in der PWA unten als `VersionBadge` angezeigt (`__APP_VERSION__`). Bei der PWA ist das
der einzige sichtbare Hinweis, dass ein Update angekommen ist – darum **immer mitziehen**, wenn
eine Änderung beim Nutzer ankommt (neues Feature, sichtbares Verhalten, Schema-/Migrationsänderung).
SemVer-Daumenregel: neues Feature → Minor (`0.3.1` → `0.4.0`), Bugfix/Kleinkram → Patch
(`0.4.0` → `0.4.1`). Reine Doku-/Test-/Tooling-Änderungen ohne App-Wirkung brauchen keinen Bump.
Die Anpassung gehört in denselben Commit wie die Änderung (Commit-Konvention im Repo:
`Update version to X.Y.Z and …`). Claude soll das ungefragt erledigen, wenn es passt.

**Changelog mitpflegen:** Zu jedem Version-Bump gehört ein neuer Eintrag **oben** in
`src/lib/changelog.ts` (kurzer deutscher Nutzertext: was hat sich aus Nutzersicht geändert;
Datum im Format TT.MM.JJJJ). Der Changelog ist bewusst **manuell gepflegt** und unabhängig von
den Git-Commits – er wird in der App über den „Was ist neu?"-Button im Footer der Startseite
angezeigt (`ChangelogDialog`). Auch das gehört in denselben Commit; Claude erledigt es ungefragt.

## Voraussetzungen zum Laufen (häufige Stolperfalle)

Die App braucht eine `.env` (Vorlage: `.env.example`) mit `VITE_SUPABASE_URL` und
`VITE_SUPABASE_ANON_KEY`. Vite liest `.env` **nur beim Serverstart** – nach Änderungen den
Dev-Server neu starten. Backend-seitig müssen zwei Dinge im Supabase-Dashboard erledigt sein:

1. **Anonymous Sign-ins aktivieren** (Authentication → Providers). Sonst: HTTP 422
   `anonymous_provider_disabled`, und die App bleibt am Auth-Bootstrap hängen.
2. `supabase/migrations/0001_init.sql` einmalig im SQL-Editor ausführen.
3. `supabase/migrations/0002_boulder_images.sql` ausführen (legt die `boulders.image_path`-Spalte
   und den öffentlichen Storage-Bucket `boulder-images` samt Policies an). Diese Migration ist
   idempotent und kann gefahrlos erneut laufen.
4. `supabase/migrations/0003_scoring_mode.sql` ausführen (legt die `sessions.scoring_mode`-Spalte
   an: `'classic'` | `'multiplier'`). Idempotent.
5. `supabase/migrations/0004_boulder_points_rescale.sql` ausführen (legt den `security definer`-
   Trigger `trg_boulder_rescale` an, der bei nachträglicher Grad-Änderung im Multiplikator-Modus
   alle `results.points` des Boulders serverseitig neu skaliert). Idempotent.
6. `supabase/migrations/0005_penalty_mode.sql` ausführen (legt die `sessions.penalty_mode`-Spalte
   an: `'top_floor'` | `'strict'` | `'misses'`). Idempotent.
7. `supabase/migrations/0006_feedback.sql` ausführen (legt die `feedback`-Tabelle samt RLS an:
   jeder Angemeldete darf einfügen **und lesen** – die Feedback-Liste `/feedback` ist öffentlich;
   keine delete-Policy, Löschen läuft nur über die RPC aus 0007). Idempotent.
8. `supabase/migrations/0007_feedback_admin.sql` ausführen (legt `app_config` + die
   `security definer`-RPC `delete_feedback(p_id, p_key)` für passwortgeschütztes Löschen an).
   Das Passwort **gehasht** setzen – siehe Schritt 11 (0010 stellt die RPC auf bcrypt-Vergleich
   um; ein hier noch im Klartext gesetztes Passwort matcht danach nicht mehr). Idempotent.
9. `supabase/migrations/0008_difficulty_special_grades.sql` ausführen (ersetzt die Rescale-
   Trigger-Funktion aus 0004, damit sie die Sonderstufen-Codes 8 = `?` / 9 = `!` korrekt auf
   ihren Wertungs-Faktor 4 bzw. 6 mappt). Keine Schema-Änderung an der Spalte. Idempotent.
10. `supabase/migrations/0009_boulders_member_edit.sql` ausführen (stellt die Policies
    `boulders_update`/`boulders_delete` auf `is_session_member` um – **jeder Teilnehmer** darf nun
    jeden Boulder bearbeiten/löschen, nicht mehr nur Ersteller/Host). Idempotent.
11. `supabase/migrations/0010_feedback_admin_hash.sql` ausführen (aktiviert `pgcrypto` und stellt
    `delete_feedback` auf einen bcrypt-**Hash**-Vergleich um – das Lösch-Passwort liegt nicht mehr
    im Klartext in `app_config`) und **danach einmalig das Lösch-Passwort gehasht setzen**
    (auskommentiertes `insert … crypt('…', gen_salt('bf', 10))` im File, Passwort ersetzen). Ohne
    gesetztes Passwort ist Löschen gesperrt. Idempotent. In der App wird das Passwort beim ersten
    Löschen abgefragt und nur **im Speicher** der Sitzung gemerkt (nicht im `localStorage`).
12. `supabase/migrations/0011_shared_scoring.sql` ausführen (legt die `sessions.shared_scoring`-
    Spalte an: Default `false`; sowie die `security definer`-RPC `can_score_others(sess)` und
    erweitert die `results_insert`/`results_update`-Policies um `or can_score_others(session_id)`,
    damit bei aktivierter Option **jeder Teilnehmer** Ergebnisse für **alle** Mitspieler schreiben
    darf). Idempotent.
13. `supabase/migrations/0012_session_cleanup.sql` ausführen (legt die `security definer`-RPC
    `cleanup_stale_sessions()` an, die verwaiste Sessions löscht und die `image_path`s der
    gelöschten Boulder zurückgibt; nur für `service_role` ausführbar). Idempotent. **Danach** die
    Edge Function `cleanup-stale-sessions` deployen und schedulen – siehe Schritt 14.
14. Edge Function `cleanup-stale-sessions` deployen und schedulen. Im Projekt ist **kein** Supabase-CLI
    eingerichtet – der erprobte Weg läuft komplett über das **Dashboard**:
    a. **Edge Functions → Deploy a new function → Via Editor**: Name `cleanup-stale-sessions`,
       Inhalt von `supabase/functions/cleanup-stale-sessions/index.ts` einfügen, **„Verify JWT" AUS**
       (Cron hat kein User-JWT), Deploy. `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` sind automatisch da.
    b. **Edge Functions → Secrets**: `CLEANUP_SECRET` = langer Zufallswert setzen. Ohne gesetztes Secret
       (bzw. ohne passenden Header) antwortet die Function mit 401 – das ist der Missbrauchsschutz.
    c. **Database → Extensions**: `pg_cron` **und** `pg_net` aktivieren (sonst existiert `cron.job` nicht
       und die Cron-UI scheitert).
    d. **Integrations → Cron**: täglicher Job (z.B. `0 3 * * *`), Type *Edge Function* →
       `cleanup-stale-sessions`, HTTP-Header `Authorization: Bearer <CLEANUP_SECRET>`.
    (Alternativ via CLI: `supabase functions deploy cleanup-stale-sessions --no-verify-jwt` +
    `supabase secrets set CLEANUP_SECRET=…`.) Verifizieren: Aufruf ohne Secret → 401; DB-Logik im
    SQL-Editor in `begin; … select public.cleanup_stale_sessions(); … rollback;` trocken testen.
15. `supabase/migrations/0013_public_sessions.sql` ausführen (legt die `sessions.is_public`-Spalte
    an: Default `false`; öffentliche Sessions erscheinen auf der Startseite in der Liste
    „Laufende Sessions". Keine RLS-Änderung – `sessions_select` ist ohnehin `using (true)`, das
    Flag ist ein reiner UI-Filter). Idempotent.
16. `supabase/migrations/0014_boulder_reorder.sql` ausführen (legt die `security definer`-RPC
    `reorder_boulders(p_session_id, p_boulder_ids)` an: vergibt `boulders.seq` atomar neu –
    Zwei-Phasen-Renumbering gegen `unique (session_id, seq)`, Advisory-Lock wie `set_boulder_seq`,
    Host-Check via `is_session_host`). Idempotent.
17. `supabase/migrations/0015_gym_map.sql` ausführen (legt die Hallenkarte an: `gyms` inkl. einer
    Seed-Zeile mit dem Kürzel `halle`, den Boulder-Katalog `gym_boulders` und die privaten Marken
    `gym_ticks`, dazu RLS und Realtime für `gym_boulders`). Idempotent. Der Hallenname lässt sich
    danach per `update public.gyms set name = '…' where slug = 'halle';` anpassen.
18. `supabase/migrations/0016_gym_admin.sql` ausführen (legt die passwortgeschützten
    `security definer`-RPCs zum Pflegen des Katalogs an) und **danach einmalig das Lageplan-Passwort
    gehasht setzen** (auskommentiertes `insert … crypt('…', gen_salt('bf', 10))` am Dateiende,
    Schlüssel `gym_admin_key` – bewusst ein anderer als `feedback_admin_key`). Ohne gesetztes
    Passwort ist das Bearbeiten der Karte gesperrt. Idempotent.
19. `supabase/migrations/0017_boulder_gym_link.sql` ausführen (legt `boulders.gym_boulder_id`
    an – die Herkunfts-Referenz auf den Hallen-Katalog –, dazu einen partiellen Unique-Index
    gegen doppelte Übernahme in dieselbe Session und einen Index auf `participants.user_id`
    für die Liste „meine Challenges"). Keine RLS-Änderung, keine neue RPC. Idempotent.
20. `supabase/migrations/0018_lageplan_v2.sql` ausführen – **direkt nach** dem Deploy der App-Version
    mit dem handgezeichneten Plan. Rechnet alle `gym_boulders.x/y` je Bereich per Bounding-Box vom
    alten auf den neuen Grundriss um (Näherung, danach auf der Karte per „Verschieben“
    nachjustieren), legt `abenteuerfels` mit `abenteuerland` zusammen und setzt den Bereichs-CHECK
    auf 7 Werte. Idempotent über `gyms.map_key` (`'lageplan'` → `'lageplan-v2'`, neuer Spalten-
    Default `'lageplan-v2'`; umgerechnet werden nur Boulder von Hallen mit altem Marker): ein zweiter
    Lauf rechnet nichts doppelt um. Bis die Migration gelaufen ist, sperrt die neue App den
    Bearbeitungsmodus der Karte (`LAGEPLAN_MAP_KEY` in `src/lib/areas.ts` ≠ `gyms.map_key`) – eine im
    Zwischenfenster gesetzte Position läge schon im neuen System und würde sonst doppelt umgerechnet.
    **0015 danach nicht erneut ausführen:** es setzte den Bereichs-CHECK auf das alte Vokabular mit
    `abenteuerfels` zurück.
21. `supabase/migrations/0019_grade_8.sql` ausführen – **vor** dem Deploy der App-Version mit Grad 8.
    Ersetzt die Rescale-Trigger-Funktion (Mapping Code 10 = Grad 8 → Faktor 8; ab jetzt die maßgebliche
    Fassung statt 0008) und erweitert `gym_boulders_difficulty_check` auf 1–10. Idempotent. **0008 und
    0015 danach nicht erneut ausführen** – sie setzten Funktion bzw. CHECK auf den Stand ohne Grad 8 zurück.
22. `supabase/migrations/0020_boulder_of_week.sql` ausführen – **vor** dem Deploy der App-Version 1.25.0.
    Legt `gym_boulders.featured_at` (+ partieller Unique-Index: höchstens einer pro Halle), die
    Passwort-RPC `set_gym_boulder_featured` (Lageplan-Passwort wie 0016), `boulders.week_bonus` und den
    Trigger `trg_boulder_week_bonus` an. Idempotent.
23. `supabase/migrations/0021_game_mode.sql` ausführen – **vor** dem Deploy der App-Version 1.26.0
    (die App schickt `game_mode` beim Erstellen mit). Legt `sessions.game_mode` an (`'standard'` |
    `'flash_only'`, Default `'standard'`, CHECK `sessions_game_mode_check`). Keine RLS-Änderung, kein
    Trigger nötig. Idempotent. Neue Modi erweitern den CHECK per neuer Migration.
24. `supabase/migrations/0022_result_points_rpc.sql` ausführen – **vor** dem Deploy der App-Version 1.26.2.
    Legt die `security definer`-RPC `set_result_points(p_session_id, p_points jsonb)` an, über die
    `recomputeSessionResults` die neu berechneten Punkte in **einem** Aufruf schreibt (nur `points`, nur
    wo status/attempts/Grad noch dem mitgeschickten Stand entsprechen; Host-Check; gibt nicht
    aktualisierte IDs zurück). Idempotent.
25. `supabase/migrations/0023_leave_and_end.sql` ausführen – **vor** dem Deploy der App-Version 1.27.0
    (rückwärtskompatibel, alte Apps merken nichts). Legt `participants.left_at`, `sessions.ends_at` und
    `sessions.shared_control` (Default `true`) an, stellt `is_session_member`/`owns_participant` auf
    **aktive** Teilnehmer um (`left_at is null`), legt `is_session_open`, `can_control_session`, die RPC
    `set_session_end(p_session_id, p_end)` und den Sperr-Trigger `trg_results_session_open` (SQLSTATE
    `BCEND`) an und ersetzt `cleanup_stale_sessions` („leer“ = keine aktiven Teilnehmer). Idempotent.
    **0001 und 0012 danach nicht erneut ausführen** – sie setzten die Funktionen auf den Stand ohne
    `left_at` zurück.
26. `supabase/migrations/0024_difficulty_codes.sql` ausführen – **vor** dem Deploy der App-Version 1.29.0.
    Schlüsselt die Grad-Codes in `boulders` und `gym_boulders` um (8 → 11 `?`, 9 → 12 `!`, 10 → 8 Grad 8;
    danach gilt Code = Grad), ersetzt die Rescale-Trigger-Funktion (maßgebliche Fassung statt 0019) und
    setzt CHECKs auf beide Tabellen (`1–8, 11, 12`). Das Umschlüsseln läuft dank Merker
    `app_config.difficulty_codes_v2` nur einmal, der Rescale-Trigger ist dabei abgeschaltet – Punkte
    ändern sich nicht. Idempotent. **0008, 0015 und 0019 danach nicht erneut ausführen** – sie setzten
    Funktion bzw. CHECK auf die alten Codes zurück.
27. `supabase/migrations/0025_image_path_guard.sql` ausführen – unabhängig von einer App-Version.
    Trigger `trg_boulders_image_path`: ein Client darf `boulders.image_path` nur auf `null` oder ein
    Foto im **eigenen** Ordner (`<auth.uid()>/<uuid>.jpg`) setzen, ein unveränderter Wert geht immer
    durch. `cleanup_stale_sessions` gibt nur noch Pfade zurück, auf die kein Boulder einer bleibenden
    Session und kein `gym_boulders`-Eintrag mehr verweist (maßgebliche Fassung statt 0023). Dazu
    Rechte-Hygiene: Hilfsfunktionen und `delete_feedback` nicht mehr für `anon`, fester `search_path`
    an `set_boulder_seq`/`touch_updated_at`. Idempotent. Vorher `supabase/checks/0025_preflight.sql`
    (lesend) und `supabase/checks/0025_probe.sql` (Probe mit garantiertem Rollback), Rückweg
    `supabase/rollback/0025_image_path_guard_down.sql`. **0012 und 0023 danach nicht erneut
    ausführen** – sie setzten das Cleanup auf den Stand ohne Referenzabgleich zurück.
28. `supabase/migrations/0026_host_rights.sql` ausführen – erst **einige Tage nach** dem Deploy der
    App-Version 1.32.0 (rückwärtskompatibel: 1.32.0 läuft auch ohne 0026, 1.30.x/1.31.0 laufen mit 0026
    weiter, bekommen beim Löschen oder Wieder öffnen als Nicht-Host aber eine Ablehnung – beim Löschen
    mit dem alten, irreführenden Text „vermutlich fehlt die DELETE-Policy“). `is_session_host` verlangt
    eine **aktive** Teilnehmerzeile des Hosts; `sessions_update` über `is_session_host`, `host_id` bleibt
    fest; `sessions_delete` nur für den Host, solange er nicht ausgetreten ist (neue Funktion
    `host_has_left` – ohne Teilnehmerzeile darf er löschen, damit greift das Zurückrollen in
    `createSession`); `set_session_end` öffnet nur für den Host wieder; Trigger
    `trg_boulders_difficulty_locked` sperrt Grad-Änderungen nach Spielende (`BCEND`) und macht
    `boulders.session_id` für Clients unveränderlich (`42501`, sonst ließe sich die Grad-Sperre über
    ein Verschieben in eine offene Challenge umgehen);
    `enforce_results_session_open` leitet `results.session_id` aus dem Boulder ab, prüft den Teilnehmer
    und lehnt geänderte Schlüssel ab (`23514`); Spalten-Default `shared_control` = `false`. Idempotent.
    Vorher `supabase/checks/0026_preflight.sql` (lesend; Treffer in Fall 3 **vorher** bereinigen) und
    `supabase/checks/0026_probe.sql` (gemeinsamer Lauf mit `set local lock_timeout = '3s';` ganz vorn),
    Rückweg `supabase/rollback/0026_host_rights_down.sql`. **0001 und
    0023 danach nicht erneut ausführen** – sie setzten `is_session_host`, die `sessions`-Policies,
    `set_session_end` und `enforce_results_session_open` auf den Stand ohne Host-Bindung zurück.

`src/lib/supabase.ts` wirft bewusst **nicht** beim Import, wenn die Env fehlt (Client wird mit
Platzhaltern erzeugt), damit die App startet und eine Konfigurations-Meldung zeigt.
`ensureAnonymousSession()` wirft dann den eigentlichen Fehler, den `AuthProvider` abfängt.

## Architektur (Big Picture)

**Identität ohne Login.** Es gibt keine Accounts. Jedes Gerät meldet sich beim App-Start per
Supabase **Anonymous Sign-in** an (`AuthProvider` in `src/hooks/useAuth.tsx` → `ensureAnonymousSession`).
Die resultierende `auth.uid()` ist die stabile Identität, an der alles hängt: `sessions.host_id`,
`participants.user_id`, `boulders.created_by`. Darum meldet sich der Bootstrap **nicht** neu an, wenn
`getSession` einen wiederholbaren Netzfehler meldet (`isAuthRetryableFetchError`, seit 1.31.0) – er wirft,
und die Fehlermaske bietet „Erneut versuchen“; sonst ersetzte ein Netzwackler die Identität des Geräts. Beitritt zu einer Session läuft rein über den
kurzen `join_code` (kein Token).

**Öffentliche Sessions (opt-in).** Pro Session wählbares Flag `sessions.is_public` (Migration
`0013`; Toggle „Öffentlich sichtbar" in `SessionSettingsFields`, damit beim Erstellen **und**
nachträglich im `EditSessionDialog` änderbar). Öffentliche aktive Sessions listet die Startseite
unter „Laufende Sessions" (`listPublicSessions()` in `src/lib/api.ts`, inkl. Teilnehmerzahl via
`participants(count)`; Realtime-Re-Fetch über den Channel `lobby-sessions`). Ein Klick führt auf
`/s/:id` – dort greift das bestehende Inline-Beitritts-Formular für Nicht-Mitglieder. Wichtig:
Das Flag ist ein reiner **UI-Filter**, keine Sicherheitsgrenze – die RLS `sessions_select` ist
seit `0001` `using (true)`, jeder Angemeldete kann alle Sessions lesen.

**RLS ist die echte Sicherheitsgrenze, nicht das UI.** Die Rechte ("jeder fügt Boulder hinzu,
trägt aber nur eigene Ergebnisse ein; Host darf alles korrigieren") werden in
`supabase/migrations/0001_init.sql` per Row-Level-Security erzwungen. Die Policies nutzen drei
`security definer`-Hilfsfunktionen (`is_session_host`, `is_session_member`, `owns_participant`),
um RLS-Rekursion zu vermeiden. Alle drei zählen nur **aktive** Teilnehmer (`left_at is null`):
`is_session_member`/`owns_participant` seit `0023`, `is_session_host` ab `0026` – ein Host, der die
Challenge verlassen hat, ist bis zum Wiederbeitritt kein Host mehr. Im Client spiegelt das
`isSessionHost(session, userId, myParticipant)` in `src/lib/sessionPhase.ts`; Host-Abfragen im UI laufen
darüber, nicht über `session.host_id === userId`. Beim Ändern von Policies, die auf `participants`/`sessions`
zugreifen, diese Funktionen verwenden statt Sub-Selects mit RLS. Anonyme Nutzer haben die
Postgres-Rolle `authenticated` (mit `is_anonymous=true`), darum sind alle Policies `to authenticated`.

**Punktelogik an einer Stelle.** `src/lib/scoring.ts` `computePoints(status, attempts, config, difficulty?)`
ist die einzige Quelle der Wahrheit. `attempts` ist die Gesamtzahl inkl. des erfolgreichen Zugs; die
Fehlversuche sind `attempts − 1` (beim Fail zählen alle Versuche als Fehlversuche). Das UI
(`ResultEditor`) zeigt/steppt **Fehlversuche**, persistiert aber weiterhin Gesamtversuche in
`results.attempts`. Wie Versuchskosten/Minuspunkte wirken, steuert der **pro Session wählbare**
`ScoringConfig.penaltyMode` (`sessions.penalty_mode`, im `CreateSession`-Dialog wählbar):
`'top_floor'` (Standard – nur Fehlversuche kosten, Flash/Top nie < 0, Fail bleibt negativ),
`'strict'` (jeder Versuch kostet, auch der erfolgreiche; Top kann negativ werden) und `'misses'`
(nur Fehlversuche kosten, aber kein Floor). Punkte werden client-seitig berechnet **und** in
`results.points` persistiert, damit das Leaderboard billig aggregieren kann. Gewertet wird
client-seitig an **einer** Stelle: `scoreSession()` in `src/lib/leaderboard.ts` (siehe „Rangliste
rechnet zentral“).
`normalizeResult` erzwingt Konsistenz (z.B. Flash ⇒ genau 1 Versuch).

Zwei **Wertungen** (`ScoringConfig.mode`, gespeichert in `sessions.scoring_mode`, im UI-Panel
„Wertung“ – hieß bis 1.25 „Spielmodus“): `'classic'` (feste Punkte, Grad nur Info) und `'multiplier'`, bei dem
das komplette klassische Ergebnis mit dem Schwierigkeitsgrad des Boulders multipliziert wird (z.B.
Flash auf Grad 4 = `(flashPoints − attemptCost) × 4`). Im Multiplikator-Modus ist der Grad beim
Anlegen eines Boulders **Pflicht** (`AddBoulderDialog`-Prop `requireDifficulty`); fehlt er dennoch,
rechnet `computePoints` mit Faktor 1. Darum muss `difficulty` bis in `upsertResult` durchgereicht
werden.

**Spielmodi (Migration `0021`, Gerüst seit 1.28.0).** Drei Ebenen: **Spielform** (wie gespielt wird –
heute nur „frei“, kein DB-Feld), **Modus** (`sessions.game_mode`, `ScoringConfig.gameMode`: wie Punkte
entstehen) und **Extras** (mit jedem Modus kombinierbar, nie vorbelegt). Nicht zu verwechseln mit der
**Wertung** (Klassisch/Multiplikator). Der Katalog `src/lib/gameModes.ts` ist die einzige Quelle für
Texte, Reihenfolge und **Eigenschaften** jedes Modus: `scoresTop`, `usesMisses`, `singleAttempt`,
`requiresDifficulty`.
Einstellungen (`SessionSettingsFields`), Eingabe (`ResultEditor`), Session-Kopf, Grad-Pflicht und
`countsAttempts` fragen **nur diese Eigenschaften** ab – keine Abfragen auf einzelne Modus-Werte
verstreuen. Angekündigte Einträge stehen in `UPCOMING_MODES`, `UPCOMING_FORMS` und `UPCOMING_EXTRAS`
(`defaultOn: false`) und erscheinen in Schritt 1 als graue Kacheln; Icons liegen in
`src/components/gameModeIcons.tsx`. Ein neuer Modus braucht: Katalog-Eintrag, Wert in `GAME_MODE_VALUES` (`types.ts`, daraus der `GameMode`-Typ; der Drift-Test vergleicht ihn mit dem CHECK),
Migration für den CHECK auf `game_mode` und seine Wertungsregel (`computePoints` bzw. `scoreSession`).
`'flash_only'` („Nur Flash“): in `computePoints` bringt nur ein Flash die Flash-Punkte,
alles andere 0 – Versuchskosten und Strafmodus wirken nicht, ×Grad und Boulder der Woche schon.
Seit 1.30.0 mit `singleAttempt`: **ein Versuch pro Boulder**. Der `ResultEditor` zeigt statt Flash/Top
links schmal **🪂 „Nope“** und rechts breit **Flash** (3:1); Nope speichert `fail` mit 1 Versuch, ein
altes `top`/`fail` aus der Zeit vor dem Moduswechsel erscheint als Nope. Nach der Wahl (seit 1.30.1)
bleibt nur der gewählte Knopf über die volle Breite, mit den Punkten darin; Antippen setzt auf `open`
zurück – auch in der kompakten Zeile. Was als „erledigt“ gilt (Filter
„erledigte ausblenden“), entscheidet `isResultDone(status, config)` in `scoring.ts` – hier jedes
Ergebnis ≠ `open`, sonst nur Flash/Top. Wechselt der Host danach auf Standard, kostet ein Nope einmal
`attemptCost` wie ein Fehlversuch.
`countsAttempts(config)` entscheidet, ob das UI Versuchszähler und -anzahlen zeigt – statt
`attemptCost > 0` direkt abzufragen. Die Moduswahl ist **Schritt 1** von `/create` (`GameModePicker`);
Schritt 2 liegt unter `/create?modus=<wert>` – bewusst in der URL, damit der Zurück-Button zur
Moduswahl führt; der Router-State (Karten-Vorauswahl) wird beim Schrittwechsel mitgegeben.
`SessionSettingsFields` wählt den Modus nicht selbst, blendet aber aus, was im Modus nicht zählt.
Nachträglich änderbar im `EditSessionDialog` (zählt als Punkte-Änderung ⇒ `recomputeSessionResults`).
Ideen und offene Modi: `spielmodi.md`.

**Rangliste rechnet zentral (`scoreSession`, seit 1.28.0).** `scoreSession({ session, participants,
boulders, results })` in `src/lib/leaderboard.ts` liefert die fertigen Zeilen (`score`, `tops`,
`flashes`, `inactive`, `tiebreak`, `rank`) und `pointsByResult` (zählende Punkte je Ergebnis). Jede
Route rechnet es **einmal** per `useMemo` (`SessionView`, `SessionLeaderboard`) und reicht es weiter:
`Leaderboard` und `LeaderboardSummary` bekommen fertige `rows`, `PlayerDetail` `rows` +
`pointsByResult`, `BoulderRanking` `pointsByResult`; der Endstand nimmt die Zeilen mit Rang ≤ 3.
Außerhalb von `leaderboard.ts` wird `results.points` **nicht** summiert. Für Standard und Nur Flash
gilt `score` = Summe `results.points` – der Erweiterungspunkt für relative Wertungen (Beste N,
Seltenheit …) ist der `switch` in `scoreSession`. Platz wird geteilt bei gleichem `score` **und**
gleichem `tiebreak` (heute leer); Tops und Name ordnen nur die Anzeige. Bewusst weiter bei
`computePoints`, weil sie Basispunkte zeigen: die Vorschau im `ResultEditor`, die Beispiele in
`SessionSettingsFields` und `upsertResult`.

**Schwierigkeiten zentralisiert.** Die wählbaren Stufen leben als einzige Quelle der Wahrheit in
`src/lib/difficulty.ts` (`DIFFICULTIES`): die Grade 1–8 sowie die Sonderstufen `?` und `!`. In
`boulders.difficulty` (int) steht der **Code** – seit Migration `0024` gilt **Code = Grad** für 1–8,
die Codes 9 und 10 sind für künftige Grade reserviert, `?` = 11 und `!` = 12 (bis 0024: `?` = 8,
`!` = 9, Grad 8 = 10). Anzeige-Label (`difficultyLabel`) und Wertungs-Faktor (`difficultyFactor`) sind
davon entkoppelt: `?` zählt 4, `!` zählt 6; unbekannte Codes zählen 1 – wie auf dem Server. Für
Rechnungen mit Abständen („Grad 5+“, „X+1“, Handicap, Pyramide) gibt es `difficultyGrade(code)`: der
echte Grad 1–10 oder `null` für `?`/`!`/ohne Grad. Die Reihenfolge in `DIFFICULTIES` ist die
Anzeige-Reihenfolge, nicht die der Codes. Neue Stufen **nur hier** ergänzen – und per neuer Migration
das Code→Faktor-Mapping im Rescale-Trigger (aktuelle Fassung: `0024_difficulty_codes.sql`) spiegeln, da
der Server bei Grad-Änderung ebenfalls über den Faktor reskaliert, sowie die CHECKs
`boulders_difficulty_check` und `gym_boulders_difficulty_check` erweitern.

**Datenzugriff zentralisiert.** Alle Supabase-Queries liegen in `src/lib/api.ts` – Routen und
Komponenten rufen diese Funktionen auf, statt selbst `supabase.from(...)` zu nutzen. Wichtige
Konventionen: Upserts nutzen `onConflict` (`participants` → `session_id,user_id`; `results` →
`boulder_id,participant_id`). Die fortlaufende `boulders.seq` wird **per DB-Trigger** (Advisory-Lock,
race-sicher) vergeben – beim Insert **kein** `seq` mitsenden.

**Fehler einheitlich (`src/lib/errors.ts`, seit 1.31.0).** postgrest-js liefert Fehler als reines
Objekt, keine `Error`-Instanz. `api.ts` und `images.ts` werfen darum nur über `toError(error)` – danach
ist alles ein `Error`, `code` (SQLSTATE/PostgREST-Code) bleibt erhalten. Erkannt wird über Codes, nie
über Text: `isSessionEndedError` (`BCEND`), `isWrongPasswordError` (`28000`), `isNetworkError`.
Angezeigt wird **nur** über `errorMessage(err, fallback)`: eigene `Error`s ohne Code und die deutschen
RPC-Texte (`P0001`, `P0002`, `BCEND`) gehen durch, `42501`/`22P02`/`PGRST116`/`23514` und Netzfehler
werden übersetzt, alles andere bekommt den Fallback – nie roher englischer Postgres-Text. Kein neues
`err instanceof Error ? err.message : …` mehr schreiben. Die deutschen Texte, die einige RPCs unter
`42501` werfen (0022, 0023, 0025, 0026), gehen durch; nur englische RLS-/Rechte-Meldungen werden zu „Dafür
fehlt die Berechtigung.“. `BCEND` kommt aus zwei Triggern: Ergebnis-Sperre (`0023`) und Grad-Sperre
(`0026`). Ein `42501` mit deutschem Text kommt ab `0026` auch beim Verschieben eines Boulders.
`23514` (übersetzt) kommt ab `0026` auch aus dem Ergebnis-Trigger, wenn Boulder, Teilnehmer und
Session nicht zusammenpassen – die App löst das nie aus. Updates, die
per RLS 0 Zeilen treffen können, nutzen `.maybeSingle()` (nicht `.single()`, das würfe `PGRST116` vor
der eigenen Meldung).

**Boulder-Bilder via Storage, nicht in der DB.** Jeder Boulder kann ein Foto haben. Die Bilder
liegen im öffentlichen Storage-Bucket `boulder-images`; in der DB steht nur der Objekt-Pfad
(`boulders.image_path`, z.B. `<user_id>/<uuid>.jpg`), **nicht** die volle URL oder base64. Das ist
bewusst so: Realtime lädt bei jeder Änderung die ganze `boulders`-Tabelle neu (s.u.) – base64-Blobs
würden die Payloads aufblähen. `src/lib/images.ts` kapselt alles: client-seitiges Verkleinern via
Canvas (max. 1600px Kante, JPEG ~0.82, EXIF-Orientierung berücksichtigt), Upload und das Bauen der
öffentlichen URL (`boulderImageUrl`). Verkleinert wird je gewählter Datei **nur einmal**
(`prepareBoulderImage`, gemerkt in einer `WeakMap` an der `File`-Instanz, seit 1.34.2): die Vorschau
in `PhotoField` stößt es beim Auswählen an, `uploadBoulderImage` lädt genau dieses Ergebnis hoch. Ein
zweites `canvas.toBlob` beim Speichern hing auf der Hallenkarte bis zu 13 s (Ursache offen, siehe
`docs/offene-punkte.md`) – darum beim Upload nicht wieder selbst verkleinern. Der Upload-Pfad **muss** mit `auth.uid()` als erstem
Pfadsegment beginnen – die Storage-RLS in `0002` erzwingt das. Ablauf beim Anlegen: erst Bild
hochladen, dann `addBoulder` mit dem zurückgegebenen Pfad. `BoulderCard` zeigt ein Thumbnail, das
`ImageLightbox` (eigene Komponente, keine externe Lib) zum Zoomen öffnet.

**Boulder nachträglich bearbeiten.** **Jeder Teilnehmer** (RLS `boulders_update`/`boulders_delete`
via `is_session_member`, siehe Migration `0009`) kann Grad/Farbe/Foto **jedes** Boulders ändern oder
ihn löschen – nicht mehr nur Ersteller/Host. `AddBoulderDialog` dient als Anlegen- **und**
Bearbeiten-Dialog (Prop `boulder` gesetzt ⇒ Edit-Modus, Felder vorbelegt); `BoulderCard` zeigt dafür
einen ✎-Button, sobald `SessionView` ein `onEdit` reicht (jetzt immer). `updateBoulder` schreibt die Änderung.
Reihenfolge beim Foto (seit 1.31.0): erst das neue hochladen, dann `updateBoulder`, erst danach das alte
best-effort via `deleteBoulderImage` löschen; scheitert das Schreiben, wird der neue Upload wieder entfernt. Im
Multiplikator-Modus hängen die Punkte am Grad – die Neuberechnung **aller** Ergebnisse (auch
fremder) übernimmt der DB-Trigger aus `0004` serverseitig, weil die `results_update`-RLS einem
Nicht-Host das Schreiben fremder Ergebnisse verbietet. Nach Spielende ist der ✎-Button weg
(`onEdit` entfällt); ab `0026` lehnt zusätzlich der Trigger `trg_boulders_difficulty_locked` eine
**echte** Grad-Änderung ab (`BCEND`, nur Client-Rollen) – sonst skalierte der Rescale-Trigger still den
Endstand um. Derselbe Trigger macht `boulders.session_id` für Clients unveränderlich (`42501`): der
Rescale-Trigger skaliert `results where boulder_id = …` ohne Session-Filter, ein in eine offene Challenge
verschobener Boulder hätte die Sperre sonst umgangen. Die App verschiebt Boulder nie. `updateBoulder`
schickt `difficulty` immer mit; ein unveränderter Wert geht durch, Farbe und Foto bleiben nach Spielende
frei. Nach Spielende ändert damit nur noch das **Löschen** eines Boulders den Endstand.

**Boulder-Reihenfolge ändern (nur Host).** Die sichtbare Boulder-Nummer ist `boulders.seq`;
der Host kann sie über den Eintrag „Boulder-Reihenfolge ändern" im `EditSessionDialog`
umsortieren (`ReorderBouldersDialog`, Drag & Drop via `@dnd-kit` – Ziehen **nur** am
Griff-Button, damit Tippen/Scrollen nichts verschiebt; Änderungen werden lokal gesammelt
und erst mit „Speichern" persistiert). Gespeichert wird atomar über die `security definer`-RPC
`reorder_boulders` (Migration `0014`, Client: `reorderBoulders` in `api.ts`), weil einzelne
`seq`-Updates am `unique (session_id, seq)` scheitern würden (Zwei-Phasen-Renumbering:
erst +1000000, dann 1..n). Die RPC prüft `is_session_host`, nimmt denselben Advisory-Lock
wie `set_boulder_seq` (kein Race mit gleichzeitigen Inserts) und lehnt veraltete Listen ab
(ID-Menge muss exakt den Bouldern der Session entsprechen). Ab `0026` scheitert sie auch für einen
Host, der die Challenge verlassen hat (`is_session_host` verlangt eine aktive Teilnahme). Der Rescale-Trigger feuert bei
`seq`-Updates nicht – Punkte bleiben unberührt. Die normale Boulder-Liste ist bewusst
**nicht** ziehbar.

**Ergebnisse für andere eintragen (optional).** Pro Session beim Erstellen wählbar
(`sessions.shared_scoring`, Toggle in `CreateSession`). Ist es aus (Default), trägt jeder nur
eigene Ergebnisse ein – `BoulderCard` zeigt dann unverändert nur den eigenen `ResultEditor`. Ist
es an, darf **jeder Teilnehmer** Ergebnisse für **alle** Mitspieler schreiben; serverseitig
erzwingt das die RLS-Funktion `can_score_others(sess)` (Mitglied **und** `shared_scoring=true`),
um die `results_insert`/`results_update`-Policies erweitert (Migration `0011`). Im UI rendert
`BoulderCard` unter der eigenen Zeile je eine **kompakte** `ResultEditor`-Zeile pro weiterem
Teilnehmer (`compact`/`label`-Props: Name links, Icon-Buttons rechts). Sichtbar nur, wenn der
gerätelokale Toggle **„Andere ausblenden"** abgewählt ist – dieser ist pro Session in
`localStorage` (`bg:hideOthers:<sessionId>`) gemerkt und **standardmäßig an**, damit wer nur für
sich einträgt die aufgeräumte Standardansicht behält. `upsertResult` nimmt die `participantId`
bereits entgegen; `handleSaveResult` in `SessionView` reicht sie nur durch. Bewusst **keine
Gäste** (Teilnehmer ohne Gerät) – ein später doch beitretender Gast würde eine doppelte Identität
erzeugen.

**Realtime per Re-Fetch.** `src/hooks/useRealtimeSession.ts` lädt eine komplette Session
(Stammdaten + Teilnehmer + Boulder + Ergebnisse) und abonniert `postgres_changes` für
`participants`/`boulders`/`results`/`sessions`. Bei jeder Änderung wird die betroffene Tabelle
komplett neu geladen (bewusst einfach gehalten; ausreichend für Gruppengrößen). Mutationen rufen
zusätzlich `refresh()` für sofortiges Feedback (sofort, ohne Debounce). Realtime ist in der Migration
über `alter publication supabase_realtime` + `replica identity full` aktiviert. Robustheit (seit
1.26.2): Realtime-Ereignisse einer Tabelle werden 150 ms gesammelt (höchstens 500 ms aufgeschoben);
ein **Anfragezähler je Tabelle** verwirft Antworten, die von einer neueren Anfrage überholt wurden
(auch Antworten einer zuvor angezeigten Session); bei jedem `SUBSCRIBED` (auch nach automatischem
Rejoin), beim Zurückkehren in die App (`visibilitychange`), bei `online` und `pageshow` wird alles neu
geladen (gedrosselt auf 2 s), weil Realtime verpasste Ereignisse nicht nachliefert. Fehler beim
Nachladen im Hintergrund werden still verworfen – der Fehlerbildschirm gilt nur fürs erste Laden.
Seit 1.34.0 liefert der Hook die **Art** des Ladefehlers (`errorKind`, aus `classifyLoadError` in
`errors.ts`: `notFound` | `invalid` | `network` | `other`; eine Id, die keine uuid ist, gilt ohne Anfrage
als `invalid`) und `retry`. `SessionLoadError` (SessionView und Rangliste) zeigt bei `network`/`other`
„Erneut versuchen“; nur bei `notFound`/`invalid` heißt es „nicht gefunden“, und der Eintrag fliegt aus
„Zuletzt gespielt“ (`forgetSession`). Ein erfolgreiches Nachladen räumt den Fehler ab.
`useRealtimeGym` (Hallenkarte) folgt seit 1.33.0 demselben Muster (Anfragezähler je Tabelle, gesammelte
Katalog-Ereignisse, gedrosseltes Nachladen bei `SUBSCRIBED`/`visibilitychange`/`online`/`pageshow`); die
Aufwach-Auslöser hängen dort **nicht** an der geladenen Halle, damit ein gescheitertes erstes Laden
(Funkloch) bei Netz-Rückkehr nachgeholt wird. Erfolg räumt den Fehler ab, das Banner hat „Erneut
versuchen“ (`retry`), und Marken laden nach dem Setzen nur sich selbst nach (`refreshTicks`).

**Ergebnis-Eingabe speichert seriell (seit 1.31.0).** `ResultEditor.onSave` gibt ein Promise zurück;
`handleSaveResult` in `SessionView` zeigt den Toast und wirft danach weiter. Jeder Editor hat eine
`createSaveQueue` (`src/lib/saveQueue.ts`, rein und getestet): höchstens ein Upsert gleichzeitig, was
währenddessen getippt wird, geht danach als **ein** Request mit dem zuletzt gewünschten Stand raus.
Solange die Queue arbeitet, ruht der Abgleich mit den Props (ein Nachladen dazwischen setzte sonst schnelle
Taps zurück); nach Erfolg bleibt der lokale Stand stehen, bis das Nachladen den gespeicherten bringt.
Scheitert ein Request, verfällt der gemerkte Stand und der Editor springt auf `result` aus der DB zurück.
Die Übergänge (Flash/Top tippen, ±Versuch) liegen als reine Funktionen in `src/lib/resultInput.ts`.
Zurücknehmen eines Tops: mit sichtbarem Versuchszähler bleiben die Fehlversuche stehen (offen → Top → Top
= 1 Fehlversuch, bewusst, über „−“ korrigierbar); ohne Zähler (`!countsAttempts`) führt es immer auf `open`.

**Punkte neu berechnen in einem Aufruf.** Ändert der Host die Punkteregeln, rechnet
`recomputeSessionResults` (`api.ts`) die Punkte weiter client-seitig mit `computePoints`, schreibt sie
aber über die RPC `set_result_points` (Migration `0022`) in **einer** Anweisung – nur die Spalte
`points`, nur wo `status`/`attempts`/Grad noch dem verwendeten Stand entsprechen, und nur echte
Änderungen (sonst setzte `trg_results_touch` `updated_at` neu und jede Zeile erzeugte ein
Realtime-Ereignis). Übersprungene oder neu hinzugekommene Ergebnisse meldet die RPC zurück; dann wird
einmal frisch geladen und erneut geschrieben. Was danach noch übrig ist, gibt `recomputeSessionResults` als Zahl
zurück (0 = alles neu berechnet). Der `EditSessionDialog` friert die Regeln beim Öffnen ein
(`useState(() => scoringFromSession(session))`), entscheidet über `willRecompute` in
`src/lib/recompute.ts` und merkt sich eine gescheiterte Neuberechnung („Neuberechnung ausstehend“,
das nächste Speichern rechnet in jedem Fall). Nach Spielende sendet er die Regeln aus der Session statt
aus dem Formular und rechnet nichts neu. Reparaturweg: der Host-Knopf **„Punkte neu berechnen“** im
selben Dialog (auch nach Spielende) lädt Session, Ergebnisse und Boulder frisch und rechnet mit den
**gespeicherten** Regeln (`recomputeSessionFromServer`). Früher lief das als Upsert je Ergebnis mit status/attempts
aus dem React-State des Hosts – gleichzeitige Einträge anderer gingen dabei verloren, ein Netzabbruch
hinterließ halb umgerechnete Punkte. Restrisiko: speichert ein anderes Gerät zeitgleich noch mit den
**alten** Regeln, behält dieses Ergebnis im Einzelfall seine alten Punkte.

**PWA-Update kontrolliert (`src/lib/pwaUpdate.ts`).** `registerType: 'prompt'` in `vite.config.ts`: ein
neuer Service Worker wartet, bis die App ihn aktiviert. Das passiert beim nächsten Zurückkehren in die
App (`visibilitychange` → sichtbar) – nicht mitten in der Bedienung und nicht, solange ein Dialog
(`[role="dialog"]`) offen ist (Kamera-Upload macht die Seite kurz „hidden“). Jede Rückkehr prüft
außerdem per `registration.update()`, ob es eine neue Version gibt. Vorher (`autoUpdate` ohne eigenen
Code) lief das geöffnete Bundle weiter, eine neue Version kam erst beim übernächsten Öffnen an – riskant,
sobald sich die Bedeutung gespeicherter Daten ändert. Darum: Migrationen, die die **Bedeutung** von
Daten ändern, erst ausrollen, wenn die Vorversion einige Tage draußen ist.
Seit 1.30.2 zeigt `UpdateBanner` (oben, `role="status"` – **nicht** `dialog`, sonst blockierte es das
automatische Neuladen) „Update verfügbar“ mit „Neu laden“ (`applyUpdate`, ohne Dialog-Prüfung, weil der
Nutzer es auslöst), sobald `onNeedRefresh` feuert; ✕ blendet es aus, dann greift die nächste Rückkehr.
Solange die App sichtbar ist, wird zusätzlich alle 15 Minuten nach Updates gesehen. Ohne Banner (bis
1.30.1) kam ein Update erst bei der **zweiten** Rückkehr an: die erste findet es nur. Und: Wie ein Update
abläuft, entscheidet immer die **laufende** Version – Änderungen hier wirken erst beim übernächsten
Release. Der Sprung von 1.26.1 (`autoUpdate`) auf 1.26.2 brauchte einmalig einen kompletten Neustart der
App, weil die alte Seite den wartenden Service Worker nicht aktivieren konnte.

**Auslieferung (`vercel.json`, seit 1.34.0).** Security-Header für alle Pfade: CSP vorerst nur als
`Content-Security-Policy-Report-Only` (Verstöße landen in der Browser-Konsole, nichts wird blockiert),
dazu `nosniff`, `Referrer-Policy` und `X-Frame-Options: DENY`. Die CSP nennt den Supabase-Host
einzeln (`img-src`, `connect-src` inkl. `wss:` für Realtime) – zieht das Projekt um oder kommt ein
weiterer Host dazu (CDN, Analytics), muss er dort rein, bevor die CSP scharf geschaltet wird (Header in
`Content-Security-Policy` umbenennen). Cache: `/assets/*` (gehashte Dateinamen) ein Jahr `immutable`,
alles andere `no-cache` (`index.html`, `sw.js`, Manifest, SPA-Routen) – die Header-Quellen überlappen
bewusst nicht. Der SPA-Rewrite lässt `/assets/` aus: ein fehlender Chunk liefert 404 statt
`index.html`. Fotos werden mit `cacheControl: '31536000'` hochgeladen (Pfad ist eine frische uuid).
Precache nur `woff2`, ohne die vietnamesischen Schnitte; nach dem Build darf `dist/sw.js` kein
`.woff"` enthalten.

**Automatisches Aufräumen verwaister Sessions.** Da ohne Accounts nichts je gelöscht wird, räumt ein
nächtlicher Cron alte Sessions weg. Die Logik steckt in der `security definer`-RPC
`cleanup_stale_sessions()` (Migration `0012`): sie löscht alle Sessions, auf die **eines** der
Kriterien zutrifft – inaktiv > 14 Tage (jüngste Aktivität über `results`/`boulders`/`participants`),
leer (keine Teilnehmer, mit 1h Grace-Period) oder älter als 6 Wochen – und gibt die `image_path`s der
gelöschten Boulder zurück, seit `0025` aber nur die, auf die danach kein anderer Boulder und kein
Karten-Boulder mehr verweist. Weil die Function mit `service_role` jeden zurückgegebenen Pfad löscht,
darf ein Client `boulders.image_path` nur auf Fotos im eigenen Ordner setzen (Trigger
`trg_boulders_image_path`, ebenfalls `0025`). Der `on delete cascade` räumt `participants`/`boulders`/`results` mit, **nicht**
aber den Storage-Bucket – darum entfernt die Edge Function `supabase/functions/cleanup-stale-sessions`
die zurückgegebenen Fotos batchweise aus `boulder-images`. Pfade-Sammeln und Löschen laufen in **einer**
Transaktion in der RPC (kein Race). Die Function läuft mit `service_role` (umgeht RLS) und ist über das
Secret `CLEANUP_SECRET` (Bearer-Header) geschützt; deployt mit `--no-verify-jwt`, getriggert per Cron
(Setup-Schritte 13/14 oben). **Nicht** abgedeckt: verwaiste anonyme `auth.users` wachsen weiter.

**Hallenkarte (`/karte`) – ein Katalog neben dem Session-Modell.** Boulder in Sessions sind
Wegwerf-Objekte: sie hängen per `not null`-FK an einer Session und werden von
`cleanup_stale_sessions()` mitgelöscht. Der Hallen-Katalog ist das Gegenteil und lebt darum in
eigenen Tabellen (Migration `0015`): `gyms` (eine Seed-Zeile, aufgelöst über den `slug` aus
`src/lib/gyms.ts` – **nie** eine uuid im Code), `gym_boulders` (Position im SVG-User-Space, Grad,
Farbe, Bereich, Foto, `removed_at` für „abgeschraubt") und `gym_ticks` (die persönlichen Marken
`done`/`project`). Die neuen Tabellen haben **keinen** FK auf `sessions` und werden vom nächtlichen
Cleanup absichtlich **nicht** erfasst – beim Anfassen von `0012` so lassen.

**Marken sind privat und gerätegebunden.** `gym_ticks` ist per RLS auf `user_id = auth.uid()`
beschränkt – anders als `results`, wo eine Session ein bewusst geteilter Gruppenkontext ist. Ohne
Accounts heißt das: die Marken hängen am Gerät. Ein späterer echter Login erbt sie nur, wenn er den
anonymen Nutzer *aufwertet* (`linkIdentity`, gleiche `auth.uid()`); ein frisch angelegtes Konto
nicht. Zähler wie „12× getoppt" ließen sich später über eine `security definer`-RPC nachrüsten, die
nie eine `user_id` herausgibt – dafür muss die RLS **nicht** gelockert werden.

**Der Katalog wird nur über Passwort-RPCs geschrieben.** Auf `gym_boulders` gibt es bewusst keine
`insert`/`update`/`delete`-Policy; alles läuft über `upsert_gym_boulder`, `move_gym_boulder`,
`set_gym_boulder_removed` und `delete_gym_boulder` (Migration `0016`, bcrypt-Vergleich gegen
`app_config.gym_admin_key`) – dasselbe Muster wie `delete_feedback`. `verify_gym_admin_key` entsperrt
den Modus vorab; das Passwort liegt in der App nur im React-State, **nie** im `localStorage`. Das ist
faktisch schon der Betreiber-Modus, nur ohne Accounts.

**Plan-Geometrie und Bereiche zentralisiert.** `src/lib/areas.ts` ist die einzige Quelle der
Wahrheit für den Grundriss: `HALL_AREAS` (die sieben Bereiche = Wandstücke: `id` = gespeicherter
Wert in `gym_boulders.area`, Anzeigename, Beschriftung mit Anker und Drehung, SVG-Pfaddaten) plus
die reinen Deko-Ebenen `HALL_FLOORS` (Laufflächen), `HALL_OVERHANGS` (Überhänge), `HALL_FRAME`
(Hallenrahmen) und `LAGEPLAN_TITLE` (handgeschriebener Titel links oben; nur im Stil `handdrawn`,
skaliert mit dem Plan statt wie die Bereichs-Labels gegenzuskalieren). Grundlage ist der
handgezeichnete Plan `src/assets/lageplan.svg` (Zeichenfläche 1120×1080, relative Pfade – in
`areas.ts` einmalig in absolute `M/L/Z` umgerechnet); er bleibt nur als Referenz liegen, der
Vorgänger-Plan steht in der Git-History. Ein Bereich darf aus **mehreren
Teilflächen** bestehen (mehrere `M … Z` in einem `d`, geparst über `parseRings`): Kreide-Heide ist
ein L aus zwei Wandstücken, das Abenteuerland ein U-Band plus der Block in seiner Mitte (früher
eigener Bereich `abenteuerfels`, mit `0018` zusammengelegt). Neue Bereiche brauchen einen Eintrag
hier **und** eine Migration, weil das Vokabular als CHECK-Constraint gespiegelt ist. `areaAt(x, y)`
macht Punkt-in-Polygon (Even-Odd-Ray-Cast über alle Teilflächen, rückwärts iteriert, damit bei
Überlappungen die oben liegende Fläche gewinnt) – aber **nur als Vorbelegung** beim Setzen: die
Flächen sind nicht-konvexe Bänder, in deren Konkavität der Test falsch liegt. Darum ist `area` eine
gespeicherte, im Dialog änderbare Spalte und wird nie zur Renderzeit abgeleitet. Beim **Verschieben**
(seit 1.33.0) bleibt der gespeicherte, womöglich von Hand korrigierte Bereich stehen: `areaAfterMove`
rät nur neu, wenn bisher keiner gesetzt war oder der Punkt mehr als `AREA_KEEP_TOLERANCE` außerhalb
liegt; ein Wechsel erscheint als Hinweis.

**Kartenstil getrennt von der Geometrie.** `src/lib/mapStyle.ts` beschreibt, **wie** der Grundriss
gezeichnet wird; `MAP_STYLE` wählt die aktive Variante. `'handdrawn'` (aktiv) übernimmt Farben und
Ebenen der Zeichnung mit der freien Handschrift Caveat (`@fontsource/caveat`, gebündelt und vom
Service Worker gecacht – die Originalschrift der Zeichnung ist nicht verfügbar). `'chalk'` ist der
frühere App-Look (Schraffur, Chalk-Tokens, Display-Schrift) und bleibt **bewusst erhalten**, weil
die Karte später in den App-Look migriert werden soll – dafür nur `MAP_STYLE` umstellen.
`LageplanBase`, `LageplanLabels`, `LageplanMap` (Papiergrund auf der Trefferfläche) und `MiniMap`
(`MAP_STYLE.mini`) lesen die Plan-Farben von dort; stilunabhängig bleiben nur die Filter-Tönung
(Accent-Tokens), die Farben der Chalk-Schraffur (im `<pattern>` von `LageplanMap`, das darum auch
stehen bleibt, wenn der aktive Stil es nicht nutzt) und der Halo des Mini-Markers.

**Zoom/Pan ohne Bibliothek.** `src/hooks/useSvgPanZoom.ts` steuert die `viewBox` (Pan, Pinch,
Wheel, Doppeltipp), `src/lib/mapGeometry.ts` enthält die testbare Mathematik. Zwei Invarianten, die
man nicht brechen darf: (1) `view.w/view.h` folgt immer dem Seitenverhältnis des Containers, damit
`preserveAspectRatio` die Identität ist und Bildschirm ⇄ User eine simple Affine bleibt; (2) die
`viewBox` wird **imperativ** gesetzt, nie als React-Attribut – sonst würfe jedes Re-Rendering während
einer Geste den Ausschnitt auf den veralteten State zurück, und ein Pan würde hunderte SVG-Knoten pro
Frame neu rendern. Der Zoom landet nur **gequantelt** im State (Punkt- und Label-Größen hängen daran),
seit 1.33.0 **logarithmisch** (`quantizeZoom`: sechs Stufen je Verdopplung, rund 22 insgesamt) – linear
wechselte die Stufe fast in jedem Pinch-Frame. Der Pinch läuft über `pinchStep` (rein, getestet): Anker
ist der User-Punkt unter der **alten** Fingermitte, er landet unter der neuen – nur so verschiebt
Zwei-Finger-Ziehen die Karte. Die Breite wird vor dem Verankern begrenzt (sonst driftete die Karte am
Zoom-Anschlag). Nach `pointerup`/`pointercancel` mit verbleibenden Fingern setzt `resyncGesture` die
Pan-Referenz neu. Tipp oder Doppeltipp entscheidet `classifyPointerUp`: ein Doppeltipp zählt nur, wenn
der erste Tipp **nichts** getroffen hat (`onTap` gibt `true` zurück, wenn er einen Punkt traf) – sonst
setzte ein schnelles Antippen zweier Nachbarpunkte die Karte zurück. Mit `deferTap` hält der Hook einen
Tipp `DOUBLE_TAP_MS` zurück und meldet ihn nur, wenn kein Doppeltipp und keine andere Geste folgt.
Punkte skalieren gedämpft (`dotRadius`), damit beim Hineinzoomen mehr Plan und nicht nur ein
riesiger Punkt sichtbar wird. Getroffen wird über `nearestDot` im Screen statt per `onClick` am
Kreis – die Punktebene ist `pointer-events: none`, sonst löste ein Pan, das auf einem Punkt endet,
eine Auswahl aus. Gefilterte Punkte werden ausgegraut (nicht versteckt, sonst verliert die Karte ihre
räumliche Aussage) und fliegen aus dem Treffer-Test.
Neben dem SVG liegt die Boulder-Liste für Tastatur und Screenreader (`keyboardListEntries` in
`src/lib/mapList.ts`, seit 1.34.0): nach Bereich (Reihenfolge `HALL_AREAS`) und von links nach rechts
sortiert, gleichlautende Einträge mit „2 von 3, von links“. Sie ist `sr-only`, bis ein Eintrag den Fokus
hat (`focus-within:not-sr-only` am `<ul>`), dann erscheint sie als Panel über der Karte. Das Detail-Sheet
nimmt beim Öffnen den Fokus und schließt mit Escape.

**Brücke Karte ↔ Challenge (Migration `0017`).** `boulders.gym_boulder_id` hält fest, aus welchem
Karten-Boulder ein Session-Boulder übernommen wurde. Der Link ist **Provenienz, kein Spiegel**: Grad und
Farbe werden beim Übernehmen **kopiert** und sind in der Challenge frei änderbar. Es darf keine View
gebaut werden, die den Grad live aus `gym_boulders` liest – sonst verschöbe eine Grad-Korrektur im
Katalog über den Rescale-Trigger (`0004`/`0008`) still die Punkte laufender und abgeschlossener
Challenges.

**Das Foto wird dagegen referenziert, nicht kopiert.** Übernommene Boulder tragen bewusst
`image_path = null`; die Session-Ansicht löst das Bild über `gym_boulder_id` auf
(`listGymBouldersByIds` → `BoulderCard`-Prop `fallbackImagePath`). Grund: `cleanup_stale_sessions()`
(`0012`) sammelt die `boulders.image_path` gelöschter Sessions ein und die Edge Function entfernt genau
diese Objekte aus dem Bucket – stünde dort der Pfad des Karten-Boulders, wäre dessen Foto nachts weg.
Ein später in der Session selbst aufgenommenes Foto gewinnt und wird korrekt mitgeräumt.

**Das Übernehmen läuft ohne RPC**, als normaler Insert vom Client (`addBouldersFromGym` in `api.ts`) und
damit innerhalb der Policy `boulders_insert` (`created_by = auth.uid()` und `is_session_member`). Ein
Mehrfach-Insert ist dabei sicher: der `before insert`-Trigger `set_boulder_seq` sieht die zuvor
eingefügten Zeilen derselben Anweisung und nummeriert korrekt in Array-Reihenfolge durch – nachgemessen
(10 Zeilen ⇒ `seq` 1..10). Doppelte Übernahmen fängt der partielle Unique-Index
`uq_boulders_session_gym_boulder` ab; der Client filtert sie vorher heraus und meldet „war schon drin".

**Beide Richtungen im UI.** Auf der Karte schaltet „Auswählen" in den Auswahlmodus (`MapMode`), in dem ein
Tipp sammelt statt das Detail-Sheet zu öffnen; die Aktionsleiste sitzt im `footer`-Slot von
`MapFilterBar`. Aus einer Challenge führt „Auf der Karte zeigen" auf `/karte?session=<id>` (Boulder
hervorgehoben, Ausschnitt eingepasst) und „+ Hinzufügen → Vom Lageplan" auf `/karte?session=<id>&pick=1`
(wechselt in den Auswahlmodus und fügt ohne Zwischendialog in genau diese Challenge ein). Die
Vorauswahl für eine **neue** Challenge reist bewusst im Router-State nach `/create` und nicht in der URL –
sie ist flüchtig und muss einen Reload nicht überleben.
Seit 1.33.0 prüft die Karte die Kontext-Challenge: Hinzufügen nur, solange sie läuft und man **aktives**
Mitglied ist (`canAddBouldersFromMap` in `sessionPhase.ts`, über `getSessionById` + `listParticipants`);
sonst zeigt das Banner sie nur an und `pick=1` wird ignoriert – darum startet die Karte immer im
Browse-Modus und wechselt erst nach der Prüfung. Unmittelbar vor dem Einfügen liest `addToSession` die
Challenge noch einmal frisch: `boulders` hat bewusst keine Sperre nach Spielende. `SessionView` blendet
„Vom Lageplan“ nach Spielende aus.
**Rückweg ohne History-Schleife (`src/lib/mapReturn.ts`).** Alle drei Wege aus der Challenge auf die Karte
geben den Router-State `{ fromSession }` mit. Kopf-Link „Challenge“ und das Schließen des vorausgewählten
Boulders gehen dann per `navigate(-1)` zurück (`mapBackAction`, nur wenn `history.state.idx > 0`), sonst per
`replace` – nie per Push, sonst wuchs der Stack Challenge ⇄ Karte mit jeder Runde. Weil `navigate(-1)` kein
`?boulder=` mitnehmen kann, reist die Karten-Boulder-Id über eine flüchtige Übergabe im Speicher
(`rememberMapReturn`/`peekMapReturn`/`clearMapReturn`, 30 s gültig), die `SessionView` wie `?boulder=`
auswertet. Das Zurückspringen beim Schließen hängt an genau der vorausgewählten Boulder-Id.

**Boulder der Woche (Migration `0020`).** Hallenweit ist höchstens **ein** Karten-Boulder markiert
(`gym_boulders.featured_at`, partieller Unique-Index je `gym_id`). Gesetzt wird im normalen
Bearbeitungsmodus der Karte über den Schalter in `MapBoulderDialog` → `setGymBoulderFeatured`
(`security definer`-RPC `set_gym_boulder_featured`, Lageplan-Passwort): sie sperrt die `gyms`-Zeile,
nimmt dem bisherigen die Markierung ab und markiert den neuen – es gibt keine Laufzeit, er bleibt es,
bis ein anderer markiert wird. Aktiv heißt markiert **und** nicht abgeschraubt (`isBoulderOfWeek` in
`scoring.ts`); die Karte zeigt ihn mit Stern (`MapDot`) und Badge (`BoulderMapSheet`). In Challenges
wirkt er als **Schnappschuss**, nicht als Spiegel: der `before insert or update`-Trigger
`trg_boulder_week_bonus` setzt `boulders.week_bonus` beim Übernehmen serverseitig (der Client schickt
nichts mit, `addBouldersFromGym` bleibt unverändert) und hält ihn danach unveränderlich. Ein späterer
Wechsel auf der Karte ändert also keine laufende oder alte Challenge – verdiente Punkte bleiben.
`computePoints(…, weekBonus)` verdoppelt das **ganze** Ergebnis (auch Minuspunkte, beide Spielmodi) als
letzten Schritt; `weekBonus` muss darum überall neben `difficulty` mitlaufen (`upsertResult`,
`recomputeSessionResults`, `ResultEditor`-Vorschau). Der Rescale-Trigger braucht keine Anpassung: er
skaliert über `old_f/new_f`, der Faktor 2 kürzt sich heraus.

**Erfolge aus der Challenge setzen die Karten-Marke.** Ein `flash`/`top` auf einem übernommenen
Boulder markiert ihn auf der Karte als „erledigt“ (`gym_ticks.state = 'done'`). Das läuft bewusst
**rein client-seitig** (`src/lib/gymTickSync.ts` + `src/hooks/useGymTickSync.ts`, eingehängt in
`SessionView`): `gym_ticks` ist per RLS strikt privat, nur das eigene Gerät darf die eigenen Marken
schreiben – kein Trigger, keine RPC, keine Migration nötig. Der Effekt hängt an den eigenen
Ergebnissen und deckt damit beide Momente mit **einem** Mechanismus ab: beim Öffnen der Challenge
(holt ältere Ergebnisse nach) und direkt beim Eintragen, weil `handleSaveResult` nach
`upsertResult` ohnehin `refresh()` ruft – **kein** zweiter Schreibpfad im Save-Handler. Nebeneffekt:
Trägt bei `shared_scoring` jemand anderes mein Ergebnis ein, setzt trotzdem mein Gerät die Marke.
Gesetzt wird pro Boulder **genau einmal** – welche schon abgeglichen sind, merkt sich das Gerät in
`localStorage` (`bg:gymTicks:<sessionId>`), damit ein manuelles Entfernen auf der Karte gewinnt und
beim nächsten Öffnen nicht zurückkommt. Aus demselben Grund bleibt die Marke stehen, wenn ein Top
nachträglich auf `open`/`fail` korrigiert wird. Ein bestehendes `'project'` wird zu `'done'`
hochgestuft; ein `fail` fasst die Karte nie an. Fehler werden still verworfen (Bequemlichkeit, kein
vom Nutzer angestoßenes Speichern) – ohne Vermerk im `localStorage` läuft der Abgleich einfach neu.

**Wiederfinden in der Halle.** Jeder übernommene Boulder zeigt in `BoulderCard` neben dem Foto eine
Mini-Karte (`MiniMap`, flacher Grundriss – Hallenumriss, Laufflächen und `HALL_AREAS` in den
Farben `MAP_STYLE.mini` – plus ein bewusst überproportionaler Punkt
in der Farbe des Boulders – Zweiton-Farben brauchen dafür `ColorDefs` mit einem `useId`-Präfix je
Vorkommen); ein Tipp führt auf `/karte?session=<id>&boulder=<gymBoulderId>` und wählt ihn dort aus. Ohne diesen
Rückweg nützt der Katalog in der Halle wenig.

**Gesetzt wird nur über das Fadenkreuz**, nicht durch Tippen auf die Karte: mit dem Finger auf eine
freie Stelle zu zielen ist ungenau, weil der Finger genau die Stelle verdeckt. Aus demselben Grund gibt
es keine Zoom-Knöpfe – gezoomt wird mit zwei Fingern, am Rechner mit dem Rad, und für die Tastatur
liegen `+`/`-`/`0` auf der fokussierten Karte.

**Verschieben per zweitem Tipp, nicht per Drag.** Im Bearbeitungsmodus wird ein Punkt ausgewählt,
„Verschieben" scharfgeschaltet und die neue Position angetippt. Ein Ein-Finger-Drag am Punkt wäre
nicht vom Verschieben der Karte zu unterscheiden. `useSvgPanZoom` liefert `onLongPress` und
`disabled` bereits mit, falls später doch ein Drag dazukommen soll. Seit 1.33.0 schreibt erst ein Tipp,
der sicher kein Teil eines Doppeltipps ist (`deferTap`); Tipp und „Hierhin“ laufen über **ein**
`commitMove`. Wechsel nach „Auswählen“, „Bearbeitung beenden“/„Beenden“ und das Sperren (`lockAdmin`)
räumen `movingId`, `placeAt` und `editing` ab; „Auswählen“ ist ausgeblendet, solange verschoben wird. Das
abgelehnte Passwort im Bearbeiten-Dialog nutzt `lockAdmin` bewusst **nicht** (Dialog und Eingaben bleiben
für den zweiten Versuch). Die Plan-Sperre ist fail-closed: `planOutdated` gilt auch, solange `gym` nicht
geladen ist, und beendet eine laufende Bearbeitung, sobald der Plan sich als veraltet herausstellt.
Speichern im Dialog (`handleDialogSubmit`): Position, Foto und Markierung kommen aus dem **aktuellen**
`boulders`-Eintrag; direkt nach dem Upsert wird der gespeicherte Boulder zum `editing` (ein zweiter Versuch
nach einem Teilfehler legt keinen zweiten an – `MapBoulderDialog` belegt darum nur beim Öffnen vor); ein
hochgeladenes Foto, auf das noch kein gespeicherter Boulder verweist, wird im Fehlerfall wieder gelöscht.

**Verlassen behält die Ergebnisse (Migration `0023`).** „Verlassen“ löscht die Teilnehmer-Zeile
nicht mehr (früher fielen per Cascade alle eigenen Ergebnisse weg), sondern setzt
`participants.left_at`. Die Ergebnisse bleiben in der Rangliste, ausgegraut mit „hat verlassen“
(`LeaderboardRow.inactive`), und ein Ausgetretener ist nie „du“. Rechte fallen trotzdem weg:
`is_session_member` und `owns_participant` zählen nur aktive Teilnehmer – das hält die alte
Bedeutung, damit erben auch `can_score_others`, Boulder-/Session-Policies das automatisch. Der
Wiederbeitritt läuft über dasselbe Upsert wie der Beitritt (`joinSession` schickt `left_at: null`
mit); `participants_insert`/`participants_update` hängen nur an `user_id = auth.uid()`, darum klappt
das. In `SessionView` ist `myParticipant` nur ein **aktiver** Teilnehmer, sonst erscheint das
Beitrittsformular mit dem alten Namen. Für die Eingabezeilen („für andere eintragen“) gibt es eine
eigene Liste nur aktiver Teilnehmer; Ranglisten bekommen alle. `listMySessions` und die
Teilnehmerzahl in `listPublicSessions` filtern Ausgetretene heraus. Ab `0026` gilt das auch für den
**Host**: wer als Host verlässt, verliert Einstellungen, Wieder öffnen, Löschen, „Punkte neu berechnen“
und Umsortieren (bei `shared_control = false` auch das Beenden), bis er wieder beitritt – niemand
übernimmt das. Die Rückfrage beim Verlassen warnt ihn davor (`leaveConfirmText`).

**Spielende und Spielleitung (Migrationen `0023`, `0026`).** Eine Challenge endet über `sessions.ends_at`:
„Challenge beenden“ setzt die Serverzeit, „Wieder öffnen“ `null` – beides über die RPC
`set_session_end`. Beenden dürfen alle mit Steuerrecht (`can_control_session` = Host **oder** aktives
Mitglied bei `sessions.shared_control`, Haken „Alle dürfen die Challenge beenden“). **Wieder öffnen und
Löschen nur der Host** – im UI seit 1.32.0 (`canReopenSession`/`canDeleteSession`), serverseitig ab
`0026` (`set_session_end` mit `p_end` false/null über `is_session_host`, Policy `sessions_delete`).
Neue Challenges legt die App seit 1.32.0 mit `shared_control = false` an (Spalten-Default ab `0026`
ebenso); bestehende behalten ihren Wert. Der Beitritt bleibt bewusst ohne Code möglich – die
Einschränkung zielt auf die Rechte, die einen Endstand still verändern oder die Challenge zerstören.
Bewusst ein Zeitpunkt statt eines Flags: ein späteres Zeitlimit (Time Attack) setzt dort einen
Zeitpunkt in der Zukunft. Die Phase fragt das UI **nur** über `sessionPhase()`
(`src/lib/sessionPhase.ts`) bzw. `useSessionPhase()` ab (rendert neu, wenn ein künftiger Endzeitpunkt
erreicht ist); `sessions.status` bleibt ungenutzt. Nach Spielende sperrt der Trigger
`trg_results_session_open` Einfügen und Änderungen an `status`/`attempts` (reine Punkte-Updates aus
`set_result_points` und dem Rescale-Trigger gehen durch); der Client erkennt den Fehler über
`isSessionEndedError` (SQLSTATE `BCEND`). Ab `0026` prüft derselbe Trigger auch die Zuordnung: beim
Einfügen kommt `results.session_id` aus dem Boulder, der Teilnehmer muss zur selben Session gehören, und
`session_id`/`boulder_id`/`participant_id` lassen sich nicht mehr ändern (früher ließ sich die Sperre
durch Umhängen in eine offene Session umgehen); die Ende-Prüfung gilt für `old` und `new`. Auf
`boulders` gibt es nur die Grad-Sperre und die feste `session_id` (`0026`), bewusst **keine** Sperre fürs
Löschen und keine für
Farbe/Foto (kein Konflikt mit dem Cascade beim Löschen/Cleanup; die Community spielt auf Ehrlichkeit) –
das UI blendet
Hinzufügen/Bearbeiten/Umsortieren nach Spielende aus, der `ResultEditor` zeigt über `lockedReason`
nur noch an, und im `EditSessionDialog` sind Spielmodus und Punkteregeln gesperrt
(`scoringLocked`). Oben in der beendeten Challenge stehen Banner und Endstand (Top 3).
„Laufende Sessions“ zeigt beendete nicht mehr; „Zuletzt gespielt“ merkt sich `endedAt` beim Öffnen
und zeigt „beendet“.

**Verlauf gerätelokal.** Ohne Accounts merkt sich `src/lib/localHistory.ts` besuchte Sessions in
`localStorage` (für die "Zuletzt gespielt"-Liste auf `Home`). Neue `localStorage`-Zugriffe laufen über
`src/lib/safeStorage.ts` (`safeGet`/`safeSet`/`safeRemove`): bei gesperrten Website-Daten wirft schon
der Zugriff auf `localStorage` – das darf nie einen Screen oder ein Speichern abbrechen.

**Fehlergrenze und Anlegen (seit 1.31.0).** `RouteErrorBoundary` sitzt in `AppContent` um `<Routes>`
(`key={location.pathname}`, zurückgesetzt bei jedem Screenwechsel) und zeigt „Neu laden“ und „Zur
Startseite“ statt einer weißen Seite; `UpdateBanner` liegt bewusst außerhalb. `CreateSession` merkt sich
die angelegte Challenge in einem Ref: scheitert danach das Übernehmen vom Lageplan, geht es trotzdem in
die Challenge (Hinweis per Router-State `notice`, `SessionView` zeigt ihn einmal als Meldung) – ein
zweites Absenden legt kein Duplikat an. Der Sprung in die neue Challenge nutzt `replace`. Scheitert in
`createSession` der Beitritt des Hosts, löscht es die eben angelegte Session wieder – das greift erst ab
`0026` (`sessions_delete` erlaubt dem Host das Löschen, solange er keine ausgetretene Teilnehmerzeile hat);
vorher traf das Löschen still 0 Zeilen und das Cleanup räumte nach einer Stunde.

**Routing/Screens.** `src/App.tsx` rendert erst nach erfolgreichem Auth-Bootstrap. Routen:
`/` (Home), `/create`, `/join` + `/join/:code`, `/s/:sessionId` (`SessionView` – Hauptscreen;
wird die Session über einen geteilten Link ohne vorherigen Beitritt geöffnet, zeigt er inline ein
Namens-/Beitritts-Formular – `SessionJoinForm`, mit Fehlermeldung und leerbarem Namensfeld), `/s/:sessionId/rangliste` (`SessionLeaderboard` – vollständige
Rangliste; der Spieler-Vergleich `PlayerDetail` hängt an `?player=<participantId>` und **nicht** an
React-State, damit er einen eigenen History-Eintrag bekommt: der Sprung zu einem Boulder führt
nach `/s/:sessionId`, und der Zurück-Button muss wieder im Vergleich landen), `/karte` (`GymMap` – Hallenkarte, optional mit `?session=<id>` und `&pick=1`; bewusst der einzige Screen ohne
`max-w-md`-Spalte: `fixed inset-0` mit eigenem Safe-Area-Padding, weil `position: fixed` das Padding
des `body` ignoriert) und `/feedback` (`FeedbackList` – öffentliche Feedback-Liste).

**Farben zentralisiert.** Die wählbaren Hallen-Farben für Boulder leben als einzige Quelle der
Wahrheit in `src/lib/colors.ts` (`BOULDER_COLORS`: persistierter `name` + `hex`/`hex2`; der
CSS-`swatch` inkl. Zweiton-Verlauf wird daraus abgeleitet). `colorSwatch(name)` mappt einen
gespeicherten Farbnamen zurück auf den CSS-Hintergrund. Für die SVG-Punkte der Hallenkarte gibt es
zusätzlich `colorStops`/`colorSvgFill` (ein `linear-gradient(...)` ist als SVG-`fill` ungültig, darum
generierte `<linearGradient>`-Defs statt CSS-String-Parsing) und `colorInk`/`colorInkHalo` für den
Kontrast der Grad-Zahl auf hellen Punkten. `AddBoulderDialog`/`BoulderPickers` (Auswahl) und
`BoulderCard` (Farbklecks) nutzen den `swatch` – neue Farben **nur hier** ergänzen.

**Lesbarkeit und Bedienbarkeit (seit 1.34.0).** Die Farb-Tokens in `src/index.css` halten WCAG AA
(4,5:1 für Schrift); `colors.test.ts` liest sie per `?raw` (dafür `test.css.include` in
`vite.config.ts`) und prüft die Kontraste. `--muted` ist die Farbe für Sekundärtext, Section-Labels und
Placeholder; `--faint` nur noch für Deko (Chevrons, Trennpunkte). `--accent` ist der Flächen-Ton (Weiß
darauf ≥ 4,5:1), Akzent als Schrift läuft über `text-accent-text` (`--accent-text`) – ein nacktes
`text-accent` lehnt der Test ab. Die Grad-Ziffer auf Karten-Punkten wählt `colorInk` nach
WCAG-Kontrast, bei Zweiton zählt der schlechtere Stop. Kleine Bedienelemente bekommen die Klasse `.hit`
(unsichtbares `::before`, mindestens 44×44 px); benachbarte `.hit`-Elemente brauchen ein Raster von
≥ 44 px, darum stehen die Filter-Chips mit größerem Abstand, und Container mit `overflow` schneiden die
Fläche ab (der Versuchszähler im `ResultEditor` hat darum kein `overflow-hidden` mehr). `aria-label`
verdeckt keinen sichtbaren Inhalt: lieber den sichtbaren Text lesen lassen und den Zweck als `sr-only`
anhängen (Vorbild `LeaderboardSummary`), Zählerstände und – in fremden Ergebniszeilen – den Namen ins
Label nehmen; Fieldsets haben eine `sr-only`-`legend`.

**Gemeinsame Formular-Bausteine.** Grad-Kacheln, Farbkreise und das Foto-Feld liegen in
`src/components/BoulderPickers.tsx` (`DifficultyPicker`, `ColorPicker`, `PhotoField`) und werden von
`AddBoulderDialog` (Session) **und** `MapBoulderDialog` (Karte) benutzt. Bewusst reine Darstellung:
Formular-State, Validierung und Submit bleiben im jeweiligen Dialog.

**Feedback.** Freitext-Feedback aus der App: `FeedbackDialog` (von `Home` per Floating-Button
geöffnet) schreibt über `submitFeedback` in die `feedback`-Tabelle; die öffentliche Liste
`/feedback` (`FeedbackList`) liest alle Einträge via `listFeedback` (neueste zuerst). Löschen ist
passwortgeschützt und läuft ausschließlich über die `security definer`-RPC `delete_feedback`
(`deleteFeedback`, prüft das in `app_config` hinterlegte Passwort serverseitig) – es gibt bewusst
keine delete-Policy auf der Tabelle. Schema/RLS siehe Migrationen `0006`/`0007`.

**Dialoge während des Speicherns.** `useDialogEscape(onClose, active, closeBlocked)`: solange
`closeBlocked` (z.B. `saving`) gilt, schließt Escape nicht; Scrim und „Abbrechen“ sperrt der Dialog selbst.
`AddBoulderDialog` und `FeedbackDialog` zählen jedes Öffnen und verwerfen späte Antworten eines früheren.
Seit 1.34.0 nimmt der Hook als viertes Argument die Ref auf das `role="dialog"`-Element (mit
`tabIndex={-1}` und `outline-none`): beim Öffnen springt der Fokus in den Dialog (auf `[data-autofocus]`
oder den Dialog selbst – nie automatisch in ein Textfeld, sonst klappt die Handy-Tastatur auf), beim
Schließen zurück auf den Auslöser, sofern der noch im DOM steht. Jeder Dialog hat einen Titel als `h2`
mit `useId`-id und `aria-labelledby` (ohne sichtbaren Titel: `sr-only`). Escape hört auf `window` und
ignoriert `defaultPrevented` – dnd-kit bricht ein Tastatur-Ziehen per Listener auf `document` ab, das
schließt dann nicht den Sortier-Dialog. Eine Fokusfalle gibt es bewusst nicht. Kein neues
`role="dialog"` für Banner o. ä. – `pwaUpdate` hält das Neuladen an, solange eins offen ist.

**Doku neben dieser Datei.** `docs/offene-punkte.md` – was noch ansteht (u. a. CSP scharf schalten,
Beitritt nur mit Code); vor größeren Änderungen dort nachsehen und Erledigtes abhaken;
`docs/akzeptierte-risiken.md` – bewusst nicht behobene Punkte (dort streichen, wer einen doch angeht); `docs/backup.md` – Backup prüfen und `pg_dump` vor
bedeutungsändernden Migrationen; `docs/archive/CODE_REVIEW.md` – historisch, nicht gepflegt.

## Schema-Änderungen

Die `supabase/migrations/*.sql` sind die Schema-Quelle der Wahrheit und werden **manuell** in
Reihenfolge im Supabase-SQL-Editor angewendet (kein lokales Supabase/Docker eingerichtet).
`0001_init.sql` ist **nicht idempotent** – `create policy` schlägt fehl, wenn die Policy schon
existiert. Für erneute Läufe `drop policy if exists ...` voranstellen oder gezielt nur die neuen
Statements ausführen. Neuere Migrationen (z.B. `0002_boulder_images.sql`) sind bewusst idempotent
geschrieben (`add column if not exists`, `drop policy if exists` vor jedem `create policy`,
`on conflict` beim Bucket-Insert) – als Konvention für künftige Migrationen so beibehalten.
Seit 0025 gehören zu einer riskanten Migration ein lesender Pre-flight und eine Probe in
`supabase/checks/` (Probe = `DO`-Block, der als Rolle `authenticated` mit JWT-Claims testet und mit
einer Exception endet, damit alles zurückrollt) sowie ein Rückweg in `supabase/rollback/`.
TypeScript-Typen für die Tabellen liegen in `src/types.ts` und müssen bei Schemaänderungen
manuell synchron gehalten werden.

## Bewusst (noch) nicht gebaut

Keine DELETE-Policy für `results` (einzelne Ergebnisse löschen fehlt); Archivieren von Sessions
(`status='archived'`) ist nicht umgesetzt – das Spielende hängt an `ends_at`, gelöscht wird hart
und nur durch den Host (UI seit 1.32.0, `sessions_delete` ab `0026`; Cascade); verlässt der Host die
Challenge, kann sie bis zu seinem Wiederbeitritt niemand löschen, wieder öffnen oder umstellen – eine
Host-Übergabe gibt es nicht. Beitritt ohne Code (`participants_insert` hängt nur an `user_id`) bleibt
bewusst offen; beendete Sessions
räumt das nächtliche Cleanup nach denselben Regeln ab wie laufende; Host-Korrektur fremder Ergebnisse ist per RLS erlaubt, aber im UI
nicht umgesetzt; keine Pro-Boulder-Detailansicht ("wer hat was"), Spielmodi bisher nur „Nur Flash“
(Rest siehe `spielmodi.md`), keine
Offline-Eingabe mit Sync. Kein Aufräumen verwaister anonymer `auth.users` (die wachsen monoton; das
Session-Cleanup aus `0012` löscht sie **nicht** mit).
