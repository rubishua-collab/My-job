-- יומן סוכנים – מבנה מסד הנתונים.
-- מריצים פעם אחת ב-Supabase: SQL Editor → New query → מדביקים → Run.
-- בטוח להריץ שוב (לא מוחק נתונים).
-- אחרי הקובץ הזה מריצים את הקבצים בתיקייה migrations לפי הסדר (001, 002...).
--
-- העיקרון: שומרים רק את מה שהוקלד. חובות, קיזוזים, עמלות וגיבויים מחושבים בתוכנה.
-- כל טבלה כוללת user_id, וכלל אבטחה (RLS): כל משתמש רואה ומשנה רק את השורות שלו.

create extension if not exists pgcrypto;

-- דפי חשבון
create table if not exists public.sheets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  start_date date,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- סוכנים (לכל סוכן נזכרים השותפים והאחוזים מהפעם הקודמת)
create table if not exists public.agents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  sheet_id uuid not null references public.sheets on delete cascade,
  name text not null,
  last_partners jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  unique (sheet_id, name)
);

-- חשבונות: מה שהוקלד בלבד (data), במצב טיוטה / שמור / סגור
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  sheet_id uuid not null references public.sheets on delete cascade,
  agent text not null default '',
  date date not null,
  status text not null default 'draft' check (status in ('draft', 'saved', 'closed')),
  closes_month boolean not null default false,
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists accounts_sheet_order on public.accounts (sheet_id, date, created_at);

-- שחקנים שמורים
create table if not exists public.players (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  sheet_id uuid not null references public.sheets on delete cascade,
  name text not null,
  real_name text,
  discount_pct numeric,
  commission_pct numeric,
  sub_agent text,
  updated_at timestamptz not null default now(),
  unique (sheet_id, name)
);

-- סוכני משנה
create table if not exists public.sub_agents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  sheet_id uuid not null references public.sheets on delete cascade,
  name text not null,
  pct numeric not null default 10,
  unique (sheet_id, name)
);

-- "חייב ל" ופיצול חוב של שותף מגובה
create table if not exists public.debt_splits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  sheet_id uuid not null references public.sheets on delete cascade,
  partner text not null,
  owes_to text,
  lines jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  unique (sheet_id, partner)
);

-- משיכות גיבוי: רק טווח התאריכים. הסכומים מחושבים מחדש תמיד.
create table if not exists public.backup_pulls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  sheet_id uuid not null references public.sheets on delete cascade,
  from_date date not null,
  to_date date not null,
  created_at timestamptz not null default now()
);

-- יומן ביטולים: הפעולה האחרונה והמצב שלפניה
create table if not exists public.undo_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  sheet_id uuid references public.sheets on delete cascade,
  action text not null,
  label text not null default '',
  before jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ───────── אבטחה: כל משתמש רואה רק את שלו ─────────
do $$
declare t text;
begin
  foreach t in array array['sheets','agents','accounts','players','sub_agents','debt_splits','backup_pulls','undo_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists own_rows on public.%I', t);
    if t = 'sheets' then
      execute format('create policy own_rows on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
    else
      -- גם הדף שהשורה שייכת אליו חייב להיות של אותו משתמש
      execute format($p$create policy own_rows on public.%I for all to authenticated
        using (user_id = auth.uid())
        with check (user_id = auth.uid() and (sheet_id is null or exists (select 1 from public.sheets s where s.id = sheet_id and s.user_id = auth.uid())))$p$, t);
    end if;
  end loop;
end $$;

-- הרשאות: משתמש מחובר יכול לגשת לטבלאות (כללי האבטחה למעלה מגבילים אותו לשורות שלו).
-- משתמש לא מחובר (anon) לא מקבל שום גישה.
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
