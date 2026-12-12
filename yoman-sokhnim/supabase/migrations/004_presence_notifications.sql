-- שדרוג שלב 3: משתמשים מחוברים, ניתוק אחרי חוסר פעילות, מרכז התראות למנהל.
-- לא נוגע בנתונים חשבונאיים (רק טריגרים שרושמים "מי שינה", בלי לשנות שורות).

begin;

select set_config('app.expect', (select count(*) from public.sheets)::text || ',' ||
  (select count(*) from public.accounts)::text || ',' || (select count(*) from public.agents)::text, true);

-- ───────── ניתוק אחרי חוסר פעילות: נאכף גם בשרת ─────────
-- חיבור שלא היה פעיל יותר מ-idle_minutes (+5 דקות מרווח) כבר לא נחשב מאומת.
create or replace function public.session_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
      select 1 from public.verified_sessions v
      where v.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
        and v.user_id = auth.uid() and v.revoked_at is null
        and v.last_seen > now() - make_interval(mins => coalesce((select (s.value)::text::int from public.app_settings s where s.key = 'idle_minutes'), 60) + 5)
    )
    or (
      exists (select 1 from public.app_owner o where o.user_id = auth.uid())
      and coalesce((select (s.value)::text = 'true' from public.app_settings s where s.key = 'owner_otp_enforced'), false) = false
    );
$$;

drop function if exists public.touch_session(text);
-- "אני פעיל": מעדכן זמן ועמוד. נקרא מהדפדפן רק כשיש פעילות של המשתמש.
create or replace function public.touch_session(p_page text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.verified_sessions set last_seen = now(), page = coalesce(left(p_page, 60), page)
  where session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid and user_id = auth.uid() and revoked_at is null
    and last_seen > now() - make_interval(mins => coalesce((select (s.value)::text::int from public.app_settings s where s.key = 'idle_minutes'), 60) + 5);
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- הגדרת זמן הניתוק (המנהל הראשי בלבד)
create or replace function public.set_idle_minutes(p_minutes int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'אין הרשאה'; end if;
  if p_minutes < 5 or p_minutes > 24 * 60 then raise exception 'בין 5 דקות ל-24 שעות'; end if;
  update public.app_settings set value = to_jsonb(p_minutes), updated_at = now() where key = 'idle_minutes';
  insert into public.security_log (actor, action, details) values (auth.uid(), 'settings.idle_minutes', jsonb_build_object('minutes', p_minutes));
end $$;

-- ───────── התראות ─────────
create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null,
  actor uuid,
  actor_name text,
  sheet_id uuid,
  text text not null,
  read_at timestamptz,
  hidden_at timestamptz           -- "מחיקה מהתצוגה": יומן האבטחה לא נפגע
);
create index if not exists notifications_at on public.notifications (at desc);
alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
drop policy if exists p_select on public.notifications;
create policy p_select on public.notifications for select to authenticated using (public.is_owner());
drop policy if exists p_update on public.notifications;
create policy p_update on public.notifications for update to authenticated using (public.is_owner()) with check (public.is_owner());
grant select on public.notifications to authenticated;
grant update (read_at, hidden_at) on public.notifications to authenticated;
grant select, insert on public.notifications to service_role;

insert into public.app_settings (key, value) values ('notify_off', '[]'::jsonb) on conflict (key) do nothing;

-- יוצר התראה (אם סוג ההתראה לא כובה)
create or replace function public.notify(p_kind text, p_actor uuid, p_text text, p_sheet uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if coalesce((select s.value from public.app_settings s where s.key = 'notify_off'), '[]'::jsonb) ? p_kind then return; end if;
  select coalesce(nullif(p.full_name, ''), p.email) into v_name from public.profiles p where p.user_id = p_actor;
  insert into public.notifications (kind, actor, actor_name, sheet_id, text) values (p_kind, p_actor, v_name, p_sheet, p_text);
end $$;
revoke all on function public.notify(text, uuid, text, uuid) from public, anon, authenticated;

-- התראות מתוך יומן האבטחה
create or replace function public.notify_from_log() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  is_owner_actor boolean := exists (select 1 from public.app_owner o where o.user_id = new.actor);
  who text := coalesce((select coalesce(nullif(p.full_name, ''), p.email) from public.profiles p where p.user_id = coalesce(new.actor, nullif(new.target, '')::uuid)), 'משתמש');
begin
  case new.action
    when 'invite.activated' then perform public.notify('account_activated', new.actor, format('%s הפעיל/ה את החשבון', who));
    when 'login.new_device' then perform public.notify('new_device', new.actor, format('%s נכנס/ה ממכשיר חדש: %s', who, coalesce(new.details ->> 'device', '')));
    when 'login.failed_repeated' then perform public.notify('failed_logins', new.actor, format('ניסיונות כניסה כושלים חוזרים לחשבון של %s', who));
    when 'login.rate_limited' then perform public.notify('unusual_login', new.actor, format('ניסיון כניסה חריג: יותר מדי ניסיונות (%s)', coalesce(new.details ->> 'login', '')));
    when 'unauthorized_api' then if not is_owner_actor then perform public.notify('unauthorized', new.actor, format('%s ניסה/תה לבצע פעולה ללא הרשאה', who)); end if;
    when 'access_denied' then if not is_owner_actor then perform public.notify('unauthorized', new.actor, format('%s ניסה/תה להיכנס ללא הרשאה', who)); end if;
    when 'password.reset' then perform public.notify('password_change', new.actor, format('%s שינה/תה סיסמה', who));
    when 'profiles.update' then perform public.notify('user_change', new.actor, format('שינוי בפרטי המשתמש %s',
        coalesce((select coalesce(nullif(p.full_name, ''), p.email) from public.profiles p where p.user_id = nullif(new.target, '')::uuid), 'משתמש')));
    when 'sheet_members.insert', 'sheet_members.update', 'sheet_members.delete' then
      perform public.notify('perms_change', new.actor, format('הרשאות עודכנו: %s בדף "%s"',
        coalesce((select coalesce(nullif(p.full_name, ''), p.email) from public.profiles p where p.user_id = nullif(split_part(new.target, ':', 2), '')::uuid), 'משתמש'),
        coalesce((select sh.name from public.sheets sh where sh.id = nullif(split_part(new.target, ':', 1), '')::uuid), '')));
    when 'client.save_failed' then perform public.notify('save_failed', new.actor, format('תקלה בשמירת נתונים אצל %s', who));
    else null;
  end case;
  return new;
end $$;
drop trigger if exists notify_from_log on public.security_log;
create trigger notify_from_log after insert on public.security_log for each row execute function public.notify_from_log();

-- שינויים בחשבונות שנעשו על ידי משתמשים אחרים (לא המנהל הראשי)
create or replace function public.notify_account_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_sheet uuid := coalesce(new.sheet_id, old.sheet_id);
  v_sheet_name text := (select s.name from public.sheets s where s.id = v_sheet);
  who text;
begin
  if v_actor is null or exists (select 1 from public.app_owner o where o.user_id = v_actor) then return coalesce(new, old); end if;
  who := coalesce((select coalesce(nullif(p.full_name, ''), p.email) from public.profiles p where p.user_id = v_actor), 'משתמש');
  if tg_op = 'INSERT' then
    perform public.notify('data_add', v_actor, format('%s הוסיף/ה חשבון בדף "%s"', who, v_sheet_name), v_sheet);
  elsif tg_op = 'DELETE' then
    perform public.notify('data_delete', v_actor, format('%s מחק/ה חשבון בדף "%s"', who, v_sheet_name), v_sheet);
  elsif new.closed_at is not null and old.closed_at is null then
    perform public.notify('account_close', v_actor, format('%s סגר/ה חשבון בדף "%s"', who, v_sheet_name), v_sheet);
  elsif new.data is distinct from old.data then
    perform public.notify('data_edit', v_actor, format('%s ערך/ה נתונים כספיים בדף "%s"', who, v_sheet_name), v_sheet);
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists notify_account_change on public.accounts;
create trigger notify_account_change after insert or update or delete on public.accounts for each row execute function public.notify_account_change();

-- פעולות שהאתר רשאי לרשום ביומן
create or replace function public.log_security(p_action text, p_target text default null, p_details jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return; end if;
  if p_action not in ('login', 'logout', 'access_denied', 'unauthorized_api', 'client.save_failed', 'client.idle_logout') then
    raise exception 'פעולה לא מוכרת';
  end if;
  insert into public.security_log (actor, action, target, details)
    values (auth.uid(), p_action, left(p_target, 200), coalesce(p_details, '{}'::jsonb) - 'password' - 'code' - 'token');
end $$;

-- הגדרת סוגי התראות כבויים (המנהל הראשי בלבד)
create or replace function public.set_notify_off(p_kinds jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'אין הרשאה'; end if;
  if jsonb_typeof(p_kinds) <> 'array' then raise exception 'קלט לא תקין'; end if;
  update public.app_settings set value = p_kinds, updated_at = now() where key = 'notify_off';
end $$;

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
    'idle_minutes', coalesce((select (s.value)::text::int from public.app_settings s where s.key = 'idle_minutes'), 60),
    'notify_off', case when public.is_owner() then (select s.value from public.app_settings s where s.key = 'notify_off') else '[]'::jsonb end,
    'sheets', coalesce((select jsonb_object_agg(m.sheet_id, m.perms) from public.sheet_members m where m.user_id = auth.uid()), '{}'::jsonb)
  );
$$;

-- ───────── מסך "משתמשים מחוברים" ─────────
create or replace function public.presence() returns table (
  user_id uuid, full_name text, username text, email text, role text, status text,
  last_login_at timestamptz, last_seen timestamptz, verified_at timestamptz,
  active_sessions int, user_agent text, page text, sheets text[], pending_invite boolean
)
language sql stable security definer set search_path = '' as $$
  select p.user_id, p.full_name, p.username, p.email, p.role, p.status, p.last_login_at,
    v.last_seen, v.verified_at,
    (select count(*)::int from public.verified_sessions x
      where x.user_id = p.user_id and x.revoked_at is null
        and x.last_seen > now() - make_interval(mins => coalesce((select (s.value)::text::int from public.app_settings s where s.key = 'idle_minutes'), 60) + 5)),
    v.user_agent, v.page,
    case when exists (select 1 from public.app_owner o where o.user_id = p.user_id) then array['כל הדפים']
      else coalesce((select array_agg(sh.name order by sh.name) from public.sheet_members m join public.sheets sh on sh.id = m.sheet_id where m.user_id = p.user_id), '{}') end,
    false
  from public.profiles p
  left join lateral (
    select * from public.verified_sessions x where x.user_id = p.user_id and x.revoked_at is null order by x.last_seen desc limit 1
  ) v on true
  where public.is_owner()
  union all
  select null, i.full_name, i.username, i.email, i.role, 'invited', null, null, null, 0, null, null,
    coalesce((select array_agg(sh.name) from public.sheets sh where sh.id::text in (select jsonb_object_keys(i.sheet_perms))), '{}'), true
  from public.invites i
  where public.is_owner() and i.status = 'pending' and i.expires_at > now();
$$;

revoke all on function public.presence(), public.set_idle_minutes(int), public.set_notify_off(jsonb), public.touch_session(text) from public, anon;
grant execute on function public.presence(), public.set_idle_minutes(int), public.set_notify_off(jsonb), public.touch_session(text) to authenticated;

-- ───────── בדיקת בטיחות ─────────
-- המנהל הראשי כבר מחויב בקוד, לכן בבדיקה מדמים חיבור מאומת זמני
insert into public.verified_sessions (session_id, user_id) values ('11111111-1111-1111-1111-111111111111', '644d7efa-7ef8-4f0b-a9d2-6da682bfaeec');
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
delete from public.verified_sessions where session_id = '11111111-1111-1111-1111-111111111111';

commit;
