-- Pre-flight zu 0026_host_rights.sql – rein lesend, ändert nichts.
-- Eine Abfrage, eine Zeile je Treffer; Spalte `fall` sagt, worum es geht:
--   1_host_ausgetreten – Host hat die Challenge verlassen (participants.left_at gesetzt). Nach 0026
--                        verliert er die Host-Rechte (Einstellungen, Wieder öffnen, Löschen,
--                        Punkte neu berechnen, Reihenfolge), bis er wieder beitritt. Bei
--                        shared_control = false kann dann niemand mehr beenden.
--   2_host_ohne_zeile  – Session ohne Teilnehmerzeile des Hosts (z.B. gescheiterter Beitritt in
--                        createSession). Nach 0026 hat dort niemand Host-Rechte; löschen darf der
--                        Host weiterhin. Solche Sessions räumt das nächtliche Cleanup ab.
--   3_ergebnis_fremd   – Ergebnis, dessen session_id nicht zur Session seines Boulders oder seines
--                        Teilnehmers passt (DB-04). Erwartet: keine. Treffer VOR 0026 bereinigen –
--                        danach lehnt der Trigger jede Änderung an session_id ab, auch im SQL-Editor.
-- Erwartet: Fall 3 leer; Fälle 1 und 2 sind erklärbar und werden nur zur Kenntnis genommen.

select '1_host_ausgetreten' as fall,
       s.id as session_id, s.name as challenge,
       case when s.ends_at is not null and s.ends_at <= now() then 'beendet' else 'läuft' end
         || ', shared_control=' || s.shared_control
         || ', ausgetreten am ' || to_char(p.left_at, 'DD.MM.YYYY HH24:MI') as detail
from public.sessions s
join public.participants p on p.session_id = s.id and p.user_id = s.host_id
where p.left_at is not null

union all

select '2_host_ohne_zeile',
       s.id, s.name,
       'angelegt am ' || to_char(s.created_at, 'DD.MM.YYYY HH24:MI')
         || ', aktive Teilnehmer: '
         || (select count(*) from public.participants p2
             where p2.session_id = s.id and p2.left_at is null)
from public.sessions s
where not exists (
  select 1 from public.participants p
  where p.session_id = s.id and p.user_id = s.host_id
)

union all

select '3_ergebnis_fremd',
       r.session_id, s.name,
       'result ' || r.id
         || case when b.session_id is distinct from r.session_id
                 then ', Boulder gehört zu ' || coalesce(b.session_id::text, '–') else '' end
         || case when p.session_id is distinct from r.session_id
                 then ', Teilnehmer gehört zu ' || coalesce(p.session_id::text, '–') else '' end
from public.results r
left join public.sessions s     on s.id = r.session_id
left join public.boulders b     on b.id = r.boulder_id
left join public.participants p on p.id = r.participant_id
where b.session_id is distinct from r.session_id
   or p.session_id is distinct from r.session_id

order by 1, 3;
