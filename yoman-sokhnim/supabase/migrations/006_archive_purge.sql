-- שדרוג שלב 4: ארכיון דפי שותפים ומחיקה לצמיתות.
-- לא מוחק ולא משנה שום נתון קיים. מוסיף עמודות, פונקציות והגנות בלבד.

begin;

select set_config('app.expect', (select count(*) from public.sheets)::text || ',' ||
  (select count(*) from public.accounts)::text || ',' || (select count(*) from public.agents)::text, true);

-- ───────── עמודות ארכיון ─────────
alter table public.sheets add column if not exists archived_at timestamptz;
alter table public.sheets add column if not exists archived_by uuid;
alter table public.sheets add column if not exists archive_reason text;

-- ───────── הרשאות: דף בארכיון חסום לכל מי שאינו המנהל הראשי ─────────
create or replace function public.has_perm(p_sheet uuid, p_perm text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_owner()
    or (
      public.session_ok()
      and exists (select 1 from public.profiles p where p.user_id = auth.uid() and p.status = 'active')
      and exists (select 1 from public.sheets s where s.id = p_sheet and s.archived_at is null)
      and exists (
        select 1 from public.sheet_members m
        where m.sheet_id = p_sheet and m.user_id = auth.uid()
          and coalesce((m.perms ->> p_perm)::boolean, false)
      )
    );
$$;

-- ───────── דף בארכיון = לקריאה בלבד, גם למנהל ─────────
-- כתיבה מותרת רק מתוך פונקציית המחיקה לצמיתות (שמסמנת את הדף שהיא מוחקת).
create or replace function public.block_archived_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_sheet uuid := coalesce(new.sheet_id, old.sheet_id);
begin
  if exists (select 1 from public.sheets s where s.id = v_sheet and s.archived_at is not null)
     and coalesce(current_setting('app.purging', true), '') not like '%' || v_sheet::text || '%' then
    raise exception 'הדף בארכיון ולכן לקריאה בלבד. כדי לשנות אותו יש לשחזר אותו קודם.';
  end if;
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['accounts','agents','players','sub_agents','debt_splits','backup_pulls','undo_log'] loop
    execute format('drop trigger if exists block_archived_write on public.%I', t);
    execute format('create trigger block_archived_write before insert or update or delete on public.%I for each row execute function public.block_archived_write()', t);
  end loop;
end $$;

-- שם והגדרות של דף בארכיון לא משתנים, חוץ מפעולות הארכיון/שחזור עצמן
create or replace function public.block_archived_sheet_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.archived_at is not null and new.archived_at is not null
     and (new.name is distinct from old.name or new.settings is distinct from old.settings or new.start_date is distinct from old.start_date) then
    raise exception 'הדף בארכיון ולכן לקריאה בלבד. כדי לשנות אותו יש לשחזר אותו קודם.';
  end if;
  if (new.archived_at is distinct from old.archived_at or new.archived_by is distinct from old.archived_by or new.archive_reason is distinct from old.archive_reason)
     and coalesce(current_setting('app.archive_op', true), '') <> 'on' then
    raise exception 'העברה לארכיון ושחזור נעשים רק דרך הפעולה הייעודית.';
  end if;
  return new;
end $$;
drop trigger if exists block_archived_sheet_update on public.sheets;
create trigger block_archived_sheet_update before update on public.sheets for each row execute function public.block_archived_sheet_update();

-- ───────── מחיקת דף רק דרך מחיקה לצמיתות מאומתת ─────────
drop policy if exists p_delete on public.sheets;
create policy p_delete on public.sheets for delete using (false);

-- ───────── העברה לארכיון ─────────
create or replace function public.archive_sheet(p_sheet uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if not public.is_owner() then raise exception 'הפעולה מותרת למנהל הראשי בלבד.'; end if;
  select name into v_name from public.sheets where id = p_sheet and archived_at is null for update;
  if v_name is null then raise exception 'הדף לא נמצא או שכבר בארכיון.'; end if;
  perform set_config('app.archive_op', 'on', true);
  update public.sheets set archived_at = now(), archived_by = auth.uid(), archive_reason = nullif(left(trim(coalesce(p_reason, '')), 300), ''), updated_at = now()
  where id = p_sheet;
  perform set_config('app.archive_op', '', true);
  -- כל החיבורים של השותפים לדף מתנתקים מהדף מיד (has_perm כבר חוסם), ההרשאות נשמרות לשחזור
  insert into public.security_log (actor, action, target, details) values (auth.uid(), 'sheet.archive', p_sheet::text, jsonb_build_object('name', v_name));
end $$;

-- ───────── שחזור מהארכיון ─────────
-- p_keep: המשתמשים שהמנהל אישר להחזיר להם גישה. לשאר נמחקת ההרשאה לדף (המשתמש עצמו לא נמחק).
create or replace function public.restore_sheet(p_sheet uuid, p_keep uuid[] default '{}') returns int
language plpgsql security definer set search_path = '' as $$
declare v_name text; n int;
begin
  if not public.is_owner() then raise exception 'הפעולה מותרת למנהל הראשי בלבד.'; end if;
  select name into v_name from public.sheets where id = p_sheet and archived_at is not null for update;
  if v_name is null then raise exception 'הדף לא נמצא בארכיון.'; end if;
  delete from public.sheet_members where sheet_id = p_sheet and not (user_id = any(coalesce(p_keep, '{}')));
  select count(*) into n from public.sheet_members where sheet_id = p_sheet;
  perform set_config('app.archive_op', 'on', true);
  update public.sheets set archived_at = null, archived_by = null, archive_reason = null, updated_at = now() where id = p_sheet;
  perform set_config('app.archive_op', '', true);
  insert into public.security_log (actor, action, target, details) values (auth.uid(), 'sheet.restore', p_sheet::text, jsonb_build_object('name', v_name, 'members_kept', n));
  return n;
end $$;

-- ───────── אישורים למחיקה לצמיתות ─────────
-- נוצר רק בשרת, אחרי סיסמה + קוד מהמייל. חד-פעמי, ל-10 דקות, לאותו חיבור בלבד.
create table if not exists public.danger_approvals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  session_id uuid not null,
  sheet_ids uuid[] not null,
  created_at timestamptz not null default now(),
  used_at timestamptz
);
alter table public.danger_approvals enable row level security;
revoke all on public.danger_approvals from public, anon, authenticated;
grant select, insert, update on public.danger_approvals to service_role;

-- המחיקה עצמה: הכול או כלום (פונקציה אחת = טרנזקציה אחת).
create or replace function public.purge_sheets(p_approval uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a record; v_sheet uuid; v_name text; t text; n int; tot int; out jsonb := '[]'::jsonb; counts jsonb;
begin
  if not public.is_owner() then raise exception 'הפעולה מותרת למנהל הראשי בלבד.'; end if;
  select * into a from public.danger_approvals
  where id = p_approval and user_id = auth.uid() and used_at is null
    and session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
    and created_at > now() - interval '10 minutes'
  for update;
  if a.id is null then raise exception 'האישור למחיקה לא תקף או פג תוקפו. יש להתחיל מחדש.'; end if;
  update public.danger_approvals set used_at = now() where id = a.id;
  perform set_config('app.purging', array_to_string(a.sheet_ids, ','), true);

  foreach v_sheet in array a.sheet_ids loop
    select name into v_name from public.sheets where id = v_sheet for update;
    if v_name is null then raise exception 'אחד הדפים כבר לא קיים. שום דבר לא נמחק.'; end if;
    counts := '{}'::jsonb; tot := 0;
    foreach t in array array['accounts','agents','players','sub_agents','debt_splits','backup_pulls','undo_log','sheet_members'] loop
      execute format('delete from public.%I where sheet_id = $1', t) using v_sheet;
      get diagnostics n = row_count;
      counts := counts || jsonb_build_object(t, n); tot := tot + n;
    end loop;
    -- גם מהעותק הידני שנשמר לפני השדרוג (אם קיים), כדי שהמחיקה תהיה מלאה
    if to_regnamespace('backup_20261212') is not null then
      foreach t in array array['accounts','agents','players','sub_agents','debt_splits','backup_pulls','undo_log'] loop
        if to_regclass('backup_20261212.' || t) is not null then
          execute format('delete from backup_20261212.%I where sheet_id = $1', t) using v_sheet;
        end if;
      end loop;
      if to_regclass('backup_20261212.sheets') is not null then
        delete from backup_20261212.sheets where id = v_sheet;
      end if;
    end if;
    delete from public.sheets where id = v_sheet;
    get diagnostics n = row_count;
    if n <> 1 then raise exception 'המחיקה לא הושלמה. שום דבר לא נמחק.'; end if;
    -- תיעוד מינימלי: שם הדף ומספר הרשומות בלבד, בלי תוכן כספי
    insert into public.security_log (actor, action, target, details)
    values (auth.uid(), 'sheet.purge', v_sheet::text, jsonb_build_object('name', v_name, 'rows', tot));
    out := out || jsonb_build_object('id', v_sheet, 'name', v_name, 'rows', tot);
  end loop;
  perform set_config('app.purging', '', true);
  return out;
end $$;

revoke all on function public.archive_sheet(uuid, text), public.restore_sheet(uuid, uuid[]), public.purge_sheets(uuid) from public, anon;
grant execute on function public.archive_sheet(uuid, text), public.restore_sheet(uuid, uuid[]), public.purge_sheets(uuid) to authenticated;

-- ───────── התראות לפעולות האלה ─────────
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
      if coalesce(current_setting('app.purging', true), '') = '' then
        perform public.notify('perms_change', new.actor, format('הרשאות עודכנו: %s בדף "%s"',
          coalesce((select coalesce(nullif(p.full_name, ''), p.email) from public.profiles p where p.user_id = nullif(split_part(new.target, ':', 2), '')::uuid), 'משתמש'),
          coalesce((select sh.name from public.sheets sh where sh.id = nullif(split_part(new.target, ':', 1), '')::uuid), '')));
      end if;
    when 'client.save_failed' then perform public.notify('save_failed', new.actor, format('תקלה בשמירת נתונים אצל %s', who));
    when 'sheet.archive' then perform public.notify('archive', new.actor, format('הדף "%s" הועבר לארכיון', new.details ->> 'name'), nullif(new.target, '')::uuid);
    when 'sheet.restore' then perform public.notify('restore', new.actor, format('הדף "%s" שוחזר מהארכיון', new.details ->> 'name'), nullif(new.target, '')::uuid);
    when 'sheet.purge' then perform public.notify('permanent_delete', new.actor, format('הדף "%s" נמחק לצמיתות', new.details ->> 'name'));
    else null;
  end case;
  return new;
end $$;

-- ───────── בדיקת בטיחות ─────────
insert into public.verified_sessions (session_id, user_id) values ('11111111-1111-1111-1111-111111111111', '644d7efa-7ef8-4f0b-a9d2-6da682bfaeec');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"644d7efa-7ef8-4f0b-a9d2-6da682bfaeec","role":"authenticated","session_id":"11111111-1111-1111-1111-111111111111"}', true);
do $$
declare s int; a int; ag int;
begin
  select count(*) into s from public.sheets;
  select count(*) into a from public.accounts;
  select count(*) into ag from public.agents;
  if s || ',' || a || ',' || ag <> current_setting('app.expect') then
    raise exception 'בדיקת בטיחות נכשלה: המנהל רואה %,%,% במקום %', s, a, ag, current_setting('app.expect');
  end if;
end $$;
reset role;
delete from public.verified_sessions where session_id = '11111111-1111-1111-1111-111111111111';

commit;
