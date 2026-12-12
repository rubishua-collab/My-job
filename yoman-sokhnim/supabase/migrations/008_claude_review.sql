-- שדרוג שלב 5: בדיקת Claude אינטראקטיבית (שאלות ותשובות, שיחה, הנחיות קבועות, היסטוריה).
-- טבלאות חדשות בלבד. לא נוגע בנתונים קיימים ולא בחישובים.
begin;

select set_config('app.expect', (select count(*) from public.sheets)::text || ',' ||
  (select count(*) from public.accounts)::text || ',' || (select count(*) from public.agents)::text, true);

-- ───────── בדיקות Claude ─────────
-- כל שינוי עובר דרך השרת (שבודק הרשאות). הדפדפן יכול רק לקרוא.
create table if not exists public.claude_reviews (
  id uuid primary key default gen_random_uuid(),
  sheet_id uuid not null references public.sheets(id) on delete cascade,
  account_id text not null,
  account_label text not null default '',
  created_by uuid not null,
  status text not null default 'open' check (status in ('open', 'approved', 'cancelled')),
  images jsonb not null default '[]',
  rows jsonb not null default '[]',
  questions jsonb not null default '[]',
  messages jsonb not null default '[]',
  rules_applied jsonb not null default '[]',
  base_fingerprint text,
  approved_by uuid,
  approved_at timestamptz,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists claude_reviews_sheet on public.claude_reviews (sheet_id, status, updated_at desc);
alter table public.claude_reviews enable row level security;
revoke all on public.claude_reviews from public, anon, authenticated;
grant select on public.claude_reviews to authenticated;
grant select, insert, update, delete on public.claude_reviews to service_role;
drop policy if exists p_select on public.claude_reviews;
create policy p_select on public.claude_reviews for select using (public.has_perm(sheet_id, 'use_claude') or public.has_perm(sheet_id, 'history'));

-- ───────── הנחיות קבועות ל-Claude (רק המנהל הראשי כותב) ─────────
create table if not exists public.claude_rules (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('sheet', 'source', 'global')),
  sheet_id uuid references public.sheets(id) on delete cascade,
  source text,
  text text not null check (length(text) between 1 and 2000),
  active boolean not null default true,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((scope = 'sheet') = (sheet_id is not null)),
  check ((scope = 'source') = (source is not null))
);
alter table public.claude_rules enable row level security;
revoke all on public.claude_rules from public, anon, authenticated;
grant select, insert, update, delete on public.claude_rules to authenticated;
grant select, insert on public.claude_rules to service_role;
drop policy if exists p_select on public.claude_rules;
drop policy if exists p_insert on public.claude_rules;
drop policy if exists p_update on public.claude_rules;
drop policy if exists p_delete on public.claude_rules;
create policy p_select on public.claude_rules for select using (public.is_owner());
create policy p_insert on public.claude_rules for insert with check (public.is_owner());
create policy p_update on public.claude_rules for update using (public.is_owner()) with check (public.is_owner());
create policy p_delete on public.claude_rules for delete using (public.is_owner());

-- גרסאות קודמות של כל הנחיה
create table if not exists public.claude_rule_versions (
  id bigserial primary key,
  rule_id uuid not null,
  op text not null,
  scope text, sheet_id uuid, source text, text text, active boolean,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
alter table public.claude_rule_versions enable row level security;
revoke all on public.claude_rule_versions from public, anon, authenticated;
grant select on public.claude_rule_versions to authenticated;
grant select on public.claude_rule_versions to service_role;
drop policy if exists p_select on public.claude_rule_versions;
create policy p_select on public.claude_rule_versions for select using (public.is_owner());

create or replace function public.claude_rule_version() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  insert into public.claude_rule_versions (rule_id, op, scope, sheet_id, source, text, active, changed_by)
  values (coalesce(new.id, old.id), lower(tg_op), coalesce(new.scope, old.scope), coalesce(new.sheet_id, old.sheet_id), coalesce(new.source, old.source),
          case when tg_op = 'DELETE' then old.text else new.text end, case when tg_op = 'DELETE' then false else new.active end, auth.uid());
  return coalesce(new, old);
end $$;
drop trigger if exists claude_rule_version on public.claude_rules;
create trigger claude_rule_version before insert or update or delete on public.claude_rules for each row execute function public.claude_rule_version();

-- ───────── ארכיון: גם בדיקות Claude של דף בארכיון לקריאה בלבד ─────────
drop trigger if exists block_archived_write on public.claude_reviews;
create trigger block_archived_write before insert or update or delete on public.claude_reviews for each row execute function public.block_archived_write();

-- ───────── מחיקה לצמיתות כוללת גם את בדיקות Claude וההנחיות של הדף ─────────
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
    foreach t in array array['accounts','agents','players','sub_agents','debt_splits','backup_pulls','undo_log','claude_reviews','claude_rules','sheet_members'] loop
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


-- ───────── אחסון התמונות המקוריות (פרטי; רק השרת ניגש) ─────────
insert into storage.buckets (id, name, public) values ('review-images', 'review-images', false) on conflict (id) do nothing;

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
