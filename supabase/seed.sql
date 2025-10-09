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
  reasons jsonb,
  -- Future-ready fields for dynamic, role-specific scoring
  subscores jsonb,
  rubric jsonb,
  -- Success signals analytics
  signals_coverage numeric,
  signals_matched jsonb
);

-- Basic index to speed up ordering by score
create index if not exists application_score_idx on public.application (score desc nulls last);

-- Backfill for existing databases: add columns if they don't exist
alter table if exists public.application add column if not exists subscores jsonb;
alter table if exists public.application add column if not exists rubric jsonb;
alter table if exists public.application add column if not exists signals_coverage numeric;
alter table if exists public.application add column if not exists signals_matched jsonb;
alter table if exists public.challenge_config add column if not exists industry text;

-- Optional: indexes to support querying JSONB fields (safe if already present)
create index if not exists application_subscores_gin on public.application using gin (subscores);
create index if not exists application_reasons_gin on public.application using gin (reasons);

-- Configuration table for admin-defined challenges/rubrics
create table if not exists public.challenge_config (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone not null default timezone('utc'::text, now()),
  name text not null,
  industry text,
  is_active boolean not null default false,
  challenge_prompt text,
  rubric jsonb -- { dimensions: [{key,label?,description?}], success_signals: string[], weights: {key:number} }
);

-- Add config reference on application for traceability
alter table if exists public.application add column if not exists config_id uuid references public.challenge_config(id) on delete set null;
create index if not exists application_config_idx on public.application (config_id);

