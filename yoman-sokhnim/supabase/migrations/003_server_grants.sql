-- שדרוג שלב 2: הרשאות לצד השרת (service_role) – רק מה שנדרש להזמנות, קודים וכניסה.
-- בכוונה בלי גישה לנתונים הכספיים (accounts, players וכו').
begin;
grant select on public.app_owner to service_role;
grant select, update on public.app_settings to service_role;
grant select, insert, update, delete on public.invites to service_role;
grant select, insert, update, delete on public.email_codes to service_role;
grant select, insert, update, delete on public.verified_sessions to service_role;
grant select, insert, delete on public.rate_events to service_role;
grant select, insert, update, delete on public.profiles to service_role;
grant select, insert, update, delete on public.sheet_members to service_role;
grant select on public.sheets to service_role;
grant select, insert on public.security_log to service_role;
commit;
