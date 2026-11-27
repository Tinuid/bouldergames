# Gesamtbericht – Audit „Boulder Challenges“

**Stand:** 14.11.2026. Geprüft wurde `main` @ `92c287a` (Version 1.29.0), nur statisch: keine Live-DB, kein Browser,
kein Gerät.

**Methode:** Fünf parallele Prüf-Sessions, je ein Workflow. Pro Session suchten vier Finder-Agenten nach Funden, danach
versuchten unabhängige Skeptiker, jeden Fund zu widerlegen. Insgesamt liefen gut 60 Agenten. Die Funde der Stufe
„hoch“ habe ich anschließend selbst am Code nachgeprüft.

**Bahn-Berichte** (dort stehen alle Belege und Codeauszüge):

| Bahn | Bericht | Kürzel | Funde |
|---|---|---|---|
| 1 DB & Sicherheit | [1-db-sicherheit.md](1-db-sicherheit.md) | DB-xx | 19 |
| 2 Client↔Server | [2-client-server.md](2-client-server.md) | CS-xx | 22 |
| 3 Session-UI | [3-session-ui.md](3-session-ui.md) | UI-xx | 35 |
| 4 Hallenkarte | [4-hallenkarte.md](4-hallenkarte.md) | MAP-xx | 51 |
| 5 PWA/Build/Doku | [5-pwa-build-doku.md](5-pwa-build-doku.md) | OPS-xx | 31 |

Die Messwerte von Lint, Tests, Build und `npm audit` stehen in [00-baseline.md](00-baseline.md).

> **Stand-Hinweis:** `origin/main` ist schon bei 1.30.2 (4 Commits: Nur-Flash-Umbau, `UpdateBanner`, 15-Minuten-Update-Prüfung).
> Gegen `origin/main` nachgeprüft habe ich `ResultEditor.tsx` sowie den Diff von `SessionView.tsx` und `pwaUpdate.ts`:
> - **UI-01 gilt weiter:** `onSave` ist unverändert `void`, der Sync-Effekt und `handleSaveResult` sind gleich.
> - **UI-18 gilt nur noch für Standard-Sessions mit `attemptCost = 0`:** „Nur Flash“ setzt per `resetSingle` jetzt auf
>   `open` zurück.
> - **OPS-09 und OPS-10 gelten weiter:** `applyUpdate` läuft bewusst ohne Dialog-Prüfung, `dialogOpen()` ist
>   unverändert.
> - **OPS-16 ist weitgehend erledigt.**
>
> Alle anderen Funde sind nicht gegen 1.30.x geprüft. **Das lokale `main` sollte vor jedem Fix nachgezogen werden**
> (`git pull`), sonst kollidieren Version und Changelog (OPS-30).

---

## 1. Gesamturteil

Für ein per Vibe Coding gewachsenes Projekt ist die Codebasis **überdurchschnittlich diszipliniert**. Alle fünf Bahnen
kommen unabhängig voneinander zu diesem Schluss.

**Was gut ist:**
- **Daten und Logik an einer Stelle:** alle Queries in `api.ts`, Punkte in `computePoints`/`scoreSession`, Grade und Farben zentral.
- **RLS:** auf allen Tabellen aktiv, jede `security definer`-Funktion setzt `search_path`.
- **Server-Logik:** Die neueren RPCs (`set_result_points`, `reorder_boulders`) sind atomar und sauber an die Session gebunden.
- **Tests:** Sie prüfen echtes Verhalten. `areas.test.ts` gleicht das CHECK-Vokabular direkt gegen die Migration ab.
- **Realtime:** Anfragezähler und Debounce in `useRealtimeSession` sind sauber gebaut.
- **Keine Angriffsfläche im Frontend:** kein XSS, kein Open Redirect, keine Geheimnisse im Bundle.
- **Doku:** CLAUDE.md stimmt mechanisch: rund 470 genannte Bezeichner existieren alle.

**Kein Fund ist kritisch.** Drei sind **hoch**, alle drei habe ich selbst bestätigt. Die übrigen Schwächen fallen in fünf
Muster:

1. **Fehlerpfade:** Teilfehler und fehlgeschlagene Speichervorgänge hinterlassen einen falschen UI- oder Datenstand. Die
   Grundursache: PostgREST-Fehler sind keine `Error`-Instanzen, deshalb greift die Fehleranzeige der halben App nicht.
2. **Server vertraut dem Client zu sehr:** Update-Policies gelten pro Zeile, nicht pro Spalte. Pfade, Zeitstempel und
   Textlängen sind unbegrenzt.
3. **Alte Bundles und neue Migrationen:** Es gibt kein Versions-Gate. Das Fenster von 0024 war heute.
4. **Mobile-Bedienung und Barrierefreiheit:** Die Zurück-Geste schließt keine Overlays, Touch-Ziele sind zu klein,
   Kontrast-Tokens liegen unter AA.
5. **Prozess und Werkzeuge:** keine CI, `execute_sql` ohne Rückfrage gegen Produktion, README veraltet.

---

## 2. Sofort handeln (ohne Release, heute/morgen)

| # | Was | Warum | Aufwand |
|---|---|---|---|
| 1 | **OPS-01:** In `.claude/settings.local.json` den Eintrag `mcp__supabase__execute_sql` entfernen und `skip_elicitations` in `.mcp.json` zurücknehmen | Sobald die Supabase-MCP angemeldet ist, läuft dort beliebiges SQL **ohne Rückfrage gegen die einzige (= Produktiv-)DB**. Über öffentlich beschreibbares Feedback, das Agenten per SQL lesen (`spielmodi.md:61`), gibt es zudem einen Prompt-Injection-Pfad. Selbst geprüft: beide Einträge sind so gesetzt. | 2 min |
| 2 | **DB-01:** Den Cron-Job `cleanup-stale-sessions` **pausieren**, bis die Migration aus Paket B läuft | `boulders.image_path` ist frei setzbar. Das nächtliche Cleanup löscht mit `service_role` jeden dort eingetragenen Pfad. Ein beliebiger anonymer Nutzer kann so den **kompletten Foto-Bestand der Hallenkarte** und fremde Session-Fotos endgültig löschen lassen: Boulder mit fremdem Pfad anlegen, Session verlassen, eine Stunde warten. Selbst geprüft an `0001:180-182`, `0009:10-13`, `0023:187-191` und `index.ts:55`. | 1 min (Dashboard → Integrations → Cron) |
| 3 | **CS-03 / OPS-02:** Prüfabfrage zum Deploy-Fenster von 0024 im SQL-Editor ausführen (rein lesend, siehe unten) | 1.28.0 (18:50) und 1.29.0 (19:15) liegen heute 25 Minuten auseinander. Geräte mit dem alten Bundle konnten in Multiplikator-Sessions `?`/`!`/Grad 8 mit falschem Faktor (11/12 bzw. 4) in `results.points` schreiben. Nichts korrigiert das später. | 5 min |

Die Prüfabfrage zu Punkt 3 ist rein lesend. Sie berechnet für jedes Ergebnis seit der Umschlüsselung den Sollwert. Die
Rechnung spiegelt `normalizeResult` und `computePoints` aus `src/lib/scoring.ts`: Strafmodus, Floor, „Nur Flash“,
Grad-Faktor und Wochen-Bonus. Ausgegeben werden nur die Zeilen, deren gespeicherte Punkte vom Sollwert abweichen.

```sql
with marker as (
  select value::timestamptz as t from public.app_config where key = 'difficulty_codes_v2'
), x as (
  select s.name as challenge, b.seq, b.difficulty, b.week_bonus, r.status, r.attempts, r.points, r.updated_at,
         s.flash_points, s.top_points, s.attempt_cost, s.penalty_mode, s.game_mode,
         case r.status when 'flash' then 1 when 'open' then 0 else greatest(r.attempts, 1) end as a
  from public.results r
  join public.boulders b on b.id = r.boulder_id
  join public.sessions s on s.id = r.session_id
  cross join marker m
  where s.scoring_mode = 'multiplier' and b.difficulty in (8, 11, 12) and r.updated_at >= m.t
), y as (
  select *, case
      when game_mode = 'flash_only' then case when status = 'flash' then flash_points else 0 end
      when status = 'open' then 0
      when status = 'fail' then -a * attempt_cost
      else (case when status = 'flash' then flash_points else top_points end)
           - (case when penalty_mode = 'strict' then a else greatest(a - 1, 0) end) * attempt_cost
    end as base
  from x
), z as (
  select *,
    (case when penalty_mode = 'top_floor' and game_mode <> 'flash_only' and status in ('flash', 'top')
          then greatest(base, 0) else base end)
    * (case when difficulty between 1 and 10 then difficulty when difficulty = 11 then 4
            when difficulty = 12 then 6 else 1 end)
    * (case when week_bonus then 2 else 1 end) as erwartet
  from y
)
select challenge, seq, difficulty, week_bonus, status, attempts, points, erwartet, updated_at
from z
where points <> erwartet
order by challenge, seq;
```

**So liest du das Ergebnis:**
- **Keine Zeilen:** nichts betroffen.
- **Zeilen vorhanden:** Diese Challenges neu berechnen lassen. Achtung: Der normale Weg über „Regeln speichern“ hat
  selbst eine Lücke (CS-01), siehe Paket A.
- **Andere Ursachen möglich:** Eine Abweichung kann auch von CS-02 stammen (veralteter Grad im React-State) oder von
  frei gesetzten Punkten (#2).
- **Grad-8-Boulder (Code 8):** Ein alter Client kann ein neu gewähltes `?` als Code 8 gespeichert haben. Der Boulder
  selbst ist dann falsch eingestuft, seine Punkte passen aber womöglich zum falschen Grad. Ob ein Code-8-Boulder in
  Wahrheit ein `?` ist, zeigt diese Abfrage **nicht**. Diese Boulder bitte in der App von Hand ansehen.

---

## 3. Top 10 nach Nutzen und Aufwand

| Rang | Fund(e) | Kern | Schwere | Aufwand | Migration |
|---|---|---|---|---|---|
| 1 | OPS-01 | `execute_sql` ohne Rückfrage gegen Produktion | hoch | S | nein |
| 2 | DB-01 (+ DB-07, DB-08) | Cleanup löscht beliebige fremde Fotos. Fix: Trigger bindet `image_path` an `auth.uid()`-Präfix, Cleanup gibt nur Pfade zurück, die nirgends mehr referenziert sind. | hoch | S | ja |
| 3 | CS-07 = MAP-03 | PostgREST-Fehler sind Plain Objects. Folgen: Passwort-Erkennung tot, Fehlertexte nur generisch oder „[object Object]“. Fix: **ein** zentraler Helfer `toError()` in `api.ts`. | mittel | S | nein |
| 4 | UI-01 = CS-04 + CS-05 (+ UI-18) | ResultEditor setzt nach einem fehlgeschlagenen Speichern nicht zurück. Ein erneuter Tipp schreibt **„nicht geschafft“ statt Top** in die DB. Schnelle Taps verlieren Fehlversuche. | hoch | M | nein |
| 5 | UI-02 = CS-01 (+ UI-20) | Nach einem Teilfehler im Einstellungsdialog wird **nie wieder neu berechnet**, die Rangliste mischt zwei Regelwerke. Fix: Ausgangsstand einfrieren und einen Knopf „Punkte neu berechnen“ anbieten (heilt auch CS-02/CS-03). | mittel | S–M | nein |
| 6 | OPS-04 + OPS-06 | Keine CI, Tests laufen nie automatisch, Vitest/ESLint laufen über `.claude/worktrees` mit | mittel | S | nein |
| 7 | CS-06 | Auth-Bootstrap ignoriert `getSession`-Fehler. Bei einem Netzwackler entsteht eine **neue anonyme Identität**: Host-Rechte und Karten-Marken sind weg, unumkehrbar. | mittel | S | nein |
| 8 | DB-03 (+ DB-15) | Beitritt ohne Code. Jeder Fremde kann eine Challenge still beenden, wieder öffnen und Endstände ändern (verschärft das bekannte #1). **Entscheidung nötig**, siehe Abschnitt 7. | mittel | M | ja |
| 9 | OPS-03 | `vercel.json` ohne Security-Header bzw. CSP. Eine CSP ist ohne Umbau möglich, zuerst als Report-Only. | mittel | S | nein |
| 10 | CS-08 = UI-15 | `localStorage` ohne try/catch und keine Error Boundary. Folgen: weißer Bildschirm bzw. doppelt angelegte Challenge bei gesperrten Website-Daten. | mittel | S | nein |

Knapp dahinter:
- **MAP-01:** Zwei-Finger-Verschieben bewegt die Karte nicht. Ein S-Fix, testbar als reine Funktion.
- **MAP-02:** Ein scharfes „Verschieben“ überlebt einen Moduswechsel und schreibt dann ungewollt Positionen.
- **UI-03 = CS-09:** Der Inline-Beitritt verschluckt Fehler.
- **UI-08 = MAP-35:** Kontrast der Tokens, zentral in `index.css` lösbar.

---

## 4. Querschnittsthemen (über Bahnen zusammengeführt)

Mehrere Bahnen haben dieselbe Ursache gefunden. Dieselbe Zeile bedeutet: **ein** Fix.

| Thema | Funde | Eine Lösung |
|---|---|---|
| Fehlerformat PostgREST | CS-07, MAP-03, MAP-23, MAP-39, CS-15, UI-06 (b) | `toError()` in `api.ts` und `isWrongPasswordError` über SQLSTATE. Danach `.maybeSingle()` statt `.single()` (CS-15). **Achtung:** MAP-39 wird danach real und muss im selben Zug behoben werden. |
| Optimistischer Editor-Stand | UI-01, CS-04, CS-05, UI-18 | `onSave` gibt ein Promise zurück, bei Fehler zurücksetzen, Saves je Editor serialisieren. Zurücknehmen von „Top“ führt auf `open` statt `fail`. CODE_REVIEW #4 wieder öffnen. |
| Punkte-Neuberechnung | UI-02, CS-01, UI-20, CS-02, CS-03 | Ausgangsstand einfrieren, `recomputePending`, Knopf „Punkte neu berechnen“ (Host). CS-02 braucht langfristig eine Server-Prüfung des Grads. |
| Foto-Lebenszyklus | DB-01, DB-02, DB-07, DB-08, DB-12, UI-11, CS-12, UI-12, MAP-14, MAP-15 | **Client:** erst `updateBoulder`, dann das alte Bild löschen. Nur geänderte Felder senden. **Server:** `image_path`-Bindung, Bucket-Limits, Outbox-Tabelle für Löschungen mit Referenzabgleich. |
| Inline-Beitritt | UI-03, CS-09 | Eigene `SessionJoinForm` mit `catch`, Label und leerbarem Namen |
| Storage-Robustheit | CS-08, UI-15, UI-28 | `safeStorage`-Wrapper und eine Error Boundary um `<Routes>` |
| Karten-Realtime | CS-11, MAP-07, MAP-24 | Muster aus `useRealtimeSession` übernehmen (Wake, Zähler, `setError(null)`) |
| Alte Bundles | CS-03, OPS-02, CS-20, OPS-09, OPS-10 | Update kurz nach dem Start sofort anwenden, `min_client_version` als Gate, unbekannte Modi sperren statt still zu rechnen |
| Drift TS ↔ SQL | CS-19, OPS-07, CS-17 | Spiegeltest per `?raw` für Grad-Codes und Vokabulare, veraltete Kommentare korrigieren |
| Kontrast | UI-08, MAP-35, MAP-25 | `--muted`, `--accent`-Text und `colorInk` nach WCAG-Luminanz |
| Touch-Ziele | UI-09, MAP-10 | Mindestens 44 px Trefferfläche über Padding bzw. `::before` |
| Dialoge/Fokus | UI-14, UI-16, UI-17, MAP-09, MAP-29 | Gemeinsamer `useDialogFocus` mit Name, Initialfokus, Falle und Rückgabe. FeedbackList-Sheet auf `role="dialog"` umstellen. |
| History/Zurück | UI-04, UI-26, MAP-06, MAP-22 | Overlays als History-Einträge, Rückwege per `navigate(-1)` bzw. `replace` |
| Textlängen/Masse | DB-06, UI-30, CS-22, DB-05, UI-22 | CHECKs (`not valid` + validate), `maxLength` im UI, `limit()` bzw. Serverfilter für die Lobby, Zeitstempel serverseitig setzen |
| Spaltenoffene Updates | DB-04, DB-09, DB-10, DB-16 | Ein `before update`-Trigger je Tabelle, der Schlüsselspalten einfriert, dazu Wertebereichs-CHECKs |
| Große Komponenten | UI-27, MAP-11 | Schrittweise Refactor-Pläne (UI-Bericht §3, Karten-Bericht §3). Bei GymMap zuerst der Reducer, er behebt MAP-02/39/40 strukturell. |

---

## 5. Alle Funde ab „mittel“ (nach Schwere)

**hoch (3)**

| ID | Kurz | Ort |
|---|---|---|
| DB-01 | Frei setzbares `image_path` → Cleanup löscht fremde und Karten-Fotos | `0002:13`, `0023:187-195`, `cleanup-stale-sessions/index.ts:55` |
| OPS-01 | `execute_sql` ohne Rückfrage gegen Produktion, Injektionspfad über Feedback | `.claude/settings.local.json:7`, `.mcp.json:5` |
| UI-01 | ResultEditor: kein Zurücksetzen nach Fehler, ein erneuter Tipp speichert „nicht geschafft“ | `ResultEditor.tsx:61-100`, `SessionView.tsx:383-416` |

**mittel (34 in den Bahn-Berichten, 28 nach Zusammenführung der Duplikate)**

| ID | Kurz |
|---|---|
| DB-02 | Bucket ohne Größen- und Typgrenze, Waisen werden nie aufgeräumt |
| DB-03 | Beitritt ohne Code; Fremde können still beenden, öffnen und Endstände ändern |
| CS-01 = UI-02 | Neuberechnung geht nach Teilfehler dauerhaft verloren |
| CS-02 | Ergebnis mit veraltetem Grad gerechnet, Rescale teilt danach ganzzahlig |
| CS-03 = OPS-02 | Alte Bundles schreiben im Migrationsfenster falsche Faktoren (0024: heute) |
| CS-05 | Schnelle Stepper-Taps verlieren Fehlversuche (Teil von UI-01) |
| CS-06 | Auth-Bootstrap → neue Identität bei Netzwackler |
| CS-07 = MAP-03 | PostgREST-Fehler sind keine `Error`-Instanzen |
| CS-08 (≈ UI-15) | `localStorage` ohne try/catch |
| CS-09 = UI-03 | Inline-Beitritt ohne Fehlermeldung |
| UI-04 | Android-Zurück schließt keine Overlays, sondern verlässt die Challenge |
| UI-05 | Gezoomtes Foto in der Lightbox oben/links abgeschnitten |
| UI-06 | „Nicht gefunden“ auch bei Netzfehler, kein Retry, tote Verlaufseinträge |
| UI-07 | `aria-label` überdeckt sichtbaren Inhalt (Rang, Punkte, Zähler, Person) |
| UI-08 = MAP-35 | Kontrast `--muted`/`--faint`/Weiß auf Akzent unter AA |
| UI-09 = MAP-10 | Touch-Ziele unter 44 px, auch an Hauptaktionen |
| MAP-01 | Pinch ankert falsch, Zwei-Finger-Pan bewegt nichts |
| MAP-02 | Scharfes „Verschieben“ überlebt den Moduswechsel und schreibt |
| MAP-04 | `?session=` nicht auf Spielende/Mitgliedschaft geprüft → Boulder in beendete Challenge |
| MAP-05 | Verschieben überschreibt den von Hand korrigierten Bereich |
| MAP-06 | History-Schleife Challenge ⇄ Karte |
| MAP-07 = CS-11 | `useRealtimeGym`: Banner bleibt stehen, kein Nachladen |
| MAP-08 | Lineare Zoom-Quantelung → fast jeder Pinch-Frame rendert neu (nicht gemessen) |
| MAP-09 | Tastaturweg über eine unsichtbare Liste, Sheet ohne Fokus/Escape |
| MAP-11 | `GymMap` mit ~18 Flags statt Modus-Maschine |
| OPS-03 | Keine Security-Header/CSP |
| OPS-04 | Keine CI, kein Qualitäts-Gate |
| OPS-05 | README stark veraltet, das Setup danach scheitert |

**niedrig/Hinweis (121, vor Zusammenführung):** Sie stehen in den Bahn-Berichten. Bei der Arbeit an der jeweiligen Datei lohnen sich vor
allem:
- **DB:** DB-04 (Spielende-Sperre über `session_id` umgehbar), DB-05 (Zeitstempel machen Sessions cleanup-immun),
  DB-13 (0004/0007 sind beim Wiederholen gefährlich), DB-14 (FKs ohne `on delete` blockieren ein künftiges
  User-Cleanup).
- **Client:** CS-13 (Rollback in `createSession` greift nie).
- **UI:** UI-13 (doppelte Challenge nach Teilfehler), UI-23 (eingefügter Link wird zu Unsinn gekürzt).
- **Karte:** MAP-12 und MAP-13 (Gesten).
- **Build:** OPS-11 (≈ 400 kB unnötiger Font-Precache), OPS-17 (Manifest `lang: en`), OPS-29 (CLAUDE.md verschlanken).

---

## 6. Bekannte Punkte aus `CODE_REVIEW.md` – Status

| Punkt | Status heute |
|---|---|
| #1 Jedes Mitglied darf die Session löschen | **Gilt noch, hat sich verschärft.** Die Entschärfung von 1.8.0 (keine öffentliche Liste) ist mit 0013 teilweise zurückgenommen: Die opt-in-Lobby ist wieder da. Mitgliedschaft braucht keinen Code. Seit 0009/0011/0023 gibt sie zusätzlich stille Manipulationsrechte (DB-03). |
| #2 Punkte client-berechnet | **Gilt noch, akzeptiert.** Neu daneben: Auch ehrliche Clients können falsche Punkte persistieren (CS-02, CS-03). Die Spielende-Sperre lässt sich umgehen (DB-04). |
| #3 `sessions_select using(true)` | **Gilt noch.** Der Status „UI-seitig erledigt“ ist durch 0013 überholt (`listPublicSessions` lädt `join_code` mit). Dieser Punkt ist Voraussetzung für DB-01 (Zielpfade lesbar) und DB-18 (Profilbildung über `user_id`). |
| #4 Fehler-Toast + Reset (als „erledigt“ markiert) | **Nur halb erledigt.** Der Toast kommt, der Reset wirkt nicht (UI-01). Wieder öffnen. |
| #5 `catch` in `AddBoulderDialog` | **Erledigt.** Neu daneben: Schließen während des Speicherns verschluckt späte Fehler (UI-10). |
| #6 Verwaiste Session nach gescheitertem Host-Beitritt (als „erledigt“ markiert) | **Wirkt nicht.** Das Rollback-`delete` trifft per RLS 0 Zeilen, weil der Host noch kein Mitglied ist, und scheitert still (CS-13). Wieder öffnen. |
| #8 Rechte-Kommentare auf „jeder Teilnehmer“ | **Teilweise.** `api.ts:159` sagt weiter „nur Host“, `FeedbackDialog.tsx:6-8` und `api.ts:20` behaupten „Feedback nicht lesbar“ (CS-17, UI-33). |
| #9 Toter Code | **Erledigt**, kein neuer Befund zu den damaligen Stellen. Neuer toter Code steht in MAP-48 und OPS-27. |
| #10 `useEffect`-Deps im Leaderboard | **Der Fix hat einen Folgefehler.** Die Dep `[myRow]` bzw. `[me]` hängt an der Objekt-Identität, nach doppeltem Nachladen bleibt der Punkte-Puls hängen (UI-21). |
| #7 Feedback öffentlich, kein Rate-Limit | **Gilt noch, akzeptiert.** Neu: keine Längengrenze (DB-06), bcrypt-Kosten 6 in der Anleitung (DB-17), Feedback als Injektionsträger für Agenten (OPS-01). |
| #11 Doppelte Fetches | **Gilt noch, bewusst.** Nebenwirkungen: Der Punkte-Puls bleibt hängen (UI-21), und das Zeitfenster für zurückspringende Zähler wächst (CS-05). |
| #12 Dialog-A11y | **Im Kern erledigt.** Ausnahme: Lösch-Sheet in `FeedbackList` (UI-14). Neu: zugängliche Namen und Fokus-Rückgabe fehlen (UI-16, MAP-29). |
| #13 ESLint/Prettier | **Eingerichtet, aber nicht erzwungen:** keine CI, Warnungen ergeben Exit 0 (OPS-04, OPS-25). |
| Testlücken | **Deutlich besser:** 8 Testdateien statt 1. Offen bleiben `api.ts`, Hooks, Komponenten, RLS und Drift TS↔SQL (OPS-07, OPS-08). |

`CODE_REVIEW.md` selbst ist veraltet (OPS-15). Vorschlag: archivieren und durch diesen Bericht plus eine gepflegte
Liste „Akzeptierte Risiken“ ersetzen.

---

## 7. Entscheidungen, die bei dir liegen

1. **Beitritt mit Code-Pflicht (DB-03)?** Die echte Lösung ist eine RPC `join_session(code, name)`, direkte Inserts
   werden gesperrt. Voll wirksam wird das erst zusammen mit #3 (`join_code` nicht mehr lesbar), und das berührt die
   Lobby. Günstige Zwischenlösung:
   - `shared_control` default `false`;
   - Wieder-Öffnen nur für den Host;
   - keine Grad-Rescale nach Spielende.
2. **Sessions löschen nur durch den Host (#1)?** Das lässt sich mit dem Fix von CS-13 kombinieren
   (`sessions_delete` um `host_id = auth.uid()` ergänzen).
3. **Behält ein ausgetretener Host seine Rechte (DB-15)?** Heute ja, das widerspricht dem Kommentar in 0023.
4. **Darf der Passwortmanager das Lageplan-Passwort speichern (MAP-42)?**
5. **Separates Dev-Supabase-Projekt oder Branching?** Ohne das bleiben Browser-Tests, RLS-Tests und
   Migrations-Proben immer Tests gegen Produktion (OPS-01, OPS-13, OPS-14).

---

## 8. Vorschlag: Reihenfolge der Fixes

Die Fixes laufen weitgehend **nacheinander**. Jeder Release-Commit ändert `package.json` und `changelog.ts`, und
Migrationen werden von Hand eingespielt. Pakete mit Migration laufen deshalb nicht parallel. Reine Client-Pakete können
in getrennten Worktrees vorbereitet werden, sie werden aber nacheinander gemergt.

| Paket | Inhalt | Release | Migration |
|---|---|---|---|
| **0 – Heute** | Die drei Punkte aus Abschnitt 2, lokales `main` nachziehen | – | – |
| **A – Fehlerpfade** | CS-07 (+ CS-15, MAP-39), UI-01/CS-05/UI-18, UI-02/UI-20 + Knopf „Punkte neu berechnen“, UI-03, UI-11/CS-12, CS-06, CS-08 + Error Boundary, UI-14 | Minor | nein |
| **B – Server-Härtung** | Neue Migration: DB-01 (Trigger + Referenzabgleich im Cleanup), DB-02 (Bucket-Limits), DB-05, DB-06, DB-09/DB-16, DB-10, DB-04, DB-17; danach den Cron wieder aktivieren. DB-13: Warnköpfe in die alten Migrationen. Dazu die Entscheidungen 1–3 aus Abschnitt 7. | Patch/Minor | **ja** (vor dem Deploy) |
| **C – Tooling & Auslieferung** | OPS-04 (CI), OPS-06, OPS-07 (Drift-Test), react-router 6.30.6, OPS-11 (woff raus), OPS-17, OPS-03 (Header, CSP als Report-Only), danach supabase-js-Update | Patch | nein |
| **D – Hallenkarte** | MAP-01, MAP-13, MAP-02 (zuerst Reset, später Reducer), MAP-04, MAP-05, MAP-06/MAP-22, MAP-07/CS-11, MAP-08 | Minor | nein |
| **E – Mobile & A11y** | UI-08 (Tokens), UI-09/MAP-10, UI-04 (Zurück-Geste), UI-05, UI-06, UI-07, UI-16/MAP-29 (`useDialogFocus`), MAP-09 | Minor | nein |
| **F – Struktur & Doku** | Refactor `SessionView` (UI-Bericht §3) und `GymMap` (Karten-Bericht §3), CLAUDE.md nach `docs/` aufteilen (OPS-29), README (OPS-05), CODE_REVIEW archivieren (OPS-15), Backup/Restore dokumentieren (OPS-14), Versions-Gate für bedeutungsändernde Migrationen (OPS-02) | Patch | optional |

**Begründung der Reihenfolge:**
- **A zuerst:** Diese Fehler treffen echte Nutzer beim Spielen in der Halle (schlechtes WLAN), und das Paket braucht keine
  Migration.
- **B früh:** DB-01 ist der einzige Fund mit unumkehrbarem Datenverlust. Der Cron bleibt bis dahin aus.
- **C früh:** Die CI soll ab Paket D jeden weiteren Schritt absichern.

---

## 9. Grenzen dieser Prüfung

- **Rein statisch.** Ob die Migrationen in Produktion genau so eingespielt sind, ist nicht geprüft. Ebenso wenig geprüft
  sind die Dashboard-Einstellungen: Bucket-Limits, Auth-Rate-Limits, Cron, Default-Privileges. Mehrere Funde sind darum
  mit „live prüfen“ markiert (DB-02, DB-12, DB-17).
- **Kein Geräte- oder Browser-Test.** Betroffen sind die Gesten (MAP-01, MAP-08, MAP-38), die Safe-Area (UI-25), die
  Tastatur über Sheets (UI-34) und gefilterte Realtime-DELETEs (CS-21). Sie sind am Code hergeleitet, aber nicht
  reproduziert.
- **Konsolidierte Skeptiker.** Bahn 3, 4 und 5 haben aus Budgetgründen gebündelt je Finder geprüft statt einzeln je
  Fund. Die Schweregrade sind die geprüften, meist herabgestuften Werte.
- **Stand des Codes.** Geprüft wurde 1.29.0. Was 1.30.x neu hinzugefügt hat (`UpdateBanner`, Nur-Flash-Umbau), ist nur
  stichprobenartig abgeglichen.
