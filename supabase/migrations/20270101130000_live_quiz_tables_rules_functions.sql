-- =====================================================================
-- Éclat Live, step 1: the tables of a live quiz, its rules and its
-- database functions.
-- The plan is a local file, docs/LIVE_QUIZ_PLAN.md (sections 4, 6 and 7);
-- the owner's decisions of 2027-01-01 are in its section 1.
--
-- A live quiz is many players at one pace, each on a phone, watching one
-- shared screen. It shares nothing with a practice quiz: no quiz session,
-- no points ledger, no league. Its scores belong to the game.
--
-- What is here.
-- 1. Six tables, with row-level security on. The service role is the only
--    writer of a game's state, of the correctness of an answer and of the
--    scores. Admins who may run live quizzes read the tables and may delete
--    a game; they never read a host code's hash.
-- 2. The flag canManageLive. It is a key in the permissions of an admin, as
--    the other flags are, so has_permission() already answers for it. The
--    admin dialogs list it from the client.
-- 3. The database functions. Players reach a game only through them: a
--    student by their sign-in, a guest by a secret kept in the browser.
--    Nothing is read straight from a table by a player.
-- 4. The realtime channel of a game is private and listen-only: a rule on
--    realtime.messages lets players listen to a game that is open, and no
--    rule lets anybody but the service role send on it.
--
-- How a right answer is compared. Every question of the bank has four
-- options and exactly one of them marked correct (read on live on
-- 2027-01-01: 49,123 and 19,254 questions, all four and one). So a choice
-- is compared with the options' is_correct, never with the free text in
-- correct_answer.
--
-- How time is judged. The clock is the database's. A question is shown for
-- question_seconds, then answers are taken for answer_seconds. The
-- function that takes an answer compares now() with that window; a phone
-- sends no time of its own.
--
-- What is refused, is refused in the answer and not by an exception, where
-- a refusal must still be counted: an exception would roll back the count.
--
-- Nothing here touches a row of another table. The drift check after this
-- file: six tables, one trigger, one rule on realtime.messages, the rules
-- of the six tables, and the functions; nothing else moves.
--
-- ROLLBACK: the comment block at the end of the file.
-- =====================================================================

-- ----------------------------------------------------------------------
-- 1. The tables
-- ----------------------------------------------------------------------

create table public.live_games (
  id                 uuid primary key default gen_random_uuid(),
  title              text not null check (char_length(title) between 3 and 80),
  class_year         text not null check (class_year in ('year_6', 'year_9')),
  subject            text,                          -- null: a mixed set
  topics             text[] not null default '{}',
  question_count     integer not null check (question_count between 1 and 40),
  question_seconds   integer not null default 10 check (question_seconds between 2 and 120),
  answer_seconds     integer not null default 20 check (answer_seconds between 5 and 120),
  guests_allowed     boolean not null default false,
  state              text not null default 'draft'
                       check (state in ('draft', 'lobby', 'question', 'scores', 'ended')),
  current_index      integer not null default 0 check (current_index between 0 and 40),
  question_started_at timestamptz,
  lobby_locked       boolean not null default false,
  join_code          text check (join_code ~ '^[0-9]{5}$'),
  host_code_hash     text,                          -- a hash with crypt and gen_salt('bf'), never the code
  created_by         uuid references public.admins(id) on delete set null,
  created_at         timestamptz not null default now(),
  ended_at           timestamptz
);

-- A join code is unique among the games that are not over, so that a code
-- can serve another game once the first has ended.
create unique index live_games_open_join_code_key
  on public.live_games (join_code)
  where state <> 'ended';
create index live_games_state_idx on public.live_games (state);

-- The questions of a game, chosen when the host starts it. The content is
-- kept as it was chosen, with its options in a shuffled order that is the
-- same for everybody, so that an edit to the bank does not change a game
-- under way. correct_index is the option that is right, in that order: the
-- service role and the host's reads alone ever see it.
create table public.live_questions (
  id            uuid primary key default gen_random_uuid(),
  game_id       uuid not null references public.live_games(id) on delete cascade,
  position      integer not null check (position between 0 and 39),
  question_year text not null check (question_year in ('year_6', 'year_9')),
  question_id   uuid not null,
  content       jsonb not null,
  correct_index smallint not null check (correct_index between 0 and 3),
  unique (game_id, position),
  unique (game_id, question_id)
);

create table public.live_players (
  id                uuid primary key default gen_random_uuid(),
  game_id           uuid not null references public.live_games(id) on delete cascade,
  user_id           uuid references auth.users(id) on delete set null,   -- null for a guest
  nickname          text,                                                 -- a guest only
  guest_secret_hash text,                                                 -- a guest only
  removed           boolean not null default false,
  score             integer not null default 0 check (score >= 0),
  created_at        timestamptz not null default now(),
  unique (game_id, user_id)
);
-- No two players of one game under one nickname, whatever the case of it.
create unique index live_players_game_nickname_key on public.live_players (game_id, lower(nickname));
create index live_players_game_score_idx on public.live_players (game_id, score desc);

-- A guest leaves nothing: when the game ends, or the host removes the
-- guest, the nickname and the hash of the secret are set to null, and the
-- row stays as "a guest, nth, with n points". Two nulls do not clash in the
-- unique key above.
create table public.live_answers (
  id           uuid primary key default gen_random_uuid(),
  game_id      uuid not null references public.live_games(id) on delete cascade,
  player_id    uuid not null references public.live_players(id) on delete cascade,
  question_id  uuid not null references public.live_questions(id) on delete cascade,
  position     integer not null,
  choice_index integer not null check (choice_index between 0 and 3),
  is_correct   boolean not null,
  points       integer not null default 0 check (points >= 0),
  answered_at  timestamptz not null default now(),
  unique (question_id, player_id)             -- one answer per player per question
);
create index live_answers_game_player_idx on public.live_answers (game_id, player_id);

-- Wrong codes, the host's actions and removals, for the counts of a lock.
-- caller_key is a hash of the caller's address or id, never either; wrong
-- codes are kept for a day and the host's actions for the record.
create table public.live_events (
  id          bigserial primary key,
  game_id     uuid references public.live_games(id) on delete cascade,
  kind        text not null
                check (kind in ('join_code_wrong', 'host_code_wrong', 'host_action', 'player_removed', 'host_code_reset')),
  caller_key  text not null,
  detail      jsonb not null default '{}',
  created_at  timestamptz not null default now()
);
create index live_events_caller_idx on public.live_events (kind, caller_key, created_at);
create index live_events_game_idx on public.live_events (game_id, kind, created_at);
create index live_events_created_idx on public.live_events (created_at);

create table public.live_blocked_words (
  word       text primary key
               check (word = lower(btrim(word)) and word ~ '^[a-z0-9'' -]{1,30}$'),
  added_by   uuid references public.admins(id) on delete set null,
  created_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------
-- 2. Row-level security and privileges
--    The project gives every new table to anon, authenticated and
--    service_role by default. Here the tables are taken back from the two
--    client roles, and given to admins as columns, behind the flag.
-- ----------------------------------------------------------------------

alter table public.live_games          enable row level security;
alter table public.live_questions      enable row level security;
alter table public.live_players        enable row level security;
alter table public.live_answers        enable row level security;
alter table public.live_events         enable row level security;
alter table public.live_blocked_words  enable row level security;

revoke all on public.live_games, public.live_questions, public.live_players,
                public.live_answers, public.live_events, public.live_blocked_words
  from anon, authenticated;

-- The hash of the host code, the index of the right option and the hash of
-- a guest's secret are left out of what an admin's browser can select.
grant select (id, title, class_year, subject, topics, question_count, question_seconds,
              answer_seconds, guests_allowed, state, current_index, question_started_at,
              lobby_locked, join_code, created_by, created_at, ended_at),
      delete
  on public.live_games to authenticated;
grant select (id, game_id, position, question_year, question_id, content)
  on public.live_questions to authenticated;
grant select (id, game_id, user_id, nickname, removed, score, created_at)
  on public.live_players to authenticated;
grant select on public.live_answers to authenticated;
grant select on public.live_events to authenticated;
grant select, insert (word), delete on public.live_blocked_words to authenticated;

create policy "Live quiz admins can view live games" on public.live_games
  for select to authenticated using (public.has_permission('canManageLive'));
create policy "Live quiz admins can delete live games" on public.live_games
  for delete to authenticated using (public.has_permission('canManageLive'));
create policy "Live quiz admins can view live questions" on public.live_questions
  for select to authenticated using (public.has_permission('canManageLive'));
create policy "Live quiz admins can view live players" on public.live_players
  for select to authenticated using (public.has_permission('canManageLive'));
create policy "Live quiz admins can view live answers" on public.live_answers
  for select to authenticated using (public.has_permission('canManageLive'));
create policy "Live quiz admins can view live events" on public.live_events
  for select to authenticated using (public.has_permission('canManageLive'));
create policy "Live quiz admins can view blocked words" on public.live_blocked_words
  for select to authenticated using (public.has_permission('canManageLive'));
create policy "Live quiz admins can add blocked words" on public.live_blocked_words
  for insert to authenticated with check (public.has_permission('canManageLive'));
create policy "Live quiz admins can remove blocked words" on public.live_blocked_words
  for delete to authenticated using (public.has_permission('canManageLive'));

-- ----------------------------------------------------------------------
-- 3. The realtime channel: private, and listen-only for players
--    A channel that is not private can be written to by anybody who knows
--    its name. For a private channel the realtime service asks the rules of
--    realtime.messages: a select rule to listen, an insert rule to send.
--    Players get the first for a game that is open; nobody but the service
--    role, which bypasses the rules, gets the second.
-- ----------------------------------------------------------------------

create or replace function public.live_channel_is_open(p_topic text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.live_games g
    where 'live-game:' || g.id::text = replace(coalesce(p_topic, ''), '"', '')
      and g.state in ('lobby', 'question', 'scores')
  );
$$;

create policy "Players can listen to a live game" on realtime.messages
  for select to anon, authenticated
  using (public.live_channel_is_open(realtime.topic()));

-- ----------------------------------------------------------------------
-- 4. Private helpers: for the functions below. No client role may call one.
-- ----------------------------------------------------------------------

-- The key that wrong join codes are counted under: a hash of the caller's
-- address when the request carries one, a hash of the caller's id when
-- signed in, and nothing for a visitor whose address the request does not
-- carry. Nothing counts for that visitor: to count all such visitors under
-- one key would let one of them close the door on all the others.
create or replace function public.live_caller_key()
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_raw  text := nullif(btrim(current_setting('request.headers', true)), '');
  v_list text;
begin
  if v_raw ~ '^\s*\{' then
    v_list := coalesce(v_raw::jsonb ->> 'x-forwarded-for', v_raw::jsonb ->> 'x-real-ip');
    if nullif(btrim(v_list), '') is not null then
      -- a list of addresses: the last was added by the nearest server, so that is the one to trust
      return 'ip:' || md5(btrim(regexp_replace(v_list, '^.*,\s*', '')));
    end if;
  end if;
  if auth.uid() is not null then
    return 'user:' || md5(auth.uid()::text);
  end if;
  return null;
end;
$$;

-- What a game shows of itself to a room: its state and its pace, never the host code.
create or replace function public.live_public_state(p_game public.live_games)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_game.id, 'title', p_game.title, 'state', p_game.state,
    'class_year', p_game.class_year, 'subject', p_game.subject, 'topics', p_game.topics,
    'question_count', p_game.question_count, 'question_seconds', p_game.question_seconds,
    'answer_seconds', p_game.answer_seconds, 'guests_allowed', p_game.guests_allowed,
    'current_index', p_game.current_index, 'question_started_at', p_game.question_started_at,
    'lobby_locked', p_game.lobby_locked, 'join_code', p_game.join_code);
$$;

-- The caller's row in a game: a signed-in student by their id, a guest by
-- the secret they keep. Null for anybody not in the game, or removed from it.
create or replace function public.live_caller_player(p_game_id uuid, p_player_id uuid, p_guest_secret text)
returns public.live_players
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_row public.live_players;
begin
  if p_game_id is null then
    return null;
  end if;
  if auth.uid() is not null then
    select * into v_row from public.live_players lp
    where lp.game_id = p_game_id and lp.user_id = auth.uid() and not lp.removed;
    return v_row;
  end if;
  if p_player_id is null or p_guest_secret is null then
    return null;
  end if;
  select * into v_row from public.live_players lp
  where lp.id = p_player_id and lp.game_id = p_game_id and lp.user_id is null
    and lp.guest_secret_hash is not null and not lp.removed
    and extensions.crypt(p_guest_secret, lp.guest_secret_hash) = lp.guest_secret_hash;
  return v_row;
end;
$$;

-- The name a player goes by on the public scores: a guest's nickname, and
-- for a student the first name and the initial of the surname, as on the
-- leaderboard since 2026-12-19.
create or replace function public.live_display_name(p_player public.live_players)
returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when p_player.user_id is null then p_player.nickname
    else (select case when coalesce(array_length(x.w, 1), 0) < 2 then x.w[1]
                      else x.w[1] || ' ' || upper(left(x.w[array_length(x.w, 1)], 1)) || '.' end
          from (select array_remove(regexp_split_to_array(
                   coalesce(nullif(btrim(pr.full_name), ''), pr.username, 'Learner'), '[[:space:]]+'), '') as w
                from public.profiles pr where pr.id = p_player.user_id) x)
  end;
$$;

-- A nickname as it is kept: trimmed, one space between words.
create or replace function public.live_clean_nickname(p_nickname text)
returns text
language sql immutable security definer set search_path = ''
as $$
  select nullif(btrim(regexp_replace(coalesce(p_nickname, ''), '\s+', ' ', 'g')), '');
$$;

-- Why a nickname cannot be used in a game, or null when it can.
create or replace function public.live_nickname_problem(p_game_id uuid, p_nickname text)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_lower text := lower(p_nickname);
begin
  if p_nickname is null
     or char_length(p_nickname) not between 4 and 16
     or p_nickname !~ '^[A-Za-z0-9]+( [A-Za-z0-9]+)*$' then
    return 'nickname_invalid';
  end if;
  if exists (select 1 from public.live_blocked_words w
             where position(' ' || w.word || ' ' in ' ' || v_lower || ' ') > 0) then
    return 'nickname_unavailable';
  end if;
  if exists (select 1 from public.live_players lp
             where lp.game_id = p_game_id and lp.nickname is not null
               and lower(lp.nickname) = v_lower) then
    return 'nickname_taken';
  end if;
  return null;
end;
$$;

-- Counts a wrong code, under its key, and clears the wrong codes of yesterday.
create or replace function public.live_note_wrong_code(p_kind text, p_game_id uuid, p_key text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_key is null then
    return;
  end if;
  insert into public.live_events (game_id, kind, caller_key) values (p_game_id, p_kind, p_key);
  delete from public.live_events e
  where e.kind in ('join_code_wrong', 'host_code_wrong')
    and e.created_at < now() - interval '1 day';
end;
$$;

-- The standings of a game: the players not removed, best first, as many as asked.
create or replace function public.live_standings(p_game_id uuid, p_limit integer)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', d.name, 'score', d.score)
                            order by d.score desc, d.created_at, d.id), '[]'::jsonb)
  from (
    select lp.id, lp.created_at, lp.score, public.live_display_name(lp) as name
    from public.live_players lp
    where lp.game_id = p_game_id and not lp.removed
    order by lp.score desc, lp.created_at, lp.id
    limit p_limit
  ) d;
$$;

-- Chooses the questions of a game from the bank and writes them, in a
-- random order of positions, with each question's options in a shuffled
-- order that depends on the game and the question. A mixed set is spread
-- over the subjects of the cohort. Only a question with four options and
-- exactly one of them right is taken. Returns how many were written.
create or replace function public.live_pick_questions(p_game_id uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_game  public.live_games;
  v_tq    text;
  v_to    text;
  v_tp    text;
  v_count integer;
begin
  select * into v_game from public.live_games g where g.id = p_game_id;
  if v_game is null then
    return 0;
  end if;
  v_tq := case v_game.class_year when 'year_6' then 'quiz_questions_year6' else 'quiz_questions_year9' end;
  v_to := case v_game.class_year when 'year_6' then 'quiz_options_year6' else 'quiz_options_year9' end;
  v_tp := case v_game.class_year when 'year_6' then 'comprehension_passages_year6' else 'comprehension_passages_year9' end;
  execute format($f$
    with pool as (
      select q.id, q.question_text, q.image_url, q.passage_id, q.subject
      from public.%I q
      where ($1::text is null or q.subject = $1)
        and (cardinality($2::text[]) = 0 or q.topic = any ($2::text[]))
        and q.id in (select o.question_id from public.%I o
                     group by o.question_id
                     having count(*) = 4 and count(*) filter (where o.is_correct) = 1)
    ), subjects as (
      select count(distinct subject) as n from pool
    ), spread as (
      select p.*, row_number() over (partition by p.subject order by random()) as rn, s.n as subjects
      from pool p cross join subjects s
    ), chosen as (
      select * from spread
      where rn <= ceil($3::numeric / greatest(subjects, 1))
      order by random()
      limit $3
    ), shuffled as (
      select c.*,
             (select array_agg(o.id order by md5($4::text || c.id::text || o.id::text))
              from public.%I o where o.question_id = c.id) as order_ids
      from chosen c
    ), built as (
      select s.id, s.question_text, s.image_url, s.passage_id, s.order_ids,
             (select min(u.ord) - 1
              from unnest(s.order_ids) with ordinality u(id, ord)
              join public.%I o on o.id = u.id
              where o.is_correct) as correct_index
      from shuffled s
    )
    insert into public.live_questions (game_id, position, question_year, question_id, content, correct_index)
    select $4, row_number() over (order by md5($4::text || b.id::text)) - 1, $5, b.id,
           jsonb_build_object(
             'text', b.question_text,
             'image_url', b.image_url,
             'passage', (select jsonb_build_object('title', cp.title, 'text', cp.passage_text)
                         from public.%I cp where cp.id = b.passage_id),
             'options', (select jsonb_agg(jsonb_build_object('index', u.ord - 1, 'text', o.option_text, 'image_url', o.image_url)
                                         order by u.ord)
                         from unnest(b.order_ids) with ordinality u(id, ord)
                         join public.%I o on o.id = u.id)),
           b.correct_index
    from built b
  $f$, v_tq, v_to, v_to, v_to, v_tp, v_to)
  using v_game.subject, coalesce(v_game.topics, '{}'), v_game.question_count, p_game_id, v_game.class_year;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- ----------------------------------------------------------------------
-- 5. What players call. A visitor (anon) and a signed-in student may.
-- ----------------------------------------------------------------------

-- A game by its join code, for the join page: is it open, its title, may
-- guests join. A draft or an ended game is as good as unknown. A wrong code
-- is counted for the caller: five in ten minutes, and the caller waits.
create or replace function public.live_lookup_by_code(p_join_code text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_key   text := public.live_caller_key();
  v_tries integer;
  v_game  public.live_games;
begin
  if p_join_code is null or p_join_code !~ '^[0-9]{5}$' then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_key is not null then
    select count(*) into v_tries from public.live_events e
    where e.kind = 'join_code_wrong' and e.caller_key = v_key
      and e.created_at > now() - interval '10 minutes';
    if v_tries >= 5 then
      return jsonb_build_object('ok', false, 'error', 'too_many_tries');
    end if;
  end if;
  select * into v_game from public.live_games g
  where g.join_code = p_join_code and g.state in ('lobby', 'question', 'scores');
  if v_game is null then
    perform public.live_note_wrong_code('join_code_wrong', null, v_key);
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  return jsonb_build_object('ok', true, 'game', public.live_public_state(v_game));
end;
$$;

-- Joins a game. A signed-in student joins as themselves; a visitor joins as
-- a guest when the game allows guests, with a nickname and a secret. A
-- player who asks again is given their own row, whatever the game's state,
-- so that a phone that reloads loses nothing; a newcomer is taken in only
-- while the lobby is open. The game row is locked for the moment, so that
-- two newcomers cannot take the last place or one nickname at once.
create or replace function public.live_join_game(p_join_code text, p_nickname text default null, p_guest_secret text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_key     text := public.live_caller_key();
  v_tries   integer;
  v_uid     uuid := auth.uid();
  v_lock    integer;
  v_game    public.live_games;
  v_row     public.live_players;
  v_in      boolean := false;         -- whether the caller is in the game already
  v_nick    text := public.live_clean_nickname(p_nickname);
  v_problem text;
  v_count   integer;
begin
  if p_join_code is null or p_join_code !~ '^[0-9]{5}$' then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_key is not null then
    select count(*) into v_tries from public.live_events e
    where e.kind = 'join_code_wrong' and e.caller_key = v_key
      and e.created_at > now() - interval '10 minutes';
    if v_tries >= 5 then
      return jsonb_build_object('ok', false, 'error', 'too_many_tries');
    end if;
  end if;
  select * into v_game from public.live_games g
  where g.join_code = p_join_code and g.state in ('lobby', 'question', 'scores');
  if v_game is null then
    perform public.live_note_wrong_code('join_code_wrong', null, v_key);
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_game.state = 'lobby' then
    -- the game row is locked for the moment, so that two newcomers cannot take the last place or one nickname at once
    select 1 into v_lock from public.live_games g where g.id = v_game.id for update;
    select * into v_game from public.live_games g where g.id = v_game.id;
  end if;

  -- already in the game
  -- Whether a row was found is asked of FOUND, not of the row: a student's row has
  -- empty columns of its own, and a row is "not null" only when no column is.
  if v_uid is not null then
    select * into v_row from public.live_players lp
    where lp.game_id = v_game.id and lp.user_id = v_uid;
    v_in := found;
  elsif v_nick is not null then
    select * into v_row from public.live_players lp
    where lp.game_id = v_game.id and lp.user_id is null and lp.nickname is not null
      and lower(lp.nickname) = lower(v_nick);
    v_in := found;
  end if;
  if v_in then
    if v_row.removed then
      return jsonb_build_object('ok', false, 'error', 'removed');
    end if;
    if v_uid is null then
      if p_guest_secret is not null and v_row.guest_secret_hash is not null
         and extensions.crypt(p_guest_secret, v_row.guest_secret_hash) = v_row.guest_secret_hash then
        return jsonb_build_object('ok', true, 'player_id', v_row.id, 'game', public.live_public_state(v_game));
      end if;
      return jsonb_build_object('ok', false, 'error', 'nickname_taken');
    end if;
    return jsonb_build_object('ok', true, 'player_id', v_row.id, 'game', public.live_public_state(v_game));
  end if;

  -- a newcomer from here on: the game takes players in its lobby only, and the host may have closed the door
  if v_game.state <> 'lobby' then
    return jsonb_build_object('ok', false, 'error', 'started', 'game', public.live_public_state(v_game));
  end if;
  if v_game.lobby_locked then
    return jsonb_build_object('ok', false, 'error', 'locked');
  end if;
  if v_uid is not null and not exists (select 1 from public.students s where s.user_id = v_uid) then
    return jsonb_build_object('ok', false, 'error', 'students_only');
  end if;
  select count(*) into v_count from public.live_players lp
  where lp.game_id = v_game.id and not lp.removed;
  if v_count >= 100 then
    return jsonb_build_object('ok', false, 'error', 'full');
  end if;
  if v_uid is null then
    if not v_game.guests_allowed then
      return jsonb_build_object('ok', false, 'error', 'guests_off');
    end if;
    v_problem := public.live_nickname_problem(v_game.id, v_nick);
    if v_problem is not null then
      return jsonb_build_object('ok', false, 'error', v_problem);
    end if;
    if p_guest_secret is null or p_guest_secret !~ '^[A-Za-z0-9_-]{16,128}$' then
      return jsonb_build_object('ok', false, 'error', 'secret_invalid');
    end if;
    begin
      insert into public.live_players (game_id, nickname, guest_secret_hash)
      values (v_game.id, v_nick, extensions.crypt(p_guest_secret, extensions.gen_salt('bf', 6)))
      returning * into v_row;
    exception when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'nickname_taken');
    end;
  else
    begin
      insert into public.live_players (game_id, user_id) values (v_game.id, v_uid)
      returning * into v_row;
    exception when unique_violation then
      select * into v_row from public.live_players lp
      where lp.game_id = v_game.id and lp.user_id = v_uid;
      if v_row is null or v_row.removed then
        return jsonb_build_object('ok', false, 'error', 'removed');
      end if;
    end;
  end if;
  return jsonb_build_object('ok', true, 'player_id', v_row.id, 'game', public.live_public_state(v_game));
end;
$$;

-- Where a game is, for a player in it: a phone that reconnects asks here.
create or replace function public.live_game_public_state(p_game_id uuid, p_player_id uuid default null, p_guest_secret text default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_row   public.live_players := public.live_caller_player(p_game_id, p_player_id, p_guest_secret);
  v_game  public.live_games;
begin
  if v_row is null then
    return jsonb_build_object('ok', false, 'error', 'not_a_player');
  end if;
  select * into v_game from public.live_games g where g.id = p_game_id;
  return jsonb_build_object('ok', true, 'game', public.live_public_state(v_game),
                            'you', jsonb_build_object('player_id', v_row.id, 'score', v_row.score));
end;
$$;

-- The question that is on, as the room sees it: its text, its passage and
-- image if it has them, and its four options in the shuffled order. Which
-- option is right is added only once the answer window is over.
create or replace function public.live_open_question(p_game_id uuid, p_player_id uuid default null, p_guest_secret text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_row    public.live_players := public.live_caller_player(p_game_id, p_player_id, p_guest_secret);
  v_game   public.live_games;
  v_lq     public.live_questions;
  v_out    jsonb;
  v_opens  timestamptz;
  v_closes timestamptz;
begin
  if v_row is null then
    return jsonb_build_object('ok', false, 'error', 'not_a_player');
  end if;
  select * into v_game from public.live_games g where g.id = p_game_id;
  if v_game is null or v_game.state not in ('question', 'scores') then
    return jsonb_build_object('ok', true, 'question', null);
  end if;
  select * into v_lq from public.live_questions lq
  where lq.game_id = p_game_id and lq.position = v_game.current_index;
  if v_lq is null then
    return jsonb_build_object('ok', true, 'question', null);
  end if;
  v_opens  := v_game.question_started_at + make_interval(secs => v_game.question_seconds);
  v_closes := v_opens + make_interval(secs => v_game.answer_seconds);
  v_out := v_lq.content;
  if v_game.state = 'scores' or now() >= v_closes then
    v_out := v_out || jsonb_build_object('correct_index', v_lq.correct_index);
  end if;
  return jsonb_build_object('ok', true, 'question', v_out, 'opens_at', v_opens, 'closes_at', v_closes);
end;
$$;

-- The scores, on the scores step and after the game: the best five with the
-- names they go by, how many play, and the caller's own score and place.
create or replace function public.live_scores(p_game_id uuid, p_player_id uuid default null, p_guest_secret text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_row     public.live_players := public.live_caller_player(p_game_id, p_player_id, p_guest_secret);
  v_game    public.live_games;
  v_players integer;
  v_you     jsonb;
begin
  if v_row is null then
    return jsonb_build_object('ok', false, 'error', 'not_a_player');
  end if;
  select * into v_game from public.live_games g where g.id = p_game_id;
  if v_game is null or v_game.state not in ('scores', 'ended') then
    return jsonb_build_object('ok', false, 'error', 'not_now');
  end if;
  with ranked as (
    select lp.id, lp.score, rank() over (order by lp.score desc) as place, count(*) over () as n
    from public.live_players lp
    where lp.game_id = p_game_id and not lp.removed
  )
  select max(r.n),
         (select jsonb_build_object('player_id', r.id, 'score', r.score, 'place', r.place, 'name', public.live_display_name(lp))
          from ranked r join public.live_players lp on lp.id = r.id where r.id = v_row.id)
  into v_players, v_you
  from ranked r;
  return jsonb_build_object('ok', true, 'players', v_players, 'top', public.live_standings(p_game_id, 5), 'you', v_you);
end;
$$;

-- Takes an answer. The choice is compared with the bank on the server; the
-- clock is the database's. A right answer wins from 1,000 points, for one
-- sent at once, down to 500, for one sent as the window closes. The answer
-- says right or wrong and the points won, and nothing about anybody else.
create or replace function public.live_submit_answer(p_game_id uuid, p_choice_index integer, p_player_id uuid default null, p_guest_secret text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_row     public.live_players := public.live_caller_player(p_game_id, p_player_id, p_guest_secret);
  v_game    public.live_games;
  v_lq      public.live_questions;
  v_opens   timestamptz;
  v_closes  timestamptz;
  v_correct boolean;
  v_points  integer;
  v_score   integer;
begin
  if v_row is null then
    return jsonb_build_object('ok', false, 'error', 'not_a_player');
  end if;
  if p_choice_index is null or p_choice_index not between 0 and 3 then
    return jsonb_build_object('ok', false, 'error', 'bad_choice');
  end if;
  select * into v_game from public.live_games g where g.id = p_game_id;
  if v_game is null or v_game.state <> 'question' then
    return jsonb_build_object('ok', false, 'error', 'closed');
  end if;
  v_opens  := v_game.question_started_at + make_interval(secs => v_game.question_seconds);
  v_closes := v_opens + make_interval(secs => v_game.answer_seconds);
  if now() < v_opens then
    return jsonb_build_object('ok', false, 'error', 'too_early');
  end if;
  if now() >= v_closes then
    return jsonb_build_object('ok', false, 'error', 'too_late');
  end if;
  select * into v_lq from public.live_questions lq
  where lq.game_id = p_game_id and lq.position = v_game.current_index;
  if v_lq is null then
    return jsonb_build_object('ok', false, 'error', 'closed');
  end if;
  v_correct := p_choice_index = v_lq.correct_index;
  v_points := case when v_correct then
                     greatest(500, floor(1000 - 500 * extract(epoch from now() - v_opens) / v_game.answer_seconds))::integer
                   else 0 end;
  begin
    insert into public.live_answers (game_id, player_id, question_id, position, choice_index, is_correct, points)
    values (p_game_id, v_row.id, v_lq.id, v_lq.position, p_choice_index, v_correct, v_points);
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'answered');
  end;
  update public.live_players lp set score = lp.score + v_points
  where lp.id = v_row.id
  returning lp.score into v_score;
  return jsonb_build_object('ok', true, 'correct', v_correct, 'points', v_points, 'score', v_score);
end;
$$;

-- ----------------------------------------------------------------------
-- 6. What admins call, with their own sign-in
-- ----------------------------------------------------------------------

-- Whether the caller may run this game: an admin who may run live quizzes,
-- who gives the game's host code, and whose tries are not used up. Five
-- wrong codes against a game in fifteen minutes lock its host access.
create or replace function public.live_host_check(p_game_id uuid, p_host_code text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_tries integer;
  v_game  public.live_games;
  v_match boolean;
begin
  if not coalesce(public.has_permission('canManageLive'), false) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  select * into v_game from public.live_games g where g.id = p_game_id;
  if v_game is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  select count(*) into v_tries from public.live_events e
  where e.game_id = p_game_id and e.kind = 'host_code_wrong'
    and e.created_at > now() - interval '15 minutes';
  if v_tries >= 5 then
    return jsonb_build_object('ok', false, 'error', 'locked');
  end if;
  v_match := v_game.host_code_hash is not null
             and p_host_code is not null and p_host_code ~ '^[0-9]{5}$'
             and extensions.crypt(p_host_code, v_game.host_code_hash) = v_game.host_code_hash;
  if not v_match then
    perform public.live_note_wrong_code('host_code_wrong', p_game_id, coalesce(public.live_caller_key(), 'unknown'));
    return jsonb_build_object('ok', false, 'error', 'bad_code');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- Makes a game. The database gives the join code; the admin's host code is
-- kept as a hash. The game starts as a draft: nothing of it is public
-- until its lobby is opened.
create or replace function public.live_create_game(p_title text, p_class_year text, p_question_count integer, p_host_code text,
                                                   p_subject text default null, p_topics text[] default '{}',
                                                   p_question_seconds integer default 10, p_answer_seconds integer default 20,
                                                   p_guests_allowed boolean default false)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_admin   uuid := public.get_admin_id(auth.uid());
  v_title   text := nullif(btrim(coalesce(p_title, '')), '');
  v_subject text := nullif(btrim(coalesce(p_subject, '')), '');
  v_topics  text[];
  v_table   text;
  v_any     boolean;
  v_code    text;
  v_id      uuid;
  v_join    text;
begin
  if not coalesce(public.has_permission('canManageLive'), false) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if v_title is null or char_length(v_title) not between 3 and 80 then
    return jsonb_build_object('ok', false, 'error', 'bad_input', 'field', 'title');
  end if;
  if p_class_year is null or p_class_year not in ('year_6', 'year_9') then
    return jsonb_build_object('ok', false, 'error', 'bad_input', 'field', 'class_year');
  end if;
  if p_question_count is null or p_question_count not between 1 and 40 then
    return jsonb_build_object('ok', false, 'error', 'bad_input', 'field', 'question_count');
  end if;
  if p_question_seconds is null or p_question_seconds not between 2 and 120 then
    return jsonb_build_object('ok', false, 'error', 'bad_input', 'field', 'question_seconds');
  end if;
  if p_answer_seconds is null or p_answer_seconds not between 5 and 120 then
    return jsonb_build_object('ok', false, 'error', 'bad_input', 'field', 'answer_seconds');
  end if;
  if p_guests_allowed is null then
    return jsonb_build_object('ok', false, 'error', 'bad_input', 'field', 'guests_allowed');
  end if;
  if p_host_code is null or p_host_code !~ '^[0-9]{5}$' then
    return jsonb_build_object('ok', false, 'error', 'bad_input', 'field', 'host_code');
  end if;
  if exists (select 1 from unnest(coalesce(p_topics, '{}')) t where nullif(btrim(t), '') is null) then
    return jsonb_build_object('ok', false, 'error', 'bad_input', 'field', 'topics');
  end if;
  v_topics := coalesce((select array_agg(distinct btrim(t)) from unnest(coalesce(p_topics, '{}')) t
                        where nullif(btrim(t), '') is not null), '{}');
  v_table := case p_class_year when 'year_6' then 'quiz_questions_year6' else 'quiz_questions_year9' end;
  execute format('select exists (select 1 from public.%I q
                                 where ($1::text is null or q.subject = $1)
                                   and (cardinality($2::text[]) = 0 or q.topic = any ($2::text[])))', v_table)
    into v_any using v_subject, v_topics;
  if not v_any then
    return jsonb_build_object('ok', false, 'error', 'no_questions');
  end if;
  for v_i in 1..20 loop
    v_code := lpad(floor(random() * 100000)::integer::text, 5, '0');
    exit when v_code <> p_host_code
           and not exists (select 1 from public.live_games g
                           where g.join_code = v_code and g.state <> 'ended');
  end loop;
  begin
    insert into public.live_games (title, class_year, subject, topics, question_count, question_seconds,
                                   answer_seconds, guests_allowed, join_code, host_code_hash, created_by)
    values (v_title, p_class_year, v_subject, v_topics, p_question_count, p_question_seconds,
            p_answer_seconds, p_guests_allowed, v_code,
            extensions.crypt(p_host_code, extensions.gen_salt('bf', 8)), v_admin)
    returning id, join_code into v_id, v_join;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'try_again');
  end;
  return jsonb_build_object('ok', true, 'game_id', v_id, 'join_code', v_join);
end;
$$;

-- Everything the presenter screen shows, for the admin who opens it: the
-- game's state, who is in, and the question that is on. Which option is
-- right is in the answer only once the answer window is over.
create or replace function public.live_host_state(p_game_id uuid, p_host_code text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_check    jsonb := public.live_host_check(p_game_id, p_host_code);
  v_game     public.live_games;
  v_lq       public.live_questions;
  v_question jsonb := null;
  v_opens    timestamptz;
  v_closes   timestamptz;
  v_players  jsonb;
  v_answered integer;
begin
  if (v_check ->> 'ok') is distinct from 'true' then
    return v_check;
  end if;
  select * into v_game from public.live_games g where g.id = p_game_id;
  if v_game.state in ('question', 'scores') then
    select * into v_lq from public.live_questions lq
    where lq.game_id = p_game_id and lq.position = v_game.current_index;
    if v_lq is not null then
      v_opens  := v_game.question_started_at + make_interval(secs => v_game.question_seconds);
      v_closes := v_opens + make_interval(secs => v_game.answer_seconds);
      v_question := v_lq.content;
      if v_game.state = 'scores' or now() >= v_closes then
        v_question := v_question || jsonb_build_object('correct_index', v_lq.correct_index);
      end if;
      v_question := v_question || jsonb_build_object('opens_at', v_opens, 'closes_at', v_closes);
    end if;
  end if;
  select count(*) into v_answered from public.live_answers a
  where a.game_id = p_game_id and a.position = v_game.current_index;
  select coalesce(jsonb_agg(jsonb_build_object('id', lp.id, 'name', public.live_display_name(lp),
                                               'guest', lp.user_id is null, 'score', lp.score, 'removed', lp.removed)
                            order by lp.score desc, lp.created_at, lp.id), '[]'::jsonb)
  into v_players
  from public.live_players lp where lp.game_id = p_game_id;
  return jsonb_build_object('ok', true, 'game', public.live_public_state(v_game), 'players', v_players,
                            'question', v_question, 'answered', v_answered);
end;
$$;

-- ----------------------------------------------------------------------
-- 7. What the Edge Function calls with the service role, after it has
--    made sure of the caller with live_host_check()
-- ----------------------------------------------------------------------

-- A step of the game. Each step is legal from one state only, so a call
-- that comes twice, or late, changes nothing. The answer holds what the
-- room needs to hear: the question that starts, the option that was right
-- when a question closes, the scores, and the podium at the end.
create or replace function public.live_host_step(p_game_id uuid, p_action text, p_admin uuid default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_game     public.live_games;
  v_after    public.live_games;
  v_state    jsonb;
  v_out      jsonb;
  v_podium   jsonb := null;
  v_closed   jsonb := null;
  v_question jsonb := null;
  v_total    integer;
  v_answered integer;
  v_correct  smallint;
  v_playing  integer;
begin
  select * into v_game from public.live_games g where g.id = p_game_id for update;
  if v_game is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  v_out := jsonb_build_object('ok', true, 'action', p_action);
  if p_action = 'open_lobby' then
    if v_game.state <> 'draft' then
      return jsonb_build_object('ok', false, 'error', 'not_allowed', 'state', v_game.state);
    end if;
    update public.live_games set state = 'lobby' where id = p_game_id;
  elsif p_action = 'lock_lobby' or p_action = 'unlock_lobby' then
    if v_game.state <> 'lobby' then
      return jsonb_build_object('ok', false, 'error', 'not_allowed', 'state', v_game.state);
    end if;
    update public.live_games set lobby_locked = (p_action = 'lock_lobby') where id = p_game_id;
  elsif p_action = 'start' then
    if v_game.state <> 'lobby' then
      return jsonb_build_object('ok', false, 'error', 'not_allowed', 'state', v_game.state);
    end if;
    delete from public.live_questions where game_id = p_game_id;
    if public.live_pick_questions(p_game_id) = 0 then
      return jsonb_build_object('ok', false, 'error', 'no_questions');
    end if;
    update public.live_games set state = 'question', current_index = 0, question_started_at = now(), lobby_locked = true
    where id = p_game_id;
  elsif p_action = 'close_question' then
    if v_game.state <> 'question' then
      return jsonb_build_object('ok', false, 'error', 'not_allowed', 'state', v_game.state);
    end if;
    select lq.correct_index into v_correct from public.live_questions lq
    where lq.game_id = p_game_id and lq.position = v_game.current_index;
    select count(*) into v_answered from public.live_answers a
    where a.game_id = p_game_id and a.position = v_game.current_index;
    v_closed := jsonb_build_object('position', v_game.current_index, 'correct_index', v_correct, 'answered', v_answered);
    update public.live_games set state = 'scores' where id = p_game_id;
  elsif p_action = 'next' then
    if v_game.state <> 'scores' then
      return jsonb_build_object('ok', false, 'error', 'not_allowed', 'state', v_game.state);
    end if;
    select count(*) into v_total from public.live_questions lq where lq.game_id = p_game_id;
    if v_game.current_index + 1 >= v_total then
      -- the last question has been shown and its scores seen: the game ends
      v_podium := public.live_standings(p_game_id, 3);
      update public.live_games set state = 'ended', ended_at = now() where id = p_game_id;
      update public.live_players set nickname = null, guest_secret_hash = null
      where game_id = p_game_id and user_id is null and guest_secret_hash is not null;
    else
      update public.live_games set state = 'question', current_index = current_index + 1, question_started_at = now()
      where id = p_game_id;
    end if;
  elsif p_action = 'end' then
    if v_game.state = 'ended' then
      return jsonb_build_object('ok', false, 'error', 'not_allowed', 'state', v_game.state);
    end if;
    if v_game.state = 'question' then
      select lq.correct_index into v_correct from public.live_questions lq
      where lq.game_id = p_game_id and lq.position = v_game.current_index;
      select count(*) into v_answered from public.live_answers a
      where a.game_id = p_game_id and a.position = v_game.current_index;
      v_closed := jsonb_build_object('position', v_game.current_index, 'correct_index', v_correct, 'answered', v_answered);
    end if;
    if v_game.state <> 'draft' then
      v_podium := public.live_standings(p_game_id, 3);
    end if;
    update public.live_games set state = 'ended', ended_at = now() where id = p_game_id;
    update public.live_players set nickname = null, guest_secret_hash = null
    where game_id = p_game_id and user_id is null and guest_secret_hash is not null;
  else
    return jsonb_build_object('ok', false, 'error', 'unknown_action');
  end if;

  select * into v_after from public.live_games g where g.id = p_game_id;
  insert into public.live_events (game_id, kind, caller_key, detail)
  values (p_game_id, 'host_action', coalesce(md5(p_admin::text), 'host'),
          jsonb_build_object('action', p_action, 'from', v_game.state, 'to', v_after.state));

  v_state := public.live_public_state(v_after);
  if v_after.state = 'question' then
    select lq.content into v_question from public.live_questions lq
    where lq.game_id = p_game_id and lq.position = v_after.current_index;
    v_out := v_out || jsonb_build_object('question', v_question);
  elsif v_after.state = 'scores' then
    select count(*) into v_playing from public.live_players lp
    where lp.game_id = p_game_id and not lp.removed;
    v_out := v_out || jsonb_build_object('closed', v_closed,
                                         'scores', jsonb_build_object('top', public.live_standings(p_game_id, 5), 'players', v_playing));
  elsif v_after.state = 'ended' then
    select count(*) into v_playing from public.live_players lp
    where lp.game_id = p_game_id and not lp.removed;
    v_out := v_out || jsonb_build_object('closed', v_closed,
                                         'scores', jsonb_build_object('top', public.live_standings(p_game_id, 5), 'players', v_playing),
                                         'podium', v_podium);
  end if;
  return v_out || jsonb_build_object('game', v_state);
end;
$$;

-- Takes a player out of a game. A guest leaves nothing: the nickname and
-- the hash of the secret are set to null at once, so that the guest's
-- phone cannot read the game any more.
create or replace function public.live_remove_player(p_game_id uuid, p_player_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_guest   boolean;
  v_playing integer;
begin
  update public.live_players lp
  set removed = true,
      nickname = case when lp.user_id is null then null else lp.nickname end,
      guest_secret_hash = case when lp.user_id is null then null else lp.guest_secret_hash end
  where lp.id = p_player_id and lp.game_id = p_game_id and not lp.removed
  returning (lp.user_id is null) into v_guest;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  insert into public.live_events (game_id, kind, caller_key, detail)
  values (p_game_id, 'player_removed', 'host', jsonb_build_object('guest', v_guest));
  select count(*) into v_playing from public.live_players lp
  where lp.game_id = p_game_id and not lp.removed;
  return jsonb_build_object('ok', true, 'players', v_playing);
end;
$$;

-- A forgotten host code, set again. For a super admin only, because if
-- every admin could set it again, the code would keep none of them out.
-- The entry of the audit log is written in the same transaction, and the
-- wrong tries against the game are forgotten with the old code.
create or replace function public.live_reset_host_code(p_game_id uuid, p_new_code text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if not coalesce(public.is_super_admin(auth.uid()), false) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  if p_new_code is null or p_new_code !~ '^[0-9]{5}$' then
    return jsonb_build_object('ok', false, 'error', 'bad_input', 'field', 'host_code');
  end if;
  update public.live_games g
  set host_code_hash = extensions.crypt(p_new_code, extensions.gen_salt('bf', 8))
  where g.id = p_game_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  delete from public.live_events e where e.game_id = p_game_id and e.kind = 'host_code_wrong';
  insert into public.live_events (game_id, kind, caller_key, detail)
  values (p_game_id, 'host_code_reset', md5(auth.uid()::text), '{}');
  perform public.log_admin_action(public.get_admin_id(auth.uid()), 'live_host_code_reset', 'live_game', p_game_id,
                                  jsonb_build_object());
  return jsonb_build_object('ok', true);
end;
$$;

-- The report of a game, for the admin who may run it: every player's
-- place, score and how many they got right. A guest has no name here.
create or replace function public.live_report(p_game_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_game public.live_games;
  v_rows jsonb;
begin
  if not coalesce(public.has_permission('canManageLive'), false) then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  select * into v_game from public.live_games g where g.id = p_game_id;
  if v_game is null then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('place', r.place, 'name', public.live_display_name(lp), 'guest', r.user_id is null,
                                               'score', r.score, 'correct', r.correct, 'answered', r.answered, 'removed', r.removed)
                            order by r.place, r.created_at, r.id), '[]'::jsonb)
  into v_rows
  from (
    select lp.id, lp.user_id, lp.score, lp.removed, lp.created_at,
           rank() over (order by lp.score desc) as place,
           (select count(*) from public.live_answers a where a.player_id = lp.id) as answered,
           (select count(*) from public.live_answers a where a.player_id = lp.id and a.is_correct) as correct
    from public.live_players lp
    where lp.game_id = p_game_id
  ) r
  join public.live_players lp on lp.id = r.id;
  return jsonb_build_object('ok', true, 'game', public.live_public_state(v_game), 'players', v_rows);
end;
$$;

-- Who added a blocked word, for the record.
create or replace function public.live_stamp_word_added_by()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.added_by is null then
    new.added_by := public.get_admin_id(auth.uid());
  end if;
  return new;
end;
$$;

create trigger live_blocked_words_stamp_added_by
  before insert on public.live_blocked_words
  for each row execute function public.live_stamp_word_added_by();

-- ----------------------------------------------------------------------
-- 8. Who may call what
--    The project gives every new function in public to anon, authenticated
--    and service_role by default, and to PUBLIC. Each function is taken
--    back and given on purpose.
-- ----------------------------------------------------------------------

-- What players call: a visitor with no account, a signed-in student, and the service role.
revoke all on function public.live_channel_is_open(text) from public, anon, authenticated;
revoke all on function public.live_lookup_by_code(text) from public, anon, authenticated;
revoke all on function public.live_join_game(text, text, text) from public, anon, authenticated;
revoke all on function public.live_game_public_state(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.live_open_question(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.live_scores(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.live_submit_answer(uuid, integer, uuid, text) from public, anon, authenticated;
grant execute on function public.live_channel_is_open(text) to anon, authenticated, service_role;
grant execute on function public.live_lookup_by_code(text) to anon, authenticated, service_role;
grant execute on function public.live_join_game(text, text, text) to anon, authenticated, service_role;
grant execute on function public.live_game_public_state(uuid, uuid, text) to anon, authenticated, service_role;
grant execute on function public.live_open_question(uuid, uuid, text) to anon, authenticated, service_role;
grant execute on function public.live_scores(uuid, uuid, text) to anon, authenticated, service_role;
grant execute on function public.live_submit_answer(uuid, integer, uuid, text) to anon, authenticated, service_role;

-- What an admin calls with their own sign-in: the rules inside each one ask for the flag.
revoke all on function public.live_host_check(uuid, text) from public, anon, authenticated;
revoke all on function public.live_create_game(text, text, integer, text, text, text[], integer, integer, boolean) from public, anon, authenticated;
revoke all on function public.live_host_state(uuid, text) from public, anon, authenticated;
revoke all on function public.live_reset_host_code(uuid, text) from public, anon, authenticated;
revoke all on function public.live_report(uuid) from public, anon, authenticated;
grant execute on function public.live_host_check(uuid, text) to authenticated, service_role;
grant execute on function public.live_create_game(text, text, integer, text, text, text[], integer, integer, boolean) to authenticated, service_role;
grant execute on function public.live_host_state(uuid, text) to authenticated, service_role;
grant execute on function public.live_reset_host_code(uuid, text) to authenticated, service_role;
grant execute on function public.live_report(uuid) to authenticated, service_role;

-- What the Edge Function calls with the service role alone, after it has made sure of the caller.
revoke all on function public.live_host_step(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.live_remove_player(uuid, uuid) from public, anon, authenticated;
grant execute on function public.live_host_step(uuid, text, uuid) to service_role;
grant execute on function public.live_remove_player(uuid, uuid) to service_role;

-- The helpers and the trigger's function: for the functions above only.
revoke all on function public.live_caller_key() from public, anon, authenticated;
revoke all on function public.live_public_state(public.live_games) from public, anon, authenticated;
revoke all on function public.live_caller_player(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.live_display_name(public.live_players) from public, anon, authenticated;
revoke all on function public.live_clean_nickname(text) from public, anon, authenticated;
revoke all on function public.live_nickname_problem(uuid, text) from public, anon, authenticated;
revoke all on function public.live_note_wrong_code(text, uuid, text) from public, anon, authenticated;
revoke all on function public.live_standings(uuid, integer) from public, anon, authenticated;
revoke all on function public.live_pick_questions(uuid) from public, anon, authenticated;
revoke all on function public.live_stamp_word_added_by() from public, anon, authenticated;

/*
-- ROLLBACK of Éclat Live, step 1: it drops what the file made, in the reverse order.
drop policy if exists "Players can listen to a live game" on realtime.messages;
drop trigger if exists live_blocked_words_stamp_added_by on public.live_blocked_words;
drop function if exists public.live_stamp_word_added_by();
drop function if exists public.live_report(uuid);
drop function if exists public.live_reset_host_code(uuid, text);
drop function if exists public.live_remove_player(uuid, uuid);
drop function if exists public.live_host_step(uuid, text, uuid);
drop function if exists public.live_host_state(uuid, text);
drop function if exists public.live_create_game(text, text, integer, text, text, text[], integer, integer, boolean);
drop function if exists public.live_host_check(uuid, text);
drop function if exists public.live_submit_answer(uuid, integer, uuid, text);
drop function if exists public.live_scores(uuid, uuid, text);
drop function if exists public.live_open_question(uuid, uuid, text);
drop function if exists public.live_game_public_state(uuid, uuid, text);
drop function if exists public.live_join_game(text, text, text);
drop function if exists public.live_lookup_by_code(text);
drop function if exists public.live_pick_questions(uuid);
drop function if exists public.live_standings(uuid, integer);
drop function if exists public.live_note_wrong_code(text, uuid, text);
drop function if exists public.live_nickname_problem(uuid, text);
drop function if exists public.live_clean_nickname(text);
drop function if exists public.live_display_name(public.live_players);
drop function if exists public.live_caller_player(uuid, uuid, text);
drop function if exists public.live_public_state(public.live_games);
drop function if exists public.live_caller_key();
drop function if exists public.live_channel_is_open(text);
drop table if exists public.live_blocked_words;
drop table if exists public.live_events;
drop table if exists public.live_answers;
drop table if exists public.live_players;
drop table if exists public.live_questions;
drop table if exists public.live_games;
*/
