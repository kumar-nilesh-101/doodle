-- One attempt at one problem. Work lives in artifacts; the clock lives here.
create table attempts (
  id               uuid primary key default gen_random_uuid(),
  user_key         text not null,
  round            text not null check (round in ('hld', 'lld')),
  problem_id       text not null,
  mode             text not null check (mode in ('practice', 'interview')),
  language         text check (language in ('java', 'ts', 'go')),
  status           text not null default 'open' check (status in ('open', 'finished')),
  locked           boolean not null default false,
  auto_submitted   boolean not null default false,
  started_at       timestamptz not null default now(),
  -- Interview only: when the attempt submits itself.
  deadline         timestamptz,
  -- Practice only: {running, elapsedMs, since}.
  timer            jsonb not null default '{"running": false, "elapsedMs": 0, "since": null}',
  minutes          integer not null,
  -- LLD: index of the last unlocked stage.
  stage_unlocked   integer not null default 0,
  -- LLD: hidden tests that run on finish.
  hidden_state     text not null default 'none' check (hidden_state in ('none', 'pending', 'done', 'error')),
  finished_at      timestamptz,
  updated_at       timestamptz not null default now()
);
create index attempts_user_started on attempts (user_key, started_at desc);
create index attempts_user_problem on attempts (user_key, round, problem_id);
create index attempts_due on attempts (deadline) where status = 'open' and mode = 'interview';

-- kind: board (path ''), notes (path = step id), file (path = file path).
create table artifacts (
  attempt_id  uuid not null references attempts (id) on delete cascade,
  kind        text not null check (kind in ('board', 'notes', 'file')),
  path        text not null,
  content     text not null,
  updated_at  timestamptz not null default now(),
  primary key (attempt_id, kind, path)
);

create table runs (
  id          uuid primary key default gen_random_uuid(),
  attempt_id  uuid not null references attempts (id) on delete cascade,
  scope       text not null check (scope in ('public', 'hidden')),
  result      jsonb not null,
  created_at  timestamptz not null default now()
);
create index runs_attempt on runs (attempt_id, scope, created_at desc);

create table reviews (
  attempt_id  uuid primary key references attempts (id) on delete cascade,
  checked     jsonb not null default '{}',
  rating      smallint check (rating between 0 and 3),
  notes       text not null default '',
  updated_at  timestamptz not null default now()
);
