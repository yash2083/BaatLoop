-- BaatLoop initial PostgreSQL / Supabase migration
-- Follows PRD §10, Build Plan Phase 2-7, and Supabase RLS best practices:
-- - RLS enabled on every table in public
-- - TO authenticated (never deprecated auth.role())
-- - (select auth.uid()) for planner initPlan caching
-- - UPDATE policies define both USING and WITH CHECK
-- - Helper functions live in non-exposed schema app_private with search_path = ''
-- - Private storage buckets with path-scoped policies

create extension if not exists pgcrypto;

-- Non-exposed schema for internal RLS helpers (avoids recursive RLS lookups on family_members).
create schema if not exists app_private;
revoke all on schema app_private from public;
grant usage on schema app_private to authenticated;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.circle_role as enum ('owner', 'admin', 'member');
create type public.member_status as enum ('invited', 'active', 'removed');
create type public.message_type as enum ('voice', 'text', 'system');
create type public.processing_status as enum (
  'queued',
  'transcribing',
  'translating',
  'generating_audio',
  'ready',
  'partial',
  'failed'
);
create type public.transcript_kind as enum ('raw', 'dictated');
create type public.variant_status as enum ('queued', 'ready', 'failed');
create type public.challenge_status as enum ('active', 'completed', 'paused');

-- ---------------------------------------------------------------------------
-- Core tables
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  avatar_path text,
  interface_language text not null default 'en-IN',
  preferred_spoken_language text not null default 'en-IN',
  is_developer boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_settings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  default_outgoing_language text not null default 'en-IN',
  translation_style text not null default 'natural' check (translation_style in ('natural', 'literal')),
  auto_translated_audio boolean not null default true,
  default_voice text not null default '',
  playback_speed numeric(3, 2) not null default 1.00 check (playback_speed between 0.5 and 2.0),
  profile_visibility text not null default 'circle' check (profile_visibility in ('circle', 'admins')),
  notify_new_messages boolean not null default true,
  notify_challenge boolean not null default true,
  quiet_hours_enabled boolean not null default false,
  quiet_from text not null default '22:00',
  quiet_to text not null default '07:00',
  updated_at timestamptz not null default now()
);

create table public.family_circles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 120),
  created_by uuid not null references public.profiles (id),
  avatar_path text,
  default_language text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

create table public.circle_admin_settings (
  circle_id uuid primary key references public.family_circles (id) on delete cascade,
  challenge_enabled boolean not null default true,
  challenge_reminders boolean not null default false,
  invite_expiry_days integer not null default 7 check (invite_expiry_days between 1 and 90),
  updated_at timestamptz not null default now()
);

create table public.family_members (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.family_circles (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.circle_role not null default 'member',
  status public.member_status not null default 'active',
  relationship text,
  joined_at timestamptz,
  last_active_at timestamptz not null default now(),
  unique (circle_id, user_id)
);

create table public.family_invites (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.family_circles (id) on delete cascade,
  token_hash text not null unique,
  token_hint text not null default '',
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  max_uses integer not null default 5 check (max_uses >= 1),
  uses_count integer not null default 0 check (uses_count >= 0),
  revoked_at timestamptz
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.family_circles (id) on delete cascade,
  title text,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.conversation_members (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  muted_at timestamptz,
  primary key (conversation_id, user_id)
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id),
  message_type public.message_type not null,
  text_body text,
  attachment_name text,
  original_audio_path text,
  duration_sec integer check (duration_sec is null or duration_sec >= 0),
  source_language text,
  processing_status public.processing_status not null default 'ready',
  failed_steps jsonb not null default '[]'::jsonb,
  idempotency_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (conversation_id, sender_id, idempotency_key)
);

create table public.message_transcripts (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages (id) on delete cascade,
  transcript_text text not null,
  language_code text not null,
  transcript_kind public.transcript_kind not null default 'raw',
  provider_model text not null,
  created_at timestamptz not null default now()
);

create table public.message_translations (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages (id) on delete cascade,
  recipient_language text not null,
  translated_text text not null default '',
  translation_model text not null,
  style text not null default 'natural',
  status public.variant_status not null default 'queued',
  created_at timestamptz not null default now(),
  unique (message_id, recipient_language, style)
);

create table public.message_audio_variants (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages (id) on delete cascade,
  recipient_language text not null,
  audio_path text,
  audio_duration_sec integer,
  tts_model text not null,
  status public.variant_status not null default 'queued',
  created_at timestamptz not null default now(),
  unique (message_id, recipient_language, tts_model)
);

create table public.message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  reaction text not null,
  created_at timestamptz not null default now(),
  unique (message_id, user_id, reaction)
);

create table public.daily_prompts (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid references public.family_circles (id) on delete cascade,
  prompt_text text not null,
  language_code text not null default 'en-IN',
  theme text not null default 'warmth',
  created_by_model text not null default 'curated',
  active_date date not null default current_date,
  created_at timestamptz not null default now()
);

create table public.challenge_enrolments (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.family_circles (id) on delete cascade,
  challenge_key text not null default 'reconnect-7d',
  starts_on date not null default current_date,
  status public.challenge_status not null default 'active',
  created_at timestamptz not null default now()
);

create table public.challenge_completions (
  id uuid primary key default gen_random_uuid(),
  enrolment_id uuid not null references public.challenge_enrolments (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  day_number integer not null check (day_number between 1 and 7),
  status text not null default 'completed' check (status in ('completed', 'skipped')),
  evidence_message_id uuid references public.messages (id) on delete set null,
  linked_conversation_id uuid references public.conversations (id) on delete set null,
  completed_at timestamptz not null default now(),
  unique (enrolment_id, user_id, day_number)
);

create table public.family_documents (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.family_circles (id) on delete cascade,
  uploaded_by uuid not null references public.profiles (id),
  name text not null,
  category text not null default 'document' check (category in ('document', 'media', 'moment')),
  file_type text not null check (file_type in ('pdf', 'image', 'audio', 'video', 'text')),
  storage_path text not null,
  document_type text not null default 'general',
  parse_status text not null default 'processing' check (parse_status in ('processing', 'ready', 'failed')),
  parsed_text text,
  extracted_json jsonb,
  reviewed boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.ai_job_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles (id) on delete set null,
  circle_id uuid references public.family_circles (id) on delete set null,
  job_type text not null,
  provider text not null default 'sarvam',
  model_id text not null,
  status text not null,
  input_tokens integer,
  output_tokens integer,
  latency_ms integer,
  estimated_credits numeric(10, 4) not null default 0,
  error_code text,
  idempotency_key text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create table public.consent_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  consent_type text not null check (consent_type in ('voice_agent_calls', 'voice_clone', 'content_processing')),
  scope jsonb not null default '{}'::jsonb,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz
);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------
create index idx_family_circles_created_by on public.family_circles (created_by);
create index idx_family_members_user_id on public.family_members (user_id) where status = 'active';
create index idx_family_members_circle_status on public.family_members (circle_id, status);
create index idx_family_invites_circle_id on public.family_invites (circle_id);
create index idx_conversations_circle_updated on public.conversations (circle_id, updated_at desc);
create index idx_conversation_members_user_id on public.conversation_members (user_id);
create index idx_messages_conversation_created on public.messages (conversation_id, created_at desc) where deleted_at is null;
create index idx_messages_sender_id on public.messages (sender_id);
create index idx_message_transcripts_message_id on public.message_transcripts (message_id);
create index idx_message_translations_message_id on public.message_translations (message_id);
create index idx_message_audio_variants_message_id on public.message_audio_variants (message_id);
create index idx_message_reactions_message_id on public.message_reactions (message_id);
create index idx_daily_prompts_circle_date on public.daily_prompts (circle_id, active_date desc);
create index idx_challenge_enrolments_circle on public.challenge_enrolments (circle_id, created_at desc);
create index idx_challenge_completions_enrolment on public.challenge_completions (enrolment_id);
create index idx_family_documents_circle on public.family_documents (circle_id, created_at desc);
create index idx_ai_job_runs_circle_created on public.ai_job_runs (circle_id, created_at desc);
create index idx_consent_records_user_type on public.consent_records (user_id, consent_type);

-- ---------------------------------------------------------------------------
-- updated_at trigger
-- ---------------------------------------------------------------------------
create or replace function app_private.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger trg_profiles_updated_at before update on public.profiles
  for each row execute function app_private.set_updated_at();
create trigger trg_user_settings_updated_at before update on public.user_settings
  for each row execute function app_private.set_updated_at();
create trigger trg_family_circles_updated_at before update on public.family_circles
  for each row execute function app_private.set_updated_at();
create trigger trg_circle_admin_settings_updated_at before update on public.circle_admin_settings
  for each row execute function app_private.set_updated_at();
create trigger trg_conversations_updated_at before update on public.conversations
  for each row execute function app_private.set_updated_at();
create trigger trg_messages_updated_at before update on public.messages
  for each row execute function app_private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Internal RLS helpers (non-exposed schema, caller checked via auth.uid())
-- ---------------------------------------------------------------------------
create or replace function app_private.is_circle_member(target_circle uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1
    from public.family_members fm
    where fm.circle_id = target_circle
      and fm.user_id = (select auth.uid())
      and fm.status = 'active'
  );
$$;

create or replace function app_private.is_circle_admin(target_circle uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1
    from public.family_members fm
    where fm.circle_id = target_circle
      and fm.user_id = (select auth.uid())
      and fm.status = 'active'
      and fm.role in ('owner', 'admin')
  );
$$;

create or replace function app_private.is_conversation_member(target_conversation uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1
    from public.conversations c
    join public.family_members fm
      on fm.circle_id = c.circle_id
     and fm.user_id = (select auth.uid())
     and fm.status = 'active'
    where c.id = target_conversation
  );
$$;

revoke execute on function app_private.is_circle_member(uuid) from public;
revoke execute on function app_private.is_circle_admin(uuid) from public;
revoke execute on function app_private.is_conversation_member(uuid) from public;
grant execute on function app_private.is_circle_member(uuid) to authenticated;
grant execute on function app_private.is_circle_admin(uuid) to authenticated;
grant execute on function app_private.is_conversation_member(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Row-Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.user_settings enable row level security;
alter table public.family_circles enable row level security;
alter table public.circle_admin_settings enable row level security;
alter table public.family_members enable row level security;
alter table public.family_invites enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.message_transcripts enable row level security;
alter table public.message_translations enable row level security;
alter table public.message_audio_variants enable row level security;
alter table public.message_reactions enable row level security;
alter table public.daily_prompts enable row level security;
alter table public.challenge_enrolments enable row level security;
alter table public.challenge_completions enable row level security;
alter table public.family_documents enable row level security;
alter table public.ai_job_runs enable row level security;
alter table public.consent_records enable row level security;

-- profiles
create policy "profiles_select_self_or_shared_circle"
  on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1
      from public.family_members me
      join public.family_members peer on peer.circle_id = me.circle_id
      where me.user_id = (select auth.uid())
        and me.status = 'active'
        and peer.user_id = profiles.id
        and peer.status = 'active'
    )
  );
create policy "profiles_insert_self"
  on public.profiles for insert to authenticated
  with check (id = (select auth.uid()) and is_developer = false);
create policy "profiles_update_self"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()) and is_developer = (select p.is_developer from public.profiles p where p.id = (select auth.uid())));

-- user_settings
create policy "user_settings_self_select"
  on public.user_settings for select to authenticated
  using (user_id = (select auth.uid()));
create policy "user_settings_self_insert"
  on public.user_settings for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "user_settings_self_update"
  on public.user_settings for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- family_circles
create policy "circles_select_member"
  on public.family_circles for select to authenticated
  using (app_private.is_circle_member(id) or created_by = (select auth.uid()));
create policy "circles_insert_creator"
  on public.family_circles for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy "circles_update_admin"
  on public.family_circles for update to authenticated
  using (app_private.is_circle_admin(id))
  with check (app_private.is_circle_admin(id));
create policy "circles_delete_admin"
  on public.family_circles for delete to authenticated
  using (app_private.is_circle_admin(id));

-- circle_admin_settings
create policy "circle_settings_select_member"
  on public.circle_admin_settings for select to authenticated
  using (app_private.is_circle_member(circle_id));
create policy "circle_settings_update_admin"
  on public.circle_admin_settings for update to authenticated
  using (app_private.is_circle_admin(circle_id))
  with check (app_private.is_circle_admin(circle_id));

-- family_members
create policy "family_members_select_member"
  on public.family_members for select to authenticated
  using (app_private.is_circle_member(circle_id));
create policy "family_members_insert_admin"
  on public.family_members for insert to authenticated
  with check (app_private.is_circle_admin(circle_id));
create policy "family_members_update_admin"
  on public.family_members for update to authenticated
  using (app_private.is_circle_admin(circle_id))
  with check (app_private.is_circle_admin(circle_id));
create policy "family_members_delete_admin"
  on public.family_members for delete to authenticated
  using (app_private.is_circle_admin(circle_id));

-- family_invites (admins manage; acceptance happens via backend service role after token hash check)
create policy "family_invites_select_admin"
  on public.family_invites for select to authenticated
  using (app_private.is_circle_admin(circle_id));
create policy "family_invites_insert_admin"
  on public.family_invites for insert to authenticated
  with check (app_private.is_circle_admin(circle_id) and created_by = (select auth.uid()));
create policy "family_invites_update_admin"
  on public.family_invites for update to authenticated
  using (app_private.is_circle_admin(circle_id))
  with check (app_private.is_circle_admin(circle_id));

-- conversations
create policy "conversations_select_member"
  on public.conversations for select to authenticated
  using (app_private.is_circle_member(circle_id));
create policy "conversations_insert_member"
  on public.conversations for insert to authenticated
  with check (app_private.is_circle_member(circle_id) and created_by = (select auth.uid()));
create policy "conversations_update_member"
  on public.conversations for update to authenticated
  using (app_private.is_circle_member(circle_id))
  with check (app_private.is_circle_member(circle_id));

-- conversation_members
create policy "conversation_members_select"
  on public.conversation_members for select to authenticated
  using (app_private.is_conversation_member(conversation_id));
create policy "conversation_members_insert"
  on public.conversation_members for insert to authenticated
  with check (app_private.is_conversation_member(conversation_id));

-- messages
create policy "messages_select_member"
  on public.messages for select to authenticated
  using (app_private.is_conversation_member(conversation_id) and deleted_at is null);
create policy "messages_insert_sender"
  on public.messages for insert to authenticated
  with check (app_private.is_conversation_member(conversation_id) and sender_id = (select auth.uid()));
create policy "messages_update_sender"
  on public.messages for update to authenticated
  using (sender_id = (select auth.uid()) and app_private.is_conversation_member(conversation_id))
  with check (sender_id = (select auth.uid()) and app_private.is_conversation_member(conversation_id));

-- message_transcripts / translations / audio_variants (readable by conversation members; written by backend)
create policy "message_transcripts_select"
  on public.message_transcripts for select to authenticated
  using (exists (
    select 1 from public.messages m
    where m.id = message_transcripts.message_id
      and m.deleted_at is null
      and app_private.is_conversation_member(m.conversation_id)
  ));

create policy "message_translations_select"
  on public.message_translations for select to authenticated
  using (exists (
    select 1 from public.messages m
    where m.id = message_translations.message_id
      and m.deleted_at is null
      and app_private.is_conversation_member(m.conversation_id)
  ));

create policy "message_audio_variants_select"
  on public.message_audio_variants for select to authenticated
  using (exists (
    select 1 from public.messages m
    where m.id = message_audio_variants.message_id
      and m.deleted_at is null
      and app_private.is_conversation_member(m.conversation_id)
  ));

-- message_reactions
create policy "message_reactions_select"
  on public.message_reactions for select to authenticated
  using (exists (
    select 1 from public.messages m
    where m.id = message_reactions.message_id
      and app_private.is_conversation_member(m.conversation_id)
  ));
create policy "message_reactions_insert_self"
  on public.message_reactions for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.messages m
      where m.id = message_reactions.message_id
        and app_private.is_conversation_member(m.conversation_id)
    )
  );
create policy "message_reactions_delete_self"
  on public.message_reactions for delete to authenticated
  using (user_id = (select auth.uid()));

-- daily_prompts
create policy "daily_prompts_select"
  on public.daily_prompts for select to authenticated
  using (circle_id is null or app_private.is_circle_member(circle_id));

-- challenge_enrolments / challenge_completions
create policy "challenge_enrolments_select"
  on public.challenge_enrolments for select to authenticated
  using (app_private.is_circle_member(circle_id));
create policy "challenge_completions_select"
  on public.challenge_completions for select to authenticated
  using (exists (
    select 1 from public.challenge_enrolments e
    where e.id = challenge_completions.enrolment_id
      and app_private.is_circle_member(e.circle_id)
  ));
create policy "challenge_completions_insert_self"
  on public.challenge_completions for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.challenge_enrolments e
      where e.id = challenge_completions.enrolment_id
        and app_private.is_circle_member(e.circle_id)
    )
  );

-- family_documents
create policy "family_documents_select_member"
  on public.family_documents for select to authenticated
  using (app_private.is_circle_member(circle_id));
create policy "family_documents_insert_member"
  on public.family_documents for insert to authenticated
  with check (app_private.is_circle_member(circle_id) and uploaded_by = (select auth.uid()));
create policy "family_documents_update_member"
  on public.family_documents for update to authenticated
  using (app_private.is_circle_member(circle_id))
  with check (app_private.is_circle_member(circle_id));
create policy "family_documents_delete_owner_or_admin"
  on public.family_documents for delete to authenticated
  using (uploaded_by = (select auth.uid()) or app_private.is_circle_admin(circle_id));

-- ai_job_runs (self or circle admin read only; written by backend)
create policy "ai_job_runs_select_self_or_admin"
  on public.ai_job_runs for select to authenticated
  using (
    user_id = (select auth.uid())
    or (circle_id is not null and app_private.is_circle_admin(circle_id))
  );

-- consent_records
create policy "consent_records_select_self"
  on public.consent_records for select to authenticated
  using (user_id = (select auth.uid()));
create policy "consent_records_insert_self"
  on public.consent_records for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "consent_records_update_self"
  on public.consent_records for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Private Storage buckets (path convention: <circle_id>/... or <user_id>/...)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values
  ('message-audio', 'message-audio', false),
  ('generated-audio', 'generated-audio', false),
  ('family-documents', 'family-documents', false),
  ('avatars', 'avatars', false)
on conflict (id) do nothing;

create or replace function app_private.is_circle_member_text(target_circle text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1
    from public.family_members fm
    where fm.circle_id::text = target_circle
      and fm.user_id = (select auth.uid())
      and fm.status = 'active'
  );
$$;

revoke execute on function app_private.is_circle_member_text(text) from public;
grant execute on function app_private.is_circle_member_text(text) to authenticated;

create policy "storage_circle_media_select"
  on storage.objects for select to authenticated
  using (
    bucket_id in ('message-audio', 'generated-audio', 'family-documents')
    and app_private.is_circle_member_text((storage.foldername(name))[1])
  );
create policy "storage_circle_media_insert"
  on storage.objects for insert to authenticated
  with check (
    bucket_id in ('message-audio', 'family-documents')
    and app_private.is_circle_member_text((storage.foldername(name))[1])
  );
create policy "storage_avatars_select"
  on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "storage_avatars_insert"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "storage_avatars_update"
  on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Realtime publication for message processing status updates
alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.message_translations;
alter publication supabase_realtime add table public.message_audio_variants;
