-- PULSE database setup for Supabase
-- Run the entire script in Supabase Dashboard -> SQL Editor -> New query.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  age integer check (age is null or age between 1 and 120),
  height_cm numeric(5,1) check (height_cm is null or height_cm between 1 and 250),
  weight_kg numeric(5,1) check (weight_kg is null or weight_kg between 1 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  performed_at timestamptz not null default now(),
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.workout_exercises (
  id uuid primary key default gen_random_uuid(),
  workout_id uuid not null references public.workouts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  position integer not null default 0
);

create table if not exists public.exercise_sets (
  id uuid primary key default gen_random_uuid(),
  workout_exercise_id uuid not null references public.workout_exercises(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  set_number integer not null,
  reps integer not null check (reps between 0 and 10000),
  weight_kg numeric(7,2) check (weight_kg is null or weight_kg between 0 and 10000)
);

create index if not exists workouts_user_date_idx on public.workouts(user_id, performed_at desc);
create index if not exists exercises_workout_idx on public.workout_exercises(workout_id);
create index if not exists sets_exercise_idx on public.exercise_sets(workout_exercise_id);

alter table public.profiles enable row level security;
alter table public.workouts enable row level security;
alter table public.workout_exercises enable row level security;
alter table public.exercise_sets enable row level security;

drop policy if exists "profiles own select" on public.profiles;
create policy "profiles own select" on public.profiles for select to authenticated using (auth.uid() = id);
drop policy if exists "profiles own insert" on public.profiles;
create policy "profiles own insert" on public.profiles for insert to authenticated with check (auth.uid() = id);
drop policy if exists "profiles own update" on public.profiles;
create policy "profiles own update" on public.profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "workouts own all" on public.workouts;
create policy "workouts own all" on public.workouts for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "exercises own all" on public.workout_exercises;
create policy "exercises own all" on public.workout_exercises for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "sets own all" on public.exercise_sets;
create policy "sets own all" on public.exercise_sets for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
