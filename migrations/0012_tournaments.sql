create table if not exists tournaments (
  id text primary key,
  ladder_id text not null references ladders(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

create index if not exists tournaments_ladder_idx
  on tournaments (ladder_id, created_at desc);

create table if not exists tournament_players (
  tournament_id text not null references tournaments(id) on delete cascade,
  player_id text not null references ladder_players(id) on delete cascade,
  primary key (tournament_id, player_id)
);

alter table ladder_matches add column if not exists tournament_id text references tournaments(id) on delete cascade;

create index if not exists ladder_matches_tournament_idx
  on ladder_matches (tournament_id, played_at desc);
