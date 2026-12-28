-- BaatLoop v4.0: Family Memory Engine, pgvector Hybrid RAG, Document Q&A & Ask BaatLoop Chat
-- Additive migration (preserves all existing tables and data).
-- Extensions are installed in the dedicated `extensions` schema per Supabase best practices.

create extension if not exists vector with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- 1) Extend existing family_documents for visibility, indexing stages, and page metadata.
alter table public.family_documents
  add column if not exists visibility text not null default 'circle'
    check (visibility in ('private', 'selected', 'circle')),
  add column if not exists extraction_status text not null default 'pending'
    check (extraction_status in ('pending', 'extracting', 'indexing', 'ready', 'failed')),
  add column if not exists page_count integer,
  add column if not exists summary text;

-- 2) Link Family Quests to source memories when generated from Ask BaatLoop.
alter table public.family_quests
  add column if not exists source_memory_ids jsonb not null default '[]'::jsonb;

-- 3) Original memory sources (voice note, message, uploaded doc, manual entry, quest, 3 Gen).
create table public.memory_sources (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.family_circles (id) on delete cascade,
  source_type text not null check (
    source_type in ('voice', 'text', 'document', 'conversation', 'three_generations', 'quest', 'manual')
  ),
  source_ref_id text,
  contributor_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  original_text text,
  original_language text not null default 'en-IN',
  original_audio_path text,
  source_metadata jsonb not null default '{}'::jsonb,
  processing_status text not null default 'ready'
    check (processing_status in ('pending', 'processing', 'ready', 'failed')),
  visibility text not null default 'circle' check (visibility in ('private', 'selected', 'circle')),
  created_at timestamptz not null default now()
);

-- 4) Structured, user-approved family memories.
create table public.family_memories (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.family_circles (id) on delete cascade,
  source_id uuid references public.memory_sources (id) on delete set null,
  title text not null,
  content text not null,
  facts_json jsonb not null default '[]'::jsonb,
  memory_type text not null default 'semantic' check (memory_type in ('episodic', 'semantic', 'procedural')),
  category text not null default 'story' check (
    category in ('recipe', 'tradition', 'story', 'event', 'person', 'fact', 'document', 'other')
  ),
  contributor_id uuid not null references public.profiles (id) on delete cascade,
  original_language text not null default 'en-IN',
  visibility text not null default 'circle' check (visibility in ('private', 'selected', 'circle')),
  approval_status text not null default 'pending' check (approval_status in ('pending', 'approved', 'rejected')),
  confidence real not null default 0.8 check (confidence >= 0 and confidence <= 1),
  is_active boolean not null default true,
  is_outdated boolean not null default false,
  revision_number integer not null default 1 check (revision_number >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5) Explicit per-memory sharing permissions for visibility = 'selected'.
create table public.memory_permissions (
  id uuid primary key default gen_random_uuid(),
  memory_id uuid not null references public.family_memories (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  access_level text not null default 'view' check (access_level in ('view', 'edit')),
  created_at timestamptz not null default now(),
  unique (memory_id, user_id)
);

-- 6) Revision history whenever a memory is edited/corrected.
create table public.memory_revisions (
  id uuid primary key default gen_random_uuid(),
  memory_id uuid not null references public.family_memories (id) on delete cascade,
  revision_number integer not null check (revision_number >= 1),
  previous_title text not null,
  new_title text not null,
  previous_content text not null,
  new_content text not null,
  modified_by uuid references public.profiles (id) on delete set null,
  changed_at timestamptz not null default now()
);

-- 7) Unified RAG chunks table for approved family memories & ready documents (EmbeddingGemma 2 = 768 dims).
create table public.memory_chunks (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.family_circles (id) on delete cascade,
  memory_id uuid references public.family_memories (id) on delete cascade,
  document_id uuid references public.family_documents (id) on delete cascade,
  source_id uuid references public.memory_sources (id) on delete set null,
  chunk_text text not null,
  canonical_search_text text,
  embedding extensions.vector(768),
  search_tsv tsvector generated always as (
    to_tsvector('simple', coalesce(chunk_text, '') || ' ' || coalesce(canonical_search_text, ''))
  ) stored,
  metadata_json jsonb not null default '{}'::jsonb,
  chunk_index integer not null default 0,
  page_number integer,
  timestamp_start real,
  timestamp_end real,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 8) Persistent Ask BaatLoop chat sessions & messages.
create table public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  circle_id uuid not null references public.family_circles (id) on delete cascade,
  title text not null default 'New conversation',
  selected_language text not null default 'en-IN',
  document_id uuid references public.family_documents (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  audio_path text,
  response_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Covering indexes for FKs, filters, full-text search, and HNSW vector similarity.
create index idx_memory_sources_circle on public.memory_sources (circle_id, created_at desc);
create index idx_memory_sources_contributor on public.memory_sources (contributor_id);

create index idx_family_memories_circle_status on public.family_memories (circle_id, approval_status, is_active, created_at desc);
create index idx_family_memories_source on public.family_memories (source_id);
create index idx_family_memories_contributor on public.family_memories (contributor_id);

create index idx_memory_permissions_memory on public.memory_permissions (memory_id);
create index idx_memory_permissions_user on public.memory_permissions (user_id);

create index idx_memory_revisions_memory on public.memory_revisions (memory_id, revision_number desc);

create index idx_memory_chunks_circle_active on public.memory_chunks (circle_id, is_active);
create index idx_memory_chunks_memory on public.memory_chunks (memory_id);
create index idx_memory_chunks_document on public.memory_chunks (document_id);
create index idx_memory_chunks_source on public.memory_chunks (source_id);
create index idx_memory_chunks_tsv on public.memory_chunks using gin (search_tsv);
create index idx_memory_chunks_embedding_hnsw
  on public.memory_chunks using hnsw (embedding extensions.vector_cosine_ops);

create index idx_chat_sessions_user_updated on public.chat_sessions (user_id, updated_at desc);
create index idx_chat_sessions_circle on public.chat_sessions (circle_id);
create index idx_chat_sessions_document on public.chat_sessions (document_id);
create index idx_chat_messages_session_created on public.chat_messages (session_id, created_at asc);

-- Enable Row-Level Security on every table.
alter table public.memory_sources enable row level security;
alter table public.family_memories enable row level security;
alter table public.memory_permissions enable row level security;
alter table public.memory_revisions enable row level security;
alter table public.memory_chunks enable row level security;
alter table public.chat_sessions enable row level security;
alter table public.chat_messages enable row level security;

-- memory_sources policies
create policy memory_sources_select on public.memory_sources
  for select to authenticated
  using (
    app_private.is_circle_member(circle_id)
    and (
      visibility = 'circle'
      or contributor_id = (select auth.uid())
      or app_private.is_circle_admin(circle_id)
    )
  );
create policy memory_sources_insert on public.memory_sources
  for insert to authenticated
  with check (app_private.is_circle_member(circle_id) and contributor_id = (select auth.uid()));
create policy memory_sources_delete on public.memory_sources
  for delete to authenticated
  using (
    app_private.is_circle_member(circle_id)
    and (contributor_id = (select auth.uid()) or app_private.is_circle_admin(circle_id))
  );

-- family_memories policies
create policy family_memories_select on public.family_memories
  for select to authenticated
  using (
    app_private.is_circle_member(circle_id)
    and (
      visibility = 'circle'
      or contributor_id = (select auth.uid())
      or app_private.is_circle_admin(circle_id)
      or (
        visibility = 'selected'
        and exists (
          select 1 from public.memory_permissions mp
          where mp.memory_id = family_memories.id and mp.user_id = (select auth.uid())
        )
      )
    )
  );
create policy family_memories_insert on public.family_memories
  for insert to authenticated
  with check (app_private.is_circle_member(circle_id) and contributor_id = (select auth.uid()));
create policy family_memories_update on public.family_memories
  for update to authenticated
  using (
    app_private.is_circle_member(circle_id)
    and (
      contributor_id = (select auth.uid())
      or app_private.is_circle_admin(circle_id)
      or exists (
        select 1 from public.memory_permissions mp
        where mp.memory_id = family_memories.id and mp.user_id = (select auth.uid()) and mp.access_level = 'edit'
      )
    )
  )
  with check (app_private.is_circle_member(circle_id));
create policy family_memories_delete on public.family_memories
  for delete to authenticated
  using (
    app_private.is_circle_member(circle_id)
    and (contributor_id = (select auth.uid()) or app_private.is_circle_admin(circle_id))
  );

-- memory_permissions policies
create policy memory_permissions_select on public.memory_permissions
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.family_memories fm
      where fm.id = memory_permissions.memory_id
        and (fm.contributor_id = (select auth.uid()) or app_private.is_circle_admin(fm.circle_id))
    )
  );
create policy memory_permissions_manage on public.memory_permissions
  for all to authenticated
  using (
    exists (
      select 1 from public.family_memories fm
      where fm.id = memory_permissions.memory_id
        and (fm.contributor_id = (select auth.uid()) or app_private.is_circle_admin(fm.circle_id))
    )
  )
  with check (
    exists (
      select 1 from public.family_memories fm
      where fm.id = memory_permissions.memory_id
        and (fm.contributor_id = (select auth.uid()) or app_private.is_circle_admin(fm.circle_id))
    )
  );

-- memory_revisions policies
create policy memory_revisions_select on public.memory_revisions
  for select to authenticated
  using (
    exists (
      select 1 from public.family_memories fm
      where fm.id = memory_revisions.memory_id
        and app_private.is_circle_member(fm.circle_id)
        and (
          fm.visibility = 'circle'
          or fm.contributor_id = (select auth.uid())
          or app_private.is_circle_admin(fm.circle_id)
        )
    )
  );
create policy memory_revisions_insert on public.memory_revisions
  for insert to authenticated
  with check (modified_by = (select auth.uid()));

-- memory_chunks policies (inherit strict visibility from parent memory or document).
create policy memory_chunks_select on public.memory_chunks
  for select to authenticated
  using (
    is_active = true
    and app_private.is_circle_member(circle_id)
    and (
      (
        memory_id is not null
        and exists (
          select 1 from public.family_memories fm
          where fm.id = memory_chunks.memory_id
            and fm.is_active = true
            and fm.approval_status = 'approved'
            and (
              fm.visibility = 'circle'
              or fm.contributor_id = (select auth.uid())
              or app_private.is_circle_admin(fm.circle_id)
              or (
                fm.visibility = 'selected'
                and exists (
                  select 1 from public.memory_permissions mp
                  where mp.memory_id = fm.id and mp.user_id = (select auth.uid())
                )
              )
            )
        )
      )
      or (
        document_id is not null
        and exists (
          select 1 from public.family_documents fd
          where fd.id = memory_chunks.document_id
            and (
              fd.visibility = 'circle'
              or fd.uploaded_by = (select auth.uid())
              or app_private.is_circle_admin(fd.circle_id)
            )
        )
      )
    )
  );

-- chat_sessions & chat_messages are strictly private to the owning user.
create policy chat_sessions_all on public.chat_sessions
  for all to authenticated
  using (user_id = (select auth.uid()) and app_private.is_circle_member(circle_id))
  with check (user_id = (select auth.uid()) and app_private.is_circle_member(circle_id));

create policy chat_messages_all on public.chat_messages
  for all to authenticated
  using (
    exists (
      select 1 from public.chat_sessions cs
      where cs.id = chat_messages.session_id and cs.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.chat_sessions cs
      where cs.id = chat_messages.session_id and cs.user_id = (select auth.uid())
    )
  );
