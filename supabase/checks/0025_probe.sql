-- Probe zu 0025_image_path_guard.sql – ändert NICHTS dauerhaft.
--
-- Gebrauch: Inhalt von 0025_image_path_guard.sql und direkt danach diesen Block in EINEM
-- Aufruf ausführen (SQL-Editor oder MCP execute_sql). Der Block endet immer mit einer
-- Exception, deren Text der Bericht ist – damit rollt Postgres die ganze Anfrage zurück,
-- auch die Migration selbst. Danach prüfen, dass der Trigger NICHT existiert:
--   select count(*) from pg_trigger where tgname = 'trg_boulders_image_path';  -- erwartet 0
--
-- Die Fälle laufen als Rolle authenticated mit gesetzten JWT-Claims, also so wie PostgREST
-- die Anfragen der App ausführt. Nutzt zwei vorhandene Einträge aus auth.users (die FKs
-- verlangen echte Nutzer); angelegte Testdaten verschwinden mit dem Rollback.

do $probe$
declare
  report   text := '';
  v_users  uuid[];
  v_a      uuid;
  v_b      uuid;
  v_claims text;
  v_s      uuid;
  v_s2     uuid;
  v_b1     uuid;
  v_legacy uuid;
  v_gym_id uuid;
  v_gym    text;
  v_shared text;
  v_only_s text;
  v_paths  text[];
  v_n      int;
begin
  if not exists (select 1 from pg_trigger where tgname = 'trg_boulders_image_path') then
    raise exception 'PROBE-BERICHT: 0025 ist in dieser Anfrage nicht eingespielt – Migration voranstellen.';
  end if;

  select array_agg(id) into v_users from (select id from auth.users order by created_at limit 2) u;
  if coalesce(array_length(v_users, 1), 0) < 2 then
    raise exception 'PROBE-BERICHT: weniger als zwei Nutzer in auth.users.';
  end if;
  v_a := v_users[1];
  v_b := v_users[2];
  v_claims := json_build_object('sub', v_a, 'role', 'authenticated')::text;

  -- Testdaten als Eigentümer (Guard greift hier nicht).
  insert into public.sessions (join_code, name, host_id)
  values ('PRB' || substr(md5(random()::text), 1, 6), 'Probe 0025', v_a)
  returning id into v_s;
  insert into public.participants (session_id, user_id, display_name) values (v_s, v_a, 'Probe A');
  -- Altbestand: Boulder mit fremdem Pfad (wie ein vor 0025 eingeschleuster)
  insert into public.boulders (session_id, created_by, image_path)
  values (v_s, v_a, v_b::text || '/' || gen_random_uuid()::text || '.jpg')
  returning id into v_legacy;
  select id, image_path into v_gym_id, v_gym
  from public.gym_boulders where image_path is not null limit 1;

  -- 1. eigenes Foto anlegen → erlaubt (prüft zugleich die Rechte der Hilfsfunktionen in RLS)
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_claims, true);
    insert into public.boulders (session_id, created_by, image_path)
    values (v_s, v_a, v_a::text || '/' || gen_random_uuid()::text || '.jpg')
    returning id into v_b1;
    report := report || E'\nOK   1 eigenes Foto anlegen';
  exception when others then
    report := report || E'\nFEHL 1 eigenes Foto anlegen: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  -- 2. fremdes Foto anlegen → abgelehnt
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_claims, true);
    insert into public.boulders (session_id, created_by, image_path)
    values (v_s, v_a, v_b::text || '/' || gen_random_uuid()::text || '.jpg');
    report := report || E'\nFEHL 2 fremdes Foto wurde angenommen';
  exception when others then
    report := report || case when sqlerrm like 'Ungültiger Bildpfad%'
      then E'\nOK   2 fremdes Foto abgelehnt'
      else E'\nFEHL 2 falscher Fehler: ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);

  -- 3. Pfad eines Karten-Fotos anlegen → abgelehnt
  if v_gym is null then
    report := report || E'\n--   3 übersprungen (kein Karten-Foto vorhanden)';
  else
    begin
      perform set_config('role', 'authenticated', true);
      perform set_config('request.jwt.claims', v_claims, true);
      insert into public.boulders (session_id, created_by, image_path) values (v_s, v_a, v_gym);
      report := report || E'\nFEHL 3 Karten-Foto-Pfad wurde angenommen';
    exception when others then
      report := report || case when sqlerrm like 'Ungültiger Bildpfad%'
        then E'\nOK   3 Karten-Foto-Pfad abgelehnt'
        else E'\nFEHL 3 falscher Fehler: ' || sqlerrm end;
    end;
    perform set_config('role', 'none', true);
  end if;

  -- 4. Altbestand mit fremdem Pfad bearbeiten, Pfad unverändert mitgeschickt (wie updateBoulder)
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_claims, true);
    update public.boulders
       set color = 'probe', difficulty = 3, image_path = image_path
     where id = v_legacy;
    get diagnostics v_n = row_count;
    report := report || case when v_n = 1
      then E'\nOK   4 Bearbeiten mit unverändertem fremdem Pfad'
      else E'\nFEHL 4 Bearbeiten traf ' || v_n || ' Zeilen' end;
  exception when others then
    report := report || E'\nFEHL 4 Bearbeiten mit unverändertem Pfad: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  -- 5. eigenes Foto gegen fremden Pfad tauschen → abgelehnt
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_claims, true);
    update public.boulders
       set image_path = v_b::text || '/' || gen_random_uuid()::text || '.jpg'
     where id = v_b1;
    report := report || E'\nFEHL 5 Tausch gegen fremden Pfad wurde angenommen';
  exception when others then
    report := report || case when sqlerrm like 'Ungültiger Bildpfad%'
      then E'\nOK   5 Tausch gegen fremden Pfad abgelehnt'
      else E'\nFEHL 5 falscher Fehler: ' || sqlerrm end;
  end;
  perform set_config('role', 'none', true);

  -- 6. eigenes Foto gegen neues eigenes tauschen, dann entfernen → erlaubt
  begin
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', v_claims, true);
    update public.boulders
       set image_path = v_a::text || '/' || gen_random_uuid()::text || '.jpg'
     where id = v_b1;
    update public.boulders set image_path = null where id = v_b1;
    report := report || E'\nOK   6 eigenes Foto tauschen und entfernen';
  exception when others then
    report := report || E'\nFEHL 6 eigenes Foto tauschen/entfernen: ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);

  -- 7. Übernahme von der Karte (gym_boulder_id, image_path null) → erlaubt
  if v_gym_id is null then
    report := report || E'\n--   7 übersprungen (kein Karten-Boulder vorhanden)';
  else
    begin
      perform set_config('role', 'authenticated', true);
      perform set_config('request.jwt.claims', v_claims, true);
      insert into public.boulders (session_id, created_by, gym_boulder_id, image_path)
      values (v_s, v_a, v_gym_id, null);
      report := report || E'\nOK   7 Übernahme von der Karte';
    exception when others then
      report := report || E'\nFEHL 7 Übernahme von der Karte: ' || sqlerrm;
    end;
    perform set_config('role', 'none', true);
  end if;

  -- 8. Rechte der Hilfsfunktionen
  report := report || case when not has_function_privilege('anon', 'public.is_session_member(uuid)', 'execute')
                             and has_function_privilege('authenticated', 'public.is_session_member(uuid)', 'execute')
                             and not has_function_privilege('anon', 'public.can_control_session(uuid)', 'execute')
                             and has_function_privilege('authenticated', 'public.can_control_session(uuid)', 'execute')
                             and not has_function_privilege('anon', 'public.delete_feedback(uuid, text)', 'execute')
                             and has_function_privilege('authenticated', 'public.delete_feedback(uuid, text)', 'execute')
    then E'\nOK   8 Rechte: anon gesperrt, authenticated erlaubt'
    else E'\nFEHL 8 Rechte stimmen nicht' end;

  -- 9. Cleanup gibt nur unreferenzierte Pfade zurück
  v_shared := v_b::text || '/' || gen_random_uuid()::text || '.jpg';
  v_only_s := v_a::text || '/' || gen_random_uuid()::text || '.jpg';
  insert into public.sessions (join_code, name, host_id)
  values ('PRB' || substr(md5(random()::text), 1, 6), 'Probe 0025 bleibt', v_b)
  returning id into v_s2;
  insert into public.participants (session_id, user_id, display_name) values (v_s2, v_b, 'Probe B');
  insert into public.boulders (session_id, created_by, image_path) values (v_s2, v_b, v_shared);
  insert into public.boulders (session_id, created_by, image_path) values (v_s, v_a, v_shared);
  insert into public.boulders (session_id, created_by, image_path) values (v_s, v_a, v_only_s);
  if v_gym is not null then
    insert into public.boulders (session_id, created_by, image_path) values (v_s, v_a, v_gym);
  end if;
  update public.participants set left_at = now() where session_id = v_s;
  update public.sessions set created_at = now() - interval '2 hours' where id = v_s;

  v_paths := public.cleanup_stale_sessions();

  report := report
    || case when exists (select 1 from public.sessions where id = v_s)
         then E'\nFEHL 9a verwaiste Probe-Session wurde nicht gelöscht'
         else E'\nOK   9a verwaiste Probe-Session gelöscht' end
    || case when exists (select 1 from public.sessions where id = v_s2)
         then E'\nOK   9b aktive Probe-Session bleibt'
         else E'\nFEHL 9b aktive Probe-Session wurde gelöscht' end
    || case when v_only_s = any(v_paths)
         then E'\nOK   9c nur dort benutztes Foto wird zurückgegeben'
         else E'\nFEHL 9c nur dort benutztes Foto fehlt in der Rückgabe' end
    || case when v_shared = any(v_paths)
         then E'\nFEHL 9d noch benutztes Foto würde gelöscht'
         else E'\nOK   9d noch benutztes Foto bleibt' end
    || case when v_gym is null then E'\n--   9e übersprungen (kein Karten-Foto)'
            when v_gym = any(v_paths) then E'\nFEHL 9e Karten-Foto würde gelöscht'
            else E'\nOK   9e Karten-Foto bleibt' end
    || E'\n     (Cleanup hätte insgesamt ' || coalesce(array_length(v_paths, 1), 0)
    || ' Fotos gelöscht – alles zurückgerollt)';

  raise exception 'PROBE-BERICHT:%', report;
end
$probe$;
