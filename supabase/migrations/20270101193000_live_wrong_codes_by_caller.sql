-- Éclat Live: wrong join codes are counted by the caller
--
-- A signed-in caller is counted by their id, as the plan of the live quiz has it: five wrong
-- join codes in ten minutes. A visitor has no id and stays counted by their network address,
-- which the platform sets from the connection (a list of addresses sent by the caller changes
-- nothing; read on live on 2027-01-01): thirty in ten minutes, because a classroom shares one
-- address and the typos of a room must not hold the whole room out.
--
-- Three functions, built from their text on live, each replaced and never dropped, so that owner,
-- privileges and settings stay: live_caller_key (who a caller is counted as), and the limit in
-- live_lookup_by_code and live_join_game. The lock of a host code is not touched: it counts by
-- game, five wrong host codes in fifteen minutes, and the key only notes who tried.
--
-- Wrong codes noted before this file stay in live_events under their old keys and age out after
-- ten minutes.
--
-- ROLLBACK: the three functions as they were on live before this file.
/*
CREATE OR REPLACE FUNCTION public.live_caller_key()
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;

CREATE OR REPLACE FUNCTION public.live_lookup_by_code(p_join_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;

CREATE OR REPLACE FUNCTION public.live_join_game(p_join_code text, p_nickname text DEFAULT NULL::text, p_guest_secret text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;
*/

CREATE OR REPLACE FUNCTION public.live_caller_key()
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_raw  text := nullif(btrim(current_setting('request.headers', true)), '');
  v_list text;
begin
  -- a signed-in caller is counted by who they are, whatever address they ask from
  if auth.uid() is not null then
    return 'user:' || md5(auth.uid()::text);
  end if;
  if v_raw ~ '^\s*\{' then
    v_list := coalesce(v_raw::jsonb ->> 'x-forwarded-for', v_raw::jsonb ->> 'x-real-ip');
    if nullif(btrim(v_list), '') is not null then
      -- a list of addresses: the last was added by the nearest server, so that is the one to trust
      return 'ip:' || md5(btrim(regexp_replace(v_list, '^.*,\s*', '')));
    end if;
  end if;
  return null;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.live_lookup_by_code(p_join_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    -- five for a signed-in caller, thirty for a visitor: a room shares one address
    if v_tries >= (case when v_key like 'user:%' then 5 else 30 end) then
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
$function$
;

CREATE OR REPLACE FUNCTION public.live_join_game(p_join_code text, p_nickname text DEFAULT NULL::text, p_guest_secret text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    -- five for a signed-in caller, thirty for a visitor: a room shares one address
    if v_tries >= (case when v_key like 'user:%' then 5 else 30 end) then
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
$function$
;
