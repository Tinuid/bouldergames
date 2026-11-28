-- Rückweg für 0025_image_path_guard.sql – nur ausführen, wenn 0025 Probleme macht.
-- Stellt den Stand nach 0024 wieder her: kein Bildpfad-Guard, Cleanup ohne Referenzabgleich
-- (Fassung aus 0023), Standardrechte der Hilfsfunktionen, kein fester search_path an
-- set_boulder_seq/touch_updated_at.

drop trigger if exists trg_boulders_image_path on public.boulders;
drop function if exists public.guard_boulder_image_path();
drop index if exists public.idx_boulders_image_path;

-- Cleanup in der Fassung aus 0023 (ohne Referenzabgleich)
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

  select array_agg(b.image_path)
    into v_paths
  from public.boulders b
  where b.session_id = any(v_ids)
    and b.image_path is not null;

  delete from public.sessions where id = any(v_ids);

  return coalesce(v_paths, array[]::text[]);
end;
$$;

revoke execute on function public.cleanup_stale_sessions() from public, anon, authenticated;
grant  execute on function public.cleanup_stale_sessions() to service_role;

grant execute on function public.is_session_host(uuid)     to public;
grant execute on function public.is_session_member(uuid)   to public;
grant execute on function public.owns_participant(uuid)    to public;
grant execute on function public.can_score_others(uuid)    to public;
grant execute on function public.is_session_open(uuid)     to public;
grant execute on function public.can_control_session(uuid) to public;
grant execute on function public.delete_feedback(uuid, text) to anon;

alter function public.set_boulder_seq()  reset search_path;
alter function public.touch_updated_at() reset search_path;

notify pgrst, 'reload schema';
