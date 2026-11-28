-- Pre-flight zu 0025_image_path_guard.sql – rein lesend, ändert nichts.
-- Listet Boulder, deren image_path auffällig ist. Erwartet: keine oder nur erklärbare Zeilen.
--   fremder_ordner   – Pfad liegt in keinem Ordner eines Teilnehmers dieser Session
--                      (ein Mitglied darf per 0009 das Foto eines fremden Boulders ersetzen,
--                      darum zählt jeder Teilnehmer, nicht nur created_by)
--   kartenfoto       – derselbe Pfad hängt an einem Boulder der Hallenkarte
--   mehrfach         – derselbe Pfad steht in mehr als einem Session-Boulder
--   format_falsch    – Pfad hat nicht die Form <uuid>/<uuid>.jpg
-- Solche Zeilen sind nach 0025 harmlos (das Cleanup löscht keine noch referenzierten
-- Pfade), zeigen aber, ob die Lücke schon ausgenutzt wurde.

with b as (
  select b.id, b.session_id, b.seq, b.image_path, b.created_by,
         split_part(b.image_path, '/', 1) as ordner
  from public.boulders b
  where b.image_path is not null
)
select s.name as challenge, b.seq, b.image_path,
       not exists (
         select 1 from public.participants p
         where p.session_id = b.session_id and p.user_id::text = b.ordner
       ) as fremder_ordner,
       exists (select 1 from public.gym_boulders g where g.image_path = b.image_path) as kartenfoto,
       (select count(*) from public.boulders o where o.image_path = b.image_path) > 1 as mehrfach,
       b.image_path !~ '^[0-9a-f-]{36}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$' as format_falsch
from b
join public.sessions s on s.id = b.session_id
where not exists (
        select 1 from public.participants p
        where p.session_id = b.session_id and p.user_id::text = b.ordner
      )
   or exists (select 1 from public.gym_boulders g where g.image_path = b.image_path)
   or (select count(*) from public.boulders o where o.image_path = b.image_path) > 1
   or b.image_path !~ '^[0-9a-f-]{36}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
order by s.name, b.seq;
