-- Boulder Challenges – Bildpfade absichern (Audit DB-01, DB-17)
-- Ausführen im Supabase SQL-Editor (bzw. per MCP apply_migration). Unabhängig von einer
-- App-Version: läuft mit jeder App ab 1.0, die Client-Pfade erfüllen die Regel schon.
-- Idempotent (create or replace, drop … if exists, create index if not exists).
-- Vorher: supabase/checks/0025_preflight.sql (rein lesend) und
--         supabase/checks/0025_probe.sql (Probe mit garantiertem Rollback).
-- Rückweg: supabase/rollback/0025_image_path_guard_down.sql.
--
-- Problem (DB-01): boulders.image_path war frei setzbar. Das nächtliche Cleanup sammelt die
-- Pfade gelöschter Sessions ein, und die Edge Function löscht sie mit service_role aus dem
-- Bucket – auch fremde Fotos und die Fotos der Hallenkarte, wenn jemand deren Pfad in einen
-- eigenen Boulder schreibt und die Session verwaist.
--
-- 1. Trigger trg_boulders_image_path: ein Client darf image_path nur auf null oder auf ein
--    Foto im EIGENEN Ordner setzen (<auth.uid()>/<uuid>.jpg – genau der Pfad, den
--    uploadBoulderImage in src/lib/images.ts baut). Ein unveränderter Wert geht immer durch:
--    updateBoulder schickt image_path bei jeder Bearbeitung mit, auch wenn das Foto von einem
--    anderen Mitglied stammt (0009). Der Trigger greift nur für Client-Rollen
--    (authenticated/anon); SQL-Editor, service_role und security-definer-Funktionen bleiben
--    unberührt.
-- 2. cleanup_stale_sessions gibt nur noch Pfade zurück, auf die nach dem Löschen KEINE Zeile
--    in boulders oder gym_boulders mehr verweist. Das schützt auch Zeilen, die schon vor
--    dieser Migration einen fremden Pfad tragen (der Trigger heilt Bestandsdaten nicht).
--    Rückgabetyp bleibt text[] – die Edge Function muss nicht neu deployt werden.
-- 3. Rechte-Hygiene (DB-17): Hilfsfunktionen nicht mehr für public/anon ausführbar (die
--    Policies sind alle "to authenticated" und brauchen nur dieses Recht), delete_feedback
--    auch nicht mehr für anon, fester search_path an den beiden Trigger-Funktionen aus 0001.
--
-- Diese Fassung von cleanup_stale_sessions ist ab jetzt die maßgebliche (statt 0023).
-- 0012 und 0023 danach NICHT erneut ausführen – sie setzten die Funktion auf den Stand ohne
-- Referenzabgleich zurück.

-- ── 1. Guard auf boulders.image_path ─────────────────────────────────────────
create or replace function public.guard_boulder_image_path()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- Nur Client-Anfragen prüfen (PostgREST setzt die Rolle authenticated bzw. anon).
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if new.image_path is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.image_path is not distinct from old.image_path then
    return new;
  end if;
  if auth.uid() is null
     or new.image_path !~ (
       '^' || auth.uid()::text
       || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
     ) then
    raise exception 'Ungültiger Bildpfad – Fotos nur aus dem eigenen Upload.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_boulders_image_path on public.boulders;
create trigger trg_boulders_image_path
  before insert or update of image_path on public.boulders
  for each row execute function public.guard_boulder_image_path();

-- Für den Referenzabgleich im Cleanup.
create index if not exists idx_boulders_image_path
  on public.boulders (image_path) where image_path is not null;

-- ── 2. Cleanup: nur noch unreferenzierte Pfade zurückgeben ───────────────────
create or replace function public.cleanup_stale_sessions()
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ids   uuid[];
  v_paths text[];
begin
  select array_agg(s.id)
    into v_ids
  from public.sessions s
  left join lateral (
    select max(r.updated_at) as last_at
    from public.results r
    where r.session_id = s.id
  ) lr on true
  left join lateral (
    select max(b.created_at) as last_at
    from public.boulders b
    where b.session_id = s.id
  ) lb on true
  left join lateral (
    select max(p.joined_at) as last_at,
           count(*) filter (where p.left_at is null) as cnt
    from public.participants p
    where p.session_id = s.id
  ) lp on true
  where
    -- 3. älter als 6 Wochen
    s.created_at < now() - interval '6 weeks'
    -- 2. leer (keine aktiven Teilnehmer), mit Grace-Period
    or (coalesce(lp.cnt, 0) = 0 and s.created_at < now() - interval '1 hour')
    -- 1. inaktiv > 14 Tage
    or greatest(
         s.created_at,
         coalesce(lr.last_at, s.created_at),
         coalesce(lb.last_at, s.created_at),
         coalesce(lp.last_at, s.created_at)
       ) < now() - interval '14 days';

  if v_ids is null then
    return array[]::text[];
  end if;

  -- Nur Pfade, die nach dem Löschen niemand mehr benutzt: kein Boulder einer bleibenden
  -- Session und kein Boulder der Hallenkarte (dort auch abgeschraubte).
  select array_agg(distinct b.image_path)
    into v_paths
  from public.boulders b
  where b.session_id = any(v_ids)
    and b.image_path is not null
    and not exists (
      select 1 from public.boulders o
      where o.image_path = b.image_path
        and not (o.session_id = any(v_ids))
    )
    and not exists (
      select 1 from public.gym_boulders g
      where g.image_path = b.image_path
    );

  delete from public.sessions where id = any(v_ids);

  return coalesce(v_paths, array[]::text[]);
end;
$$;

revoke execute on function public.cleanup_stale_sessions() from public, anon, authenticated;
grant  execute on function public.cleanup_stale_sessions() to service_role;

-- ── 3. Rechte-Hygiene (DB-17) ────────────────────────────────────────────────
revoke execute on function public.is_session_host(uuid)     from public, anon;
revoke execute on function public.is_session_member(uuid)   from public, anon;
revoke execute on function public.owns_participant(uuid)    from public, anon;
revoke execute on function public.can_score_others(uuid)    from public, anon;
revoke execute on function public.is_session_open(uuid)     from public, anon;
revoke execute on function public.can_control_session(uuid) from public, anon;
grant  execute on function public.is_session_host(uuid)     to authenticated;
grant  execute on function public.is_session_member(uuid)   to authenticated;
grant  execute on function public.owns_participant(uuid)    to authenticated;
grant  execute on function public.can_score_others(uuid)    to authenticated;
grant  execute on function public.is_session_open(uuid)     to authenticated;
grant  execute on function public.can_control_session(uuid) to authenticated;

revoke execute on function public.delete_feedback(uuid, text) from public, anon;
grant  execute on function public.delete_feedback(uuid, text) to authenticated;

alter function public.set_boulder_seq()  set search_path = public;
alter function public.touch_updated_at() set search_path = public;

notify pgrst, 'reload schema';
