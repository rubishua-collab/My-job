-- שדרוג שלב 2: הזמנות, קודי אימות במייל וחיבורים מאומתים.
-- לא נוגע בנתונים חשבונאיים. בסוף בודק שהמנהל הראשי עדיין רואה הכול – אחרת מתבטל.
--
-- עיקרון: חיבור נחשב "מאומת" רק אחרי קוד מהמייל. כללי ההרשאה (has_perm) דורשים חיבור מאומת.
-- כדי שהמנהל הראשי לא יינעל, הדרישה חלה עליו רק אחרי שהפעיל אותה (owner_otp_enforced) –
-- כלומר אחרי שנכנס פעם אחת בהצלחה עם קוד מהמייל.

begin;

-- כמה נתונים יש עכשיו (לבדיקת הבטיחות בסוף)
select set_config('app.expect', (select count(*) from public.sheets)::text || ',' ||
  (select count(*) from public.accounts)::text || ',' || (select count(*) from public.agents)::text, true);

-- ───────── הגדרות מערכת ─────────
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
insert into public.app_settings (key, value) values
  ('owner_otp_enforced', 'false'::jsonb),
  ('idle_minutes', '60'::jsonb)
  on conflict (key) do nothing;

-- ───────── הזמנות ─────────
create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  token_hash text unique,                 -- רק גיבוב של הקישור; הקישור המלא לא נשמר
  email text not null,
  full_name text not null default '',
  phone text,
  username text,
  role text not null default 'agent' check (role in ('admin', 'agent', 'partner', 'viewer')),
  agent_name text,
  partner_name text,
  sheet_perms jsonb not null default '{}'::jsonb,  -- {sheetId: {perm: true}}
  note text,
  status text not null default 'pending' check (status in ('pending', 'used', 'cancelled')),
  expires_at timestamptz not null,
  sent_at timestamptz,
  activated_at timestamptz,
  user_id uuid references auth.users on delete set null,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists invites_email on public.invites (lower(email));

-- ───────── קודי אימות (6 ספרות, רק גיבוב) ─────────
create table if not exists public.email_codes (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  purpose text not null check (purpose in ('activate', 'login', 'reset', 'danger')),
  code_hash text not null,
  invite_id uuid references public.invites on delete cascade,
  user_id uuid references auth.users on delete cascade,
  attempts int not null default 0,
  expires_at timestamptz not null,
  used_at timestamptz,
  superseded boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists email_codes_lookup on public.email_codes (lower(email), purpose, created_at desc);

-- ───────── חיבורים מאומתים (גם בסיס למסך "משתמשים מחוברים") ─────────
create table if not exists public.verified_sessions (
  session_id uuid primary key,
  user_id uuid not null references auth.users on delete cascade,
  verified_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  user_agent text,
  ip text,
  page text,
  revoked_at timestamptz
);
create index if not exists verified_sessions_user on public.verified_sessions (user_id);

-- ───────── הגבלת קצב (ניסיונות כניסה, שליחת קודים) ─────────
create table if not exists public.rate_events (
  id bigint generated always as identity primary key,
  key text not null,
  at timestamptz not null default now()
);
create index if not exists rate_events_key on public.rate_events (key, at desc);

-- קישור לסוכן/שותף בפרופיל
alter table public.profiles add column if not exists agent_name text;
alter table public.profiles add column if not exists partner_name text;
alter table public.profiles add column if not exists last_login_at timestamptz;

-- ───────── האם החיבור הנוכחי מאומת בקוד מהמייל ─────────
create or replace function public.session_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
      select 1 from public.verified_sessions v
      where v.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
        and v.user_id = auth.uid() and v.revoked_at is null
    )
    or (
      exists (select 1 from public.app_owner o where o.user_id = auth.uid())
      and coalesce((select (s.value)::text = 'true' from public.app_settings s where s.key = 'owner_otp_enforced'), false) = false
    );
$$;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_owner o where o.user_id = auth.uid()) and public.session_ok();
$$;

create or replace function public.is_active_user() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_owner()
    or (public.session_ok() and exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.status = 'active'));
$$;

create or replace function public.has_perm(p_sheet uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_owner()
    or (
      public.session_ok()
      and exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.status = 'active')
      and exists (
        select 1 from public.sheet_members m
        where m.sheet_id = p_sheet and m.user_id = auth.uid()
          and coalesce((m.perms ->> p_perm)::boolean, false)
      )
    );
$$;

create or replace function public.my_access() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'is_owner', public.is_owner(),
    'owner_account', exists (select 1 from public.app_owner o where o.user_id = auth.uid()),
    'session_ok', public.session_ok(),
    'active', public.is_active_user(),
    'status', (select p.status from public.profiles p where p.user_id = auth.uid()),
    'role', (select p.role from public.profiles p where p.user_id = auth.uid()),
    'full_name', (select p.full_name from public.profiles p where p.user_id = auth.uid()),
    'owner_otp_enforced', coalesce((select (s.value)::text = 'true' from public.app_settings s where s.key = 'owner_otp_enforced'), false),
    'sheets', coalesce((select jsonb_object_agg(m.sheet_id, m.perms) from public.sheet_members m where m.user_id = auth.uid()), '{}'::jsonb)
  );
$$;

-- ───────── חסימה/הקפאה: ניתוק מיידי מכל המכשירים ─────────
create or replace function public.revoke_on_block() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('blocked', 'frozen') and old.status is distinct from new.status then
    update public.verified_sessions set revoked_at = now() where user_id = new.user_id and revoked_at is null;
    delete from auth.sessions where user_id = new.user_id;
  end if;
  return new;
end $$;
drop trigger if exists revoke_on_block on public.profiles;
create trigger revoke_on_block after update on public.profiles for each row execute function public.revoke_on_block();

-- ניתוק מיידי של משתמש (המנהל הראשי בלבד)
create or replace function public.disconnect_user(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'אין הרשאה'; end if;
  if exists (select 1 from public.app_owner o where o.user_id = p_user) then raise exception 'לא ניתן לנתק את המנהל הראשי'; end if;
  update public.verified_sessions set revoked_at = now() where user_id = p_user and revoked_at is null;
  delete from auth.sessions where user_id = p_user;
  insert into public.security_log (actor, action, target) values (auth.uid(), 'user.disconnect', p_user::text);
end $$;

-- עדכון "נראה לאחרונה" של החיבור הנוכחי (לשלב המשתמשים המחוברים)
create or replace function public.touch_session(p_page text default null) returns void
language sql security definer set search_path = '' as $$
  update public.verified_sessions set last_seen = now(), page = coalesce(left(p_page, 60), page)
  where session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid and user_id = auth.uid() and revoked_at is null;
$$;

revoke all on function public.session_ok(), public.disconnect_user(uuid), public.touch_session(text) from public, anon;
grant execute on function public.session_ok(), public.disconnect_user(uuid), public.touch_session(text) to authenticated;

-- ───────── גישה לטבלאות החדשות ─────────
alter table public.app_settings enable row level security;
alter table public.invites enable row level security;
alter table public.email_codes enable row level security;
alter table public.verified_sessions enable row level security;
alter table public.rate_events enable row level security;
revoke all on public.app_settings, public.invites, public.email_codes, public.verified_sessions, public.rate_events from anon, authenticated;

drop policy if exists p_select on public.invites;
create policy p_select on public.invites for select to authenticated using (public.is_owner());
-- קישור ההזמנה (גיבוב) לא נחשף אפילו למנהל: מרשים רק את שאר העמודות
grant select (id, email, full_name, phone, username, role, agent_name, partner_name, sheet_perms, note, status,
  expires_at, sent_at, activated_at, user_id, created_by, created_at, updated_at) on public.invites to authenticated;

drop policy if exists p_select on public.verified_sessions;
create policy p_select on public.verified_sessions for select to authenticated using (user_id = auth.uid() or public.is_owner());
grant select on public.verified_sessions to authenticated;

drop policy if exists p_select on public.app_settings;
create policy p_select on public.app_settings for select to authenticated using (public.is_owner());
grant select on public.app_settings to authenticated;
-- email_codes, rate_events: אין גישה בכלל מהאתר, רק מהשרת

-- יומן אבטחה: פעולות נוספות שהאתר רשאי לרשום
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

-- ───────── בדיקת בטיחות ─────────

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"644d7efa-7ef8-4f0b-a9d2-6da682bfaeec","role":"authenticated","session_id":"11111111-1111-1111-1111-111111111111"}', true);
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
