/**
 * גישה למסד הנתונים (Supabase). כאן רק קריאה וכתיבה – בלי חישובים.
 */
import { sb } from './supabase';
import type { SheetFile } from './sheetFile';
import {
  DEFAULT_SETTINGS,
  type AccountInput,
  type AccountStatus,
  type DebtSplit,
  type OwesTo,
  type ExpenseLine,
  type LoserLine,
  type PartnerLine,
  type SheetSettings,
  type SubAgent,
  type WinnerLine,
} from './calc';

export interface Sheet {
  id: string;
  name: string;
  startDate: string | null;
  settings: SheetSettings;
  createdAt: string;
  /** מתי הועבר לארכיון (null = דף פעיל) */
  archivedAt: string | null;
  archiveReason: string | null;
}

export interface Agent {
  name: string;
  lastPartners: PartnerLine[];
}

export interface Player {
  name: string;
  realName: string | null;
  discountPct: number | null;
  commissionPct: number | null;
  subAgent: string | null;
}

export interface SheetData {
  accounts: AccountInput[];
  agents: Agent[];
  players: Player[];
  subAgents: SubAgent[];
  /** פיצולי חוב לפי שותף (רק שותפים עם שורות). */
  splits: DebtSplit[];
  /** "חייב ל" לפי שותף. */
  owesTo: OwesTo;
  /** משיכות גיבוי קודמות (הטווח בלבד), מהחדשה לישנה. */
  pulls: BackupPull[];
}

export interface BackupPull {
  id: string;
  from: string;
  to: string;
  createdAt: string;
}

interface AccountRow {
  id: string;
  sheet_id: string;
  agent: string;
  date: string;
  status: AccountStatus;
  closes_month: boolean;
  data: { losers?: LoserLine[]; winners?: WinnerLine[]; expenses?: ExpenseLine[]; partners?: PartnerLine[] };
  created_at: string;
  closed_at?: string | null;
  version?: number;
}

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export function mergeSettings(s: Partial<SheetSettings> | null | undefined): SheetSettings {
  return { ...DEFAULT_SETTINGS, ...(s ?? {}) };
}

type SheetRow = { id: string; name: string; start_date: string | null; settings: Partial<SheetSettings>; created_at: string; archived_at?: string | null; archive_reason?: string | null };
const SHEET_COLS = 'id,name,start_date,settings,created_at,archived_at,archive_reason';
function toSheet(r: SheetRow): Sheet {
  return {
    id: r.id,
    name: r.name,
    startDate: r.start_date,
    settings: mergeSettings(r.settings),
    createdAt: r.created_at,
    archivedAt: r.archived_at ?? null,
    archiveReason: r.archive_reason ?? null,
  };
}

export function rowToAccount(r: AccountRow): AccountInput {
  return {
    id: r.id,
    agent: r.agent,
    date: r.date,
    createdAt: r.created_at,
    status: r.status,
    closesMonth: r.closes_month,
    losers: r.data?.losers ?? [],
    winners: r.data?.winners ?? [],
    expenses: r.data?.expenses ?? [],
    partners: r.data?.partners ?? [],
    closedAt: r.closed_at ?? null,
    version: r.version ?? 1,
  };
}

export function accountToRow(a: AccountInput, sheetId: string) {
  return {
    id: a.id,
    sheet_id: sheetId,
    agent: a.agent.trim(),
    date: a.date,
    status: a.status,
    closes_month: a.closesMonth,
    data: { losers: a.losers, winners: a.winners, expenses: a.expenses, partners: a.partners },
    created_at: a.createdAt,
    closed_at: a.closedAt ?? null,
    updated_at: new Date().toISOString(),
  };
}

// ───────── דפים ─────────

export async function listSheets(): Promise<Sheet[]> {
  const data = check(await sb().from('sheets').select(SHEET_COLS).order('created_at'));
  return ((data ?? []) as SheetRow[]).map(toSheet);
}

export async function createSheet(name: string, startDate: string, settings: Partial<SheetSettings>): Promise<Sheet> {
  const data = check(
    await sb()
      .from('sheets')
      .insert({ name, start_date: startDate, settings: mergeSettings(settings) })
      .select(SHEET_COLS)
      .single(),
  );
  return toSheet(data as SheetRow);
}

export async function updateSheet(id: string, patch: { name?: string; settings?: SheetSettings }) {
  check(await sb().from('sheets').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id));
}

// ───────── נתוני דף ─────────

export async function loadSheetData(sheetId: string): Promise<SheetData> {
  const [acc, ag, pl, sa, ds, bp] = await Promise.all([
    sb().from('accounts').select('id,sheet_id,agent,date,status,closes_month,data,created_at,closed_at,version').eq('sheet_id', sheetId).order('date').order('created_at'),
    sb().from('agents').select('name,last_partners').eq('sheet_id', sheetId).order('name'),
    sb().from('players').select('name,real_name,discount_pct,commission_pct,sub_agent').eq('sheet_id', sheetId).order('name'),
    sb().from('sub_agents').select('name,pct').eq('sheet_id', sheetId).order('name'),
    sb().from('debt_splits').select('partner,owes_to,lines').eq('sheet_id', sheetId),
    sb().from('backup_pulls').select('id,from_date,to_date,created_at').eq('sheet_id', sheetId).order('created_at', { ascending: false }).limit(20),
  ]);
  const splitRows = (check(ds) ?? []) as { partner: string; owes_to: string | null; lines: { manager: string; fixed: number }[] | null }[];
  return {
    accounts: (check(acc) as AccountRow[]).map(rowToAccount),
    agents: (check(ag) ?? []).map((r: { name: string; last_partners: PartnerLine[] }) => ({ name: r.name, lastPartners: r.last_partners ?? [] })),
    players: (check(pl) ?? []).map((r: { name: string; real_name: string | null; discount_pct: unknown; commission_pct: unknown; sub_agent: string | null }) => ({
      name: r.name,
      realName: r.real_name,
      discountPct: num(r.discount_pct),
      commissionPct: num(r.commission_pct),
      subAgent: r.sub_agent,
    })),
    subAgents: (check(sa) ?? []).map((r: { name: string; pct: unknown }) => ({ name: r.name, pct: Number(r.pct) })),
    splits: splitRows
      .filter((r) => (r.lines ?? []).length > 0)
      .map((r) => ({ partner: r.partner, lines: (r.lines ?? []).map((l) => ({ manager: l.manager, fixed: Number(l.fixed) || 0 })) })),
    owesTo: Object.fromEntries(splitRows.filter((r) => r.owes_to).map((r) => [r.partner, r.owes_to as string])),
    pulls: ((check(bp) ?? []) as { id: string; from_date: string; to_date: string; created_at: string }[]).map((r) => ({
      id: r.id,
      from: r.from_date,
      to: r.to_date,
      createdAt: r.created_at,
    })),
  };
}

/** שמירת חשבון ברשומה שלו (לפי המזהה). אותו מזהה = אותה רשומה, גם בלחיצה כפולה. */
/** מישהו אחר שמר את החשבון (או מחק אותו) מאז שנפתח – לא דורסים. */
export class ConflictError extends Error {
  constructor(public deleted: boolean) {
    super(deleted ? 'החשבון נמחק על ידי משתמש אחר בזמן שערכת אותו.' : 'החשבון שונה על ידי משתמש אחר בזמן שערכת אותו.');
  }
}

/**
 * שמירה בטוחה של חשבון. base = הגרסה שהעריכה התבססה עליה (0 = חשבון חדש), null = לשמור בכל זאת
 * (הגרסה שנדרסת נשמרת בהיסטוריית הגרסאות). מחזיר את מספר הגרסה החדש.
 */
export async function saveAccount(a: AccountInput, sheetId: string, base: number | null, reason?: string): Promise<number> {
  const res = await sb().rpc('save_account', { p: accountToRow(a, sheetId), p_base: base, p_reason: reason ?? null });
  if (res.error) {
    const m = /conflict:(\w+)/.exec(res.error.message);
    if (m) throw new ConflictError(m[1] === 'deleted');
    throw new Error(res.error.message);
  }
  return Number(res.data);
}

/** שמירה שדורסת בכוונה (ביטול פעולה). הגרסה הקודמת נשמרת בהיסטוריה. */
export async function upsertAccount(a: AccountInput, sheetId: string) {
  await saveAccount(a, sheetId, null);
}

// ───────── גרסאות ─────────

export interface AccountVersion {
  id: string;
  accountId: string;
  version: number | null;
  op: 'update' | 'delete';
  reason: string | null;
  changedBy: string | null;
  changedAt: string;
  account: AccountInput;
}

function toVersion(r: AccountRow & { account_id: string; op: 'update' | 'delete'; reason: string | null; changed_by: string | null; changed_at: string }): AccountVersion {
  return {
    id: r.id,
    accountId: r.account_id,
    version: r.version ?? null,
    op: r.op,
    reason: r.reason,
    changedBy: r.changed_by,
    changedAt: r.changed_at,
    account: rowToAccount({ ...r, id: r.account_id }),
  };
}
const VERSION_COLS = 'id,account_id,sheet_id,version,agent,date,status,closes_month,closed_at,created_at,data,op,reason,changed_by,changed_at';

export async function accountVersions(accountId: string): Promise<AccountVersion[]> {
  return (check(await sb().from('account_versions').select(VERSION_COLS).eq('account_id', accountId).order('changed_at', { ascending: false }).limit(200)) as never[]).map(toVersion);
}

/** חשבונות שנמחקו ועדיין לא שוחזרו (הגרסה האחרונה לפני המחיקה) */
export async function deletedAccounts(sheetId: string, existing: Set<string>): Promise<AccountVersion[]> {
  const rows = (check(await sb().from('account_versions').select(VERSION_COLS).eq('sheet_id', sheetId).eq('op', 'delete').order('changed_at', { ascending: false }).limit(300)) as never[]).map(toVersion);
  const seen = new Set<string>();
  return rows.filter((v) => !existing.has(v.accountId) && !seen.has(v.accountId) && seen.add(v.accountId));
}

export async function restoreAccountVersion(versionId: string): Promise<number> {
  return Number(check(await sb().rpc('restore_account_version', { p_version: versionId })));
}

export async function profileNames(ids: string[]): Promise<Record<string, string>> {
  if (!ids.length) return {};
  const r = check(await sb().from('profiles').select('user_id,full_name,email').in('user_id', ids)) as { user_id: string; full_name: string; email: string | null }[];
  return Object.fromEntries(r.map((p) => [p.user_id, p.full_name || p.email || 'משתמש']));
}

/** זוכר לסוכן את השותפים והאחוזים מהחשבון האחרון (בלי חוב ידני ובלי "שולם ל"). */
export async function rememberAgent(sheetId: string, agent: string, partners: PartnerLine[]) {
  if (!agent.trim()) return;
  const lastPartners = partners
    .filter((p) => p.name.trim())
    .map((p) => ({ name: p.name.trim(), pct: p.pct, backed: p.backed, prevDebtManual: null }));
  check(
    await sb()
      .from('agents')
      .upsert({ sheet_id: sheetId, name: agent.trim(), last_partners: lastPartners, updated_at: new Date().toISOString() }, { onConflict: 'sheet_id,name' }),
  );
}

/** זוכר לכל שחקן את סוכן המשנה שלו (לפי שם השחקן). מעדכן רק את השיוך. */
export async function rememberPlayerSubAgents(sheetId: string, pairs: { name: string; subAgent: string }[]) {
  if (pairs.length === 0) return;
  const rows = pairs.map((p) => ({ sheet_id: sheetId, name: p.name, sub_agent: p.subAgent, updated_at: new Date().toISOString() }));
  check(await sb().from('players').upsert(rows, { onConflict: 'sheet_id,name' }));
}

export async function upsertPlayer(sheetId: string, p: Player) {
  check(
    await sb()
      .from('players')
      .upsert(
        {
          sheet_id: sheetId,
          name: p.name,
          real_name: p.realName,
          discount_pct: p.discountPct,
          commission_pct: p.commissionPct,
          sub_agent: p.subAgent,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'sheet_id,name' },
      ),
  );
}

export async function deletePlayer(sheetId: string, name: string) {
  check(await sb().from('players').delete().eq('sheet_id', sheetId).eq('name', name));
}

export async function upsertSubAgent(sheetId: string, s: SubAgent) {
  check(await sb().from('sub_agents').upsert({ sheet_id: sheetId, name: s.name, pct: s.pct }, { onConflict: 'sheet_id,name' }));
}

export async function deleteSubAgent(sheetId: string, name: string) {
  check(await sb().from('sub_agents').delete().eq('sheet_id', sheetId).eq('name', name));
}

// ───────── מחיקה ויומן ביטולים ─────────

export async function deleteAccount(id: string) {
  check(await sb().from('accounts').delete().eq('id', id));
}

export async function setAccountClosedAt(id: string, closedAt: string | null) {
  check(await sb().from('accounts').update({ closed_at: closedAt }).eq('id', id));
}

/** מה היה לפני פעולה – כדי שאפשר יהיה לבטל אותה. before=null: החשבון לא היה קיים. */
export interface UndoBefore {
  accounts: { id: string; before: AccountInput | null }[];
  /** החשבון שהיה פתוח בהזנה לפני הפעולה (לפתוח אותו שוב בביטול). */
  reopenId?: string | null;
  /** חשבון חדש שנפתח אחרי הפעולה – נמחק בביטול אם עדיין ריק. */
  createdId?: string | null;
}

export interface UndoEntry {
  id: string;
  action: string;
  label: string;
  before: UndoBefore;
  createdAt: string;
}

export async function pushUndo(sheetId: string, action: string, label: string, before: UndoBefore): Promise<UndoEntry> {
  const r = check(
    await sb().from('undo_log').insert({ sheet_id: sheetId, action, label, before }).select('id,action,label,before,created_at').single(),
  ) as { id: string; action: string; label: string; before: UndoBefore; created_at: string };
  return { id: r.id, action: r.action, label: r.label, before: r.before, createdAt: r.created_at };
}

export async function lastUndo(sheetId: string): Promise<UndoEntry | null> {
  const data = check(
    await sb().from('undo_log').select('id,action,label,before,created_at').eq('sheet_id', sheetId).order('created_at', { ascending: false }).limit(1),
  ) as { id: string; action: string; label: string; before: UndoBefore; created_at: string }[];
  const r = data?.[0];
  return r ? { id: r.id, action: r.action, label: r.label, before: r.before, createdAt: r.created_at } : null;
}

export async function dropUndo(id: string) {
  check(await sb().from('undo_log').delete().eq('id', id));
}

// ───────── גיבויים: "חייב ל", פיצול חוב ומשיכות ─────────

/** שומר "חייב ל" ופיצול חוב של שותף. שורות ריקות = בלי פיצול. */
export async function saveDebtSplit(sheetId: string, partner: string, owesTo: string | null, lines: { manager: string; fixed: number }[]) {
  check(
    await sb()
      .from('debt_splits')
      .upsert({ sheet_id: sheetId, partner, owes_to: owesTo || null, lines, updated_at: new Date().toISOString() }, { onConflict: 'sheet_id,partner' }),
  );
}

/** רושם משיכת גיבוי (רק הטווח). אותו טווח פעמיים = רשומה אחת, שמתעדכנת לראש הרשימה. */
export async function recordPull(sheetId: string, from: string, to: string) {
  const existing = check(await sb().from('backup_pulls').select('id').eq('sheet_id', sheetId).eq('from_date', from).eq('to_date', to)) as { id: string }[];
  if (existing.length) {
    check(await sb().from('backup_pulls').update({ created_at: new Date().toISOString() }).eq('id', existing[0].id));
    if (existing.length > 1) check(await sb().from('backup_pulls').delete().in('id', existing.slice(1).map((r) => r.id)));
  } else {
    check(await sb().from('backup_pulls').insert({ sheet_id: sheetId, from_date: from, to_date: to }));
  }
}

// ───────── ניהול דפים: איפוס, מחיקה, שחזור ─────────
// כל פעולה בודקת בסוף שהיא באמת הושלמה, ורק אז מחזירה הצלחה.

async function countRows(table: string, sheetId: string): Promise<number> {
  const res = await sb().from(table).select('id', { count: 'exact', head: true }).eq('sheet_id', sheetId);
  if (res.error) throw new Error(res.error.message);
  return res.count ?? 0;
}

/** ניקוי גיבויים: היסטוריית המשיכות והגדרות "חייב ל" ופיצול החוב. החשבונות והחובות לא משתנים. */
export async function clearBackups(sheetId: string) {
  check(await sb().from('backup_pulls').delete().eq('sheet_id', sheetId));
  check(await sb().from('debt_splits').delete().eq('sheet_id', sheetId));
  if ((await countRows('backup_pulls', sheetId)) + (await countRows('debt_splits', sheetId)) > 0) throw new Error('הניקוי לא הושלם');
}

/** איפוס דף: מוחק את כל החשבונות, המשיכות ויומן הביטולים. נשארים: הגדרות, סוכנים ושותפים, שחקנים, סוכני משנה, "חייב ל" ופיצולים. */
export async function resetSheet(sheetId: string) {
  check(await sb().from('accounts').delete().eq('sheet_id', sheetId));
  check(await sb().from('backup_pulls').delete().eq('sheet_id', sheetId));
  check(await sb().from('undo_log').delete().eq('sheet_id', sheetId));
  if ((await countRows('accounts', sheetId)) > 0) throw new Error('האיפוס לא הושלם – חלק מהחשבונות עדיין קיימים');
}

// מחיקת דף נעשית רק דרך מחיקה לצמיתות מאומתת (סיסמה + קוד במייל) – ראו components/Purge.tsx.

/** העברה לארכיון: הדף נשמר כולו, לקריאה בלבד, והשותפים מאבדים גישה עד לשחזור. */
export async function archiveSheet(sheetId: string, reason: string) {
  check(await sb().rpc('archive_sheet', { p_sheet: sheetId, p_reason: reason }));
}

/** שחזור מהארכיון. keep = המשתמשים שהמנהל אישר להחזיר להם גישה. */
export async function restoreSheet(sheetId: string, keep: string[]): Promise<number> {
  return Number(check(await sb().rpc('restore_sheet', { p_sheet: sheetId, p_keep: keep })));
}

export interface SheetMemberInfo {
  userId: string;
  name: string;
  status: string;
}

/** המשתמשים שיש להם הרשאה לדף (למנהל) */
export async function sheetMembers(sheetId: string): Promise<SheetMemberInfo[]> {
  const m = check(await sb().from('sheet_members').select('user_id').eq('sheet_id', sheetId)) as { user_id: string }[];
  if (!m.length) return [];
  const p = check(await sb().from('profiles').select('user_id,full_name,email,status').in('user_id', m.map((x) => x.user_id))) as {
    user_id: string;
    full_name: string;
    email: string | null;
    status: string;
  }[];
  return m.map((x) => {
    const pr = p.find((y) => y.user_id === x.user_id);
    return { userId: x.user_id, name: pr?.full_name || pr?.email || 'משתמש', status: pr?.status ?? '' };
  });
}

/** כותב את תוכן קובץ הגיבוי לתוך דף (ריק או אחרי איפוס). החשבונות כבר עם מזהים חדשים. */
async function writeSheetContent(sheetId: string, f: SheetFile, accounts: AccountInput[]) {
  const now = new Date().toISOString();
  const chunk = <T,>(xs: T[], n = 200) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
  for (const part of chunk(accounts.map((a) => accountToRow(a, sheetId)))) check(await sb().from('accounts').insert(part));
  if (f.agents.length)
    check(await sb().from('agents').upsert(f.agents.map((a) => ({ sheet_id: sheetId, name: a.name, last_partners: a.lastPartners, updated_at: now })), { onConflict: 'sheet_id,name' }));
  if (f.players.length)
    check(
      await sb()
        .from('players')
        .upsert(
          f.players.map((p) => ({ sheet_id: sheetId, name: p.name, real_name: p.realName, discount_pct: p.discountPct, commission_pct: p.commissionPct, sub_agent: p.subAgent, updated_at: now })),
          { onConflict: 'sheet_id,name' },
        ),
    );
  if (f.subAgents.length) check(await sb().from('sub_agents').upsert(f.subAgents.map((s) => ({ sheet_id: sheetId, name: s.name, pct: s.pct })), { onConflict: 'sheet_id,name' }));
  if (f.debtSplits.length)
    check(
      await sb()
        .from('debt_splits')
        .upsert(f.debtSplits.map((d) => ({ sheet_id: sheetId, partner: d.partner, owes_to: d.owesTo, lines: d.lines, updated_at: now })), { onConflict: 'sheet_id,partner' }),
    );
  if (f.pulls.length) check(await sb().from('backup_pulls').insert(f.pulls.map((p) => ({ sheet_id: sheetId, from_date: p.from, to_date: p.to }))));
  const got = await countRows('accounts', sheetId);
  if (got !== accounts.length) throw new Error(`נכתבו ${got} חשבונות מתוך ${accounts.length}`);
}

/** שחזור כדף חדש. אם משהו נכשל באמצע – הדף החדש נמחק, כדי שלא יישאר דף חלקי. */
export async function restoreAsNewSheet(f: SheetFile, accounts: AccountInput[], name: string): Promise<Sheet> {
  const sheet = await createSheet(name, f.sheet.startDate ?? accounts[0]?.date ?? new Date().toISOString().slice(0, 10), f.sheet.settings);
  try {
    await writeSheetContent(sheet.id, f, accounts);
  } catch (e) {
    await sb().from('sheets').delete().eq('id', sheet.id);
    throw e;
  }
  return sheet;
}

/** שחזור לתוך הדף הנוכחי: מחליף את כל התוכן שלו בתוכן הקובץ (השם נשאר). */
export async function restoreIntoSheet(sheetId: string, f: SheetFile, accounts: AccountInput[]) {
  for (const t of ['accounts', 'agents', 'players', 'sub_agents', 'debt_splits', 'backup_pulls', 'undo_log'])
    check(await sb().from(t).delete().eq('sheet_id', sheetId));
  check(await sb().from('sheets').update({ settings: mergeSettings(f.sheet.settings), start_date: f.sheet.startDate, updated_at: new Date().toISOString() }).eq('id', sheetId));
  await writeSheetContent(sheetId, f, accounts);
}
