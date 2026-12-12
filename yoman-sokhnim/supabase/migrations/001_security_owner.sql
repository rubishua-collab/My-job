-- שדרוג שלב 1: אבטחה, בעלות והרשאות.
-- לא מוחק ולא משנה שום נתון חשבונאי. רץ בטרנזקציה אחת; בסוף בודק שהמנהל הראשי
-- רואה את כל הדפים והחשבונות – אחרת הכול מתבטל (rollback) ואין נעילה.
--
-- המנהל הראשי מזוהה לפי מזהה החשבון הקבוע שלו (auth.users.id), לא לפי שם.

begin;

-- ───────── המנהל הראשי (שורה אחת בלבד, לא ניתנת לשינוי מהאתר) ─────────
create table if not exists public.app_owner (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null references auth.users on delete restrict
);
insert into public.app_owner (user_id)
  values ('644d7efa-7ef8-4f0b-a9d2-6da682bfaeec')
  on conflict (singleton) do nothing;

-- ───────── פרופילי משתמשים ─────────
create table if not exists public.profiles (
  user_id uuid primary key references auth.users on delete cascade,
  full_name text not null default '',
  username text,
  phone text,
  email text,
  role text not null default 'viewer' check (role in ('owner', 'admin', 'agent', 'partner', 'viewer')),
  status text not null default 'pending' check (status in ('active', 'pending', 'blocked', 'frozen')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists profiles_username on public.profiles (lower(username)) where username is not null;

insert into public.profiles (user_id, full_name, username, email, role, status)
  select u.id, 'רובי', 'rubi', u.email, 'owner', 'active'
  from auth.users u where u.id = '644d7efa-7ef8-4f0b-a9d2-6da682bfaeec'
  on conflict (user_id) do update set role = 'owner', status = 'active';

-- משתמשים קיימים אחרים (אם יש) – ממתינים לאישור המנהל, בלי למחוק אותם או את הנתונים שלהם
insert into public.profiles (user_id, email, status)
  select u.id, u.email, 'pending' from auth.users u
  where u.id <> '644d7efa-7ef8-4f0b-a9d2-6da682bfaeec'
  on conflict (user_id) do nothing;

-- ───────── הרשאות לכל משתמש בכל דף (ברירת מחדל: הכול חסום) ─────────
create table if not exists public.sheet_members (
  sheet_id uuid not null references public.sheets on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  perms jsonb not null default '{}'::jsonb,
  granted_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (sheet_id, user_id)
);

-- ───────── יומן אבטחה (רק הוספה; אין עריכה ואין מחיקה מהאתר) ─────────
create table if not exists public.security_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  action text not null,
  target text,
  details jsonb not null default '{}'::jsonb
);
create index if not exists security_log_at on public.security_log (at desc);

-- ───────── פונקציות בדיקת הרשאה (רצות בצד השרת) ─────────
create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_owner o where o.user_id = auth.uid());
$$;

create or replace function public.is_active_user() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_owner()
    or exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.status = 'active');
$$;

create or replace function public.has_perm(p_sheet uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_owner()
    or (
      exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.status = 'active')
      and exists (
        select 1 from public.sheet_members m
        where m.sheet_id = p_sheet and m.user_id = auth.uid()
          and coalesce((m.perms ->> p_perm)::boolean, false)
      )
    );
$$;

-- רישום ביומן האבטחה מהאתר: רק פעולות מוכרות, ובלי סיסמאות/קודים
create or replace function public.log_security(p_action text, p_target text default null, p_details jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return; end if;
  if p_action not in ('login', 'logout', 'access_denied', 'unauthorized_api') then
    raise exception 'פעולה לא מוכרת';
  end if;
  insert into public.security_log (actor, action, target, details)
    values (auth.uid(), p_action, left(p_target, 200), coalesce(p_details, '{}'::jsonb) - 'password' - 'code' - 'token');
end $$;

-- מה מותר למשתמש המחובר (לממשק בלבד; האכיפה האמיתית היא בכללי RLS)
create or replace function public.my_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'is_owner', public.is_owner(),
    'active', public.is_active_user(),
    'status', (select p.status from public.profiles p where p.user_id = auth.uid()),
    'role', (select p.role from public.profiles p where p.user_id = auth.uid()),
    'full_name', (select p.full_name from public.profiles p where p.user_id = auth.uid()),
    'sheets', coalesce((select jsonb_object_agg(m.sheet_id, m.perms) from public.sheet_members m where m.user_id = auth.uid()), '{}'::jsonb)
  );
$$;

revoke all on function public.is_owner(), public.is_active_user(), public.has_perm(uuid, text),
  public.log_security(text, text, jsonb), public.my_access() from public, anon;
grant execute on function public.is_owner(), public.is_active_user(), public.has_perm(uuid, text),
  public.log_security(text, text, jsonb), public.my_access() to authenticated;

-- ───────── שורות שמוסיף משתמש בדף שייכות לבעל הדף ─────────
-- כך מחיקת משתמש לעולם לא מוחקת היסטוריה חשבונאית.
create or replace function public.set_row_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.sheet_id is not null then
    select s.user_id into new.user_id from public.sheets s where s.id = new.sheet_id;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['agents','accounts','players','sub_agents','debt_splits','backup_pulls'] loop
    execute format('drop trigger if exists set_row_owner on public.%I', t);
    execute format('create trigger set_row_owner before insert on public.%I for each row execute function public.set_row_owner()', t);
    -- מחיקת משתמש לא תמחק נתונים: מחליפים "cascade" ב-"restrict"
    execute format('alter table public.%I drop constraint if exists %I', t, t || '_user_id_fkey');
    execute format('alter table public.%I add constraint %I foreign key (user_id) references auth.users on delete restrict', t, t || '_user_id_fkey');
  end loop;
end $$;
alter table public.sheets drop constraint if exists sheets_user_id_fkey;
alter table public.sheets add constraint sheets_user_id_fkey foreign key (user_id) references auth.users on delete restrict;

-- ───────── כללי גישה (RLS) חדשים ─────────
do $$
declare t text;
begin
  foreach t in array array['sheets','agents','accounts','players','sub_agents','debt_splits','backup_pulls','undo_log',
                           'app_owner','profiles','sheet_members','security_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists own_rows on public.%I', t);
    execute format('drop policy if exists p_select on public.%I', t);
    execute format('drop policy if exists p_insert on public.%I', t);
    execute format('drop policy if exists p_update on public.%I', t);
    execute format('drop policy if exists p_delete on public.%I', t);
  end loop;

  -- דפי חשבון: צפייה לפי הרשאה; יצירה/שינוי/מחיקה – המנהל הראשי בלבד
  create policy p_select on public.sheets for select to authenticated using (public.has_perm(id, 'view'));
  create policy p_insert on public.sheets for insert to authenticated with check (public.is_owner() and user_id = auth.uid());
  create policy p_update on public.sheets for update to authenticated using (public.is_owner()) with check (public.is_owner());
  create policy p_delete on public.sheets for delete to authenticated using (public.is_owner());

  foreach t in array array['agents','accounts','players','sub_agents','debt_splits','backup_pulls'] loop
    execute format('create policy p_select on public.%I for select to authenticated using (public.has_perm(sheet_id, ''view''))', t);
    execute format('create policy p_insert on public.%I for insert to authenticated with check (public.has_perm(sheet_id, ''add''))', t);
    execute format('create policy p_update on public.%I for update to authenticated using (public.has_perm(sheet_id, ''edit'')) with check (public.has_perm(sheet_id, ''edit''))', t);
    execute format('create policy p_delete on public.%I for delete to authenticated using (public.has_perm(sheet_id, ''delete''))', t);
  end loop;

  -- יומן ביטולים: כל משתמש רק שלו, ורק בדף שמותר לו לראות
  create policy own_rows on public.undo_log for all to authenticated
    using (user_id = auth.uid() and public.is_active_user() and (sheet_id is null or public.has_perm(sheet_id, 'view')))
    with check (user_id = auth.uid() and public.is_active_user() and (sheet_id is null or public.has_perm(sheet_id, 'view')));

  -- טבלאות הניהול: קריאה – המשתמש את עצמו או המנהל הראשי; כתיבה – המנהל הראשי בלבד
  create policy p_select on public.app_owner for select to authenticated using (true);
  create policy p_select on public.profiles for select to authenticated using (user_id = auth.uid() or public.is_owner());
  create policy p_update on public.profiles for update to authenticated using (public.is_owner()) with check (public.is_owner());
  create policy p_select on public.sheet_members for select to authenticated using (user_id = auth.uid() or public.is_owner());
  create policy p_insert on public.sheet_members for insert to authenticated with check (public.is_owner());
  create policy p_update on public.sheet_members for update to authenticated using (public.is_owner()) with check (public.is_owner());
  create policy p_delete on public.sheet_members for delete to authenticated using (public.is_owner());
  create policy p_select on public.security_log for select to authenticated using (public.is_owner());
end $$;

-- ───────── זכויות על הטבלאות ─────────
-- סוגרים פרצה: TRUNCATE עוקף את כללי RLS ומוחק טבלה שלמה. מבטלים אותו ואת כל זכויות האורח (anon).
revoke all on all tables in schema public from anon;
revoke truncate, trigger, references on all tables in schema public from authenticated;
revoke all on public.app_owner, public.profiles, public.sheet_members, public.security_log from authenticated;
grant select on public.app_owner to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.sheet_members to authenticated;
grant select on public.security_log to authenticated;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke truncate, trigger, references on tables from authenticated;

-- המנהל הראשי לא ניתן לשינוי דרך פרופיל: אי אפשר להוריד לו תפקיד או לחסום אותו
create or replace function public.protect_owner_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.app_owner o where o.user_id = old.user_id)
     and (new.role <> 'owner' or new.status <> 'active' or new.user_id <> old.user_id) then
    raise exception 'לא ניתן לשנות את התפקיד או הסטטוס של המנהל הראשי';
  end if;
  if new.role = 'owner' and not exists (select 1 from public.app_owner o where o.user_id = new.user_id) then
    raise exception 'יש רק מנהל ראשי אחד';
  end if;
  new.updated_at = now();
  return new;
end $$;
drop trigger if exists protect_owner_profile on public.profiles;
create trigger protect_owner_profile before update on public.profiles for each row execute function public.protect_owner_profile();

-- ───────── רישום אוטומטי ביומן האבטחה (בצד השרת) ─────────
create or replace function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_target text; v_details jsonb := '{}'::jsonb;
begin
  if tg_table_name = 'profiles' then
    v_target := coalesce(new.user_id, old.user_id)::text;
    if tg_op = 'UPDATE' then
      v_details := jsonb_build_object('role', jsonb_build_array(old.role, new.role), 'status', jsonb_build_array(old.status, new.status));
    end if;
  elsif tg_table_name = 'sheet_members' then
    v_target := coalesce(new.sheet_id, old.sheet_id)::text || ':' || coalesce(new.user_id, old.user_id)::text;
    if tg_op <> 'DELETE' then v_details := jsonb_build_object('perms', new.perms); end if;
  elsif tg_table_name = 'sheets' then
    v_target := coalesce(new.id, old.id)::text;
    v_details := jsonb_build_object('name', coalesce(new.name, old.name));
  end if;
  insert into public.security_log (actor, action, target, details)
    values (auth.uid(), tg_table_name || '.' || lower(tg_op), v_target, v_details);
  return coalesce(new, old);
end $$;
drop trigger if exists audit on public.profiles;
create trigger audit after insert or update or delete on public.profiles for each row execute function public.audit_trigger();
drop trigger if exists audit on public.sheet_members;
create trigger audit after insert or update or delete on public.sheet_members for each row execute function public.audit_trigger();
drop trigger if exists audit on public.sheets;
create trigger audit after insert or delete on public.sheets for each row execute function public.audit_trigger();

-- ───────── בדיקת בטיחות: המנהל הראשי עדיין רואה הכול ─────────
select set_config('app.expect', (select count(*) from backup_20261212.sheets)::text || ',' ||
  (select count(*) from backup_20261212.accounts)::text || ',' || (select count(*) from backup_20261212.agents)::text, true);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"644d7efa-7ef8-4f0b-a9d2-6da682bfaeec","role":"authenticated"}', true);
do $$
declare s int; a int; ag int;
begin
  select count(*) into s from public.sheets;
  select count(*) into a from public.accounts;
  select count(*) into ag from public.agents;
  if not public.is_owner() then raise exception 'בדיקת בטיחות נכשלה: המנהל הראשי לא מזוהה'; end if;
  if format('%s,%s,%s', s, a, ag) <> current_setting('app.expect') then
    raise exception 'בדיקת בטיחות נכשלה: המנהל הראשי לא רואה את כל הנתונים (% דפים, % חשבונות)', s, a;
  end if;
end $$;
reset role;

commit;
