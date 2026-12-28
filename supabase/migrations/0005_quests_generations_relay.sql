-- BaatLoop v3.0: Conversation Relay upgrades, Family Quests, and Three Generations
-- Additive migration (preserves all existing tables and data).
-- Follows Supabase RLS best practices: TO authenticated, (select auth.uid()), app_private.is_circle_member(uuid), FK indexes.

-- 1) Optional user-provided generation / life-stage label (never inferred from voice).
alter table public.family_members
  add column if not exists generation_label text
  check (generation_label is null or generation_label in ('grandparent', 'parent', 'young_adult', 'child', 'other'));

-- 2) Conversation Relay metadata & cross-feature links.
alter table public.conversations
  add column if not exists conversation_type text not null default 'general'
    check (conversation_type in ('general', 'relay', 'quest', 'three_generations')),
  add column if not exists status text not null default 'active'
    check (status in ('active', 'archived')),
  add column if not exists linked_quest_id uuid,
  add column if not exists linked_activity_id uuid;

-- 3) Family Quests
create table public.family_quests (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.family_circles (id) on delete cascade,
  title text not null,
  description text not null default '',
  category text not null check (
    category in (
      'childhood_stories',
      'family_traditions',
      'daily_connection',
      'generational_learning',
      'family_trivia',
      'creativity_activities'
    )
  ),
  instructions jsonb not null default '[]'::jsonb,
  difficulty text not null default 'easy' check (difficulty in ('easy', 'medium', 'deep')),
  quest_type text not null default 'daily' check (quest_type in ('daily', 'weekly', 'group', 'individual')),
  status text not null default 'active' check (status in ('active', 'completed', 'archived')),
  due_date date,
  points_reward integer not null default 20 check (points_reward between 1 and 200),
  ai_generated boolean not null default false,
  created_by_model text,
  source_conversation_id uuid references public.conversations (id) on delete set null,
  source_activity_id uuid,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.quest_participants (
  id uuid primary key default gen_random_uuid(),
  quest_id uuid not null references public.family_quests (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  participation_status text not null default 'joined' check (participation_status in ('invited', 'joined', 'skipped')),
  completion_status text not null default 'pending' check (completion_status in ('pending', 'completed')),
  points_earned integer not null default 0 check (points_earned >= 0),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (quest_id, user_id)
);

create table public.quest_responses (
  id uuid primary key default gen_random_uuid(),
  quest_id uuid not null references public.family_quests (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  text_response text,
  audio_path text,
  duration_sec integer,
  transcript text,
  language_code text not null default 'en-IN',
  linked_conversation_id uuid references public.conversations (id) on delete set null,
  created_at timestamptz not null default now()
);

-- 4) Three Generations ("One Question. Three Perspectives.")
create table public.three_generations_activities (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.family_circles (id) on delete cascade,
  question text not null,
  category text not null default 'happiness_and_life' check (
    category in (
      'childhood_memories',
      'love_relationships',
      'career_ambitions',
      'happiness_and_life',
      'family_traditions',
      'technology_society',
      'parenting_education',
      'festivals_celebrations',
      'life_lessons',
      'dreams_aspirations',
      'custom'
    )
  ),
  status text not null default 'collecting' check (status in ('collecting', 'compared', 'completed')),
  allow_partial_comparison boolean not null default true,
  source_conversation_id uuid references public.conversations (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table public.generation_participants (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.three_generations_activities (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  response_status text not null default 'pending' check (response_status in ('pending', 'responded', 'skipped')),
  created_at timestamptz not null default now(),
  unique (activity_id, user_id)
);

create table public.generation_responses (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.three_generations_activities (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  response_text text,
  audio_path text,
  duration_sec integer,
  transcript text,
  original_language text not null default 'en-IN',
  translations_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (activity_id, user_id)
);

create table public.perspective_comparisons (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null unique references public.three_generations_activities (id) on delete cascade,
  shared_themes jsonb not null default '[]'::jsonb,
  differences jsonb not null default '[]'::jsonb,
  highlights jsonb not null default '[]'::jsonb,
  summary text not null default '',
  suggested_followup_question text,
  model_id text not null default 'sarvam-105b',
  generated_at timestamptz not null default now()
);

create table public.family_roundtables (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.three_generations_activities (id) on delete cascade,
  title text not null,
  script text not null,
  narration_audio_path text,
  narration_language text not null default 'en-IN',
  narration_duration_sec integer,
  tts_model text,
  status text not null default 'ready' check (status in ('ready', 'text_only', 'failed')),
  next_quest_suggestion text,
  created_at timestamptz not null default now()
);

-- Covering indexes for foreign keys and frequent list queries
create index idx_family_quests_circle_created on public.family_quests (circle_id, created_at desc);
create index idx_family_quests_source_conv on public.family_quests (source_conversation_id);
create index idx_family_quests_created_by on public.family_quests (created_by);
create index idx_quest_participants_quest on public.quest_participants (quest_id);
create index idx_quest_participants_user on public.quest_participants (user_id);
create index idx_quest_responses_quest_created on public.quest_responses (quest_id, created_at asc);
create index idx_quest_responses_user on public.quest_responses (user_id);
create index idx_quest_responses_conv on public.quest_responses (linked_conversation_id);

create index idx_three_gen_circle_created on public.three_generations_activities (circle_id, created_at desc);
create index idx_three_gen_source_conv on public.three_generations_activities (source_conversation_id);
create index idx_three_gen_created_by on public.three_generations_activities (created_by);
create index idx_gen_participants_activity on public.generation_participants (activity_id);
create index idx_gen_participants_user on public.generation_participants (user_id);
create index idx_gen_responses_activity on public.generation_responses (activity_id);
create index idx_gen_responses_user on public.generation_responses (user_id);
create index idx_roundtables_activity on public.family_roundtables (activity_id, created_at desc);

-- Enable RLS on all new tables
alter table public.family_quests enable row level security;
alter table public.quest_participants enable row level security;
alter table public.quest_responses enable row level security;
alter table public.three_generations_activities enable row level security;
alter table public.generation_participants enable row level security;
alter table public.generation_responses enable row level security;
alter table public.perspective_comparisons enable row level security;
alter table public.family_roundtables enable row level security;

-- RLS Policies (circle-member scoped)
create policy "family_quests_member_select"
  on public.family_quests for select to authenticated
  using (app_private.is_circle_member(circle_id));
create policy "family_quests_member_insert"
  on public.family_quests for insert to authenticated
  with check (app_private.is_circle_member(circle_id) and created_by = (select auth.uid()));

create policy "quest_participants_member_select"
  on public.quest_participants for select to authenticated
  using (exists (select 1 from public.family_quests q where q.id = quest_participants.quest_id and app_private.is_circle_member(q.circle_id)));
create policy "quest_participants_self_upsert"
  on public.quest_participants for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.family_quests q where q.id = quest_participants.quest_id and app_private.is_circle_member(q.circle_id)));

create policy "quest_responses_member_select"
  on public.quest_responses for select to authenticated
  using (exists (select 1 from public.family_quests q where q.id = quest_responses.quest_id and app_private.is_circle_member(q.circle_id)));
create policy "quest_responses_self_insert"
  on public.quest_responses for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.family_quests q where q.id = quest_responses.quest_id and app_private.is_circle_member(q.circle_id)));

create policy "three_gen_member_select"
  on public.three_generations_activities for select to authenticated
  using (app_private.is_circle_member(circle_id));
create policy "three_gen_member_insert"
  on public.three_generations_activities for insert to authenticated
  with check (app_private.is_circle_member(circle_id) and created_by = (select auth.uid()));

create policy "gen_participants_member_select"
  on public.generation_participants for select to authenticated
  using (exists (select 1 from public.three_generations_activities a where a.id = generation_participants.activity_id and app_private.is_circle_member(a.circle_id)));

create policy "gen_responses_member_select"
  on public.generation_responses for select to authenticated
  using (exists (select 1 from public.three_generations_activities a where a.id = generation_responses.activity_id and app_private.is_circle_member(a.circle_id)));
create policy "gen_responses_self_insert"
  on public.generation_responses for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.three_generations_activities a where a.id = generation_responses.activity_id and app_private.is_circle_member(a.circle_id)));

create policy "perspective_comparisons_member_select"
  on public.perspective_comparisons for select to authenticated
  using (exists (select 1 from public.three_generations_activities a where a.id = perspective_comparisons.activity_id and app_private.is_circle_member(a.circle_id)));

create policy "family_roundtables_member_select"
  on public.family_roundtables for select to authenticated
  using (exists (select 1 from public.three_generations_activities a where a.id = family_roundtables.activity_id and app_private.is_circle_member(a.circle_id)));
