/**
 * גישה למסד הנתונים (Supabase). כאן רק קריאה וכתיבה – בלי חישובים.
 */
import { sb } from './supabase';
import {
  DEFAULT_SETTINGS,
  type AccountInput,
  type AccountStatus,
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
}

const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number(v));

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export function mergeSettings(s: Partial<SheetSettings> | null | undefined): SheetSettings {
  return { ...DEFAULT_SETTINGS, ...(s ?? {}) };
}

function toSheet(r: { id: string; name: string; start_date: string | null; settings: Partial<SheetSettings>; created_at: string }): Sheet {
  return { id: r.id, name: r.name, startDate: r.start_date, settings: mergeSettings(r.settings), createdAt: r.created_at };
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
  const data = check(await sb().from('sheets').select('id,name,start_date,settings,created_at').order('created_at'));
  return (data ?? []).map(toSheet);
}

export async function createSheet(name: string, startDate: string, settings: Partial<SheetSettings>): Promise<Sheet> {
  const data = check(
    await sb()
      .from('sheets')
      .insert({ name, start_date: startDate, settings: mergeSettings(settings) })
      .select('id,name,start_date,settings,created_at')
      .single(),
  );
  return toSheet(data!);
}

export async function updateSheet(id: string, patch: { name?: string; settings?: SheetSettings }) {
  check(await sb().from('sheets').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id));
}

// ───────── נתוני דף ─────────

export async function loadSheetData(sheetId: string): Promise<SheetData> {
  const [acc, ag, pl, sa] = await Promise.all([
    sb().from('accounts').select('id,sheet_id,agent,date,status,closes_month,data,created_at,closed_at').eq('sheet_id', sheetId).order('date').order('created_at'),
    sb().from('agents').select('name,last_partners').eq('sheet_id', sheetId).order('name'),
    sb().from('players').select('name,real_name,discount_pct,commission_pct,sub_agent').eq('sheet_id', sheetId).order('name'),
    sb().from('sub_agents').select('name,pct').eq('sheet_id', sheetId).order('name'),
  ]);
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
  };
}

/** שמירת חשבון ברשומה שלו (לפי המזהה). אותו מזהה = אותה רשומה, גם בלחיצה כפולה. */
export async function upsertAccount(a: AccountInput, sheetId: string) {
  check(await sb().from('accounts').upsert(accountToRow(a, sheetId), { onConflict: 'id' }));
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
