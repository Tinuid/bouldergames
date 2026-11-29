-- Rückweg für 0026_host_rights.sql – nur ausführen, wenn 0026 Probleme macht.
-- Stellt den Stand nach 0025 wieder her: is_session_host ohne Teilnehmer-Bindung (Fassung 0001,
-- Rechte aus 0025), sessions_update/sessions_delete aus 0001, set_session_end und
-- enforce_results_session_open aus 0023, keine Grad-Sperre nach Spielende und wieder
-- verschiebbare Boulder (boulders.session_id frei, wie nach 0009), Spalten-Default
-- shared_control = true. Die App 1.32.0 läuft auch auf diesem Stand (sie zeigt Löschen und
-- Wieder öffnen trotzdem nur dem Host).

-- is_session_host (0001); create or replace behält die Rechte, sie werden zur Sicherheit wiederholt.
create or replace function public.is_session_host(sess uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.sessions s
    where s.id = sess and s.host_id = auth.uid()
  );
$$;

revoke execute on function public.is_session_host(uuid) from public, anon;
grant  execute on function public.is_session_host(uuid) to authenticated;

-- Policies (0001). sessions_delete zuerst neu anlegen – die 0026-Fassung hängt an host_has_left.
drop policy if exists sessions_update on public.sessions;
create policy sessions_update on public.sessions
  for update to authenticated using (host_id = auth.uid()) with check (host_id = auth.uid());

drop policy if exists sessions_delete on public.sessions;
create policy sessions_delete on public.sessions
  for delete to authenticated using (public.is_session_member(id));

drop function if exists public.host_has_left(uuid);

-- set_session_end (0023)
create or replace function public.set_session_end(p_session_id uuid, p_end boolean)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ends_at timestamptz;
begin
  if not public.can_control_session(p_session_id) then
    raise exception 'Du darfst diese Challenge nicht steuern.' using errcode = '42501';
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

-- Grad- und Verschiebe-Sperre entfernen
drop trigger if exists trg_boulders_difficulty_locked on public.boulders;
drop function if exists public.guard_boulder_difficulty_after_end();

-- enforce_results_session_open (0023); der Trigger trg_results_session_open bleibt bestehen.
create or replace function public.enforce_results_session_open()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_session_open(new.session_id) then
    return new;
  end if;
  -- Reine Punkte-Änderungen (Neuberechnung, Rescale bei Grad-Änderung) bleiben erlaubt.
  if tg_op = 'UPDATE'
     and new.status is not distinct from old.status
     and new.attempts is not distinct from old.attempts then
    return new;
  end if;
  raise exception 'Die Challenge ist beendet.' using errcode = 'BCEND';
end;
$$;

alter table public.sessions alter column shared_control set default true;

notify pgrst, 'reload schema';
