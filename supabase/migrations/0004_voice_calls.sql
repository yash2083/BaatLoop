-- BaatLoop AI Family Connect (Sarvam Voice Agents / Samvaad)
-- Follows Supabase RLS best practices:
-- - RLS enabled on every public table
-- - TO authenticated with (select auth.uid())
-- - Covering indexes on all foreign keys
-- - Verified calling phone numbers kept strictly separate from unverified profile metadata
-- - Webhook events table locked to service-role backend only

create table public.user_verified_phones (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  phone_e164 text not null,
  verified boolean not null default false,
  verified_at timestamptz,
  verification_code_hash text,
  verification_expires_at timestamptz,
  verification_source text not null default 'otp',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.family_member_call_settings (
  family_member_id uuid primary key references public.family_members (id) on delete cascade,
  phone_e164 text,
  phone_verified boolean not null default false,
  timezone text not null default 'Asia/Kolkata',
  calling_hours_start text not null default '09:00',
  calling_hours_end text not null default '20:00',
  do_not_call boolean not null default false,
  allow_transcript_retention boolean not null default false,
  allow_recording boolean not null default false,
  recipient_consent_at timestamptz,
  updated_at timestamptz not null default now()
);

create table public.voice_calls (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.family_circles (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  family_member_id uuid references public.family_members (id) on delete set null,
  recipient_display_name text not null default 'Family member',
  call_mode text not null check (call_mode in ('connect_me', 'ai_checkin')),
  sarvam_attempt_id text unique,
  sarvam_interaction_id text,
  agent_id text,
  agent_version integer,
  preferred_language text not null default 'en-IN',
  call_purpose text not null default 'General conversation',
  initial_context text,
  status text not null default 'preparing' check (
    status in (
      'preparing',
      'submitted',
      'calling',
      'connected',
      'transferring',
      'transferred',
      'completed',
      'no_answer',
      'busy',
      'failed',
      'cancelled',
      'transfer_unsuccessful'
    )
  ),
  transfer_status text not null default 'not_applicable' check (
    transfer_status in (
      'not_applicable',
      'not_attempted',
      'pending_verification',
      'succeeded',
      'declined',
      'failed',
      'unverified'
    )
  ),
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  transcript_json jsonb,
  summary text,
  failure_reason text,
  retention_consent boolean not null default false,
  consent_confirmed_at timestamptz not null default now(),
  webhook_last_event_at timestamptz,
  initiated_at timestamptz not null default now(),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.voice_call_webhook_events (
  id uuid primary key default gen_random_uuid(),
  attempt_id text not null,
  event_hash text not null unique,
  status text not null,
  received_at timestamptz not null default now()
);

-- Covering indexes for foreign keys and frequent access paths
create index idx_voice_calls_circle_created on public.voice_calls (circle_id, created_at desc);
create index idx_voice_calls_user_created on public.voice_calls (user_id, created_at desc);
create index idx_voice_calls_family_member_id on public.voice_calls (family_member_id);
create index idx_voice_calls_conversation_id on public.voice_calls (conversation_id);
create index idx_voice_call_webhook_events_attempt_id on public.voice_call_webhook_events (attempt_id);

-- Triggers
create trigger trg_user_verified_phones_updated_at before update on public.user_verified_phones
  for each row execute function app_private.set_updated_at();
create trigger trg_family_member_call_settings_updated_at before update on public.family_member_call_settings
  for each row execute function app_private.set_updated_at();
create trigger trg_voice_calls_updated_at before update on public.voice_calls
  for each row execute function app_private.set_updated_at();

-- Enable RLS
alter table public.user_verified_phones enable row level security;
alter table public.family_member_call_settings enable row level security;
alter table public.voice_calls enable row level security;
alter table public.voice_call_webhook_events enable row level security;

-- user_verified_phones: self access only; cannot self-mark verified
create policy "user_verified_phones_self_select"
  on public.user_verified_phones for select to authenticated
  using (user_id = (select auth.uid()));
create policy "user_verified_phones_self_insert"
  on public.user_verified_phones for insert to authenticated
  with check (user_id = (select auth.uid()) and verified = false);
create policy "user_verified_phones_self_update"
  on public.user_verified_phones for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and verified = (select uvp.verified from public.user_verified_phones uvp where uvp.user_id = user_verified_phones.user_id)
  );
create policy "user_verified_phones_self_delete"
  on public.user_verified_phones for delete to authenticated
  using (user_id = (select auth.uid()));

-- family_member_call_settings: circle members can view non-raw metadata via backend; self/admins can manage via RLS
create policy "family_member_call_settings_member_select"
  on public.family_member_call_settings for select to authenticated
  using (
    exists (
      select 1
      from public.family_members fm
      where fm.id = family_member_call_settings.family_member_id
        and fm.status = 'active'
        and app_private.is_circle_member(fm.circle_id)
    )
  );
create policy "family_member_call_settings_self_or_admin_insert"
  on public.family_member_call_settings for insert to authenticated
  with check (
    exists (
      select 1
      from public.family_members fm
      where fm.id = family_member_call_settings.family_member_id
        and fm.status = 'active'
        and (
          fm.user_id = (select auth.uid())
          or app_private.is_circle_admin(fm.circle_id)
        )
    )
  );
create policy "family_member_call_settings_self_or_admin_update"
  on public.family_member_call_settings for update to authenticated
  using (
    exists (
      select 1
      from public.family_members fm
      where fm.id = family_member_call_settings.family_member_id
        and fm.status = 'active'
        and (
          fm.user_id = (select auth.uid())
          or app_private.is_circle_admin(fm.circle_id)
        )
    )
  )
  with check (
    exists (
      select 1
      from public.family_members fm
      where fm.id = family_member_call_settings.family_member_id
        and fm.status = 'active'
        and (
          fm.user_id = (select auth.uid())
          or app_private.is_circle_admin(fm.circle_id)
        )
    )
  );

-- voice_calls: caller can read/delete own call content; no direct client insert/update of statuses
create policy "voice_calls_owner_select"
  on public.voice_calls for select to authenticated
  using (
    user_id = (select auth.uid())
    and app_private.is_circle_member(circle_id)
  );
create policy "voice_calls_owner_delete"
  on public.voice_calls for delete to authenticated
  using (user_id = (select auth.uid()));

-- voice_call_webhook_events intentionally has no client policies (service-role backend only).
