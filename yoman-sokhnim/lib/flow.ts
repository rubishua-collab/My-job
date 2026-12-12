/**
 * זרימת עבודה: סגירת שבוע, חשבון לשבוע הבא, וקיבוץ רשימת השמירות.
 * פונקציות טהורות – בלי מסך ובלי מסד נתונים.
 */
import { weekRange, type AccountInput, type AccountResult, type SheetResult } from './calc';

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * החשבון שנפתח אחרי "ניקוי ואיפוס לשבוע הבא": אותו סוכן, אותם שותפים ואחוזים,
 * שבוע אחרי. החוב הקודם לא מוקלד – הוא מגיע מהחשבונות (כלומר החוב החדש).
 */
export function nextWeekAccount(closed: AccountInput, id: string, createdAt: string): AccountInput {
  return {
    id,
    agent: closed.agent,
    date: addDays(closed.date, 7),
    createdAt,
    status: 'draft',
    closesMonth: false,
    closedAt: null,
    losers: [],
    winners: [],
    expenses: [],
    partners: closed.partners.map((p) => ({ name: p.name, pct: p.pct, backed: p.backed, prevDebtManual: null })),
  };
}

export interface SavedItem {
  acc: AccountInput;
  res: AccountResult;
}

export interface SavedGroups {
  /** חשבונות שמורים (וטיוטות) שעוד לא נסגרו – לפי סוכן, מהחדש לישן. */
  byAgent: { agent: string; items: SavedItem[] }[];
  /** היסטוריית השבועות הסגורים – לפי שבוע, מהחדש לישן. */
  closedWeeks: { from: string; to: string; items: SavedItem[]; total: number }[];
}

export function groupSaved(accounts: AccountInput[], sheet: SheetResult, weekStartDay: number, filter = ''): SavedGroups {
  const f = filter.trim();
  const items = accounts
    .filter((a) => sheet.byId[a.id])
    .filter((a) => !f || a.agent.includes(f))
    .map((acc) => ({ acc, res: sheet.byId[acc.id] }))
    .sort((x, y) => (x.acc.date === y.acc.date ? (x.acc.createdAt < y.acc.createdAt ? 1 : -1) : x.acc.date < y.acc.date ? 1 : -1));

  const agents = new Map<string, SavedItem[]>();
  const weeks = new Map<string, { from: string; to: string; items: SavedItem[]; total: number }>();
  for (const it of items) {
    if (it.acc.status === 'closed') {
      const w = weekRange(it.acc.date, weekStartDay);
      const g = weeks.get(w.from) ?? { ...w, items: [], total: 0 };
      g.items.push(it);
      g.total = Math.round((g.total + it.res.net) * 100) / 100;
      weeks.set(w.from, g);
    } else {
      const name = it.acc.agent.trim() || 'ללא סוכן';
      agents.set(name, [...(agents.get(name) ?? []), it]);
    }
  }
  return {
    byAgent: [...agents].map(([agent, its]) => ({ agent, items: its })).sort((a, b) => a.agent.localeCompare(b.agent, 'he')),
    closedWeeks: [...weeks.values()].sort((a, b) => (a.from < b.from ? 1 : -1)),
  };
}
