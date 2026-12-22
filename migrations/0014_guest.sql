alter table ladder_players add column if not exists guest_token text;
create unique index if not exists ladder_players_guest_token on ladder_players (guest_token) where guest_token is not null;
