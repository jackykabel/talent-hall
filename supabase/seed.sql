-- Seed: create application table if it doesn't exist
create extension if not exists pgcrypto;

create table if not exists public.application (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone not null default timezone('utc'::text, now()),
  candidate_name text not null,
  candidate_email text not null,
  challenge_prompt text,
  response_text text not null,
  score int,
  rationale text,
  clarity int,
  persuasion int,
  empathy int,
  word_count int,
  length_delta int,
  within_target boolean,
  has_greeting boolean,
  has_cta boolean,
  evidence jsonb,
  reasons jsonb
);

-- Basic index to speed up ordering by score
create index if not exists application_score_idx on public.application (score desc nulls last);

