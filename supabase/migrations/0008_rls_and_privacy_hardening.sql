-- BaatLoop Security & RLS Hardening Migration (0008)
-- Fixes Supabase Data API findings from the end-to-end security review:
--   1. Eliminates RLS infinite recursion between family_memories and memory_permissions (0006)
--   2. Removes admin bypass for visibility='private' and visibility='selected' on memories & docs
--   3. Fixes family_documents policies so private docs are owner-only and updates require uploader/admin
--   4. Prevents forging memory_revisions and connection_activity_events via the Data API
--   5. Prevents uninvited self-join into call_participants and hides private 1:1 call_rooms
--   6. Restricts raw phone_e164 in family_member_call_settings to self or circle admin

-- ---------------------------------------------------------------------------
-- Non-recursive SECURITY DEFINER helpers in non-exposed schema app_private
-- ---------------------------------------------------------------------------
create or replace function app_private.can_read_memory(target_memory uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1
    from public.family_memories fm
    where fm.id = target_memory
      and fm.is_active = true
      and app_private.is_circle_member(fm.circle_id)
      and (
        fm.contributor_id = (select auth.uid())
        or (
          fm.visibility = 'circle'
          and (fm.approval_status = 'approved' or app_private.is_circle_admin(fm.circle_id))
        )
        or (
          fm.visibility = 'selected'
          and fm.approval_status = 'approved'
          and exists (
            select 1 from public.memory_permissions mp
            where mp.memory_id = fm.id and mp.user_id = (select auth.uid())
          )
        )
      )
  );
$$;

create or replace function app_private.can_manage_memory(target_memory uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1
    from public.family_memories fm
    where fm.id = target_memory
      and app_private.is_circle_member(fm.circle_id)
      and (
        fm.contributor_id = (select auth.uid())
        or (fm.visibility = 'circle' and app_private.is_circle_admin(fm.circle_id))
        or (
          fm.visibility = 'selected'
          and exists (
            select 1 from public.memory_permissions mp
            where mp.memory_id = fm.id
              and mp.user_id = (select auth.uid())
              and mp.access_level = 'edit'
          )
        )
      )
  );
$$;

create or replace function app_private.is_call_participant(target_room uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1
    from public.call_participants cp
    where cp.room_id = target_room
      and cp.user_id = (select auth.uid())
  );
$$;

create or replace function app_private.can_read_call_room(target_room uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1
    from public.call_rooms cr
    where cr.id = target_room
      and app_private.is_circle_member(cr.circle_id)
      and (
        cr.call_type = 'group'
        or cr.created_by = (select auth.uid())
        or exists (
          select 1 from public.call_participants cp
          where cp.room_id = cr.id and cp.user_id = (select auth.uid())
        )
      )
  );
$$;

revoke all on function app_private.can_read_memory(uuid) from public, anon;
revoke all on function app_private.can_manage_memory(uuid) from public, anon;
revoke all on function app_private.is_call_participant(uuid) from public, anon;
revoke all on function app_private.can_read_call_room(uuid) from public, anon;
grant execute on function app_private.can_read_memory(uuid) to authenticated;
grant execute on function app_private.can_manage_memory(uuid) to authenticated;
grant execute on function app_private.is_call_participant(uuid) to authenticated;
grant execute on function app_private.can_read_call_room(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 1) family_documents (fix 0001 private doc read/write leak)
-- ---------------------------------------------------------------------------
drop policy if exists "family_documents_select_member" on public.family_documents;
drop policy if exists "family_documents_update_member" on public.family_documents;
drop policy if exists "family_documents_delete_owner_or_admin" on public.family_documents;

create policy "family_documents_select_strict"
  on public.family_documents for select to authenticated
  using (
    app_private.is_circle_member(circle_id)
    and (visibility = 'circle' or uploaded_by = (select auth.uid()))
  );

create policy "family_documents_update_strict"
  on public.family_documents for update to authenticated
  using (
    app_private.is_circle_member(circle_id)
    and (uploaded_by = (select auth.uid()) or (visibility = 'circle' and app_private.is_circle_admin(circle_id)))
  )
  with check (
    app_private.is_circle_member(circle_id)
    and (uploaded_by = (select auth.uid()) or (visibility = 'circle' and app_private.is_circle_admin(circle_id)))
  );

create policy "family_documents_delete_strict"
  on public.family_documents for delete to authenticated
  using (
    app_private.is_circle_member(circle_id)
    and (uploaded_by = (select auth.uid()) or (visibility = 'circle' and app_private.is_circle_admin(circle_id)))
  );

-- ---------------------------------------------------------------------------
-- 2) memory_sources, family_memories, memory_permissions, memory_revisions, memory_chunks
--    (fix 0006 infinite recursion + remove admin bypass on private/selected + stop forged revisions)
-- ---------------------------------------------------------------------------
drop policy if exists memory_sources_select on public.memory_sources;
drop policy if exists memory_sources_delete on public.memory_sources;
create policy memory_sources_select on public.memory_sources
  for select to authenticated
  using (
    app_private.is_circle_member(circle_id)
    and (visibility = 'circle' or contributor_id = (select auth.uid()))
  );
create policy memory_sources_delete on public.memory_sources
  for delete to authenticated
  using (
    app_private.is_circle_member(circle_id)
    and (contributor_id = (select auth.uid()) or (visibility = 'circle' and app_private.is_circle_admin(circle_id)))
  );

drop policy if exists family_memories_select on public.family_memories;
drop policy if exists family_memories_update on public.family_memories;
drop policy if exists family_memories_delete on public.family_memories;

create policy family_memories_select on public.family_memories
  for select to authenticated
  using (app_private.can_read_memory(id));

create policy family_memories_update on public.family_memories
  for update to authenticated
  using (app_private.can_manage_memory(id))
  with check (
    app_private.is_circle_member(circle_id)
    and app_private.can_manage_memory(id)
  );

create policy family_memories_delete on public.family_memories
  for delete to authenticated
  using (
    app_private.is_circle_member(circle_id)
    and (contributor_id = (select auth.uid()) or (visibility = 'circle' and app_private.is_circle_admin(circle_id)))
  );

drop policy if exists memory_permissions_select on public.memory_permissions;
drop policy if exists memory_permissions_manage on public.memory_permissions;

create policy memory_permissions_select on public.memory_permissions
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or app_private.can_manage_memory(memory_id)
  );

create policy memory_permissions_manage on public.memory_permissions
  for all to authenticated
  using (app_private.can_manage_memory(memory_id))
  with check (app_private.can_manage_memory(memory_id));

drop policy if exists memory_revisions_select on public.memory_revisions;
drop policy if exists memory_revisions_insert on public.memory_revisions;

create policy memory_revisions_select on public.memory_revisions
  for select to authenticated
  using (app_private.can_read_memory(memory_id));
-- Backend service role writes memory_revisions; no direct client insert allowed.

drop policy if exists memory_chunks_select on public.memory_chunks;
create policy memory_chunks_select on public.memory_chunks
  for select to authenticated
  using (
    is_active = true
    and app_private.is_circle_member(circle_id)
    and (
      (
        memory_id is not null
        and app_private.can_read_memory(memory_id)
        and exists (
          select 1 from public.family_memories fm
          where fm.id = memory_chunks.memory_id and fm.approval_status = 'approved'
        )
      )
      or (
        document_id is not null
        and exists (
          select 1 from public.family_documents fd
          where fd.id = memory_chunks.document_id
            and fd.parse_status = 'ready'
            and (fd.visibility = 'circle' or fd.uploaded_by = (select auth.uid()))
        )
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 3) family_member_call_settings (fix 0004 raw phone exposure via Data API)
-- ---------------------------------------------------------------------------
drop policy if exists "family_member_call_settings_member_select" on public.family_member_call_settings;
create policy "family_member_call_settings_self_or_admin_select"
  on public.family_member_call_settings for select to authenticated
  using (
    exists (
      select 1 from public.family_members fm
      where fm.id = family_member_call_settings.family_member_id
        and fm.status = 'active'
        and (fm.user_id = (select auth.uid()) or app_private.is_circle_admin(fm.circle_id))
    )
  );

-- ---------------------------------------------------------------------------
-- 4) call_rooms, call_participants, call_events (fix 0007 self-join + private 1:1 visibility)
-- ---------------------------------------------------------------------------
drop policy if exists call_rooms_select on public.call_rooms;
drop policy if exists call_rooms_update on public.call_rooms;

create policy call_rooms_select on public.call_rooms
  for select to authenticated
  using (app_private.can_read_call_room(id));

create policy call_rooms_update on public.call_rooms
  for update to authenticated
  using (created_by = (select auth.uid()) and app_private.is_circle_member(circle_id))
  with check (created_by = (select auth.uid()) and app_private.is_circle_member(circle_id));

drop policy if exists call_participants_select on public.call_participants;
drop policy if exists call_participants_manage on public.call_participants;

create policy call_participants_select on public.call_participants
  for select to authenticated
  using (app_private.can_read_call_room(room_id));

create policy call_participants_insert on public.call_participants
  for insert to authenticated
  with check (
    exists (
      select 1 from public.call_rooms cr
      where cr.id = call_participants.room_id
        and cr.created_by = (select auth.uid())
        and app_private.is_circle_member(cr.circle_id)
    )
  );

create policy call_participants_update on public.call_participants
  for update to authenticated
  using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.call_rooms cr
      where cr.id = call_participants.room_id and cr.created_by = (select auth.uid())
    )
  )
  with check (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.call_rooms cr
      where cr.id = call_participants.room_id and cr.created_by = (select auth.uid())
    )
  );

create policy call_participants_delete on public.call_participants
  for delete to authenticated
  using (
    exists (
      select 1 from public.call_rooms cr
      where cr.id = call_participants.room_id and cr.created_by = (select auth.uid())
    )
  );

drop policy if exists call_events_select on public.call_events;
drop policy if exists call_events_insert on public.call_events;

create policy call_events_select on public.call_events
  for select to authenticated
  using (app_private.can_read_call_room(room_id));
-- Backend service role records call_events; no direct client insert allowed.

-- ---------------------------------------------------------------------------
-- 5) connection_activity_events (prevent forging 'verified' activity events)
-- ---------------------------------------------------------------------------
drop policy if exists conn_events_insert on public.connection_activity_events;
-- Backend service role inserts connection_activity_events; read policy stays circle-scoped.
