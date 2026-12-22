alter table ladder_players add column if not exists anonymous boolean not null default false;
alter table ladder_players add column if not exists anonymous_results boolean not null default false;
alter table ladder_players add column if not exists anon_no integer;

with ranked as (
  select id, row_number() over (partition by ladder_id order by created_at, id) as n
  from ladder_players
)
update ladder_players p
set anon_no = ranked.n
from ranked
where p.id = ranked.id and p.anon_no is null;
