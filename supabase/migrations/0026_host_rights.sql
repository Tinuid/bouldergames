-- Boulder Challenges – Host-Rechte (Audit DB-03, DB-04, DB-15, CS-13)
-- Ausführen im Supabase SQL-Editor (bzw. per MCP apply_migration) – erst einige Tage NACH dem
-- Deploy der App-Version 1.32.0. Rückwärtskompatibel: 1.30.x/1.31.0 laufen weiter (sie zeigen
-- Löschen und Wieder öffnen noch allen, bekommen dann aber eine Ablehnung), und 1.32.0 läuft
-- auch ohne diese Migration.
-- Idempotent (create or replace, drop … if exists vor create).
-- Vorher: supabase/checks/0026_preflight.sql (rein lesend; Treffer in Fall 3 VORHER bereinigen,
--         danach lässt der Trigger keine Korrektur von results.session_id mehr zu) und
--         supabase/checks/0026_probe.sql (Probe mit garantiertem Rollback). Den gemeinsamen Lauf
--         aus Migration und Probe mit `set local lock_timeout = '3s';` VOR dem Migrationstext
--         beginnen: er hält Exklusiv-Sperren auf sessions, boulders und results.
-- Rückweg: supabase/rollback/0026_host_rights_down.sql.
--
-- Warum: Beitritt geht ohne Code (participants_insert hängt nur an user_id = auth.uid()), und
-- jedes Mitglied durfte bisher löschen, wieder öffnen (bei shared_control) und nach Spielende den
-- Grad ändern – im Multiplikator-Modus skaliert der Rescale-Trigger dann still die Punkte aller
-- Spieler um. Der Beitritt bleibt offen (Entscheidung „Zwischenlösung“); eingeschränkt werden die
-- Rechte, die einen Endstand unbemerkt verändern oder eine Challenge zerstören.
--
-- 1. is_session_host verlangt eine AKTIVE Teilnehmerzeile des Hosts (left_at is null, DB-15).
--    Ein ausgetretener Host verliert die Host-Rechte (fremde Ergebnisse, set_result_points,
--    reorder_boulders, Einstellungen, Teilnehmer ändern), bis er wieder beitritt. Der
--    Wiederbeitritt läuft wie bisher über participants_insert/participants_update
--    (user_id = auth.uid()), braucht also kein Host-Recht. Auch createSession braucht es vor
--    dem Beitritt nicht: der Session-Insert prüft host_id = auth.uid() (sessions_insert), das
--    Zurücklesen nur sessions_select.
-- 2. sessions_update: is_session_host(id) statt host_id = auth.uid(). WITH CHECK bleibt
--    zusätzlich bei host_id = auth.uid(): eine stable-Funktion sieht dort noch die alte Zeile,
--    und der Host darf host_id nicht an jemand anderen weiterreichen.
-- 3. sessions_delete: nur der Host, solange er nicht ausgetreten ist (vorher: jedes aktive
--    Mitglied). Bewusst über die neue Funktion host_has_left statt is_session_host: ohne
--    Teilnehmerzeile (createSession, Beitritt gescheitert) darf der Host die eben angelegte
--    Session wieder löschen – damit greift das Zurückrollen in createSession (CS-13).
-- 4. set_session_end: Wieder öffnen (p_end = false oder null) nur mit is_session_host; beenden
--    weiterhin über can_control_session (Host oder bei shared_control jedes aktive Mitglied).
-- 5. Trigger trg_boulders_difficulty_locked: nach Spielende lässt sich der Grad eines Boulders
--    nicht mehr ändern (SQLSTATE 'BCEND'), und boulders.session_id ist ganz unveränderlich
--    (SQLSTATE '42501') – sonst ließe sich die Grad-Sperre über ein Verschieben in eine offene
--    Challenge umgehen. Nur für Client-Rollen (authenticated/anon) und nur bei einer echten
--    Änderung – updateBoulder schickt difficulty bei jeder Bearbeitung mit, oft unverändert.
--    Farbe, Foto und image_path bleiben frei; Löschen bleibt erlaubt (kein Konflikt mit Cascade
--    und Cleanup) und ist damit nach Spielende der einzige Weg, einen Endstand zu ändern.
-- 6. enforce_results_session_open (DB-04): beim Einfügen kommt session_id aus dem Boulder, und
--    der Teilnehmer muss zur selben Session gehören. Beim Ändern dürfen session_id, boulder_id und
--    participant_id sich nicht mehr wirklich ändern (ein Upsert schickt dieselben Werte mit – die
--    gehen durch). Die Ende-Prüfung gilt für die Session aus old UND new. Reine Punkte-Updates
--    (set_result_points, Rescale) bleiben nach Spielende erlaubt. Ohne Rollen-Prüfung: die
--    Funktion ist security definer, current_user wäre dort immer der Eigentümer.
-- 7. Spalten-Default sessions.shared_control = false (wie die App ab 1.32.0; ältere Apps schicken
--    den Wert ohnehin immer mit).
--
-- Maßgebliche Fassungen ab jetzt: is_session_host (statt 0001), set_session_end und
-- enforce_results_session_open (statt 0023), Policies sessions_update/sessions_delete (statt 0001).
-- 0001 und 0023 danach NICHT erneut ausführen – sie setzten Funktionen bzw. Policies auf den
-- Stand ohne Host-Bindung zurück.

-- ── 1. Host nur, solange er dabei ist ────────────────────────────────────────
create or replace function public.is_session_host(sess uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.sessions s
    join public.participants p
      on p.session_id = s.id and p.user_id = s.host_id
    where s.id = sess
      and s.host_id = auth.uid()
      and p.left_at is null
  );
$$;

revoke execute on function public.is_session_host(uuid) from public, anon;
grant  execute on function public.is_session_host(uuid) to authenticated;

-- Hat der Host die Challenge verlassen? true nur bei einer Teilnehmerzeile des Hosts mit
-- left_at; ohne Zeile (Host noch nicht beigetreten) false.
create or replace function public.host_has_left(sess uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.sessions s
    join public.participants p
      on p.session_id = s.id and p.user_id = s.host_id
    where s.id = sess
      and p.left_at is not null
  );
$$;

revoke execute on function public.host_has_left(uuid) from public, anon;
grant  execute on function public.host_has_left(uuid) to authenticated;

-- ── 2./3. Policies auf sessions ─────────────────────────────────────────────
drop policy if exists sessions_update on public.sessions;
create policy sessions_update on public.sessions
  for update to authenticated
  using (public.is_session_host(id))
  with check (host_id = auth.uid() and public.is_session_host(id));

drop policy if exists sessions_delete on public.sessions;
create policy sessions_delete on public.sessions
  for delete to authenticated
  using (host_id = auth.uid() and not public.host_has_left(id));

-- ── 4. Wieder öffnen nur der Host ───────────────────────────────────────────
create or replace function public.set_session_end(p_session_id uuid, p_end boolean)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ends_at timestamptz;
begin
  if p_end is true then
    if not public.can_control_session(p_session_id) then
      raise exception 'Du darfst diese Challenge nicht beenden.' using errcode = '42501';
    end if;
  else
    -- p_end = false oder null setzt ends_at auf null – beides ist „wieder öffnen“.
    if not public.is_session_host(p_session_id) then
      raise exception 'Nur der Host darf die Challenge wieder öffnen.' using errcode = '42501';
    end if;
  end if;
  update public.sessions
     set ends_at = case when p_end then now() else null end
   where id = p_session_id
  returning ends_at into v_ends_at;
  return v_ends_at;
end;
$$;

revoke execute on function public.set_session_end(uuid, boolean) from public, anon;
grant  execute on function public.set_session_end(uuid, boolean) to authenticated;

-- ── 5. Grad nach Spielende gesperrt, Boulder nicht verschiebbar ─────────────
-- Bewusst KEIN security definer: sonst wäre current_user der Eigentümer und die Rollen-
-- Prüfung griffe nie (Muster wie guard_boulder_image_path aus 0025). is_session_open ist für
-- authenticated ausführbar (0025).
-- session_id ist für Clients unveränderlich: boulders_update (0009) erlaubte jedem Mitglied,
-- einen Boulder in eine eigene offene Challenge zu verschieben, dort den Grad zu ändern – der
-- Rescale-Trigger (0024) skaliert results where boulder_id = new.id ohne Session-Filter, also
-- auch die Ergebnisse der beendeten Challenge – und ihn zurückzuschieben. Die App verschiebt
-- Boulder nie.
create or replace function public.guard_boulder_difficulty_after_end()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Nur Client-Anfragen prüfen (PostgREST setzt die Rolle authenticated bzw. anon).
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if new.session_id is distinct from old.session_id then
    raise exception 'Ein Boulder lässt sich nicht in eine andere Challenge verschieben.'
      using errcode = '42501';
  end if;
  if new.difficulty is not distinct from old.difficulty then
    return new;
  end if;
  if public.is_session_open(old.session_id) then
    return new;
  end if;
  raise exception 'Die Challenge ist beendet – der Grad lässt sich nicht mehr ändern.'
    using errcode = 'BCEND';
end;
$$;

drop trigger if exists trg_boulders_difficulty_locked on public.boulders;
create trigger trg_boulders_difficulty_locked
  before update of difficulty, session_id on public.boulders
  for each row
  when (old.difficulty is distinct from new.difficulty
        or old.session_id is distinct from new.session_id)
  execute function public.guard_boulder_difficulty_after_end();

-- ── 6. Ergebnisse: Session-Bindung und Sperre nach Spielende ───────────────
create or replace function public.enforce_results_session_open()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_boulder_session uuid;
  v_part_session    uuid;
begin
  if tg_op = 'INSERT' then
    -- session_id kommt aus dem Boulder, nicht aus der Anfrage. Fehlt der Boulder, meldet sich
    -- danach der Fremdschlüssel.
    select b.session_id into v_boulder_session
      from public.boulders b where b.id = new.boulder_id;
    if v_boulder_session is not null then
      new.session_id := v_boulder_session;
    end if;
    select p.session_id into v_part_session
      from public.participants p where p.id = new.participant_id;
    if v_part_session is not null and v_part_session is distinct from new.session_id then
      raise exception 'Teilnehmer und Boulder gehören nicht zur selben Challenge.'
        using errcode = '23514';
    end if;
    if public.is_session_open(new.session_id) then
      return new;
    end if;
    raise exception 'Die Challenge ist beendet.' using errcode = 'BCEND';
  end if;

  -- UPDATE: Schlüssel zuerst und ohne Abfrage prüfen – set_result_points und der Rescale-
  -- Trigger laufen hier je Zeile durch.
  if new.session_id     is distinct from old.session_id
     or new.boulder_id     is distinct from old.boulder_id
     or new.participant_id is distinct from old.participant_id then
    raise exception 'Ein Ergebnis lässt sich keinem anderen Boulder, Teilnehmer oder keiner anderen Challenge zuordnen.'
      using errcode = '23514';
  end if;
  -- Schlüssel unverändert ⇒ old.session_id = new.session_id; beide Seiten bleiben genannt.
  if public.is_session_open(old.session_id) and public.is_session_open(new.session_id) then
    return new;
  end if;
  -- Reine Punkte-Änderungen (Neuberechnung, Rescale bei Grad-Änderung) bleiben erlaubt.
  if new.status is not distinct from old.status
     and new.attempts is not distinct from old.attempts then
    return new;
  end if;
  raise exception 'Die Challenge ist beendet.' using errcode = 'BCEND';
end;
$$;

-- Trigger selbst unverändert aus 0023; neu angelegt, falls er fehlt.
drop trigger if exists trg_results_session_open on public.results;
create trigger trg_results_session_open
  before insert or update on public.results
  for each row execute function public.enforce_results_session_open();

-- ── 7. Neue Challenges ohne geteilte Steuerung ──────────────────────────────
alter table public.sessions alter column shared_control set default false;

-- PostgREST kennt neue Funktionen erst nach einem Cache-Reload (sonst: PGRST202).
notify pgrst, 'reload schema';
