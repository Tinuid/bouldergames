-- Probe zu 0026_host_rights.sql – ändert NICHTS dauerhaft.
--
-- Gebrauch: in EINEM Aufruf (SQL-Editor oder MCP execute_sql) ausführen:
--   set local lock_timeout = '3s';      -- ganz vorn, VOR dem Migrationstext
--   <Inhalt von 0026_host_rights.sql>
--   <diese Datei>
-- Der gemeinsame Lauf hält Exklusiv-Sperren auf sessions, boulders und results; ohne Timeout
-- würde er bei einer langen Sperre die App blockieren, statt abzubrechen. Der Block endet immer
-- mit einer Exception, deren Text der Bericht ist – damit rollt Postgres die ganze Anfrage
-- zurück, auch die Migration selbst.
-- Danach prüfen, dass 0026 NICHT angekommen ist:
--   select count(*) from pg_proc where proname = 'host_has_left';                    -- erwartet 0
--   select count(*) from pg_trigger where tgname = 'trg_boulders_difficulty_locked'; -- erwartet 0
--
-- Die Fälle laufen als Rolle authenticated mit gesetzten JWT-Claims, also so wie PostgREST die
-- Anfragen der App ausführt; jeder Fall steht einzeln in begin … exception. Upserts sind so
-- nachgespielt, wie PostgREST sie schickt: insert … on conflict (…) do update set <alle
-- gesendeten Spalten> = excluded.<Spalte>, jeweils zweimal (Einfüge- und Konfliktpfad).
-- Abgelehnte UPDATE/DELETE per RLS werfen nicht, sie treffen 0 Zeilen – geprüft wird darum die
-- Zeilenzahl. Nutzt zwei vorhandene Einträge aus auth.users (die FKs verlangen echte Nutzer);
-- angelegte Testdaten verschwinden mit dem Rollback.
--
-- A = Host von S (Multiplikator-Modus, shared_control an), B = Mitspieler in S und Host von S2.

-- Wirkt für den Rest der Anfrage; die Migration davor braucht dieselbe Zeile ganz vorn.
set local lock_timeout = '3s';

do $probe$
declare
  report  text := '';
  v_users uuid[];
  v_a     uuid;
  v_b     uuid;
  v_ca    text;   -- Claims A
  v_cb    text;   -- Claims B
  v_s     uuid;   -- Session S (Host A)
  v_s2    uuid;   -- Session S2 (Host B)
  v_s3    uuid;   -- Rollback-Fall
  v_pa    uuid;
  v_pb    uuid;
  v_pb2   uuid;   -- B in S2
  v_b1    uuid;
  v_b2    uuid;
  v_b3    uuid;
  v_c1    uuid;   -- Boulder in S2
  v_rb    uuid;   -- Ergebnis B auf b1
  v_rf    uuid;   -- Ergebnis B auf b2 (fremde session_id geschickt)
  v_id    uuid;
  v_n     int;
  v_ts    timestamptz;
  v_left  timestamptz;
  v_txt   text;
  v_int   int;
  v_json  jsonb;
begin
  if not exists (select 1 from pg_proc where proname = 'host_has_left')
     or not exists (select 1 from pg_trigger where tgname = 'trg_boulders_difficulty_locked') then
    raise exception 'PROBE-BERICHT: 0026 ist in dieser Anfrage nicht eingespielt – Migration voranstellen.';
  end if;

  select array_agg(id) into v_users from (select id from auth.users order by created_at limit 2) u;
  if coalesce(array_length(v_users, 1), 0) < 2 then
    raise exception 'PROBE-BERICHT: weniger als zwei Nutzer in auth.users.';
  end if;
  v_a  := v_users[1];
  v_b  := v_users[2];
  v_ca := json_build_object('sub', v_a, 'role', 'authenticated')::text;
  v_cb := json_build_object('sub', v_b, 'role', 'authenticated')::text;

  -- ── Testdaten als Eigentümer (Client-Guards greifen hier nicht) ──────────
  insert into public.sessions (join_code, name, host_id, scoring_mode, shared_control)
  values ('PRB' || substr(md5(random()::text), 1, 6), 'Probe 0026', v_a, 'multiplier', true)
  returning id into v_s;
  insert into public.participants (session_id, user_id, display_name)
  values (v_s, v_a, 'Probe A') returning id into v_pa;
  insert into public.boulders (session_id, created_by, difficulty, color)
  values (v_s, v_a, 3, 'gelb') returning id into v_b1;
  insert into public.boulders (session_id, created_by, difficulty, color)
  values (v_s, v_a, 4, 'blau') returning id into v_b2;
  insert into public.boulders (session_id, created_by, difficulty, color)
  values (v_s, v_a, 2, 'rot') returning id into v_b3;

  insert into public.sessions (join_code, name, host_id)
  values ('PRB' || substr(md5(random()::text), 1, 6), 'Probe 0026 S2', v_b)
  returning id into v_s2;
  insert into public.participants (session_id, user_id, display_name)
  values (v_s2, v_b, 'Probe B2') returning id into v_pb2;
  insert into public.boulders (session_id, created_by, difficulty)
  values (v_s2, v_b, 2) returning id into v_c1;

  -- ── 1. Beitreten, verlassen, wieder beitreten (B in S) ──────────────────
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    insert into public.participants (session_id, user_id, display_name, left_at)
    values (v_s, v_b, 'Probe B', null)
    on conflict (session_id, user_id) do update
      set session_id = excluded.session_id, user_id = excluded.user_id,
          display_name = excluded.display_name, left_at = excluded.left_at
    returning id into v_pb;
    report := report || case when public.is_session_member(v_s)
      then E'\nOK   1a beitreten (Upsert, Einfügepfad)'
      else E'\nFEHL 1a beigetreten, aber nicht Mitglied' end;
  exception when others then
    report := report || E'\nFEHL 1a beitreten: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    update public.participants set left_at = now() where id = v_pb;
    get diagnostics v_n = row_count;
    report := report || case when v_n = 1 and not public.is_session_member(v_s)
      then E'\nOK   1b verlassen'
      else E'\nFEHL 1b verlassen traf ' || v_n || ' Zeilen bzw. noch Mitglied' end;
  exception when others then
    report := report || E'\nFEHL 1b verlassen: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    insert into public.participants (session_id, user_id, display_name, left_at)
    values (v_s, v_b, 'Probe B', null)
    on conflict (session_id, user_id) do update
      set session_id = excluded.session_id, user_id = excluded.user_id,
          display_name = excluded.display_name, left_at = excluded.left_at
    returning id into v_id;
    report := report || case when v_id = v_pb and public.is_session_member(v_s)
      then E'\nOK   1c wieder beitreten (Upsert, Konfliktpfad)'
      else E'\nFEHL 1c wieder beigetreten, aber nicht Mitglied oder neue Zeile' end;
  exception when others then
    report := report || E'\nFEHL 1c wieder beitreten: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  -- ── 2. Ergebnis speichern als Mitglied (B auf b1), zweimal ─────────────
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    insert into public.results (session_id, boulder_id, participant_id, status, attempts, points)
    values (v_s, v_b1, v_pb, 'top', 2, 60)
    on conflict (boulder_id, participant_id) do update
      set session_id = excluded.session_id, boulder_id = excluded.boulder_id,
          participant_id = excluded.participant_id, status = excluded.status,
          attempts = excluded.attempts, points = excluded.points
    returning id into v_rb;
    insert into public.results (session_id, boulder_id, participant_id, status, attempts, points)
    values (v_s, v_b1, v_pb, 'flash', 1, 90)
    on conflict (boulder_id, participant_id) do update
      set session_id = excluded.session_id, boulder_id = excluded.boulder_id,
          participant_id = excluded.participant_id, status = excluded.status,
          attempts = excluded.attempts, points = excluded.points
    returning id into v_id;
    select status into v_txt from public.results where id = v_rb;
    report := report || case when v_id = v_rb and v_txt = 'flash'
      then E'\nOK   2  Ergebnis speichern (Upsert, Einfüge- und Konfliktpfad)'
      else E'\nFEHL 2  Ergebnis speichern: Stand ' || coalesce(v_txt, '–') end;
  exception when others then
    report := report || E'\nFEHL 2  Ergebnis speichern: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  -- ── 2b. Host trägt für einen Mitspieler ein (b3, pB), zweimal ─────────
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_ca, true);
    insert into public.results (session_id, boulder_id, participant_id, status, attempts, points)
    values (v_s, v_b3, v_pb, 'top', 1, 50)
    on conflict (boulder_id, participant_id) do update
      set session_id = excluded.session_id, boulder_id = excluded.boulder_id,
          participant_id = excluded.participant_id, status = excluded.status,
          attempts = excluded.attempts, points = excluded.points;
    insert into public.results (session_id, boulder_id, participant_id, status, attempts, points)
    values (v_s, v_b3, v_pb, 'top', 2, 40)
    on conflict (boulder_id, participant_id) do update
      set session_id = excluded.session_id, boulder_id = excluded.boulder_id,
          participant_id = excluded.participant_id, status = excluded.status,
          attempts = excluded.attempts, points = excluded.points;
    select attempts into v_int from public.results where boulder_id = v_b3 and participant_id = v_pb;
    report := report || case when v_int = 2
      then E'\nOK   2b Host trägt für Mitspieler ein (beide Upsert-Pfade)'
      else E'\nFEHL 2b Host-Eintrag für Mitspieler: Stand ' || coalesce(v_int::text, '–') end;
  exception when others then
    report := report || E'\nFEHL 2b Host trägt für Mitspieler ein: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  -- ── 2c. Mitspieler trägt bei shared_scoring für andere ein (b3, pA) ────
  update public.sessions set shared_scoring = true where id = v_s;
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    insert into public.results (session_id, boulder_id, participant_id, status, attempts, points)
    values (v_s, v_b3, v_pa, 'flash', 1, 60)
    on conflict (boulder_id, participant_id) do update
      set session_id = excluded.session_id, boulder_id = excluded.boulder_id,
          participant_id = excluded.participant_id, status = excluded.status,
          attempts = excluded.attempts, points = excluded.points;
    insert into public.results (session_id, boulder_id, participant_id, status, attempts, points)
    values (v_s, v_b3, v_pa, 'top', 2, 40)
    on conflict (boulder_id, participant_id) do update
      set session_id = excluded.session_id, boulder_id = excluded.boulder_id,
          participant_id = excluded.participant_id, status = excluded.status,
          attempts = excluded.attempts, points = excluded.points;
    select status into v_txt from public.results where boulder_id = v_b3 and participant_id = v_pa;
    report := report || case when v_txt = 'top'
      then E'\nOK   2c shared_scoring: Mitspieler trägt für andere ein (beide Upsert-Pfade)'
      else E'\nFEHL 2c shared_scoring-Eintrag: Stand ' || coalesce(v_txt, '–') end;
  exception when others then
    report := report || E'\nFEHL 2c shared_scoring-Eintrag: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);
  update public.sessions set shared_scoring = false where id = v_s;

  -- ── 3. Fremde session_id ───────────────────────────────────────────────
  -- 3a: B schickt für b2 (Session S) die session_id von S2, wo B Host ist – Einfügepfad.
  --     Erwartet genau: eingefügt, session_id auf S umgeschrieben.
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    insert into public.results (session_id, boulder_id, participant_id, status, attempts, points)
    values (v_s2, v_b2, v_pb, 'top', 1, 100)
    on conflict (boulder_id, participant_id) do update
      set session_id = excluded.session_id, boulder_id = excluded.boulder_id,
          participant_id = excluded.participant_id, status = excluded.status,
          attempts = excluded.attempts, points = excluded.points
    returning id, session_id into v_rf, v_id;
    report := report || case when v_id = v_s
      then E'\nOK   3a fremde session_id beim Einfügen auf die des Boulders umgeschrieben'
      else E'\nFEHL 3a Ergebnis steht unter fremder session_id ' || coalesce(v_id::text, '–') end;
  exception when others then
    report := report || E'\nFEHL 3a Einfügen mit fremder session_id warf: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  -- 3b: dasselbe noch einmal – Konfliktpfad. excluded.* trägt schon die vom BEFORE-INSERT-Trigger
  --     umgeschriebene session_id, das UPDATE ändert sie also nicht. Erwartet genau: aktualisiert,
  --     session_id bleibt S. (Ein direktes UPDATE der session_id scheitert – Fall 4a.)
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    insert into public.results (session_id, boulder_id, participant_id, status, attempts, points)
    values (v_s2, v_b2, v_pb, 'top', 2, 80)
    on conflict (boulder_id, participant_id) do update
      set session_id = excluded.session_id, boulder_id = excluded.boulder_id,
          participant_id = excluded.participant_id, status = excluded.status,
          attempts = excluded.attempts, points = excluded.points
    returning session_id, attempts into v_id, v_int;
    report := report || case when v_id = v_s and v_int = 2
      then E'\nOK   3b fremde session_id im Konfliktpfad: aktualisiert, session_id bleibt die des Boulders'
      else E'\nFEHL 3b Konfliktpfad: session_id ' || coalesce(v_id::text, '–')
           || ', Versuche ' || coalesce(v_int::text, '–') end;
  exception when others then
    report := report || E'\nFEHL 3b Konfliktpfad mit fremder session_id warf: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  -- 3c: Teilnehmer aus S2 auf einen Boulder aus S
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    insert into public.results (session_id, boulder_id, participant_id, status, attempts, points)
    values (v_s, v_b1, v_pb2, 'top', 1, 75);
    report := report || E'\nFEHL 3c Teilnehmer einer anderen Challenge wurde angenommen';
  exception when others then
    report := report || case when sqlstate = '23514'
      then E'\nOK   3c Teilnehmer einer anderen Challenge abgelehnt'
      else E'\nFEHL 3c falscher Fehler: ' || sqlstate || ' ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);

  -- 3d: der eigentliche DB-04-Angriff: B ist Host von S2 und schreibt ein Ergebnis für A's
  --     Teilnehmer auf einen Boulder von S, mit session_id = S2. Nach dem Umschreiben auf S prüft
  --     RLS gegen S – dort ist B weder Host noch (ohne shared_scoring) Schreiber für andere.
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    insert into public.results (session_id, boulder_id, participant_id, status, attempts, points)
    values (v_s2, v_b1, v_pa, 'flash', 1, 90);
    report := report || E'\nFEHL 3d fremdes Ergebnis über die eigene Session wurde angenommen';
  exception when others then
    report := report || case when sqlstate = '42501'
      then E'\nOK   3d fremdes Ergebnis über die eigene Session (DB-04-Angriff) abgelehnt'
      else E'\nFEHL 3d falscher Fehler: ' || sqlstate || ' ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);

  -- ── 4. Schlüssel ändern (laufende Challenge) ──────────────────────────
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    update public.results set session_id = v_s2 where id = v_rb;
    report := report || E'\nFEHL 4a session_id umhängen wurde angenommen';
  exception when others then
    report := report || case when sqlstate = '23514'
      then E'\nOK   4a session_id umhängen abgelehnt'
      else E'\nFEHL 4a falscher Fehler: ' || sqlstate || ' ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);

  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    update public.results set boulder_id = v_c1 where id = v_rb;
    report := report || E'\nFEHL 4b boulder_id umhängen wurde angenommen';
  exception when others then
    report := report || case when sqlstate = '23514'
      then E'\nOK   4b boulder_id umhängen abgelehnt'
      else E'\nFEHL 4b falscher Fehler: ' || sqlstate || ' ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);

  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    update public.results set participant_id = v_pb2 where id = v_rb;
    report := report || E'\nFEHL 4c participant_id umhängen wurde angenommen';
  exception when others then
    report := report || case when sqlstate = '23514'
      then E'\nOK   4c participant_id umhängen abgelehnt'
      else E'\nFEHL 4c falscher Fehler: ' || sqlstate || ' ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);

  -- ── 5. Grad ändern, solange die Challenge läuft (Regression) ─────────
  -- Multiplikator-Modus: der Rescale-Trigger schreibt dabei results.points um (reines
  -- Punkte-Update durch enforce_results_session_open).
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    select points into v_int from public.results where id = v_rf;
    update public.boulders set difficulty = 8, color = color, image_path = image_path
     where id = v_b2;
    get diagnostics v_n = row_count;
    report := report || case
      when v_n = 1 and (select points from public.results where id = v_rf) = v_int / 4 * 8
        then E'\nOK   5  Grad ändern während des Spiels, Punkte reskaliert'
      when v_n = 1
        then E'\nFEHL 5  Grad geändert, aber Punkte nicht reskaliert'
      else E'\nFEHL 5  Grad ändern traf ' || v_n || ' Zeilen' end;
  exception when others then
    report := report || E'\nFEHL 5  Grad ändern während des Spiels: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  -- 5b: Boulder in eine andere (eigene, offene) Challenge verschieben
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    update public.boulders set session_id = v_s2, seq = 999 where id = v_b2;
    report := report || E'\nFEHL 5b Boulder in andere Challenge verschoben';
  exception when others then
    report := report || case when sqlstate = '42501'
      then E'\nOK   5b Boulder verschieben (laufende Challenge) abgelehnt'
      else E'\nFEHL 5b falscher Fehler: ' || sqlstate || ' ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);

  -- ── 6. Beenden als Mitglied bei shared_control ───────────────────────
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    v_ts := public.set_session_end(v_s, true);
    report := report || case when v_ts is not null and not public.is_session_open(v_s)
      then E'\nOK   6a beenden als Mitglied (shared_control an)'
      else E'\nFEHL 6a beendet, aber Session noch offen' end;
  exception when others then
    report := report || E'\nFEHL 6a beenden als Mitglied: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  update public.sessions set shared_control = false where id = v_s;
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    perform public.set_session_end(v_s, true);
    report := report || E'\nFEHL 6b beenden als Mitglied ohne shared_control wurde angenommen';
  exception when others then
    report := report || case when sqlstate = '42501'
      then E'\nOK   6b beenden als Mitglied ohne shared_control abgelehnt'
      else E'\nFEHL 6b falscher Fehler: ' || sqlstate || ' ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);
  update public.sessions set shared_control = true where id = v_s;

  -- ── 7. Nach Spielende: Ergebnisse ──────────────────────────────────────
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    insert into public.results (session_id, boulder_id, participant_id, status, attempts, points)
    values (v_s, v_b1, v_pb, 'top', 3, 45)
    on conflict (boulder_id, participant_id) do update
      set session_id = excluded.session_id, boulder_id = excluded.boulder_id,
          participant_id = excluded.participant_id, status = excluded.status,
          attempts = excluded.attempts, points = excluded.points;
    report := report || E'\nFEHL 7a Ergebnis nach Spielende wurde angenommen';
  exception when others then
    report := report || case when sqlstate = 'BCEND'
      then E'\nOK   7a Ergebnis nach Spielende abgelehnt'
      else E'\nFEHL 7a falscher Fehler: ' || sqlstate || ' ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);

  -- 7b: DB-04 – Ergebnis in eine offene Session umhängen und dabei ändern
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    update public.results set session_id = v_s2, status = 'top', attempts = 5 where id = v_rb;
    report := report || E'\nFEHL 7b Umhängen nach Spielende wurde angenommen';
  exception when others then
    report := report || case when sqlstate in ('23514', 'BCEND')
      then E'\nOK   7b Umhängen nach Spielende abgelehnt (' || sqlstate || ')'
      else E'\nFEHL 7b falscher Fehler: ' || sqlstate || ' ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);

  -- ── 8. Nach Spielende: Boulder bearbeiten ─────────────────────────────
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    update public.boulders set color = 'probe' where id = v_b1;
    get diagnostics v_n = row_count;
    report := report || case when v_n = 1
      then E'\nOK   8a Farbe nach Spielende ändern'
      else E'\nFEHL 8a Farbe ändern traf ' || v_n || ' Zeilen' end;
  exception when others then
    report := report || E'\nFEHL 8a Farbe nach Spielende: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    update public.boulders set difficulty = 5 where id = v_b1;
    report := report || E'\nFEHL 8b Grad nach Spielende geändert';
  exception when others then
    report := report || case when sqlstate = 'BCEND'
      then E'\nOK   8b Grad nach Spielende abgelehnt'
      else E'\nFEHL 8b falscher Fehler: ' || sqlstate || ' ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);

  -- wie updateBoulder: difficulty unverändert mitgeschickt, Farbe neu
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    update public.boulders set difficulty = 3, color = 'probe2', image_path = image_path
     where id = v_b1;
    get diagnostics v_n = row_count;
    report := report || case when v_n = 1
      then E'\nOK   8c Grad unverändert mitgeschickt nach Spielende'
      else E'\nFEHL 8c Bearbeiten traf ' || v_n || ' Zeilen' end;
  exception when others then
    report := report || E'\nFEHL 8c Grad unverändert mitgeschickt: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  -- 8d: der Umweg um die Grad-Sperre – Boulder aus der beendeten S in die offene S2 schieben
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    update public.boulders set session_id = v_s2, seq = 998 where id = v_b1;
    report := report || E'\nFEHL 8d Boulder aus beendeter Challenge verschoben';
  exception when others then
    report := report || case when sqlstate = '42501'
      then E'\nOK   8d Boulder aus beendeter Challenge verschieben abgelehnt'
      else E'\nFEHL 8d falscher Fehler: ' || sqlstate || ' ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);

  -- 8e: session_id und Grad unverändert mitgeschickt, Farbe neu (Trigger-Spalten gesetzt,
  --     WHEN-Klausel greift nicht)
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    update public.boulders
       set session_id = session_id, difficulty = difficulty, color = 'probe3'
     where id = v_b1;
    get diagnostics v_n = row_count;
    report := report || case when v_n = 1
      then E'\nOK   8e session_id und Grad unverändert, Farbe neu nach Spielende'
      else E'\nFEHL 8e Bearbeiten traf ' || v_n || ' Zeilen' end;
  exception when others then
    report := report || E'\nFEHL 8e session_id/Grad unverändert mitgeschickt: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  -- ── 9. Wieder öffnen ──────────────────────────────────────────────────
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    perform public.set_session_end(v_s, false);
    report := report || E'\nFEHL 9a wieder öffnen als Nicht-Host wurde angenommen';
  exception when others then
    report := report || case when sqlstate = '42501'
      then E'\nOK   9a wieder öffnen als Nicht-Host abgelehnt'
      else E'\nFEHL 9a falscher Fehler: ' || sqlstate || ' ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);

  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    perform public.set_session_end(v_s, null);
    report := report || E'\nFEHL 9b wieder öffnen (p_end null) als Nicht-Host wurde angenommen';
  exception when others then
    report := report || case when sqlstate = '42501'
      then E'\nOK   9b wieder öffnen mit p_end null als Nicht-Host abgelehnt'
      else E'\nFEHL 9b falscher Fehler: ' || sqlstate || ' ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);

  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_ca, true);
    perform public.set_session_end(v_s, false);
    report := report || case when public.is_session_open(v_s)
      then E'\nOK   9c wieder öffnen als Host'
      else E'\nFEHL 9c Host hat geöffnet, Session aber noch beendet' end;
    -- und wieder beenden, für die folgenden Fälle
    perform public.set_session_end(v_s, true);
  exception when others then
    report := report || E'\nFEHL 9c wieder öffnen/beenden als Host: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  -- ── 10. Punkte-Update nach Spielende (Host) ───────────────────────────
  select jsonb_build_array(jsonb_build_object(
           'id', r.id, 'points', 123, 'status', r.status,
           'attempts', r.attempts, 'difficulty', b.difficulty))
    into v_json
    from public.results r join public.boulders b on b.id = r.boulder_id
   where r.id = v_rb;
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_ca, true);
    perform public.set_result_points(v_s, v_json);
    report := report || case when (select points from public.results where id = v_rb) = 123
      then E'\nOK   10 Punkte-Update nach Spielende (set_result_points)'
      else E'\nFEHL 10 set_result_points lief, Punkte aber nicht gesetzt' end;
  exception when others then
    report := report || E'\nFEHL 10 Punkte-Update nach Spielende: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  -- ── 11. Ausgetretener Host ────────────────────────────────────────────
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_ca, true);
    update public.participants set left_at = now() where id = v_pa;
    get diagnostics v_n = row_count;
    report := report || case when v_n = 1 and not public.is_session_host(v_s)
      then E'\nOK   11a Host verlässt die Challenge, Host-Recht weg'
      else E'\nFEHL 11a Host verlassen traf ' || v_n || ' Zeilen bzw. noch Host' end;
  exception when others then
    report := report || E'\nFEHL 11a Host verlassen: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_ca, true);
    perform public.reorder_boulders(v_s, array[v_b2, v_b1, v_b3]);
    report := report || E'\nFEHL 11b reorder als ausgetretener Host wurde angenommen';
  exception when others then
    report := report || case when sqlerrm like 'Nur der Host%'
      then E'\nOK   11b reorder als ausgetretener Host abgelehnt'
      else E'\nFEHL 11b falscher Fehler: ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);

  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_ca, true);
    perform public.set_result_points(v_s, v_json);
    report := report || E'\nFEHL 11c set_result_points als ausgetretener Host wurde angenommen';
  exception when others then
    report := report || case when sqlstate = '42501'
      then E'\nOK   11c set_result_points als ausgetretener Host abgelehnt'
      else E'\nFEHL 11c falscher Fehler: ' || sqlstate || ' ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);

  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_ca, true);
    perform public.set_session_end(v_s, false);
    report := report || E'\nFEHL 11d wieder öffnen als ausgetretener Host wurde angenommen';
  exception when others then
    report := report || case when sqlstate = '42501'
      then E'\nOK   11d wieder öffnen als ausgetretener Host abgelehnt'
      else E'\nFEHL 11d falscher Fehler: ' || sqlstate || ' ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);

  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_ca, true);
    update public.sessions set name = 'Probe 0026 umbenannt' where id = v_s;
    get diagnostics v_n = row_count;
    delete from public.sessions where id = v_s;
    get diagnostics v_int = row_count;
    report := report || case when v_n = 0 and v_int = 0
      then E'\nOK   11e Einstellungen ändern und löschen als ausgetretener Host: 0 Zeilen'
      else E'\nFEHL 11e ausgetretener Host änderte ' || v_n || ', löschte ' || v_int || ' Zeilen' end;
  exception when others then
    report := report || E'\nFEHL 11e Ändern/Löschen als ausgetretener Host: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_ca, true);
    insert into public.participants (session_id, user_id, display_name, left_at)
    values (v_s, v_a, 'Probe A', null)
    on conflict (session_id, user_id) do update
      set session_id = excluded.session_id, user_id = excluded.user_id,
          display_name = excluded.display_name, left_at = excluded.left_at;
    perform public.reorder_boulders(v_s, array[v_b2, v_b1, v_b3]);
    perform public.set_result_points(v_s, v_json);
    select seq into v_int from public.boulders where id = v_b2;
    report := report || case when public.is_session_host(v_s) and v_int = 1
      then E'\nOK   11f nach Wiederbeitritt: reorder und set_result_points gehen'
      else E'\nFEHL 11f nach Wiederbeitritt: Host=' || public.is_session_host(v_s)
           || ', seq b2=' || coalesce(v_int::text, '–') end;
  exception when others then
    report := report || E'\nFEHL 11f nach Wiederbeitritt: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  -- ── 12. Einstellungen ändern, Host-Recht nicht weiterreichen ──────────
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_ca, true);
    update public.sessions set name = 'Probe 0026 umbenannt' where id = v_s;
    get diagnostics v_n = row_count;
    report := report || case when v_n = 1
      then E'\nOK   12a Einstellungen ändern als aktiver Host'
      else E'\nFEHL 12a Umbenennen als aktiver Host traf ' || v_n || ' Zeilen' end;
  exception when others then
    report := report || E'\nFEHL 12a Einstellungen ändern als aktiver Host: ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_ca, true);
    update public.sessions set host_id = v_b where id = v_s;
    get diagnostics v_n = row_count;
    report := report || case when v_n = 0
      then E'\nFEHL 12b nicht prüfbar: Update traf 0 Zeilen (A ist kein aktiver Host)'
      else E'\nFEHL 12b host_id an einen anderen weitergereicht' end;
  exception when others then
    report := report || case when sqlstate = '42501'
      then E'\nOK   12b host_id weiterreichen abgelehnt'
      else E'\nFEHL 12b falscher Fehler: ' || sqlstate || ' ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);

  -- ── 13. Löschen ───────────────────────────────────────────────────────
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_cb, true);
    delete from public.sessions where id = v_s;
    get diagnostics v_n = row_count;
    report := report || case when v_n = 0 and exists (select 1 from public.sessions where id = v_s)
      then E'\nOK   13a löschen als Mitglied: 0 Zeilen'
      else E'\nFEHL 13a Mitglied hat gelöscht' end;
  exception when others then
    report := report || E'\nFEHL 13a löschen als Mitglied warf: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_ca, true);
    delete from public.sessions where id = v_s;
    get diagnostics v_n = row_count;
    report := report || case when v_n = 1
      then E'\nOK   13b löschen als Host'
      else E'\nFEHL 13b löschen als Host traf ' || v_n || ' Zeilen' end;
  exception when others then
    report := report || E'\nFEHL 13b löschen als Host: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  -- ── 14. Rollback-Fall aus createSession (CS-13) ───────────────────────
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_ca, true);
    insert into public.sessions (join_code, name, host_id, shared_control)
    values ('PRB' || substr(md5(random()::text), 1, 6), 'Probe 0026 Rollback', v_a, false)
    returning id into v_s3;
    delete from public.sessions where id = v_s3;
    get diagnostics v_n = row_count;
    report := report || case when v_n = 1
      then E'\nOK   14 Session ohne Teilnehmerzeile: Host darf löschen'
      else E'\nFEHL 14 Rollback-Delete traf ' || v_n || ' Zeilen' end;
  exception when others then
    report := report || E'\nFEHL 14 Rollback-Fall: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  -- ── 15. Rechte und Default ────────────────────────────────────────────
  select count(*) into v_n
  from unnest(array[
    'public.is_session_host(uuid)', 'public.host_has_left(uuid)',
    'public.set_session_end(uuid, boolean)'
  ]) f
  where has_function_privilege('anon', f, 'execute')
     or not has_function_privilege('authenticated', f, 'execute');
  report := report || case when v_n = 0
    then E'\nOK   15a Rechte: anon gesperrt, authenticated erlaubt (3 Funktionen)'
    else E'\nFEHL 15a Rechte stimmen bei ' || v_n || ' Funktionen nicht' end;

  select column_default into v_txt
  from information_schema.columns
  where table_schema = 'public' and table_name = 'sessions' and column_name = 'shared_control';
  report := report || case when v_txt = 'false'
    then E'\nOK   15b Default shared_control = false'
    else E'\nFEHL 15b Default shared_control = ' || coalesce(v_txt, '–') end;

  raise exception 'PROBE-BERICHT:%', report;
end
$probe$;
