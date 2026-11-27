# Audit Bahn 1 – DB & Sicherheit

Stand: 2026-11-14, `main` @ `92c287a` (Version 1.29.0). Rein **statische** Prüfung der Migrationen
`supabase/migrations/0001_init.sql` … `0024_difficulty_codes.sql` und der Edge Function
`supabase/functions/cleanup-stale-sessions/index.ts`; `src/lib/api.ts`/`images.ts` nur zum Abgleich.
Keine Live-DB, keine Supabase-MCP. Vorgehen: Endstand selbst rekonstruiert → 4 Finder-Agenten
(RLS · definer/RPC/Trigger · Passwort/Storage/Edge · Schema) mit 30 Rohfunden → Dedup auf 20 Kandidaten →
adversariale Gegenprüfung (kritischer Fund: 2 Skeptiker mit Linsen „Code“ und „Ausnutzbarkeit“, mittlere
Funde: je 1 Skeptiker, niedrige/Hinweise: 1 Sammelprüfer) → 19 überlebt, 1 widerlegt. Schweregrade unten folgen
der Gegenprüfung; einzige bewusste Abweichung ist DB-03 (Skeptiker: niedrig, hier mittel – Begründung dort).

## 1. Kurzurteil

Das Fundament ist ordentlich: RLS ist auf allen Tabellen aktiv, alle `security definer`-Funktionen setzen
`search_path`, die Passwort-RPCs vergleichen bcrypt-Hashes fail-closed, und die neueren Migrationen sind
bewusst idempotent gebaut. Die eine echte Lücke liegt an einer Nahtstelle: **`boulders.image_path` ist an
nichts gebunden**, und das nächtliche Cleanup löscht jeden dort eingetragenen Pfad mit `service_role` –
damit kann jeder anonyme Nutzer fremde Fotos und den kompletten Foto-Bestand der Hallenkarte löschen lassen
(DB-01). Zweites Grundmuster: Alle Update-Policies sind **zeilen-, nicht spaltenbezogen**, und Zeitstempel,
`session_id`, `seq`, Textlängen werden nirgends serverseitig begrenzt – daraus folgen mehrere kleinere Funde
(Spielende-Sperre umgehbar, Cleanup aushebelbar, Überläufe). Der bekannte Punkt #1 hat sich verschärft:
Ein Fremder wird ohne Code Mitglied und kann seit 0009/0023 still Endstände manipulieren (DB-03).
Storage ist ohne Größen-/Typgrenze im Repo (DB-02). Für eine Freundes-PWA ist das Risiko überschaubar,
DB-01 sollte aber vor dem nächsten Cron-Lauf entschärft werden.

**Stärken**
- RLS durchgängig an; `gym_boulders` ohne Schreib-Policies, alles über bcrypt-geprüfte RPCs; `is_gym_admin_key`
  allen Rollen entzogen, `app_config` ohne Policy (kein Passwort-Orakel außer dem gewollten `verify_gym_admin_key`).
- `set_result_points` und `reorder_boulders` binden jede Zeile explizit an `p_session_id`, prüfen den Host zuerst,
  arbeiten atomar (optimistischer Abgleich status/attempts/Grad bzw. Advisory-Lock + Mengenprüfung).
- `week_bonus` setzt nur der Server (Insert berechnet, Update friert ein); `gym_ticks` strikt privat und nicht in
  der Realtime-Publikation.
- Saubere Migrationstechnik ab 0002: `add column if not exists`, Constraints als drop/add-Paar, Einmal-Umbauten
  über Merker (`gyms.map_key` in 0018, `app_config.difficulty_codes_v2` in 0024) mit abgeschaltetem Rescale-Trigger.
- Katalog-FKs vorbildlich (`gym_ticks.user_id … on delete cascade`, `gym_boulders.created_by … set null`,
  `boulders.gym_boulder_id … set null` + partieller Unique-Index).

## 2. Wirksamer Endstand

Annahme: jede Migration lief genau einmal in Nummernreihenfolge. Dashboard-Einstellungen (Bucket-Limits,
Auth-Rate-Limits, Cron-Job, Spalten-Grants) sind statisch nicht prüfbar.

### Policies (RLS auf allen Tabellen an)

| Tabelle | select | insert | update | delete | Quelle |
|---|---|---|---|---|---|
| sessions | `true` | `host_id = auth.uid()` | using/check `host_id = auth.uid()` | `is_session_member(id)` | 0001 |
| participants | `true` | `user_id = auth.uid()` | `user_id = auth.uid() or is_session_host(session_id)` | dito | 0001 |
| boulders | `true` | `created_by = auth.uid() and is_session_member(session_id)` | `is_session_member(session_id)` | `is_session_member(session_id)` | 0001 / 0009 |
| results | `true` | `owns_participant(participant_id) or is_session_host(session_id) or can_score_others(session_id)` | dito (using + check) | – (keine) | 0011 |
| feedback | `true` | `user_id = auth.uid()` | – | – (nur RPC) | 0006 |
| app_config | – | – | – | – | 0007 |
| gyms | `true` | – | – | – | 0015 |
| gym_boulders | `true` | – | – | – (nur Passwort-RPCs) | 0015 |
| gym_ticks | `user_id = auth.uid()` | dito | dito | dito | 0015 |
| storage.objects `boulder-images` (public, im Repo ohne `file_size_limit`/`allowed_mime_types`) | `to public` | erster Ordner = `auth.uid()` | – (keine) | erster Ordner = `auth.uid()` | 0002 |

Alle Update-Policies sind zeilenbezogen: wer eine Zeile ändern darf, darf jede Spalte ändern (nur `with check` begrenzt).

### Funktionen

| Funktion | definer / search_path | Ausführungsrechte | maßgebliche Fassung |
|---|---|---|---|
| `set_boulder_seq` (before insert boulders) | nein / – | Default | 0001 |
| `touch_updated_at` (before update results, gym_boulders, gym_ticks) | nein / – | Default | 0001 |
| `is_session_host(sess)` | ja / public | Default | 0001 (**ohne** `left_at`) |
| `is_session_member`, `owns_participant` | ja / public | Default | **0023** (nur `left_at is null`) – ersetzt 0001 |
| `can_score_others` | ja / public | Default | 0011 |
| `is_session_open`, `can_control_session` | ja / public | Default | 0023 |
| `set_session_end(uuid, bool)` | ja / public | −public, −anon, +authenticated | 0023 |
| `rescale_boulder_results` (after update of difficulty) | ja / public | Default (Trigger) | **0024** (1–10 = Faktor, 11→4, 12→6, sonst 1) – ersetzt 0004 → 0008 → 0019 |
| `set_boulder_week_bonus` (before insert or update boulders) | ja / public | Default (Trigger) | 0020 |
| `enforce_results_session_open` (before insert or update results, SQLSTATE `BCEND`) | ja / public | Default (Trigger) | 0023 |
| `reorder_boulders(uuid, uuid[])` | ja / public | −public, −anon, +authenticated | 0014 (Host) |
| `set_result_points(uuid, jsonb)` | ja / public | −public, −anon, +authenticated | 0022 (Host) |
| `cleanup_stale_sessions()` | ja / public | nur service_role | **0023** – ersetzt 0012 |
| `delete_feedback(uuid, text)` | ja / public, extensions | −public (**nicht** −anon), +authenticated | **0010** (bcrypt) – ersetzt 0007 (Klartext) |
| `is_gym_admin_key(text)` | ja / public, extensions | allen entzogen | 0016 |
| `verify_gym_admin_key`, `upsert_/move_/set_gym_boulder_removed`, `delete_gym_boulder` | ja / public, extensions | −public, −anon, +authenticated | 0016 |
| `set_gym_boulder_featured` | ja / public, extensions | −public, −anon, +authenticated | 0020 |

„Default“ = Postgres-`PUBLIC`-EXECUTE; Supabase vergibt laut Plattform-Doku zusätzlich explizit an anon/authenticated
(nicht im Repo belegbar, live prüfen).

### Trigger, Constraints, Indizes, Realtime

- **Trigger boulders:** `trg_boulder_seq` (before insert), `trg_boulder_week_bonus` (before insert or update; läuft
  alphabetisch nach seq), `trg_boulder_rescale` (after update of difficulty). **results:** `trg_results_touch`
  (before update), `trg_results_session_open` (before insert or update). **gym_boulders/gym_ticks:** touch.
- **CHECKs:** sessions `status`, `scoring_mode`, `penalty_mode` (DB-Default `'strict'`), `game_mode` (0021);
  results `status`; `boulders_difficulty_check` null oder (1–8, 11, 12) (**0024**, vorher unbeschränkt);
  `gym_boulders_difficulty_check` (1–8, 11, 12) (**0024**, ersetzt 0015 → 0019); `gym_boulders_area_check`
  7 Werte (**0018**, ersetzt 0015); `gym_boulders` x/y ∈ [−1000, 5000]; `gym_ticks.state`. **Keine** CHECKs auf
  Textlängen, `results.attempts/points`, `boulders.seq`, `sessions.*_points/attempt_cost`.
- **Unique:** `sessions.join_code`, `participants(session_id,user_id)`, `boulders(session_id,seq)`,
  `results(boulder_id,participant_id)`, `gym_ticks(gym_boulder_id,user_id)`, partiell
  `uq_boulders_session_gym_boulder`, `uq_gym_boulders_featured`.
- **FKs auf auth.users ohne on delete:** `sessions.host_id`, `participants.user_id`, `boulders.created_by`,
  `feedback.user_id`. results-FKs (`session_id`, `boulder_id`, `participant_id`) sind drei unabhängige Einzel-FKs.
- **Indizes:** `idx_participants_session`, `idx_boulders_session`, `idx_results_session`, `idx_feedback_created`,
  `idx_gym_boulders_gym_active` (partiell), `idx_gym_ticks_user`, `idx_boulders_gym_boulder`,
  `idx_participants_user`. Ohne Index: `results.participant_id`, `sessions.host_id`, `boulders.created_by`,
  `feedback.user_id`.
- **Realtime (`replica identity full`):** participants, boulders, results, sessions (0001), gym_boulders (0015).
  Nicht: feedback, gym_ticks, gyms, app_config.
- **Erneut-ausführen-Fallen:** 0001 (nicht idempotent), 0004/0008/0019 (Rescale zurück), 0007 (delete_feedback
  zurück auf Klartext-Vergleich), 0012 (Cleanup ohne `left_at`), 0015/0019 (CHECKs zurück). Siehe DB-13.

## 3. Funde

Übersicht: **hoch 1 · mittel 2 · niedrig 11 · Hinweis 5** (19 Funde).

### DB-01 · hoch · Sicherheit – Frei setzbares `boulders.image_path` lässt das Cleanup fremde Fotos und den Foto-Bestand der Hallenkarte löschen

- **Ort:** `supabase/migrations/0002_boulder_images.sql:13`; `0001_init.sql:180-182` (insert), `0009_boulders_member_edit.sql:10-13`
  (update); `0023_leave_and_end.sql:174,187-195`; `supabase/functions/cleanup-stale-sessions/index.ts:32-36,53-55`;
  Lesbarkeit der Zielpfade `0001_init.sql:178-179`, `0015_gym_map.sql:170-171`.
- **Beleg:**
  ```sql
  -- 0023:187-191  (sammelt ungeprüft jeden Pfad der zu löschenden Sessions)
  select array_agg(b.image_path) into v_paths
  from public.boulders b where b.session_id = any(v_ids) and b.image_path is not null;
  ```
  ```ts
  // index.ts:55 – service_role-Client, umgeht die Storage-RLS (0002:39-45 „nur eigener Ordner“)
  const { error: rmError } = await supabase.storage.from(BUCKET).remove(batch)
  ```
  `image_path` hat keinen CHECK, keinen Trigger, keine Spaltenrechte; `boulders_insert` prüft nur `created_by` und
  Mitgliedschaft. Karten-Fotos liegen im selben Bucket (`GymMap.tsx:492` → `uploadBoulderImage`).
- **Fehlerszenario:** Ein beliebiger anonymer Nutzer liest alle `gym_boulders.image_path` (select `using (true)`),
  legt eine eigene Session an, tritt bei, fügt per REST-Bulk-Insert je Karten-Foto einen Boulder mit
  `image_path = '<admin-uid>/<uuid>.jpg'` ein und verlässt die Session (`left_at`). Nach > 1 h gilt sie als „leer“
  (0023:174); der nächste Cron-Lauf löscht die Session und die Edge Function entfernt **alle fremden Pfade
  endgültig** aus dem Bucket. Ohne Backup ist der Foto-Bestand des Hallen-Katalogs weg; dasselbe gilt für Fotos
  beliebiger fremder Sessions. Variante: ein Mitglied biegt per Update (0009) das `image_path` eines bestehenden
  Boulders um – das Foto verschwindet beim Aufräumen dieser Session. Nebeneffekt auch ohne Angreifer: es gibt
  keinen Abgleich auf noch anderweitig referenzierte Pfade. Kein Vertraulichkeitsbruch, aber unumkehrbarer
  Datenverlust; Schutz aus 0017:8-13 („übernommene Boulder tragen `image_path = null`“) hängt allein am ehrlichen Client.
- **Vorschlag:** (1) `before insert or update`-Trigger auf `boulders`: `image_path` nur null, unverändert oder mit
  Präfix `auth.uid()::text || '/'`. (2) `cleanup_stale_sessions` gibt nur Pfade zurück, die nach dem Löschen von
  keiner `boulders`- oder `gym_boulders`-Zeile mehr referenziert werden (nötig auch, weil der Trigger bereits
  vorhandene Zeilen nicht heilt; eine Bindung an `created_by` wäre falsch, da per 0009 ein anderes Mitglied das
  Foto ersetzt haben kann). (3) Bis dahin den Cron-Job pausieren. Optional: Katalog-Fotos in eigenen Bucket/Präfix.
- **Aufwand:** S · **Konfidenz:** hoch (2/2 Skeptiker bestätigt; live nur prüfen, dass Cron und Edge Function wie im Repo laufen) · **braucht Migration:** ja

### DB-02 · mittel · Sicherheit – Bucket `boulder-images` ohne Größen-/Typgrenze und ohne Aufräumen unreferenzierter Uploads

- **Ort:** `supabase/migrations/0002_boulder_images.sql:20-22,31-37`; Client-Begrenzung nur `src/lib/images.ts:93-95`.
- **Beleg:** `insert into storage.buckets (id, name, public) values ('boulder-images', 'boulder-images', true)` – kein
  `file_size_limit`, keine `allowed_mime_types`; Insert-Policy prüft nur `(storage.foldername(name))[1] = auth.uid()::text`.
- **Fehlerszenario:** Ein anonymer Nutzer lädt über die Storage-API direkt beliebige Dateien (beliebige Größe bis
  zum Projekt-Limit, beliebiger Typ) nach `boulder-images/<eigene-uid>/…`; sie sind dauerhaft öffentlich unter
  `/storage/v1/object/public/…` abrufbar. Weil keine `boulders`-Zeile darauf zeigt, findet das Cleanup sie nie.
  Mit mehreren anonymen uids füllt das die Speicher-Quota (danach scheitern alle Foto-Uploads der App) und
  erzeugt Speicher-/Egress-Kosten; der Bucket wird zum Gratis-Hoster. Auch ehrliche Clients hinterlassen Waisen
  (Upload ok, `addBoulder` scheitert).
- **Vorschlag:** In einer Migration `update storage.buckets set file_size_limit = 2097152, allowed_mime_types =
  array['image/jpeg'] where id = 'boulder-images';`, Insert-Policy um `storage.extension(name) = 'jpg'` ergänzen;
  zusätzlich unreferenzierte Objekte (weder in `boulders` noch `gym_boulders`) nach X Tagen im Cleanup löschen.
  Vorher live prüfen, ob im Dashboard bereits Limits gesetzt sind.
- **Aufwand:** S · **Konfidenz:** mittel (Repo-Lage sicher; Dashboard-Limits unbekannt → live prüfen) · **braucht Migration:** ja

### DB-03 · mittel · Sicherheit – Beitritt ohne Code und gewachsene Mitgliedsrechte: jeder Fremde kann still beenden, wieder öffnen und Endstände ändern (verschärft #1)

- **Ort:** `0001_init.sql:167-168` (participants_insert), `0009_boulders_member_edit.sql:10-18`,
  `0011_shared_scoring.sql:17-28`, `0023_leave_and_end.sql:33,76-109,126-129`, `0024_difficulty_codes.sql:24-59`.
- **Beleg:** `create policy participants_insert … with check (user_id = auth.uid());` – kein Code-Nachweis;
  `shared_control boolean not null default true`; `can_control_session = is_session_host(sess) or (is_session_member(sess) and … shared_control)`;
  `set_session_end` setzt `ends_at = case when p_end then now() else null end` ohne weitere Prüfung.
- **Fehlerszenario:** Ein anonymer Fremder liest eine beliebige Session-ID (`sessions_select using (true)`, auch
  nicht-öffentliche), fügt sich direkt als Teilnehmer ein und ist sofort Vollmitglied. Seit dem alten Review kann er
  nicht nur löschen (#1, sichtbar), sondern **unsichtbar manipulieren**: (a) laufende Challenge per
  `rpc('set_session_end', …true)` beenden – alle Eingaben bekommen `BCEND`; (b) beendete wieder öffnen und bei
  `shared_scoring` fremde Ergebnisse überschreiben, danach wieder beenden; (c) im Multiplikator-Modus nach
  Spielende den Grad eines Boulders ändern – der definer-Rescale-Trigger skaliert die Punkte **aller** Spieler um,
  die Ende-Sperre lässt reine Punkte-Updates durch (0023:126-129); (d) Boulder nach Spielende löschen – Cascade
  entfernt alle Ergebnisse dazu. Es gibt kein Änderungsprotokoll. Endstände abgeschlossener Challenges sind damit
  nicht verlässlich. (Skeptiker stufte „niedrig“ ein, weil Löschen ohnehin geht; hier „mittel“, weil die
  Manipulation im Gegensatz zum Löschen keine Spur hinterlässt.)
- **Vorschlag:** Beitritt nur über `security definer`-RPC `join_session(p_code, p_name)` mit Code-Prüfung,
  direkte Inserts auf `participants` sperren (wirkt voll erst zusammen mit #3: `join_code` nicht mehr per select
  lesbar). Wieder-Öffnen auf den Host beschränken oder `shared_control` default `false`. Im Rescale-Trigger nach
  Spielende nicht umskalieren (bzw. Grad-Änderung nach Ende ablehnen).
- **Aufwand:** M · **Konfidenz:** hoch · **braucht Migration:** ja

### DB-04 · niedrig · Korrektheit – Spielende-Sperre über Umhängen von `results.session_id` umgehbar; results-FKs nicht session-konsistent (berührt #2)

- **Ort:** `0023_leave_and_end.sql:115-133`; `0011_shared_scoring.sql:40-52`; `0001_init.sql:46-56`.
- **Beleg:** `if public.is_session_open(new.session_id) then return new; end if;` – geprüft wird nur `new.session_id`,
  und Updates ohne Änderung an status/attempts gehen immer durch (0023:126-129). results hat drei unabhängige FKs.
- **Fehlerszenario:** Spieler X hat in der beendeten Challenge S1 das Ergebnis R (`fail`). Schritt 1:
  `PATCH results?id=eq.R {session_id: S2, status: 'top', attempts: 1}` mit S2 = beliebige offene Session (lesbar,
  keine Mitgliedschaft nötig) – RLS über `owns_participant`, Trigger sieht S2 offen. Schritt 2:
  `PATCH {session_id: S1}` – status/attempts unverändert, also erlaubt. Endstand von S1 nachträglich geändert;
  analog lassen sich nach Spielende neue Ergebnisse anlegen. Außerdem sind Zeilen mit `session_id` einer fremden
  Session V und Boulder/Teilnehmer aus anderer Session einfügbar: Rangliste von V ignoriert sie, sie lösen aber
  Realtime-Reloads aus und verlängern über `updated_at` die Cleanup-Frist von V.
- **Vorschlag:** `before insert or update`-Trigger auf results: `new.session_id := (select session_id from boulders
  where id = new.boulder_id)`, Teilnehmer-Session prüfen, Änderungen an `session_id/boulder_id/participant_id` bei
  UPDATE ablehnen, Ende-Prüfung auf `old.session_id` **und** `new.session_id`. Alternativ zusammengesetzte FKs
  `(boulder_id, session_id) → boulders(id, session_id)` und `(participant_id, session_id) → participants(id, session_id)`.
- **Aufwand:** M · **Konfidenz:** hoch · **braucht Migration:** ja

### DB-05 · niedrig · Robustheit – Client-gesetzte Zeitstempel machen Sessions dauerhaft immun gegen das Cleanup

- **Ort:** `0001_init.sql:19,156-159` (`created_at … default now()`, Policies prüfen nur `host_id`);
  `0023_leave_and_end.sql:170-181`; `src/lib/api.ts:124` (Lobby sortiert `created_at desc`).
- **Beleg:** alle drei Cleanup-Kriterien hängen an `s.created_at` bzw. `greatest(s.created_at, …)`; kein Trigger
  setzt/fixiert Zeitstempel (`trg_results_touch` nur `before update`).
- **Fehlerszenario:** Ein anonymer Nutzer legt per REST eine Session mit `created_at = '9999-12-31'` und
  `is_public = true` an (oder setzt es später als Host per PATCH). Kein Kriterium greift mehr: Session, Boulder,
  Ergebnisse und Fotos werden nie aufgeräumt, und die Session steht dauerhaft oben in „Laufende Sessions“.
  Zukünftige `participants.joined_at`, `boulders.created_at` oder `results.updated_at` (beim Insert) hebeln nur das
  14-Tage-Kriterium aus. Abhilfe heute nur manuell (jemand tritt bei und löscht, #1).
- **Vorschlag:** `before insert`-Trigger setzen `created_at/joined_at/updated_at := now()`, `before update` hält sie
  fest; im Cleanup `least(x, now())` verwenden und `created_at > now() + interval '1 day'` als verdächtig werten.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** ja

### DB-06 · niedrig · Robustheit – Keine Längengrenzen auf Texten (Lobby/Sessions aller Nutzer aufblähbar)

- **Ort:** `0001_init.sql:11-12,29-30,40`; `0006_feedback.sql:13-14`.
- **Beleg:** `name text not null default 'Boulder-Challenge'`, `display_name text`, `color text`, `message text not null`
  – in keiner Migration `char_length`/`varchar`, keine Trigger auf sessions/participants/feedback.
- **Fehlerszenario:** Ein anonymer Nutzer legt eine öffentliche Session mit mehreren MB `name` an und benennt sie
  wiederholt um; jeder Update auf `sessions` löst bei allen Startseiten-Clients über den ungefilterten Channel ein
  Neuladen aller öffentlichen Sessions aus. Ohne Code kann er in jede Session einen Teilnehmer mit riesigem
  `display_name` einfügen (vgl. DB-03) und damit Session-Ansicht und Rangliste aufblähen; dasselbe für
  `feedback`. Das Feedback-Rate-Limit ist bekannt (#7), die fehlende **Größengrenze** nicht. Ebenso fehlt jede
  **Mengenbegrenzung** je anonymem Nutzer für Sessions, Teilnehmer-Zeilen und Boulder: viele normal große öffentliche
  Sessions blähen die Lobby genauso auf (Skript mit wechselnden anonymen uids; nur die Auth-Rate-Limits der Plattform bremsen).
- **Vorschlag:** Neue Migration mit CHECKs als `not valid` + `validate constraint`: `sessions.name` ≤ 80,
  `participants.display_name` ≤ 40, `boulders.color` ≤ 32, `boulders.image_path` ≤ 200, `sessions.join_code` ≤ 12,
  `feedback.name` ≤ 60, `feedback.message` ≤ 4000. Gegen Masse: `limit()` in `listPublicSessions`, optional ein
  Insert-Trigger, der z.B. > 20 Sessions je `host_id` und Tag ablehnt.
- **Aufwand:** S · **Konfidenz:** hoch (genaue Body-Grenze des API-Gateways live prüfen) · **braucht Migration:** ja

### DB-07 · niedrig · Robustheit – Fotos gelöschter/geänderter Boulder und Sessions bleiben dauerhaft öffentlich

- **Ort:** `0002_boulder_images.sql:39-45`; `src/lib/images.ts:107-113`; `src/lib/api.ts:161-171,681-688`;
  `src/routes/GymMap.tsx:515-518`.
- **Beleg:** Storage-Delete nur `(storage.foldername(name))[1] = auth.uid()::text`; `deleteSession` löscht nur die
  sessions-Zeile (Cascade), `cleanup_stale_sessions` liest Pfade nur aus noch existierenden `boulders`.
- **Fehlerszenario:** (a) Ein Mitglied löscht über „Challenge löschen“ eine Session – die Pfade aller Fotos sind
  danach nirgends mehr verzeichnet und bleiben öffentlich, auch die des Löschenden. (b) Mitglied B ersetzt/entfernt
  das Foto eines von A angelegten Boulders (0009 erlaubt das) – `remove()` scheitert an der Storage-Policy, der
  Fehler wird verworfen, die UI meldet Erfolg. (c) Katalog-Boulder wird von einem anderen Gerät gelöscht/umfotografiert –
  altes Foto bleibt. Kein Angreifer nötig; im Code als „unkritisch“ kommentiert, in CLAUDE.md nicht.
- **Vorschlag:** Storage-Löschung serverseitig bündeln: `after delete` / `after update of image_path`-Trigger auf
  `boulders` und `gym_boulders` schreiben Pfade in eine Outbox (siehe DB-08), die die Edge Function mit
  `service_role` abarbeitet – mit dem Referenz-Abgleich aus DB-01.
- **Aufwand:** M · **Konfidenz:** hoch · **braucht Migration:** ja

### DB-08 · niedrig · Robustheit – Edge Function löscht Storage erst nach DB-Commit, ohne Wiederholung

- **Ort:** `supabase/functions/cleanup-stale-sessions/index.ts:39-60`; `0023_leave_and_end.sql:187-195`.
- **Beleg:** `if (rmError) { storageErrors += batch.length; console.error(…) }` – Antwort trotzdem 200; Pfade
  existieren nach dem RPC nur noch im Speicher der Function.
- **Fehlerszenario:** Der nächtliche Lauf löscht N Sessions (committed), dann schlägt `storage.remove` für einen
  Batch fehl oder die Function läuft beim sequenziellen Abarbeiten ins Laufzeitlimit. Die betroffenen Fotos bleiben
  für immer öffentlich, kein Folgelauf findet sie; sichtbar nur im Log.
- **Vorschlag:** Outbox-Tabelle `storage_deletions(path, created_at)`, die `cleanup_stale_sessions` in derselben
  Transaktion füllt; die Function arbeitet sie batchweise ab und löscht nur erfolgreich entfernte Einträge.
- **Aufwand:** M · **Konfidenz:** hoch · **braucht Migration:** ja

### DB-09 · niedrig · Korrektheit – Spaltenoffene Updates: Boulder wandern zwischen Sessions, Host kann fremde uids einschleusen, hartes Teilnehmer-Löschen umgeht „Verlassen behält Ergebnisse“

- **Ort:** `0009_boulders_member_edit.sql:10-13`; `0001_init.sql:169-175`; `0001_init.sql:50`.
- **Beleg:** `boulders_update … using (is_session_member(session_id)) with check (is_session_member(session_id))`;
  `participants_update … with check (user_id = auth.uid() or public.is_session_host(session_id))`;
  `participants_delete … using (user_id = auth.uid() or public.is_session_host(session_id))` + `on delete cascade` auf results.
- **Fehlerszenario:** Ein Mitglied zweier Sessions setzt `boulders.session_id` um – der Boulder (inkl. `week_bonus`)
  wandert, seine Ergebnisse behalten die alte `session_id`; `created_by/created_at` sind frei überschreibbar. Ein Host
  setzt `participants.user_id` einer Zeile seiner Session auf eine fremde existierende uid – die Session erscheint in
  deren „Meine Challenges“. Ein Host (oder jeder für die eigene Zeile) löscht eine Teilnehmer-Zeile hart – per
  Cascade verschwinden alle Ergebnisse, entgegen dem Modell aus 0023.
- **Vorschlag:** Ein `before update`-Trigger je Tabelle, der `session_id`, `created_by`, `created_at`, `user_id`,
  `seq` (außerhalb `reorder_boulders`) unveränderlich hält – oder Spalten-GRANTs (UPDATE nur auf
  `difficulty, color, image_path` bzw. `display_name, left_at`); `participants_delete` für den Host auf `left_at`-Setzen umstellen.
- **Aufwand:** M · **Konfidenz:** hoch · **braucht Migration:** ja

### DB-10 · niedrig · Robustheit – Keine Wertebereiche für `seq`, `points`, `attempts`, Punkteregeln: Überläufe blockieren Funktionen

- **Ort:** `0001_init.sql:14-16,38,52-53,71-74`; `0014_boulder_reorder.sql:51-53`; `0024_difficulty_codes.sql:50-53`.
- **Beleg:** `select coalesce(max(seq), 0) + 1 into new.seq` · `set seq = seq + 1000000` · `set points = points / old_f * new_f` (alles `int`).
- **Fehlerszenario:** Ein Mitglied setzt per PATCH `boulders.seq = 2147483647` – jeder weitere Boulder-Insert der
  Session und jedes Umsortieren scheitert mit 22003 (integer out of range). Mit `points ≈ 2e9` (frei setzbar, #2)
  läuft der Rescale-Trigger über, jede Grad-Änderung des Boulders wird zurückgerollt. Die Ganzzahl-Division schneidet
  ab, wenn `points` kein Vielfaches von `old_f` ist (z.B. nach Verschieben eines Boulders aus einer klassischen
  Session, DB-09). `attempts < 0`, negative `attempt_cost` sind möglich.
- **Vorschlag:** CHECKs (`not valid` + validate): `seq between 1 and 100000`, `attempts between 0 and 999`,
  `points between -100000 and 100000`, `flash_points/top_points between 0 and 10000`, `attempt_cost between 0 and 1000`;
  Rescale in `bigint` rechnen; Phase 1 von `reorder_boulders` als `seq = -seq`.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** ja

### DB-11 · niedrig · Performance – bcrypt-Passwort-RPCs ohne Fehlversuchsbremse als CPU-Hebel

- **Ort:** `0016_gym_admin.sql:27-38,57-68,216-235`; `0020_boulder_of_week.sql:43`; `0010_feedback_admin_hash.sql:28`.
- **Beleg:** `crypt(p_key, c.value) = c.value` bei jedem Aufruf von sechs Lageplan-RPCs und `delete_feedback`;
  aufrufbar für jeden `authenticated`.
- **Fehlerszenario:** Ein anonymer Nutzer feuert parallel Tausende `verify_gym_admin_key`-Aufrufe; jeder kostet einen
  vollen bcrypt-Lauf (bei Kosten 10 grob geschätzt zweistellige Millisekunden CPU, nicht gemessen) auf der kleinen Supabase-Instanz – die DB-CPU ist ausgelastet, die
  App wird für alle träge. Brute-Force selbst ist bei langem Zufallspasswort aussichtslos; „kein Rate-Limit“ ist in
  0016:14-16 als akzeptiert dokumentiert, der **CPU-Effekt** nicht.
- **Vorschlag:** Einfache Fehlversuchszählung in `app_config`/eigener Tabelle (z.B. > 20 Fehlversuche/Minute ⇒ sofort
  ablehnen ohne `crypt`) oder Prüfung in eine Edge Function mit Rate-Limit verlagern.
- **Aufwand:** M · **Konfidenz:** mittel (Kostenstufe des Live-Hashes unbekannt) · **braucht Migration:** ja

### DB-12 · niedrig · Sicherheit – Objektliste des Buckets für jeden abrufbar

- **Ort:** `0002_boulder_images.sql:26-29`.
- **Beleg:** `create policy "boulder_images_read" on storage.objects for select to public using (bucket_id = 'boulder-images');`
- **Fehlerszenario:** Jeder, auch ohne Anmeldung, ruft `storage.from('boulder-images').list('')` auf und erhält alle
  uid-Ordner und Dateinamen – auch Fotos, die zu keiner Zeile mehr gehören (DB-07/DB-08: „gelöschte“ Fotos bleiben
  auffindbar). Mehrwert gegenüber #3 begrenzt, da aktive Pfade ohnehin lesbar sind.
- **Vorschlag:** Select-Policy entfernen – öffentliche URLs funktionieren bei `public`-Buckets ohne sie; vorher live testen.
- **Aufwand:** S · **Konfidenz:** mittel (Storage-Verhalten live prüfen) · **braucht Migration:** ja

### DB-13 · niedrig · Doku – 0004 und 0007 nennen sich „Idempotent“, setzen beim erneuten Lauf aber überholte Fassungen ein

- **Ort:** `0004_boulder_points_rescale.sql:2,29-30`; `0007_feedback_admin.sql:2,30-33`; `0023_leave_and_end.sql:28`; `0024_difficulty_codes.sql:20-21`.
- **Beleg:** 0004 `old_f := case when old.difficulty is not null and old.difficulty > 0 then old.difficulty …` (kennt 11/12 nicht);
  0007 `if p_key is null or p_key <> coalesce((select value …` (Klartext-Vergleich).
- **Fehlerszenario:** Jemand führt beim Nachziehen „idempotente“ Migrationen erneut aus: 0004 ersetzt den Rescale-Trigger –
  „?“/„!“ (Codes 11/12) skalieren mit Faktor 11/12 statt 4/6, Punkte verschieben sich still; 0007 setzt
  `delete_feedback` auf Klartext-Vergleich gegen den bcrypt-Hash zurück – Löschen geht nie mehr (fail-closed). CLAUDE.md
  warnt vor 0001/0008/0012/0015/0019, nicht vor 0004/0007; die Warnungen stehen nur in CLAUDE.md, nicht in den überholten Dateien selbst.
- **Vorschlag:** Kopf von 0004, 0007, 0008, 0012, 0015, 0019 um „ÜBERHOLT durch 00xx – nicht erneut ausführen“ ergänzen;
  CLAUDE.md Schritt 5 und 8 ergänzen; optional Guard (`raise exception`, wenn der Merker der Nachfolger-Migration existiert).
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein

### DB-14 · niedrig · Wartbarkeit – FKs auf `auth.users` ohne `on delete` blockieren künftiges Aufräumen anonymer Nutzer; fehlende FK-Indizes

- **Ort:** `0001_init.sql:13,28,41,50,58-60`; `0006_feedback.sql:12`.
- **Beleg:** `host_id uuid not null references auth.users (id)` (analog `participants.user_id`, `boulders.created_by`, `feedback.user_id`).
- **Fehlerszenario:** Sobald das (bewusst offene) Aufräumen verwaister anonymer `auth.users` gebaut oder im Dashboard
  ein Nutzer gelöscht wird, scheitert das mit 23503 für jeden, der je Feedback schrieb oder in einer lebenden Session
  steht; ein Massen-Delete bricht komplett ab. Der Cascade `participants → results` scannt mangels Index auf
  `results.participant_id` die ganze Tabelle (heute unkritisch).
- **Vorschlag:** Vor dem User-Cleanup: `feedback.user_id`/`boulders.created_by`/`sessions.host_id` → `on delete set null`
  (nullable), `participants.user_id` → `cascade` oder `set null`; Indizes `results(participant_id)`, `sessions(host_id)`,
  `boulders(created_by)`, `feedback(user_id)`. Die Katalog-Tabellen machen es bereits richtig.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** ja

### DB-15 · Hinweis · Sicherheit – `is_session_host` ignoriert `left_at`

- **Ort:** `0001_init.sql:104-115`; `0023_leave_and_end.sql:5-11,36-60,83`.
- **Beleg:** `where s.id = sess and s.host_id = auth.uid()` – nur `is_session_member`/`owns_participant` wurden in 0023 auf aktive Teilnehmer umgestellt.
- **Fehlerszenario:** Der Host verlässt die Challenge, behält aber alle Host-Rechte (fremde Ergebnisse schreiben,
  `set_result_points`, `reorder_boulders`, Teilnehmer ändern/löschen, beenden/öffnen auch bei `shared_control = false`).
  Umgekehrt kann bei `shared_control = false` nach Austritt des Hosts kein Verbliebener mehr steuern. Keine
  Sicherheitsgrenze (jeder kann sofort wieder beitreten), aber Widerspruch zum Kommentar „Verlassen entzieht Rechte“.
- **Vorschlag:** Entscheiden und dokumentieren; falls gewollt: `is_session_host` an eine aktive participants-Zeile binden.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** ja (falls geändert)

### DB-16 · Hinweis · Korrektheit – Wochen-Bonus innerhalb einer Session vervielfachbar

- **Ort:** `0020_boulder_of_week.sql:85-94`; `0017_boulder_gym_link.sql:27-28`; `0009_boulders_member_edit.sql:10-13`.
- **Beleg:** Update hält `new.week_bonus := old.week_bonus`, `gym_boulder_id` bleibt aber änderbar; Unique-Index nur `where gym_boulder_id is not null`.
- **Fehlerszenario:** Mitglied setzt `gym_boulder_id = null` am übernommenen Wochen-Boulder (Bonus bleibt), übernimmt
  denselben Karten-Boulder erneut (neuer Bonus) – beliebig oft wiederholbar. Kaum Zusatzschaden gegenüber #2, verletzt aber
  die Invariante „ein Schnappschuss pro Session“.
- **Vorschlag:** `gym_boulder_id` im Update-Trigger unveränderlich machen (außer durch `on delete set null`) – fällt mit DB-09 ab.
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** ja

### DB-17 · Hinweis · Wartbarkeit – Rechte- und search_path-Hygiene

- **Ort:** `0001_init.sql:66-93,104-141`; `0011_shared_scoring.sql:17-28`; `0023_leave_and_end.sql:63-88`; `0010_feedback_admin_hash.sql:36-37,45`.
- **Beleg:** `revoke execute on function public.delete_feedback(uuid, text) from public;` (nicht `anon`, anders als alle
  Gym-RPCs); Helper ohne `revoke`; `set_boulder_seq`/`touch_updated_at` ohne `set search_path`; Anleitung `gen_salt('bf')` (Kosten 6) vs. 0016 `gen_salt('bf', 10)`.
- **Fehlerszenario:** Kein ausnutzbarer Schaden: Helper liefern nur Booleans über lesbare Daten; Invoker-Funktionen sind
  schema-qualifiziert; ob `anon` `delete_feedback` aufrufen darf, hängt von Supabase-Default-Privileges ab. Supabase-Linter
  meldet „function_search_path_mutable“. Ein geleakter Feedback-Hash wäre mit Kosten 6 deutlich schneller zu knacken.
- **Vorschlag:** Kleine Migration: Helper `revoke … from anon` (**nicht** from authenticated – die Policies brauchen sie),
  `delete_feedback` zusätzlich `from anon`, `set search_path = public` an den beiden Trigger-Funktionen, Anleitung auf `gen_salt('bf', 10)` vereinheitlichen.
- **Aufwand:** S · **Konfidenz:** mittel (Default-Privileges live prüfen) · **braucht Migration:** ja

### DB-18 · Hinweis · Sicherheit – `user_id` global lesbar: ein Gerät lässt sich über Sessions und Feedback hinweg verfolgen

- **Ort:** `0001_init.sql:165-166,192-193,206-230`; `0006_feedback.sql:28-30`.
- **Beleg:** `participants_select … using (true)`, `feedback_select … using (true)` liefern `user_id`.
- **Fehlerszenario:** Wer die REST-API abfragt, verknüpft über die anonyme uid alle Sessions, Spielnamen, Spielzeiten,
  Ergebnisse und Feedback-Texte eines Geräts zu einem Profil – genau die Korrelation, die 0015 für `gym_ticks` bewusst
  ausschließt. Realtime liefert nichts darüber hinaus.
- **Vorschlag:** Bei der Lösung von #3 mitdenken: `user_id` per Spaltenrechte oder View aus den öffentlichen Selects nehmen.
- **Aufwand:** M · **Konfidenz:** hoch · **braucht Migration:** ja

### DB-19 · Hinweis · Sicherheit – Secret-Vergleich der Edge Function nicht konstantzeitig

- **Ort:** `supabase/functions/cleanup-stale-sessions/index.ts:23-25`.
- **Beleg:** `if (!expected || provided !== expected) {`
- **Fehlerszenario:** Theoretisch Timing-Angriff auf die öffentlich erreichbare Function (Verify JWT aus); bei langem
  Zufallssecret und Netz-Jitter praktisch nicht durchführbar, Wirkung nur ein vorgezogenes Cleanup (mit DB-01 aber relevant).
- **Vorschlag:** Konstantzeitig vergleichen (z.B. SHA-256 beider Werte + `crypto.subtle.timingSafeEqual` bzw. byteweiser XOR-Vergleich).
- **Aufwand:** S · **Konfidenz:** hoch · **braucht Migration:** nein

## 4. Bekannte Punkte – Status

| Punkt | Status | Kommentar |
|---|---|---|
| CODE_REVIEW #1 – jedes Mitglied darf die Session löschen | **noch zutreffend, verschärft** | `sessions_delete` unverändert (0001:161-162). Mitgliedschaft braucht keinen Code (`participants_insert`); seit 0009/0011/0023 bringt Mitgliedschaft zusätzlich stille Manipulationsrechte → neuer Fund **DB-03**. Die „Voraussetzung entschärft (1.8.0)“ gilt nur teilweise: 0013 hat eine öffentliche Lobby wieder eingeführt (opt-in `is_public`). |
| CODE_REVIEW #2 – Punkte client-berechnet, ungeprüft | **noch zutreffend** | `set_result_points` (0022) ist sauber host-gebunden. Neu daneben: die Spielende-Sperre lässt reine Punkte-Updates bewusst durch und ist zusätzlich über `session_id` umgehbar → **DB-04**; Überlauf-Wirkung frei setzbarer Punkte → **DB-10**. |
| CODE_REVIEW #3 – `sessions_select using(true)`, alle `join_code`s lesbar | **noch zutreffend; UI-Status überholt** | RLS unverändert. Der Status „UI-seitig erledigt (1.8.0)“ gilt nicht mehr: 0013 bringt die Lobby als opt-in zurück, und `listPublicSessions` (`src/lib/api.ts:115-118`) lädt `select('*', …)` – also auch den `join_code` öffentlicher Sessions – in jeden Client. Die offene Lesbarkeit aller Tabellen (inkl. `gym_boulders.image_path`) liefert die Zielpfade für **DB-01** und die Profilbildung in **DB-18**. Ein Code-Check beim Beitritt (DB-03) wirkt erst, wenn #3 geschlossen ist. |
| CODE_REVIEW #7 – Feedback öffentlich lesbar, kein Rate-Limit | **noch zutreffend** (Klartext erledigt) | bcrypt seit 0010. Neu daneben: fehlende Längengrenze (**DB-06**), bcrypt-Kosten 6 in der Anleitung und anon-Recht (**DB-17**), CPU-Effekt der Passwort-RPCs (**DB-11**). |
| Bewusst: keine Sperr-Trigger auf `boulders` nach Spielende | noch zutreffend | Wirkt jetzt mit Rescale zusammen: Grad-Änderung nach Ende skaliert alle Punkte um (Teil von DB-03). |
| Bewusst: anonyme `auth.users` wachsen | noch zutreffend | Die künftige Behebung wird durch die FKs ohne `on delete` blockiert (**DB-14**). |
| Bewusst: jeder Teilnehmer darf jeden Boulder bearbeiten/löschen (0009) | noch zutreffend | Recht an sich gewollt; die Spaltenoffenheit (session_id, seq, gym_boulder_id, image_path) ist es nicht dokumentiert → DB-01, DB-09, DB-10, DB-16. |
| Bewusst: keine DELETE-Policy für results, keine Gäste bei shared_scoring | noch zutreffend | Indirekt umgangen über hartes `participants_delete` (Cascade) – DB-09. |
| Bewusst: 0001 nicht idempotent, 0008/0012/0015/0019 nicht erneut ausführen | noch zutreffend | Liste unvollständig (0004, 0007) → **DB-13**. |

## 5. Widerlegte Funde

- **0024: neuer CHECK `boulders_difficulty_check` auf zuvor unbeschränkter Spalte könnte die Migration halb anwenden oder Altwerte blockieren** –
  widerlegt: ein Scheitern von `add constraint` wäre laut und einmalig (Rollout-Risiko, kein bleibender Defekt); 1.29.0
  samt Migration ist laut Git ausgerollt. Der Restpunkt (Server-Faktor für Codes 9/10 = 9/10, Client = 1) ist im
  Endstand unerreichbar, weil derselbe CHECK 9/10 verbietet. Optional live prüfen, dass der Constraint existiert.
- Teilbehauptung zu DB-01 „Angriff braucht rückdatiertes `created_at`“ – unzutreffend bzw. unnötig: das Kriterium „leer seit > 1 h“ reicht.
- Teilbehauptung zu DB-13 „nur 0008 und 0012 stehen auf der Warnliste“ – falsch: CLAUDE.md warnt bei 0001, 0008, 0012, 0015, 0019.
- Teilbehauptung zu DB-14 „`participants.user_id` ohne Index“ – falsch: `idx_participants_user` (0017:33).

## 6. Außerhalb der Bahn

- `createSession` (`src/lib/api.ts:94-98`): das Zurückrollen per `delete` nach gescheitertem Host-Beitritt trifft per RLS 0 Zeilen (Host ist noch kein Mitglied, `sessions_delete` verlangt `is_session_member`) – scheitert still; das Cleanup räumt nach 1 h. (Bahn 2)
- `deleteBoulderImage` (`src/lib/images.ts:107-113`) wertet `{ error }` von supabase-js nie aus; das `try/catch` fängt RLS-Ablehnungen nicht. (Bahn 2)
- `Home.tsx:42-43` abonniert `sessions` ungefiltert und lädt bei jeder Änderung jeder Session alle öffentlichen Sessions ohne `limit()` neu (`api.ts:116-124`). (Bahn 2/3)
- `recomputeSessionResults` (`src/lib/api.ts:229-240`) gibt nach zwei Versuchen still auf; Punkte können teilweise auf alten Regeln stehen bleiben. (Bahn 2)
- Kommentar `src/lib/api.ts:159` („nur Host“) widerspricht `sessions_delete` (jedes Mitglied). (Bahn 2)
- `src/lib/difficulty.ts:51-52` behauptet „genau wie der Rescale-Trigger“ – für die reservierten Codes 9/10 stimmt das nicht (unerreichbar wegen CHECK). (Bahn 2)
- Mögliche Typen-Drift `src/types.ts` zu Grad-Codes/Spalten (unverifiziert). (Bahn 2)
