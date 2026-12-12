/**
 * יומן סוכנים – כל החישובים.
 *
 * כל הפונקציות כאן "טהורות": מקבלות נתונים ומחזירות תוצאה, בלי מסך ובלי מסד נתונים.
 * העיקרון: שומרים רק את מה שהוקלד. חובות, קיזוזים, עמלות חודשיות וגיבויים
 * מחושבים תמיד מחדש מכל החשבונות בדף לפי סדר (תאריך, שעת יצירה, מזהה).
 * כך תיקון בחשבון ישן "מתגלגל" לבד, ושום שבוע לא נספר פעמיים.
 */

// ───────────────────────── כסף ועיגול ─────────────────────────

/** עיגול ל-2 ספרות אחרי הנקודה (חצי למעלה, גם למספרים שליליים בצורה סימטרית). */
export function round2(x: number): number {
  if (!Number.isFinite(x)) return 0;
  const sign = x < 0 ? -1 : 1;
  const r = Math.round(Math.abs(x) * 100 + 1e-9) / 100;
  return r === 0 ? 0 : sign * r;
}

/** סכום מעוגל של רשימת מספרים (מחושב באגורות כדי למנוע סטיות). */
export function sum(values: number[]): number {
  let cents = 0;
  for (const v of values) cents += Math.round(round2(v) * 100);
  return cents / 100;
}

/** אחוז מסכום, מעוגל. pct=30 פירושו 30%. */
export function pctOf(amount: number, pct: number): number {
  return round2((amount * (pct || 0)) / 100);
}

/** תצוגה: 1,234.56 ₪ (מינוס בהתחלה: -1,234.56 ₪). */
export function formatMoney(x: number): string {
  const v = round2(x);
  const abs = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${v < 0 ? '-' : ''}${abs} ₪`;
}

// ───────────────────────── טיפוסים ─────────────────────────

export type CommissionBase = 'afterDiscount' | 'beforeDiscount';

export interface SheetSettings {
  /** שם המגבה, למשל "דניאל". הוא גם מנהל ברירת המחדל של כל חוב גיבוי. */
  backerName: string;
  defaultDiscountPct: number; // 30
  defaultMultiplier: number; // 2 או 4
  commissionBase: CommissionBase; // ברירת מחדל: אחרי ההנחה
  sites: string[];
  /** היום שבו מתחיל שבוע הגיבויים: 0=ראשון … 2=שלישי. ברירת מחדל: שלישי. */
  weekStartDay: number;
}

export const DEFAULT_SITES = ['Simbet777.com', '50bet.net', 'Playbet.com', 'Misterbet.com'];

export const DEFAULT_SETTINGS: SheetSettings = {
  backerName: '',
  defaultDiscountPct: 30,
  defaultMultiplier: 4,
  commissionBase: 'afterDiscount',
  sites: DEFAULT_SITES,
  weekStartDay: 2,
};

/** שורת שחקן: אם amount מוקלד – משתמשים בו; אחרת נקודות × פי כמה. */
interface PlayerLineBase {
  id: string;
  player: string;
  site?: string;
  points?: number | null;
  multiplier?: number | null;
  amount?: number | null;
  /** שם סוכן המשנה שהשחקן שייך אליו (לעמלה החודשית). */
  subAgent?: string | null;
}

export interface LoserLine extends PlayerLineBase {
  discountPct?: number | null; // ברירת מחדל מההגדרות
  commissionPct?: number | null; // עמלת סוכן שבועית, אופציונלית
}

export type WinnerLine = PlayerLineBase;

export interface ExpenseLine {
  id: string;
  name: string;
  amount: number;
}

export interface PartnerLine {
  name: string;
  pct: number;
  /** שותף מגובה: יש לו חוב גיבוי שעובר מחשבון לחשבון. */
  backed: boolean;
  /** חוב קודם שהוקלד ידנית. null = לוקחים מהחשבונות הקודמים (השרשרת). */
  prevDebtManual?: number | null;
  /** "שולם ל": שינוי החוב בחשבון הזה הולך למנהל הזה בפיצול. */
  paidTo?: string | null;
}

export interface SubAgent {
  name: string;
  pct: number; // 10 או 15
}

export type AccountStatus = 'draft' | 'saved' | 'closed';

export interface AccountInput {
  id: string;
  agent: string;
  date: string; // YYYY-MM-DD
  createdAt: string; // ISO
  status: AccountStatus;
  /** "סגור חודש בחשבון הזה" – העמלה החודשית של סוכני המשנה של הסוכן יורדת כאן. */
  closesMonth: boolean;
  /** מתי השבוע נסגר ("ניקוי ואיפוס לשבוע הבא"). מידע בלבד – לא משנה חישוב. */
  closedAt?: string | null;
  /** גרסת השמירה בשרת כשהחשבון נטען (לזיהוי שינוי של משתמש אחר). לא משפיע על החישוב. */
  version?: number;
  losers: LoserLine[];
  winners: WinnerLine[];
  expenses: ExpenseLine[];
  partners: PartnerLine[];
}

/** פיצול חוב של שותף מגובה בין מנהלים. */
export interface DebtSplit {
  partner: string;
  /** לפי סדר עדיפות. לכל השורות חוץ מהאחרונה יש סכום קבוע. האחרונה לוקחת את השאר. */
  lines: { manager: string; fixed: number }[];
}

/** למי שייך החוב של שותף כשאין פיצול ("חייב ל"). ברירת מחדל: המגבה. */
export type OwesTo = Record<string, string>;

// ───────────────────────── שורות שחקנים ─────────────────────────

export function lineGross(line: PlayerLineBase, defaultMultiplier = 4): number {
  if (line.amount !== null && line.amount !== undefined && Number.isFinite(line.amount)) return round2(line.amount);
  const points = Number(line.points) || 0;
  const mult = line.multiplier === null || line.multiplier === undefined ? defaultMultiplier : Number(line.multiplier);
  return round2(points * mult);
}

export interface LoserResult {
  id: string;
  player: string;
  subAgent: string | null;
  gross: number;
  discount: number;
  afterDiscount: number;
  commission: number;
  net: number;
}

export function calcLoser(line: LoserLine, settings: SheetSettings): LoserResult {
  const gross = lineGross(line, settings.defaultMultiplier);
  const discountPct = line.discountPct ?? settings.defaultDiscountPct;
  const discount = pctOf(gross, discountPct);
  const afterDiscount = round2(gross - discount);
  const base = settings.commissionBase === 'beforeDiscount' ? gross : afterDiscount;
  const commission = pctOf(base, line.commissionPct ?? 0);
  return {
    id: line.id,
    player: line.player,
    subAgent: line.subAgent || null,
    gross,
    discount,
    afterDiscount,
    commission,
    net: round2(afterDiscount - commission),
  };
}

// ───────────────────────── עמלה חודשית לסוכני משנה ─────────────────────────

/**
 * התוצאה של הבית השבוע אצל כל סוכן משנה בחשבון אחד:
 * המפסידים שלו אחרי הנחה − הזוכים שלו. חיובי = רווח לבית.
 */
export function subAgentWeekResults(acc: AccountInput, settings: SheetSettings): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of acc.losers) {
    if (!l.subAgent) continue;
    out[l.subAgent] = sum([out[l.subAgent] ?? 0, calcLoser(l, settings).afterDiscount]);
  }
  for (const w of acc.winners) {
    if (!w.subAgent) continue;
    out[w.subAgent] = sum([out[w.subAgent] ?? 0, -lineGross(w, settings.defaultMultiplier)]);
  }
  return out;
}

/** עמלה בסגירת חודש: האחוז מהמצטבר, רק אם המצטבר חיובי. */
export function monthlyCommission(cumulative: number, pct: number): number {
  return cumulative > 0 ? pctOf(cumulative, pct) : 0;
}

export interface SubAgentCard {
  name: string;
  pct: number;
  /** הפסד/רווח הבית השבוע אצל X (בחשבון הזה). */
  week: number;
  /** הפסד/רווח הבית המצטבר החודש אצל X (כולל החשבון הזה). */
  monthToDate: number;
  /** עמלה משוערת אם סוגרים היום. */
  estimatedCommission: number;
}

// ───────────────────────── חשבון בודד ─────────────────────────

export interface PartnerResult {
  name: string;
  pct: number;
  backed: boolean;
  /** האם החוב חל עליו (מגובה ולא המגבה עצמו). */
  hasDebt: boolean;
  share: number;
  prevDebt: number;
  /** האם החוב הקודם הוקלד ידנית. */
  prevDebtIsManual: boolean;
  offset: number; // כמה מהרווח שלו קיזז חוב
  debtIncrease: number; // בהפסד: בכמה עלה החוב (המנהל מביא את הכסף)
  newDebt: number;
  /** כמה הוא מקבל ביד (חיובי) או משלם בעצמו (שלילי, לשותף לא מגובה). */
  cash: number;
  /** למי הולך שינוי החוב בחשבון הזה. */
  debtManager: string | null;
}

export interface ManagerSummary {
  manager: string;
  ownShare: number;
  offsets: number; // קיזוזים שהגיעו אליו מחובות
  covered: number; // הפסדים של מגובים שהוא מביא
  receives: number; // החלק שלו (אם חיובי) + קיזוזים
  brings: number; // ההפסד שלו (אם שלילי) + מה שהוא מכסה
}

export interface AccountResult {
  id: string;
  agent: string;
  date: string;
  losers: LoserResult[];
  totalLosersGross: number;
  totalDiscount: number;
  totalAgentCommission: number;
  totalLosersNet: number;
  totalWinners: number;
  totalExpenses: number;
  monthlyCommission: number;
  monthlyCommissionBySubAgent: Record<string, number>;
  /** תוצאה נטו. חיובי = רווח לבית. */
  net: number;
  partners: PartnerResult[];
  pctTotal: number;
  managers: ManagerSummary[];
  subAgents: SubAgentCard[];
  warnings: string[];
}

export interface AccountContext {
  /** החוב הקודם לפי השרשרת, לכל שותף (בשם). */
  chainDebts: Record<string, number>;
  /** עמלה חודשית שיורדת בחשבון הזה (רק כשהוא סוגר חודש). */
  monthlyCommissionBySubAgent: Record<string, number>;
  subAgents: SubAgentCard[];
  owesTo?: OwesTo;
  /** פיצולי חוב: כשיש פיצול, שינוי בחוב הולך כברירת מחדל לשורה האחרונה. */
  splits?: DebtSplit[];
}

/** חישוב חשבון אחד, כשהחובות הקודמים והעמלה החודשית כבר ידועים. */
export function calcAccount(acc: AccountInput, settings: SheetSettings, ctx: AccountContext): AccountResult {
  const losers = acc.losers.map((l) => calcLoser(l, settings));
  const totalLosersGross = sum(losers.map((l) => l.gross));
  const totalDiscount = sum(losers.map((l) => l.discount));
  const totalAgentCommission = sum(losers.map((l) => l.commission));
  const totalLosersNet = sum(losers.map((l) => l.net));
  const totalWinners = sum(acc.winners.map((w) => lineGross(w, settings.defaultMultiplier)));
  const totalExpenses = sum(acc.expenses.map((e) => e.amount));
  const mc = acc.closesMonth ? sum(Object.values(ctx.monthlyCommissionBySubAgent)) : 0;
  const net = sum([totalLosersNet, -totalWinners, -totalExpenses, -mc]);

  const backer = settings.backerName.trim();
  const partners: PartnerResult[] = acc.partners.map((p) => {
    const share = pctOf(net, p.pct);
    const hasDebt = p.backed && p.name.trim() !== backer;
    const manual = p.prevDebtManual !== null && p.prevDebtManual !== undefined;
    const prevDebt = hasDebt ? round2(manual ? Number(p.prevDebtManual) : (ctx.chainDebts[p.name] ?? 0)) : 0;
    let offset = 0;
    let debtIncrease = 0;
    let cash = share;
    if (hasDebt) {
      if (share >= 0) {
        offset = round2(Math.min(share, Math.max(prevDebt, 0)));
        cash = round2(share - offset);
      } else {
        debtIncrease = round2(-share);
        cash = 0;
      }
    }
    const newDebt = round2(prevDebt - offset + debtIncrease);
    const split = ctx.splits?.find((x) => x.partner === p.name && x.lines.length > 0);
    const splitLast = split ? split.lines[split.lines.length - 1].manager : null;
    const debtManager = hasDebt ? p.paidTo || splitLast || ctx.owesTo?.[p.name] || backer || null : null;
    return {
      name: p.name,
      pct: p.pct,
      backed: p.backed,
      hasDebt,
      share,
      prevDebt,
      prevDebtIsManual: hasDebt && manual,
      offset,
      debtIncrease,
      newDebt,
      cash,
      debtManager,
    };
  });

  const pctTotal = round2(acc.partners.reduce((s, p) => s + (Number(p.pct) || 0), 0));
  const warnings: string[] = [];
  if (acc.partners.length > 0 && pctTotal !== 100) warnings.push(`סה"כ האחוזים של השותפים הוא ${pctTotal}% ולא 100%`);
  if (!acc.agent.trim()) warnings.push('לא נבחר סוכן לחשבון');

  return {
    id: acc.id,
    agent: acc.agent,
    date: acc.date,
    losers,
    totalLosersGross,
    totalDiscount,
    totalAgentCommission,
    totalLosersNet,
    totalWinners,
    totalExpenses,
    monthlyCommission: mc,
    monthlyCommissionBySubAgent: acc.closesMonth ? ctx.monthlyCommissionBySubAgent : {},
    net,
    partners,
    pctTotal,
    managers: managerSummaries(partners),
    subAgents: ctx.subAgents,
    warnings,
  };
}

/** סיכום לכל מנהל: כמה מקבל (החלק שלו + קיזוזים) וכמה מביא. */
export function managerSummaries(partners: PartnerResult[]): ManagerSummary[] {
  const map = new Map<string, ManagerSummary>();
  const get = (name: string) => {
    let m = map.get(name);
    if (!m) {
      m = { manager: name, ownShare: 0, offsets: 0, covered: 0, receives: 0, brings: 0 };
      map.set(name, m);
    }
    return m;
  };
  for (const p of partners) {
    if (p.hasDebt && p.debtManager) {
      const m = get(p.debtManager);
      m.offsets = sum([m.offsets, p.offset]);
      m.covered = sum([m.covered, p.debtIncrease]);
    }
  }
  // מנהל שהוא גם שותף (למשל המגבה) – החלק שלו
  for (const p of partners) {
    if (!p.hasDebt && map.has(p.name)) get(p.name).ownShare = sum([get(p.name).ownShare, p.share]);
  }
  for (const m of map.values()) {
    m.receives = sum([Math.max(m.ownShare, 0), m.offsets]);
    m.brings = sum([Math.max(-m.ownShare, 0), m.covered]);
  }
  return [...map.values()];
}

// ───────────────────────── כל הדף: שרשרת לפי סדר ─────────────────────────

export function compareAccounts(a: AccountInput, b: AccountInput): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export interface SheetResult {
  /** לפי הסדר. */
  accounts: AccountResult[];
  byId: Record<string, AccountResult>;
  /** החוב הנוכחי (אחרי החשבון האחרון) של כל שותף מגובה. */
  debts: Record<string, number>;
}

export interface SheetInput {
  settings: SheetSettings;
  accounts: AccountInput[];
  subAgents: SubAgent[];
  owesTo?: OwesTo;
  splits?: DebtSplit[];
}

/**
 * מחשב את כל החשבונות בדף לפי הסדר.
 * - חוב קודם: מה שהוקלד ידנית, אחרת החוב החדש מהחשבון הקודם שבו השותף מופיע.
 * - עמלה חודשית: מצטברת לכל (סוכן, סוכן משנה), ומתאפסת אחרי חשבון שסוגר חודש.
 */
export function calcSheet(input: SheetInput): SheetResult {
  const { settings } = input;
  const subPct = new Map(input.subAgents.map((s) => [s.name, s.pct]));
  // כל חשבון נספר פעם אחת לפי המזהה שלו (הגרסה האחרונה ברשימה גוברת)
  const unique = [...new Map(input.accounts.map((a) => [a.id, a])).values()];
  const sorted = unique.sort(compareAccounts);
  const debts: Record<string, number> = {};
  const monthCum = new Map<string, Record<string, number>>(); // לפי סוכן
  const results: AccountResult[] = [];

  for (const acc of sorted) {
    const cum = { ...(monthCum.get(acc.agent) ?? {}) };
    const week = subAgentWeekResults(acc, settings);
    for (const [name, v] of Object.entries(week)) cum[name] = sum([cum[name] ?? 0, v]);

    const names = new Set([...Object.keys(cum), ...Object.keys(week)]);
    const cards: SubAgentCard[] = [...names].sort().map((name) => {
      const pct = subPct.get(name) ?? 0;
      return {
        name,
        pct,
        week: week[name] ?? 0,
        monthToDate: cum[name] ?? 0,
        estimatedCommission: monthlyCommission(cum[name] ?? 0, pct),
      };
    });
    const mcBySub: Record<string, number> = {};
    if (acc.closesMonth) for (const c of cards) if (c.estimatedCommission > 0) mcBySub[c.name] = c.estimatedCommission;

    const r = calcAccount(acc, settings, {
      chainDebts: debts,
      monthlyCommissionBySubAgent: mcBySub,
      subAgents: cards,
      owesTo: input.owesTo,
      splits: input.splits,
    });
    for (const p of r.partners) if (p.hasDebt) debts[p.name] = p.newDebt;
    monthCum.set(acc.agent, acc.closesMonth ? {} : cum);
    results.push(r);
  }
  return { accounts: results, byId: Object.fromEntries(results.map((r) => [r.id, r])), debts };
}

/**
 * החוב הקודם שיוצג בחשבון חדש/פתוח: החוב לפי השרשרת מכל החשבונות שלפניו.
 */
export function chainDebtBefore(input: SheetInput, target: AccountInput): Record<string, number> {
  const before = input.accounts.filter((a) => a.id !== target.id && compareAccounts(a, target) < 0);
  return calcSheet({ ...input, accounts: before }).debts;
}

/**
 * כשמקלידים חוב קודם בשדה: אם זה בדיוק מה שהגיע מהשרשרת – לא נחשב "ידני" (null),
 * כדי שתיקונים בחשבונות קודמים ימשיכו להתגלגל אליו.
 */
export function resolveManualDebt(typed: number | null | undefined, chainValue: number): number | null {
  if (typed === null || typed === undefined || !Number.isFinite(typed)) return null;
  return round2(typed) === round2(chainValue) ? null : round2(typed);
}

// ───────────────────────── פיצול חוב בין מנהלים ─────────────────────────

export interface SplitAllocation {
  manager: string;
  amount: number;
}

export interface SplitResult {
  allocations: SplitAllocation[];
  /** כשהסכומים הקבועים גדולים מהחוב: ההפרש המדויק (חיובי) להחלטה. אחרת 0. */
  shortfall: number;
}

/**
 * מחלק חוב לפי פיצול: כל שורה מקבלת את הסכום הקבוע שלה (+ שינויים שסומנו "שולם ל" אליה),
 * השורה האחרונה לוקחת את השאר. אם השאר שלילי – מוחזר ההפרש ב-shortfall והשורה האחרונה 0.
 */
export function allocateDebt(debt: number, split: DebtSplit | undefined, fallbackManager: string, adjustments: Record<string, number> = {}): SplitResult {
  const d = round2(debt);
  if (!split || split.lines.length === 0) return { allocations: [{ manager: fallbackManager, amount: d }], shortfall: 0 };
  const lines = split.lines;
  const last = lines[lines.length - 1];
  const allocations: SplitAllocation[] = lines.slice(0, -1).map((l) => ({
    manager: l.manager,
    amount: sum([l.fixed, adjustments[l.manager] ?? 0]),
  }));
  const rest = sum([d, ...allocations.map((a) => -a.amount)]);
  allocations.push({ manager: last.manager, amount: rest < 0 ? 0 : rest });
  return { allocations, shortfall: rest < 0 ? round2(-rest) : 0 };
}

/** סך השינויים בחוב של שותף שסומנו "שולם ל" למנהל שאינו השורה האחרונה בפיצול. */
export function paidToAdjustments(sheet: SheetResult, partner: string, split: DebtSplit | undefined): Record<string, number> {
  const adj: Record<string, number> = {};
  if (!split || split.lines.length === 0) return adj;
  const last = split.lines[split.lines.length - 1].manager;
  const fixedManagers = new Set(split.lines.slice(0, -1).map((l) => l.manager));
  for (const a of sheet.accounts) {
    for (const p of a.partners) {
      if (p.name !== partner || !p.hasDebt || !p.debtManager || p.debtManager === last) continue;
      if (!fixedManagers.has(p.debtManager)) continue;
      adj[p.debtManager] = sum([adj[p.debtManager] ?? 0, p.debtIncrease - p.offset]);
    }
  }
  return adj;
}

// ───────────────────────── גיבויים בטווח תאריכים ─────────────────────────

export interface BackupMovement {
  accountId: string;
  date: string;
  agent: string;
  share: number;
  offset: number;
  debtIncrease: number;
  debtBefore: number;
  debtAfter: number;
  manager: string | null;
}

export interface BackupPartnerReport {
  partner: string;
  movements: BackupMovement[];
  debtAtStart: number;
  debtAtEnd: number;
  split: SplitResult;
}

export interface BackupReport {
  from: string;
  to: string;
  partners: BackupPartnerReport[];
  /** סה"כ לכל מנהל בטווח: קיזוזים שמקבל והפסדים שמביא, והחוב שבאחריותו בסוף. */
  managers: { manager: string; receives: number; brings: number; debtHeld: number }[];
}

/**
 * "משוך גיבויים": לכל שותף מגובה – התנועות מכל חשבון בטווח, החוב בתחילת הטווח ובסופו,
 * והחלוקה בין המנהלים. הכול מחושב מחדש מהחשבונות, לכן משיכה חוזרת לא יוצרת כפילויות.
 */
export function backupReport(
  sheet: SheetResult,
  from: string,
  to: string,
  opts: { splits?: DebtSplit[]; backerName: string; owesTo?: OwesTo } = { backerName: '' },
): BackupReport {
  const partners = new Map<string, BackupPartnerReport>();
  const lastBefore = new Map<string, number>();
  for (const a of sheet.accounts) {
    for (const p of a.partners) {
      if (!p.hasDebt) continue;
      if (a.date < from) {
        lastBefore.set(p.name, p.newDebt);
        continue;
      }
      if (a.date > to) continue;
      let rep = partners.get(p.name);
      if (!rep) {
        rep = { partner: p.name, movements: [], debtAtStart: p.prevDebt, debtAtEnd: 0, split: { allocations: [], shortfall: 0 } };
        partners.set(p.name, rep);
      }
      rep.movements.push({
        accountId: a.id,
        date: a.date,
        agent: a.agent,
        share: p.share,
        offset: p.offset,
        debtIncrease: p.debtIncrease,
        debtBefore: p.prevDebt,
        debtAfter: p.newDebt,
        manager: p.debtManager,
      });
      rep.debtAtEnd = p.newDebt;
    }
  }
  // שותף בלי תנועות בטווח אבל עם חוב פתוח – מוצג עם החוב שלו
  for (const [name, debt] of lastBefore) {
    if (!partners.has(name) && debt !== 0)
      partners.set(name, { partner: name, movements: [], debtAtStart: debt, debtAtEnd: debt, split: { allocations: [], shortfall: 0 } });
  }

  const mgr = new Map<string, { manager: string; receives: number; brings: number; debtHeld: number }>();
  const getM = (n: string) => {
    let m = mgr.get(n);
    if (!m) mgr.set(n, (m = { manager: n, receives: 0, brings: 0, debtHeld: 0 }));
    return m;
  };
  for (const rep of partners.values()) {
    const split = opts.splits?.find((s) => s.partner === rep.partner);
    const fallback = opts.owesTo?.[rep.partner] || opts.backerName;
    rep.split = allocateDebt(rep.debtAtEnd, split, fallback, paidToAdjustments(sheet, rep.partner, split));
    for (const mv of rep.movements) {
      const m = getM(mv.manager || fallback);
      m.receives = sum([m.receives, mv.offset]);
      m.brings = sum([m.brings, mv.debtIncrease]);
    }
    for (const al of rep.split.allocations) getM(al.manager).debtHeld = sum([getM(al.manager).debtHeld, al.amount]);
  }
  return { from, to, partners: [...partners.values()], managers: [...mgr.values()] };
}

// ───────────────────────── תאריכים ─────────────────────────

/**
 * טווח "השבוע" של תאריך: מיום ההתחלה (ברירת מחדל שלישי) עד היום שלפניו בשבוע הבא.
 * חשבון ביום שלישי שייך לשבוע שמתחיל בו (שלישי עד שני).
 */
export function weekRange(date: string, startDay = 2): { from: string; to: string } {
  const d = new Date(`${date}T12:00:00Z`);
  const back = (d.getUTCDay() - startDay + 7) % 7;
  const start = new Date(d);
  start.setUTCDate(d.getUTCDate() - back);
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  const f = (x: Date) => x.toISOString().slice(0, 10);
  return { from: f(start), to: f(end) };
}
