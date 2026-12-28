-- Covering indexes for remaining foreign keys reported by Supabase performance advisor.
create index if not exists idx_ai_job_runs_user_id on public.ai_job_runs (user_id);
create index if not exists idx_challenge_completions_evidence_msg on public.challenge_completions (evidence_message_id);
create index if not exists idx_challenge_completions_linked_conv on public.challenge_completions (linked_conversation_id);
create index if not exists idx_challenge_completions_user_id on public.challenge_completions (user_id);
create index if not exists idx_conversations_created_by on public.conversations (created_by);
create index if not exists idx_family_documents_uploaded_by on public.family_documents (uploaded_by);
create index if not exists idx_family_invites_created_by on public.family_invites (created_by);
create index if not exists idx_message_reactions_user_id on public.message_reactions (user_id);
