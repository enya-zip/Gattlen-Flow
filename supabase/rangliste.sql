-- Gattlen Flow – Rangliste für Supabase
-- Gleiches Supabase-Projekt wie Iischi Party («Ranglisten der Spiele»), eigene Tabellen gattlen_flow_…
-- Einmal im Supabase-Dashboard unter "SQL Editor" einfügen und auf "Run" klicken.
-- Das Skript kann gefahrlos mehrmals ausgeführt werden.
--
-- Spielprinzip: Eine Runde dauert 1:30 Minuten. Wer in dieser Zeit die meisten Levels schafft,
-- steht zuoberst. Bei Gleichstand gewinnt, wer weniger Züge brauchte.
-- Pro Spieler (E-Mail) zählt nur das beste Ergebnis.
--
-- Sicherheit:
-- * Das Spiel darf die Tabelle weder direkt lesen noch direkt beschreiben.
-- * Es ruft nur die zwei Funktionen unten auf.
-- * E-Mail-Adressen verlassen die Datenbank nie. Sichtbar sind sie nur im
--   Supabase-Dashboard (Table Editor -> gattlen_flow_alle_spiele).

-- Frühere Entwürfe dieses Skripts (Punkte, Tageschallenge, Zeit pro Level) werden entfernt.
-- Sie waren nie öffentlich im Spiel.
do $$
begin
  if to_regclass('public.gattlen_flow_alle_spiele') is not null and not exists (
       select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'gattlen_flow_alle_spiele' and column_name = 'seconds') then
    drop view if exists public.gattlen_flow_rangliste;
    drop function if exists public.gattlen_flow_board(integer);
    drop function if exists public.gattlen_flow_board(integer, integer);
    drop function if exists public.gattlen_flow_submit(text, text, integer, integer, integer);
    drop function if exists public.gattlen_flow_submit(text, text, integer, integer, integer, integer);
    drop function if exists public.gattlen_flow_day(integer);
    drop table public.gattlen_flow_alle_spiele;
  end if;
end $$;

-- Tabelle gattlen_flow_alle_spiele: jede eingetragene Runde mit Name, E-Mail und Ergebnis.
create table if not exists public.gattlen_flow_alle_spiele (
  id         bigint generated always as identity primary key,
  name       text        not null check (char_length(name) between 1 and 24),
  email      text        not null check (char_length(email) <= 254 and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  levels     integer     not null check (levels between 1 and 60),
  moves      integer     not null check (moves between 1 and 10000),
  hints      integer     not null default 0 check (hints between 0 and 9),
  seconds    integer     not null default 90 check (seconds = 90),
  created_at timestamptz not null default now(),
  -- Jedes Level braucht mindestens einen Zug.
  check (moves >= levels)
);

create index if not exists gattlen_flow_email_idx on public.gattlen_flow_alle_spiele (lower(email));
create index if not exists gattlen_flow_levels_idx on public.gattlen_flow_alle_spiele (levels desc, moves asc);

alter table public.gattlen_flow_alle_spiele enable row level security;
revoke all on table public.gattlen_flow_alle_spiele from anon, authenticated;

-- Bestenliste: pro Spieler (E-Mail) zählt nur das beste Ergebnis.
-- Gibt nur Platz, Name, Levels und Züge zurück, nie die E-Mail.
create or replace function public.gattlen_flow_board(p_limit integer default 10)
returns table (rank bigint, name text, levels integer, moves integer)
language sql
stable
security definer
set search_path = public
as $$
  with best as (
    select distinct on (lower(s.email)) s.name, s.levels, s.moves, s.created_at
    from public.gattlen_flow_alle_spiele s
    order by lower(s.email), s.levels desc, s.moves asc, s.created_at asc
  )
  select rank() over (order by b.levels desc, b.moves asc) as rank, b.name, b.levels, b.moves
  from best b
  order by b.levels desc, b.moves asc, b.created_at asc
  limit least(greatest(coalesce(p_limit, 10), 1), 100);
$$;

-- Ergebnis eintragen. Gibt den Platz des Spielers, sein bestes Ergebnis
-- und die Anzahl Spieler auf der Rangliste zurück.
create or replace function public.gattlen_flow_submit(p_name text, p_email text, p_levels integer, p_moves integer, p_hints integer, p_seconds integer)
returns table (rank bigint, best_levels integer, best_moves integer, total bigint)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name   text := btrim(regexp_replace(coalesce(p_name, ''), '[[:space:]]+', ' ', 'g'));
  v_email  text := lower(btrim(coalesce(p_email, '')));
  v_levels integer;
  v_moves  integer;
begin
  -- Schutz gegen Spam: höchstens 30 Einträge pro E-Mail-Adresse und Stunde.
  if (select count(*) from public.gattlen_flow_alle_spiele s
      where lower(s.email) = v_email and s.created_at > now() - interval '1 hour') >= 30 then
    raise exception 'too_many_entries' using errcode = 'P0001';
  end if;

  insert into public.gattlen_flow_alle_spiele (name, email, levels, moves, hints, seconds)
  values (v_name, v_email, p_levels, p_moves, coalesce(p_hints, 0), coalesce(p_seconds, 90));

  select s.levels, s.moves into v_levels, v_moves
  from public.gattlen_flow_alle_spiele s
  where lower(s.email) = v_email
  order by s.levels desc, s.moves asc, s.created_at asc
  limit 1;

  -- Der zuletzt eingegebene Name gilt für alle Einträge dieses Spielers.
  update public.gattlen_flow_alle_spiele s set name = v_name where lower(s.email) = v_email and s.name <> v_name;

  return query
    with best as (
      select distinct on (lower(s.email)) s.levels, s.moves
      from public.gattlen_flow_alle_spiele s
      order by lower(s.email), s.levels desc, s.moves asc
    )
    select (select count(*) from best b where b.levels > v_levels or (b.levels = v_levels and b.moves < v_moves)) + 1,
           v_levels,
           v_moves,
           (select count(*) from best);
end;
$$;

-- Übersicht für das Supabase-Dashboard (Table Editor -> gattlen_flow_rangliste):
-- bestes Ergebnis pro Spieler mit E-Mail, sortiert nach Platz.
-- Nur im Dashboard sichtbar, das Spiel hat keinen Zugriff.
create or replace view public.gattlen_flow_rangliste with (security_invoker = true) as
  with best as (
    select distinct on (lower(s.email)) s.name, s.email, s.levels, s.moves, s.hints, s.created_at
    from public.gattlen_flow_alle_spiele s
    order by lower(s.email), s.levels desc, s.moves asc, s.created_at asc
  ),
  runs as (
    select lower(s.email) as player, count(*) as runden from public.gattlen_flow_alle_spiele s group by lower(s.email)
  )
  select rank() over (order by b.levels desc, b.moves asc) as platz,
         b.name, b.email, b.levels, b.moves as zuege, b.hints as tipps,
         r.runden, b.created_at as datum
  from best b join runs r on r.player = lower(b.email)
  order by b.levels desc, b.moves asc, b.created_at asc;

revoke all on table public.gattlen_flow_rangliste from anon, authenticated;
revoke all on function public.gattlen_flow_board(integer) from public;
revoke all on function public.gattlen_flow_submit(text, text, integer, integer, integer, integer) from public;
grant execute on function public.gattlen_flow_board(integer) to anon, authenticated;
grant execute on function public.gattlen_flow_submit(text, text, integer, integer, integer, integer) to anon, authenticated;
