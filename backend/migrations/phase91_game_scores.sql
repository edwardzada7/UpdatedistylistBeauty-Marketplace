-- Game leaderboards (iStylist Run, iStylist Match). Safe to run more than once.
create table if not exists game_scores (
  auth_id text not null,
  game text not null,            -- run | match | memory
  name text,
  score integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (auth_id, game)
);
create index if not exists game_scores_rank on game_scores (game, score desc);
notify pgrst, 'reload schema';
