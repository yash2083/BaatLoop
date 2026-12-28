-- BaatLoop v5.0: Conversation Nudges, WebRTC LiveKit Calling, Voice Message Chains,
-- Ask Grandma Weekly Learning, Family Call Challenges & Family Connection Score.
-- Additive migration — preserves all existing tables and data.

-- 1) Extend messages for Voice Message Chain reply & forward relationships.
alter table public.messages
  add column if not exists reply_to_message_id uuid references public.messages (id) on delete set null,
  add column if not exists forwarded_from_message_id uuid references public.messages (id) on delete set null,
  add column if not exists chain_note text,
  add column if not exists addressed_to_user_id uuid references public.profiles (id) on delete set null;

create index if not exists idx_messages_reply_to on public.messages (reply_to_message_id);
create index if not exists idx_messages_forwarded_from on public.messages (forwarded_from_message_id);
create index if not exists idx_messages_addressed_to on public.messages (addressed_to_user_id);

-- 2) Extend family_quests for Family Call Challenges & transparent verification.
alter table public.family_quests
  add column if not exists challenge_kind text not null default 'quest'
    check (challenge_kind in ('quest', 'call_challenge')),
  add column if not exists verification_source text not null default 'self_reported'
    check (verification_source in ('self_reported', 'verified_call', 'verified_voice', 'verified_memory')),
  add column if not exists objective_type text not null default 'custom'
    check (objective_type in ('call', 'voice_chain', 'ask_grandma', 'group_call', 'recipe', 'custom')),
  add column if not exists linked_room_id uuid;

-- 3) Extend user_settings for privacy-respecting activity tracking & nudge frequency.
alter table public.user_settings
  add column if not exists track_connection_activity boolean not null default true,
  add column if not exists nudge_frequency text not null default 'weekly'
    check (nudge_frequency in ('daily', 'weekly', 'off'));

-- 4) AI-Powered Conversation Nudges
create table public.conversation_nudges (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.family_circles (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  target_member_id uuid references public.profiles (id) on delete set null,
  related_memory_id uuid references public.family_memories (id) on delete set null,
  title text not null,
  reason text not null default '',
  suggested_question text not null,
  nudge_type text not null default 'memory_followup'
    check (nudge_type in ('memory_followup', 'story_prompt', 'recipe_followup', 'group_call', 'checkin')),
  status text not null default 'active'
    check (status in ('active', 'dismissed', 'completed', 'saved', 'snoozed')),
  snoozed_until timestamptz,
  source_fingerprint text,
  ai_generated boolean not null default true,
  model_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5) WebRTC In-App Family Calling (LiveKit SFU — NOT PSTN / telephony)
create table public.call_rooms (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.family_circles (id) on delete cascade,
  created_by uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  title text not null default 'Family call',
  call_type text not null default 'audio' check (call_type in ('audio', 'video', 'group')),
  livekit_room_name text not null unique,
  status text not null default 'ringing'
    check (status in ('ringing', 'active', 'ended', 'missed', 'declined', 'cancelled', 'scheduled')),
  scheduled_for timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  recording_consent_all boolean not null default false,
  ai_companion_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.call_participants (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.call_rooms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  invite_status text not null default 'invited'
    check (invite_status in ('invited', 'ringing', 'accepted', 'declined', 'missed', 'joined', 'left')),
  joined_at timestamptz,
  left_at timestamptz,
  created_at timestamptz not null default now(),
  unique (room_id, user_id)
);

create table public.call_events (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.call_rooms (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  event_type text not null,
  payload_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 6) Ask Grandma — Weekly Family Learning Activities
create table public.weekly_learning_activities (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.family_circles (id) on delete cascade,
  created_by uuid not null references public.profiles (id) on delete cascade,
  target_member_id uuid references public.profiles (id) on delete set null,
  related_memory_id uuid references public.family_memories (id) on delete set null,
  week_key text not null,
  category text not null default 'family_history'
    check (category in ('recipe', 'hometown', 'language', 'tradition', 'childhood', 'photo_story', 'festival', 'first_job', 'family_history')),
  question text not null,
  reason text not null default '',
  status text not null default 'active' check (status in ('active', 'completed', 'skipped')),
  answer_text text,
  answer_audio_path text,
  answer_transcript text,
  saved_memory_id uuid references public.family_memories (id) on delete set null,
  shared_with_circle boolean not null default true,
  ai_generated boolean not null default true,
  model_id text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

-- 7) Family Connection Score Events (transparent, voluntary, opt-out supported)
create table public.connection_activity_events (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.family_circles (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  event_type text not null check (
    event_type in (
      'call_completed',
      'voice_message',
      'quest_completed',
      'memory_approved',
      'ask_grandma_completed',
      'chain_forwarded'
    )
  ),
  ref_id text,
  verification text not null default 'verified' check (verification in ('verified', 'self_reported')),
  week_key text not null,
  created_at timestamptz not null default now()
);

-- Covering FK & query indexes
create index idx_nudges_circle_user on public.conversation_nudges (circle_id, user_id, status, created_at desc);
create index idx_nudges_target on public.conversation_nudges (target_member_id);
create index idx_nudges_memory on public.conversation_nudges (related_memory_id);

create index idx_call_rooms_circle_created on public.call_rooms (circle_id, created_at desc);
create index idx_call_rooms_creator on public.call_rooms (created_by);
create index idx_call_rooms_conv on public.call_rooms (conversation_id);
create index idx_call_participants_room on public.call_participants (room_id);
create index idx_call_participants_user on public.call_participants (user_id);
create index idx_call_events_room on public.call_events (room_id, created_at asc);
create index idx_call_events_actor on public.call_events (actor_id);

create index idx_learning_circle_week on public.weekly_learning_activities (circle_id, week_key, created_at desc);
create index idx_learning_creator on public.weekly_learning_activities (created_by);
create index idx_learning_target on public.weekly_learning_activities (target_member_id);
create index idx_learning_rel_mem on public.weekly_learning_activities (related_memory_id);
create index idx_learning_saved_mem on public.weekly_learning_activities (saved_memory_id);

create index idx_conn_events_circle_week on public.connection_activity_events (circle_id, week_key, created_at desc);
create index idx_conn_events_user on public.connection_activity_events (user_id);

-- Row-Level Security
alter table public.conversation_nudges enable row level security;
alter table public.call_rooms enable row level security;
alter table public.call_participants enable row level security;
alter table public.call_events enable row level security;
alter table public.weekly_learning_activities enable row level security;
alter table public.connection_activity_events enable row level security;

create policy nudges_all on public.conversation_nudges
  for all to authenticated
  using (user_id = (select auth.uid()) and app_private.is_circle_member(circle_id))
  with check (user_id = (select auth.uid()) and app_private.is_circle_member(circle_id));

create policy call_rooms_select on public.call_rooms
  for select to authenticated
  using (app_private.is_circle_member(circle_id));
create policy call_rooms_insert on public.call_rooms
  for insert to authenticated
  with check (app_private.is_circle_member(circle_id) and created_by = (select auth.uid()));
create policy call_rooms_update on public.call_rooms
  for update to authenticated
  using (
    app_private.is_circle_member(circle_id)
    and (
      created_by = (select auth.uid())
      or exists (select 1 from public.call_participants cp where cp.room_id = call_rooms.id and cp.user_id = (select auth.uid()))
    )
  )
  with check (app_private.is_circle_member(circle_id));

create policy call_participants_select on public.call_participants
  for select to authenticated
  using (
    exists (select 1 from public.call_rooms cr where cr.id = call_participants.room_id and app_private.is_circle_member(cr.circle_id))
  );
create policy call_participants_manage on public.call_participants
  for all to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.call_rooms cr where cr.id = call_participants.room_id and cr.created_by = (select auth.uid()))
  )
  with check (
    user_id = (select auth.uid())
    or exists (select 1 from public.call_rooms cr where cr.id = call_participants.room_id and cr.created_by = (select auth.uid()))
  );

create policy call_events_select on public.call_events
  for select to authenticated
  using (
    exists (select 1 from public.call_rooms cr where cr.id = call_events.room_id and app_private.is_circle_member(cr.circle_id))
  );
create policy call_events_insert on public.call_events
  for insert to authenticated
  with check (
    actor_id = (select auth.uid())
    and exists (select 1 from public.call_rooms cr where cr.id = call_events.room_id and app_private.is_circle_member(cr.circle_id))
  );

create policy learning_select on public.weekly_learning_activities
  for select to authenticated
  using (app_private.is_circle_member(circle_id) and (shared_with_circle = true or created_by = (select auth.uid())));
create policy learning_insert on public.weekly_learning_activities
  for insert to authenticated
  with check (app_private.is_circle_member(circle_id) and created_by = (select auth.uid()));
create policy learning_update on public.weekly_learning_activities
  for update to authenticated
  using (app_private.is_circle_member(circle_id) and (created_by = (select auth.uid()) or target_member_id = (select auth.uid())))
  with check (app_private.is_circle_member(circle_id));

create policy conn_events_select on public.connection_activity_events
  for select to authenticated
  using (app_private.is_circle_member(circle_id));
create policy conn_events_insert on public.connection_activity_events
  for insert to authenticated
  with check (app_private.is_circle_member(circle_id) and user_id = (select auth.uid()));
