-- Éclat Live: live_pick_questions, the choosing of a game's questions, in one pass (2027-01-01).
--
-- Why. The first version (20270101130000) crossed the pool of questions with the count of the
-- pool's subjects, and the database made that count again for every question of the pool: 49,000
-- times for a mixed game of year 6, and thousands of times for a game of a whole subject. Such a
-- game could not be started: the statement was cancelled at the limit of eight seconds that the
-- gateway's roles work under. A game narrowed to a few topics drew on a pool small enough, and that
-- is all the rehearsal of step 1 had tried. Seen at the first live check of the Edge Function
-- live-game, on 2027-01-01.
--
-- What changes. Only the body of this one function. The count of subjects is now a subquery the
-- database runs once; the ranking by subject is done on the ids alone; the text of a question is
-- read only for the questions chosen. What is chosen, and how, is as before: questions with four
-- options and exactly one right, spread over the subjects, in a chance order, with the options of
-- each in a shuffled order that is the same for everybody. Timed on live, read-only, on 2027-01-01:
-- from 0.2 to 0.7 seconds once the cache is warm, and 2.6 seconds cold, where the old statement
-- did not end in two minutes.
--
-- The rollback is the comment block at the end of the file.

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
  -- One pass. The count of subjects is a subquery the database runs once. The first version crossed
  -- the pool with that count, and the count was made again for every question of the pool.
  execute format($f$
    with ids as (
      -- every question that may be drawn: of the subject and the topics, with four options and one right
      select q.id, q.subject
      from public.%I q
      where ($1::text is null or q.subject = $1)
        and (cardinality($2::text[]) = 0 or q.topic = any ($2::text[]))
        and q.id in (select o.question_id from public.%I o
                     group by o.question_id
                     having count(*) = 4 and count(*) filter (where o.is_correct) = 1)
    ), ranked as (
      -- a chance order inside each subject, so that a mixed set is spread over the subjects
      select id, row_number() over (partition by subject order by random()) as rn
      from ids
    ), chosen as (
      select id
      from ranked
      where rn <= ceil($3::numeric / greatest((select count(distinct subject) from ids), 1))
      order by random()
      limit $3
    ), shuffled as (
      -- the options in an order that depends on the game and on the question, the same for everybody
      select c.id,
             (select array_agg(o.id order by md5($4::text || c.id::text || o.id::text))
              from public.%I o where o.question_id = c.id) as order_ids
      from chosen c
    ), built as (
      select q.id, q.question_text, q.image_url, q.passage_id, s.order_ids,
             (select min(u.ord) - 1
              from unnest(s.order_ids) with ordinality u(id, ord)
              join public.%I o on o.id = u.id
              where o.is_correct) as correct_index
      from shuffled s
      join public.%I q on q.id = s.id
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
  $f$, v_tq, v_to, v_to, v_to, v_tq, v_tp, v_to)
  using v_game.subject, coalesce(v_game.topics, '{}'), v_game.question_count, p_game_id, v_game.class_year;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

/*
-- Rollback: puts back the first version of live_pick_questions, the one that crosses the pool with the count of subjects (20270101130000). A game of a whole subject, or mixed, cannot be started with it.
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
*/
