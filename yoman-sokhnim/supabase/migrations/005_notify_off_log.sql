-- רישום ביומן האבטחה כשהמנהל משנה אילו התראות פעילות.
begin;
create or replace function public.set_notify_off(p_kinds jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner() then raise exception 'אין הרשאה'; end if;
  if jsonb_typeof(p_kinds) <> 'array' then raise exception 'קלט לא תקין'; end if;
  update public.app_settings set value = p_kinds, updated_at = now() where key = 'notify_off';
  insert into public.security_log (actor, action, details) values (auth.uid(), 'settings.notify_off', jsonb_build_object('off', p_kinds));
end $$;
commit;
