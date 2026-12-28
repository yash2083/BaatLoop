-- WhatsApp chatbot links & idempotency/audit events
-- Follows Supabase RLS best practices (TO authenticated, (select auth.uid()), covering FK indexes).

create table public.whatsapp_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  phone_e164 text not null unique,
  default_circle_id uuid references public.family_circles (id) on delete set null,
  default_conversation_id uuid references public.conversations (id) on delete set null,
  preferred_language text not null default 'en-IN',
  verified boolean not null default false,
  verification_code_hash text,
  verification_expires_at timestamptz,
  notifications_enabled boolean not null default true,
  send_voice_replies boolean not null default true,
  opted_out_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.whatsapp_events (
  id uuid primary key default gen_random_uuid(),
  wa_message_id text not null unique,
  direction text not null check (direction in ('inbound', 'outbound')),
  user_id uuid references public.profiles (id) on delete set null,
  status text not null,
  created_at timestamptz not null default now()
);

create index idx_whatsapp_links_circle_id on public.whatsapp_links (default_circle_id);
create index idx_whatsapp_links_conversation_id on public.whatsapp_links (default_conversation_id);
create index idx_whatsapp_events_user_id on public.whatsapp_events (user_id);

create trigger trg_whatsapp_links_updated_at before update on public.whatsapp_links
  for each row execute function app_private.set_updated_at();

alter table public.whatsapp_links enable row level security;
alter table public.whatsapp_events enable row level security;

create policy "whatsapp_links_self_select"
  on public.whatsapp_links for select to authenticated
  using (user_id = (select auth.uid()));
create policy "whatsapp_links_self_insert"
  on public.whatsapp_links for insert to authenticated
  with check (user_id = (select auth.uid()) and verified = false);
create policy "whatsapp_links_self_update"
  on public.whatsapp_links for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and verified = (select wl.verified from public.whatsapp_links wl where wl.id = whatsapp_links.id)
  );
create policy "whatsapp_links_self_delete"
  on public.whatsapp_links for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "whatsapp_events_self_select"
  on public.whatsapp_events for select to authenticated
  using (user_id = (select auth.uid()));
