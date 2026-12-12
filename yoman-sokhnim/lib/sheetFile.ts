/**
 * ייצוא דף לקובץ גיבוי (JSON) ושחזור ממנו – בלי קריאות רשת, כדי שאפשר לבדוק.
 */
import { z } from 'zod';
import { calcSheet, type AccountInput, type DebtSplit, type OwesTo, type PartnerLine, type SheetSettings, type SubAgent } from './calc';

export const FILE_FORMAT = 'yoman-sokhnim-sheet';
export const FILE_VERSION = 1;

export interface SheetFile {
  format: typeof FILE_FORMAT;
  version: number;
  exportedAt: string;
  sheet: { name: string; startDate: string | null; settings: SheetSettings };
  accounts: AccountInput[];
  agents: { name: string; lastPartners: PartnerLine[] }[];
  players: { name: string; realName: string | null; discountPct: number | null; commissionPct: number | null; subAgent: string | null }[];
  subAgents: SubAgent[];
  debtSplits: { partner: string; owesTo: string | null; lines: { manager: string; fixed: number }[] }[];
  pulls: { from: string; to: string }[];
}

export function buildSheetFile(input: {
  sheet: SheetFile['sheet'];
  accounts: AccountInput[];
  agents: SheetFile['agents'];
  players: SheetFile['players'];
  subAgents: SubAgent[];
  splits: DebtSplit[];
  owesTo: OwesTo;
  pulls: { from: string; to: string }[];
  now?: string;
}): SheetFile {
  const partners = new Set([...input.splits.map((s) => s.partner), ...Object.keys(input.owesTo)]);
  return {
    format: FILE_FORMAT,
    version: FILE_VERSION,
    exportedAt: input.now ?? new Date().toISOString(),
    sheet: input.sheet,
    accounts: input.accounts,
    agents: input.agents,
    players: input.players,
    subAgents: input.subAgents,
    debtSplits: [...partners].sort().map((partner) => ({
      partner,
      owesTo: input.owesTo[partner] ?? null,
      lines: input.splits.find((s) => s.partner === partner)?.lines ?? [],
    })),
    pulls: input.pulls.map((p) => ({ from: p.from, to: p.to })),
  };
}

/** שם קובץ באנגלית בלבד – דפדפנים מסוימים מתעלמים משם עם עברית ושומרים "download". */
export function fileName(sheetName: string, date: string, sheetId = ''): string {
  const ascii = sheetName.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
  const tag = ascii || sheetId.replace(/[^A-Za-z0-9]/g, '').slice(0, 6) || 'sheet';
  return `yoman-sokhnim-${tag}-${date}.json`;
}

// ───────── בדיקת קובץ לפני שחזור ─────────

const num = z.number().nullable().optional();
const line = z.object({ id: z.string(), player: z.string(), site: z.string().optional(), points: num, multiplier: num, amount: num, subAgent: z.string().nullable().optional() }).passthrough();
const FileSchema = z.object({
  format: z.literal(FILE_FORMAT),
  version: z.number(),
  exportedAt: z.string(),
  sheet: z.object({ name: z.string(), startDate: z.string().nullable(), settings: z.record(z.string(), z.unknown()) }),
  accounts: z.array(
    z.object({
      id: z.string(),
      agent: z.string(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      createdAt: z.string(),
      status: z.enum(['draft', 'saved', 'closed']),
      closesMonth: z.boolean(),
      closedAt: z.string().nullable().optional(),
      losers: z.array(line.extend({ discountPct: num, commissionPct: num })),
      winners: z.array(line),
      expenses: z.array(z.object({ id: z.string(), name: z.string(), amount: z.number() })),
      partners: z.array(z.object({ name: z.string(), pct: z.number(), backed: z.boolean(), prevDebtManual: num, paidTo: z.string().nullable().optional() })),
    }),
  ),
  agents: z.array(z.object({ name: z.string(), lastPartners: z.array(z.any()) })),
  players: z.array(z.object({ name: z.string(), realName: z.string().nullable(), discountPct: num, commissionPct: num, subAgent: z.string().nullable() })),
  subAgents: z.array(z.object({ name: z.string(), pct: z.number() })),
  debtSplits: z.array(z.object({ partner: z.string(), owesTo: z.string().nullable(), lines: z.array(z.object({ manager: z.string(), fixed: z.number() })) })),
  pulls: z.array(z.object({ from: z.string(), to: z.string() })),
});

export type ParseResult = { ok: true; file: SheetFile } | { ok: false; error: string };

export function parseSheetFile(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: 'הקובץ הזה לא קובץ גיבוי תקין (לא JSON).' };
  }
  if (!raw || typeof raw !== 'object' || (raw as { format?: unknown }).format !== FILE_FORMAT)
    return { ok: false, error: 'זה לא קובץ גיבוי של יומן סוכנים.' };
  if (((raw as { version?: number }).version ?? 0) > FILE_VERSION) return { ok: false, error: 'הקובץ נוצר בגרסה חדשה יותר של האתר.' };
  const r = FileSchema.safeParse(raw);
  if (!r.success) return { ok: false, error: 'הקובץ פגום או חסר בו מידע: ' + r.error.issues[0]?.path.join('.') };
  const ids = new Set<string>();
  for (const a of r.data.accounts) {
    if (ids.has(a.id)) return { ok: false, error: 'בקובץ יש חשבון שמופיע פעמיים.' };
    ids.add(a.id);
  }
  return { ok: true, file: r.data as unknown as SheetFile };
}

export interface FilePreview {
  name: string;
  exportedAt: string;
  accounts: number;
  closed: number;
  from: string | null;
  to: string | null;
  agents: string[];
  players: number;
  subAgents: number;
  /** החובות בסוף, לכל שותף מגובה – כדי לראות שהקובץ נכון לפני השחזור. */
  debts: Record<string, number>;
}

export function previewSheetFile(f: SheetFile, settings: SheetSettings): FilePreview {
  const dates = f.accounts.map((a) => a.date).sort();
  const res = calcSheet({ settings, accounts: f.accounts, subAgents: f.subAgents });
  return {
    name: f.sheet.name,
    exportedAt: f.exportedAt,
    accounts: f.accounts.length,
    closed: f.accounts.filter((a) => a.status === 'closed').length,
    from: dates[0] ?? null,
    to: dates[dates.length - 1] ?? null,
    agents: [...new Set([...f.agents.map((a) => a.name), ...f.accounts.map((a) => a.agent).filter(Boolean)])].sort(),
    players: f.players.length,
    subAgents: f.subAgents.length,
    debts: res.debts,
  };
}

/** מזהים חדשים לכל החשבונות והשורות – כדי ששחזור לא יתנגש בחשבונות קיימים. */
export function withNewIds(accounts: AccountInput[], newId: () => string): AccountInput[] {
  return accounts.map((a) => ({
    ...a,
    id: newId(),
    losers: a.losers.map((l) => ({ ...l, id: newId() })),
    winners: a.winners.map((w) => ({ ...w, id: newId() })),
    expenses: a.expenses.map((e) => ({ ...e, id: newId() })),
  }));
}

/** מה ייעלם באיפוס דף – לתצוגה מקדימה. */
export function resetPreview(accounts: AccountInput[], pulls: number) {
  const dates = accounts.map((a) => a.date).sort();
  return {
    accounts: accounts.length,
    closed: accounts.filter((a) => a.status === 'closed').length,
    from: dates[0] ?? null,
    to: dates[dates.length - 1] ?? null,
    pulls,
  };
}

export const DELETE_ALL_PHRASE = 'מחק את כל דפי חשבון הסוכנים';
