-- NET-03-5 Interests & intents (Stretch): onboarding questions.
--
-- Organizers add questions to an event (single or multiple choice, required or optional). Each
-- answer option maps to one of the event's tags. When an attendee answers, the tags of the chosen
-- options become their INTERESTS (attendee_tags, kind 'interest'), so answers count in matching
-- (matchScore / _is_match read attendee_tags; nothing else changes there).
--
--   * onboarding_questions: prompt, kind (single | multiple), required, sort_order.
--   * onboarding_options:   label + tag_id, per question.
--   * onboarding_answers:   the options an attendee chose. Written only by set_my_onboarding_answers().
--   * onboarding_submissions: when the attendee last saved their answers. Until they have saved
--     once (and while a required question is unanswered) the app shows the questions before
--     recommendations.
--   * set_my_onboarding_answers(event, option_ids): replaces the caller's answers in one
--     transaction and updates the interest tags they bring. Errors NW003, NW005, NW010 (more than
--     10 interests), NW021 (two answers to a single-choice question), NW022 (a required question
--     is unanswered). Archived tags are skipped, not refused.

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------
create table networking.onboarding_questions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references networking.events (id) on delete cascade,
  prompt text not null,
  kind text not null default 'single',
  required boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint onboarding_questions_event_id_id_key unique (event_id, id),
  constraint onboarding_questions_prompt_length check (char_length(btrim(prompt)) between 1 and 200),
  constraint onboarding_questions_kind_check check (kind in ('single', 'multiple'))
);

create index onboarding_questions_event_idx on networking.onboarding_questions (event_id, sort_order);

comment on table networking.onboarding_questions is
  'NET-03-5: questions attendees answer after joining. Each option maps to a tag that becomes an interest.';

create table networking.onboarding_options (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references networking.events (id) on delete cascade,
  question_id uuid not null,
  tag_id uuid not null,
  label text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint onboarding_options_event_id_id_key unique (event_id, id),
  constraint onboarding_options_event_question_id_key unique (event_id, question_id, id),
  constraint onboarding_options_question_fk foreign key (event_id, question_id)
    references networking.onboarding_questions (event_id, id) on delete cascade,
  constraint onboarding_options_tag_fk foreign key (event_id, tag_id)
    references networking.tags (event_id, id) on delete cascade,
  constraint onboarding_options_label_length check (char_length(btrim(label)) between 1 and 100)
);

-- One option per tag in a question (two options giving the same tag would be indistinguishable).
create unique index onboarding_options_question_tag_key on networking.onboarding_options (question_id, tag_id);
create index onboarding_options_tag_idx on networking.onboarding_options (event_id, tag_id);

comment on column networking.onboarding_options.tag_id is
  'The tag an attendee gets as an interest when they choose this option.';

create table networking.onboarding_answers (
  event_id uuid not null references networking.events (id) on delete cascade,
  attendee_id uuid not null,
  question_id uuid not null,
  option_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (attendee_id, option_id),
  constraint onboarding_answers_attendee_fk foreign key (event_id, attendee_id)
    references networking.attendees (event_id, id) on delete cascade,
  constraint onboarding_answers_option_fk foreign key (event_id, question_id, option_id)
    references networking.onboarding_options (event_id, question_id, id) on delete cascade
);

create index onboarding_answers_event_idx on networking.onboarding_answers (event_id, question_id);

create table networking.onboarding_submissions (
  event_id uuid not null references networking.events (id) on delete cascade,
  attendee_id uuid primary key,
  submitted_at timestamptz not null default now(),
  constraint onboarding_submissions_attendee_fk foreign key (event_id, attendee_id)
    references networking.attendees (event_id, id) on delete cascade
);

comment on table networking.onboarding_submissions is
  'NET-03-5: the attendee saved their onboarding answers at least once (written by set_my_onboarding_answers).';

-- Prompts and labels: trimmed, inner whitespace collapsed (same as tag names).
create or replace function networking.onboarding_text_normalize()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'onboarding_questions' then
    new.prompt := pg_catalog.btrim(pg_catalog.regexp_replace(new.prompt, '\s+', ' ', 'g'));
  else
    new.label := pg_catalog.btrim(pg_catalog.regexp_replace(new.label, '\s+', ' ', 'g'));
  end if;
  return new;
end;
$$;

create trigger onboarding_questions_normalize
  before insert or update of prompt on networking.onboarding_questions
  for each row execute function networking.onboarding_text_normalize();

create trigger onboarding_options_normalize
  before insert or update of label on networking.onboarding_options
  for each row execute function networking.onboarding_text_normalize();

-- An option's question cannot change (its answers reference the pair).
create or replace function networking.onboarding_options_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.question_id is distinct from old.question_id or new.event_id is distinct from old.event_id then
    raise exception 'an option cannot move to another question' using errcode = 'NW003';
  end if;
  return new;
end;
$$;

create trigger onboarding_options_guard
  before update on networking.onboarding_options
  for each row execute function networking.onboarding_options_guard();

-- ---------------------------------------------------------------------------------------------
-- RLS: questions and options are event configuration (organizers write, attendees read);
-- answers and submissions are the attendee's own (organizers read; nobody writes directly).
-- ---------------------------------------------------------------------------------------------
alter table networking.onboarding_questions enable row level security;
alter table networking.onboarding_options enable row level security;
alter table networking.onboarding_answers enable row level security;
alter table networking.onboarding_submissions enable row level security;

create policy "onboarding_questions_select" on networking.onboarding_questions for select to authenticated
  using (networking.can_manage_event(event_id) or networking.is_event_attendee(event_id) or (select networking.is_admin()));
create policy "onboarding_questions_insert" on networking.onboarding_questions for insert to authenticated
  with check (networking.can_manage_event(event_id));
create policy "onboarding_questions_update" on networking.onboarding_questions for update to authenticated
  using (networking.can_manage_event(event_id)) with check (networking.can_manage_event(event_id));
create policy "onboarding_questions_delete" on networking.onboarding_questions for delete to authenticated
  using (networking.can_manage_event(event_id));

create policy "onboarding_options_select" on networking.onboarding_options for select to authenticated
  using (networking.can_manage_event(event_id) or networking.is_event_attendee(event_id) or (select networking.is_admin()));
create policy "onboarding_options_insert" on networking.onboarding_options for insert to authenticated
  with check (networking.can_manage_event(event_id));
create policy "onboarding_options_update" on networking.onboarding_options for update to authenticated
  using (networking.can_manage_event(event_id)) with check (networking.can_manage_event(event_id));
create policy "onboarding_options_delete" on networking.onboarding_options for delete to authenticated
  using (networking.can_manage_event(event_id));

create policy "onboarding_answers_select" on networking.onboarding_answers for select to authenticated
  using (networking.is_my_attendee(attendee_id) or networking.can_manage_event(event_id) or (select networking.is_admin()));
create policy "onboarding_answers_insert_none" on networking.onboarding_answers for insert to authenticated
  with check (false);
create policy "onboarding_answers_update_none" on networking.onboarding_answers for update to authenticated
  using (false) with check (false);
create policy "onboarding_answers_delete_none" on networking.onboarding_answers for delete to authenticated
  using (false);

create policy "onboarding_submissions_select" on networking.onboarding_submissions for select to authenticated
  using (networking.is_my_attendee(attendee_id) or networking.can_manage_event(event_id) or (select networking.is_admin()));
create policy "onboarding_submissions_insert_none" on networking.onboarding_submissions for insert to authenticated
  with check (false);
create policy "onboarding_submissions_update_none" on networking.onboarding_submissions for update to authenticated
  using (false) with check (false);
create policy "onboarding_submissions_delete_none" on networking.onboarding_submissions for delete to authenticated
  using (false);

revoke insert, update, delete, truncate on networking.onboarding_answers from authenticated;
revoke insert, update, delete, truncate on networking.onboarding_submissions from authenticated;

-- ---------------------------------------------------------------------------------------------
-- set_my_onboarding_answers(event, option_ids): replace the caller's answers in one transaction.
--
-- 1. Checks: the caller is a joined attendee (NW003), every option is one of this event's (NW005),
--    at most one option per single-choice question (NW021), every required question that has
--    options has an answer (NW022).
-- 2. Interest tags: tags of options that are no longer chosen are removed from the caller's
--    interests (unless another chosen option still gives them); tags of chosen options are added
--    as interests if the caller does not have them yet. Archived tags are not added. The
--    attendee_tags rules trigger still applies (NW010: at most 10 interests).
-- 3. Records the submission (onboarding_submissions.submitted_at).
-- ---------------------------------------------------------------------------------------------
create or replace function networking.set_my_onboarding_answers(event uuid, option_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attendee uuid;
  v_old_tags uuid[];
  v_new_tags uuid[];
begin
  v_attendee := networking.my_attendee_id(event);
  if v_attendee is null then
    raise exception 'join the event to answer its questions' using errcode = 'NW003';
  end if;

  option_ids := coalesce(option_ids, '{}');
  if pg_catalog.array_position(option_ids, null) is not null then
    raise exception 'option ids cannot be null' using errcode = '22004';
  end if;
  option_ids := array(select distinct u from pg_catalog.unnest(option_ids) as u);

  -- Serializes concurrent saves of one attendee (and their tag changes).
  perform 1 from networking.attendees a where a.id = v_attendee for update;

  if exists (
    select 1 from pg_catalog.unnest(option_ids) as u (option_id)
    where not exists (
      select 1 from networking.onboarding_options o where o.id = u.option_id and o.event_id = event
    )
  ) then
    raise exception 'unknown answer option' using errcode = 'NW005';
  end if;

  if exists (
    select 1
    from networking.onboarding_options o
    join networking.onboarding_questions q on q.id = o.question_id
    where o.id = any (option_ids) and q.kind = 'single'
    group by q.id
    having pg_catalog.count(*) > 1
  ) then
    raise exception 'pick one answer for a single-choice question' using errcode = 'NW021';
  end if;

  if exists (
    select 1 from networking.onboarding_questions q
    where q.event_id = event
      and q.required
      -- A question without options is never shown, so it cannot be required yet.
      and exists (select 1 from networking.onboarding_options o where o.question_id = q.id)
      and not exists (
        select 1 from networking.onboarding_options o where o.question_id = q.id and o.id = any (option_ids)
      )
  ) then
    raise exception 'answer every required question' using errcode = 'NW022';
  end if;

  select coalesce(array_agg(distinct o.tag_id), '{}') into v_old_tags
  from networking.onboarding_answers a
  join networking.onboarding_options o on o.id = a.option_id
  where a.attendee_id = v_attendee;

  select coalesce(array_agg(distinct o.tag_id), '{}') into v_new_tags
  from networking.onboarding_options o
  where o.id = any (option_ids);

  delete from networking.onboarding_answers a
  where a.attendee_id = v_attendee and not (a.option_id = any (option_ids));

  insert into networking.onboarding_answers (event_id, attendee_id, question_id, option_id)
  select event, v_attendee, o.question_id, o.id
  from networking.onboarding_options o
  where o.id = any (option_ids)
  on conflict (attendee_id, option_id) do nothing;

  -- Interests that came from answers the caller no longer gives.
  delete from networking.attendee_tags x
  where x.attendee_id = v_attendee
    and x.kind = 'interest'
    and x.tag_id = any (v_old_tags)
    and not (x.tag_id = any (v_new_tags));

  -- Interests the chosen answers bring (removals first, so the 10-tag limit counts the result).
  insert into networking.attendee_tags (event_id, attendee_id, tag_id, kind)
  select event, v_attendee, t.id, 'interest'
  from networking.tags t
  where t.event_id = event
    and t.id = any (v_new_tags)
    and t.archived_at is null
    and not exists (
      select 1 from networking.attendee_tags x
      where x.attendee_id = v_attendee and x.tag_id = t.id and x.kind = 'interest'
    );

  insert into networking.onboarding_submissions (event_id, attendee_id)
  values (event, v_attendee)
  on conflict (attendee_id) do update set submitted_at = pg_catalog.now();
end;
$$;

comment on function networking.set_my_onboarding_answers(uuid, uuid[]) is
  'NET-03-5: replaces the caller''s onboarding answers; their option tags become interests. Errors NW003, NW005, NW010, NW021, NW022.';

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------
revoke all on function networking.onboarding_text_normalize() from public, anon, authenticated;
revoke all on function networking.onboarding_options_guard() from public, anon, authenticated;

revoke all on function networking.set_my_onboarding_answers(uuid, uuid[]) from public, anon;
grant execute on function networking.set_my_onboarding_answers(uuid, uuid[]) to authenticated, service_role;
