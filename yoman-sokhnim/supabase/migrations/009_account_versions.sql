-- שלב 6: גרסאות חשבון, מניעת דריסה בין משתמשים, ושחזור באישור המנהל.
-- לא משנה שום נתון קיים ושום נוסחה. רק מוסיף טבלת גרסאות, טריגר ופונקציות.
begin;

create table if not exists public.account_versions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null,
  sheet_id uuid not null references public.sheets(id) on delete cascade,
  version integer,
  agent text,
  date date,
  status text,
  closes_month boolean,
  closed_at timestamptz,
  created_at timestamptz,
  data jsonb not null,
  op text not null check (op in ('update', 'delete')),
  reason text,
  changed_by uuid default auth.uid(),
  changed_at timestamptz not null default now()
);
create index if not exists account_versions_acc on public.account_versions (account_id, changed_at desc);
create index if not exists account_versions_sheet on public.account_versions (sheet_id, op, changed_at desc);

alter table public.account_versions enable row level security;
revoke all on public.account_versions from public, anon, authenticated;
grant select on public.account_versions to authenticated;
grant select on public.account_versions to service_role;
drop policy if exists p_select on public.account_versions;
create policy p_select on public.account_versions for select using (public.is_owner() or public.has_perm(sheet_id, 'history'));

-- מספר גרסה עולה בכל שינוי; לפני שינוי נשמר עותק של המצב הקודם.
-- מדיניות: עותק בכל מחיקה, בכל שינוי מצב/סוכן/תאריך/סגירה, כשנשלחה סיבה (פעולה משמעותית),
-- ובשמירה אוטומטית רגילה – עותק אחד לכל 10 דקות עבודה על החשבון.
create or replace function public.account_versioning() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_reason text := nullif(current_setting('app.version_reason', true), '');
begin
  if tg_op = 'DELETE' then
    if coalesce(current_setting('app.purging', true), '') like '%' || old.sheet_id::text || '%' then return old; end if;
    insert into public.account_versions (account_id, sheet_id, version, agent, date, status, closes_month, closed_at, created_at, data, op, reason)
    values (old.id, old.sheet_id, old.version, old.agent, old.date, old.status, old.closes_month, old.closed_at, old.created_at, old.data, 'delete', coalesce(v_reason, 'לפני מחיקה'));
    return old;
  end if;
  -- UPDATE
  if (new.data, new.agent, new.date, new.status, new.closes_month, new.closed_at) is not distinct from
     (old.data, old.agent, old.date, old.status, old.closes_month, old.closed_at) then
    new.version := old.version;
    return new;
  end if;
  new.version := coalesce(old.version, 1) + 1;
  if v_reason is not null
     or new.status is distinct from old.status
     or new.agent is distinct from old.agent
     or new.date is distinct from old.date
     or new.closed_at is distinct from old.closed_at
     or not exists (select 1 from public.account_versions v where v.account_id = old.id and v.changed_at > now() - interval '10 minutes') then
    insert into public.account_versions (account_id, sheet_id, version, agent, date, status, closes_month, closed_at, created_at, data, op, reason)
    values (old.id, old.sheet_id, old.version, old.agent, old.date, old.status, old.closes_month, old.closed_at, old.created_at, old.data, 'update',
            coalesce(v_reason,
              case when new.status is distinct from old.status or new.closed_at is distinct from old.closed_at then 'לפני שינוי מצב החשבון'
                   when new.agent is distinct from old.agent or new.date is distinct from old.date then 'לפני שינוי סוכן/תאריך'
                   else 'שמירה אוטומטית' end));
  end if;
  return new;
end $$;

drop trigger if exists account_versioning_upd on public.accounts;
drop trigger if exists account_versioning_del on public.accounts;
create trigger account_versioning_upd before update on public.accounts for each row execute function public.account_versioning();
create trigger account_versioning_del after delete on public.accounts for each row execute function public.account_versioning();

-- שמירה בטוחה: נכשלת אם מישהו אחר שמר גרסה חדשה יותר מאז שהחשבון נפתח.
-- p_base = הגרסה שהעריכה התבססה עליה (0 = חשבון חדש). null = שמירה בכל זאת (הגרסה שנדרסת נשמרת בהיסטוריה).
-- רץ בהרשאות המשתמש, כך שכללי ההרשאות של החשבונות חלים כרגיל.
create or replace function public.save_account(p jsonb, p_base integer, p_reason text default null) returns integer
language plpgsql security invoker set search_path = '' as $$
declare v integer; v_id uuid := (p ->> 'id')::uuid;
begin
  select a.version into v from public.accounts a where a.id = v_id for update;
  if not found then
    if p_base is not null and p_base <> 0 then
      raise exception 'conflict:deleted' using errcode = 'P0001', hint = 'החשבון נמחק על ידי משתמש אחר';
    end if;
    insert into public.accounts (id, sheet_id, agent, date, status, closes_month, data, created_at, closed_at, updated_at)
    values (v_id, (p ->> 'sheet_id')::uuid, coalesce(p ->> 'agent', ''), (p ->> 'date')::date, coalesce(p ->> 'status', 'draft'),
            coalesce((p ->> 'closes_month')::boolean, false), coalesce(p -> 'data', '{}'::jsonb),
            coalesce((p ->> 'created_at')::timestamptz, now()), (p ->> 'closed_at')::timestamptz, now())
    returning version into v;
    return v;
  end if;
  if p_base is not null and p_base <> v then
    raise exception 'conflict:%', v using errcode = 'P0001', hint = 'החשבון שונה על ידי משתמש אחר';
  end if;
  if p_base is null then perform set_config('app.version_reason', 'לפני שמירה שדרסה שינוי של משתמש אחר', true);
  elsif p_reason is not null then perform set_config('app.version_reason', left(p_reason, 200), true);
  end if;
  update public.accounts a set
    agent = coalesce(p ->> 'agent', ''), date = (p ->> 'date')::date, status = coalesce(p ->> 'status', 'draft'),
    closes_month = coalesce((p ->> 'closes_month')::boolean, false), data = coalesce(p -> 'data', '{}'::jsonb),
    closed_at = (p ->> 'closed_at')::timestamptz, updated_at = now()
  where a.id = v_id
  returning a.version into v;
  perform set_config('app.version_reason', '', true);
  return v;
end $$;
revoke all on function public.save_account(jsonb, integer, text) from public, anon;
grant execute on function public.save_account(jsonb, integer, text) to authenticated;

-- שחזור גרסה קודמת (או חשבון שנמחק) – מנהל ראשי בלבד. המצב הנוכחי נשמר קודם כגרסה.
create or replace function public.restore_account_version(p_version uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; v integer;
begin
  if not public.is_owner() then raise exception 'שחזור גרסה מותר למנהל הראשי בלבד.'; end if;
  select * into r from public.account_versions where id = p_version;
  if r.id is null then raise exception 'הגרסה לא נמצאה.'; end if;
  perform set_config('app.version_reason', 'לפני שחזור גרסה קודמת', true);
  if exists (select 1 from public.accounts where id = r.account_id) then
    update public.accounts set agent = r.agent, date = r.date, status = r.status, closes_month = r.closes_month,
      closed_at = r.closed_at, data = r.data, updated_at = now()
    where id = r.account_id returning version into v;
  else
    insert into public.accounts (id, user_id, sheet_id, agent, date, status, closes_month, data, created_at, closed_at, updated_at)
    values (r.account_id, auth.uid(), r.sheet_id, r.agent, r.date, r.status, r.closes_month, r.data, coalesce(r.created_at, now()), r.closed_at, now())
    returning version into v;
  end if;
  perform set_config('app.version_reason', '', true);
  insert into public.security_log (actor, action, target, details)
  values (auth.uid(), 'account.restore_version', r.account_id::text, jsonb_build_object('sheet', r.sheet_id, 'from_version', r.version, 'changed_at', r.changed_at));
  return v;
end $$;
revoke all on function public.restore_account_version(uuid) from public, anon;
grant execute on function public.restore_account_version(uuid) to authenticated;

commit;
