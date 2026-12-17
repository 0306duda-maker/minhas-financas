create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  theme text not null default 'pink' check (theme in ('pink', 'blue')),
  household_id uuid
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  type text not null check (type in ('income', 'expense')),
  category text not null,
  description text not null default '',
  amount numeric(12, 2) not null check (amount > 0),
  transaction_date date not null,
  household_id uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  target_amount numeric(12, 2) not null check (target_amount > 0),
  saved_amount numeric(12, 2) not null default 0 check (saved_amount >= 0),
  household_id uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  created_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists household_id uuid references public.households (id);
alter table public.transactions
  add column if not exists household_id uuid references public.households (id);
alter table public.goals
  add column if not exists household_id uuid references public.households (id);

create index if not exists transactions_user_date_idx
  on public.transactions (user_id, transaction_date desc);
create index if not exists goals_user_created_idx
  on public.goals (user_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.transactions enable row level security;
alter table public.goals enable row level security;
alter table public.households enable row level security;

drop policy if exists "Users read own profile" on public.profiles;
create policy "Users read own profile" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
drop policy if exists "Users create own profile" on public.profiles;
create policy "Users create own profile" on public.profiles
  for insert to authenticated with check (id = (select auth.uid()));
drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile" on public.profiles
  for update to authenticated using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists "Users manage own transactions" on public.transactions;
create policy "Users manage own transactions" on public.transactions
  for all to authenticated
  using (
    user_id = (select auth.uid())
    or (
      household_id is not null
      and household_id = (select household_id from public.profiles where id = (select auth.uid()))
    )
  )
  with check (
    user_id = (select auth.uid())
    or (
      household_id is not null
      and household_id = (select household_id from public.profiles where id = (select auth.uid()))
    )
  );

drop policy if exists "Users manage own goals" on public.goals;
create policy "Users manage own goals" on public.goals
  for all to authenticated
  using (
    user_id = (select auth.uid())
    or (
      household_id is not null
      and household_id = (select household_id from public.profiles where id = (select auth.uid()))
    )
  )
  with check (
    user_id = (select auth.uid())
    or (
      household_id is not null
      and household_id = (select household_id from public.profiles where id = (select auth.uid()))
    )
  );

drop policy if exists "Members read household" on public.households;
create policy "Members read household" on public.households
  for select to authenticated
  using (id = (select household_id from public.profiles where id = (select auth.uid())));

create or replace function public.create_household(p_code text)
returns public.households
language plpgsql
security definer
set search_path = public
as $$
declare
  clean_code text := upper(regexp_replace(coalesce(p_code, ''), '[^a-zA-Z0-9]', '', 'g'));
  result public.households;
begin
  if length(clean_code) < 4 or length(clean_code) > 12 then
    raise exception 'Use um código com 4 a 12 letras ou números.';
  end if;
  insert into public.households (code)
  values (clean_code)
  on conflict (code) do nothing
  returning * into result;
  if result.id is null then
    raise exception 'Esse código já está em uso. Use outro código.';
  end if;
  update public.profiles set household_id = result.id where id = auth.uid();
  return result;
end;
$$;

create or replace function public.join_household(p_code text)
returns public.households
language plpgsql
security definer
set search_path = public
as $$
declare
  clean_code text := upper(regexp_replace(coalesce(p_code, ''), '[^a-zA-Z0-9]', '', 'g'));
  result public.households;
begin
  select * into result from public.households where code = clean_code;
  if result.id is null then
    raise exception 'Código do casal não encontrado.';
  end if;
  update public.profiles set household_id = result.id where id = auth.uid();
  return result;
end;
$$;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.transactions to authenticated;
grant select, insert, update, delete on public.goals to authenticated;
grant select on public.households to authenticated;
grant execute on function public.create_household(text) to authenticated;
grant execute on function public.join_household(text) to authenticated;
