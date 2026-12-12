-- תיקון: יעד ביומן שאינו מזהה בודד (למשל "דף:משתמש" או נתיב) הפיל את רישום ההתראה,
-- ובעקבותיו את הפעולה עצמה (למשל שינוי הרשאות). עכשיו המרה בטוחה.
begin;
create or replace function public.as_uuid(t text) returns uuid
language sql immutable set search_path = '' as $$
  select case when t ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then t::uuid end;
$$;
create or replace function public.notify_from_log() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  is_owner_actor boolean := exists (select 1 from public.app_owner o where o.user_id = new.actor);
  who text := coalesce((select coalesce(nullif(p.full_name, ''), p.email) from public.profiles p where p.user_id = coalesce(new.actor, public.as_uuid(new.target))), 'משתמש');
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
        coalesce((select coalesce(nullif(p.full_name, ''), p.email) from public.profiles p where p.user_id = public.as_uuid(new.target)), 'משתמש')));
    when 'sheet_members.insert', 'sheet_members.update', 'sheet_members.delete' then
      if coalesce(current_setting('app.purging', true), '') = '' then
        perform public.notify('perms_change', new.actor, format('הרשאות עודכנו: %s בדף "%s"',
          coalesce((select coalesce(nullif(p.full_name, ''), p.email) from public.profiles p where p.user_id = public.as_uuid(split_part(new.target, ':', 2))), 'משתמש'),
          coalesce((select sh.name from public.sheets sh where sh.id = public.as_uuid(split_part(new.target, ':', 1))), '')));
      end if;
    when 'client.save_failed' then perform public.notify('save_failed', new.actor, format('תקלה בשמירת נתונים אצל %s', who));
    when 'sheet.archive' then perform public.notify('archive', new.actor, format('הדף "%s" הועבר לארכיון', new.details ->> 'name'), public.as_uuid(new.target));
    when 'sheet.restore' then perform public.notify('restore', new.actor, format('הדף "%s" שוחזר מהארכיון', new.details ->> 'name'), public.as_uuid(new.target));
    when 'sheet.purge' then perform public.notify('permanent_delete', new.actor, format('הדף "%s" נמחק לצמיתות', new.details ->> 'name'));
    else null;
  end case;
  return new;
end $$;

commit;
