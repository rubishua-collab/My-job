import { describe, it, expect } from 'vitest';
import { calcSheet, DEFAULT_SETTINGS, type AccountInput } from '../lib/calc';
import { addDays, groupSaved, nextWeekAccount } from '../lib/flow';

const S = { ...DEFAULT_SETTINGS, backerName: 'דניאל' };
const base = (p: Partial<AccountInput>): AccountInput => ({
  id: 'x',
  agent: 'רובי',
  date: '2026-12-08',
  createdAt: '2026-12-08T10:00:00Z',
  status: 'saved',
  closesMonth: false,
  losers: [],
  winners: [],
  expenses: [],
  partners: [],
  ...p,
});

describe('סגירת שבוע', () => {
  const rubi = base({
    id: 'w1',
    status: 'closed',
    losers: [{ id: 'l', player: 'א', amount: 10000 }],
    partners: [
      { name: 'רובי', pct: 50, backed: true, prevDebtManual: 10000, paidTo: 'אבי' },
      { name: 'דניאל', pct: 50, backed: false },
    ],
  });

  it('החשבון הבא: שבוע אחרי, אותם שותפים, בלי חוב ידני', () => {
    const n = nextWeekAccount(rubi, 'w2', '2026-12-08T11:00:00Z');
    expect(n.date).toBe('2026-12-15');
    expect(n.agent).toBe('רובי');
    expect(n.status).toBe('draft');
    expect(n.losers).toEqual([]);
    expect(n.partners).toEqual([
      { name: 'רובי', pct: 50, backed: true, prevDebtManual: null },
      { name: 'דניאל', pct: 50, backed: false, prevDebtManual: null },
    ]);
  });

  it('החשבון הבא נפתח עם החוב החדש (6,500)', () => {
    const n = nextWeekAccount(rubi, 'w2', '2026-12-08T11:00:00Z');
    const r = calcSheet({ settings: S, accounts: [rubi, n], subAgents: [] });
    expect(r.byId.w2.partners[0].prevDebt).toBe(6500);
  });

  it('שבוע סגור שנערך ונשמר שוב לא נספר פעמיים', () => {
    const n = { ...nextWeekAccount(rubi, 'w2', '2026-12-08T11:00:00Z'), losers: [{ id: 'm', player: 'ב', amount: 2000 }] };
    const edited = { ...rubi, expenses: [{ id: 'e', name: 'הוצאה', amount: 200 }] };
    // גם אם אותו חשבון מגיע פעמיים (שמור ואחר כך סגור) – נספר פעם אחת לפי המזהה
    const r2 = calcSheet({ settings: S, accounts: [rubi, n, edited], subAgents: [] });
    expect(r2.accounts).toHaveLength(2);
    expect(r2.byId.w1.partners[0].newDebt).toBe(6600);
    expect(r2.byId.w2.partners[0].newDebt).toBe(5900);
  });

  it('הוספת ימים', () => {
    expect(addDays('2026-12-29', 7)).toBe('2027-01-05');
  });
});

describe('רשימת שמירות', () => {
  it('לא סגורים לפי סוכן, סגורים לפי שבוע', () => {
    const accs = [
      base({ id: 'a', agent: 'רובי', date: '2026-12-08', status: 'closed', losers: [{ id: '1', player: 'א', amount: 1000 }] }),
      base({ id: 'b', agent: 'דקל', date: '2026-12-09', status: 'closed', losers: [{ id: '2', player: 'ב', amount: 2000 }] }),
      base({ id: 'c', agent: 'רובי', date: '2026-12-15', status: 'saved' }),
      base({ id: 'd', agent: 'רובי', date: '2026-12-16', status: 'draft' }),
    ];
    const r = calcSheet({ settings: S, accounts: accs, subAgents: [] });
    const g = groupSaved(accs, r, 2);
    expect(g.byAgent).toHaveLength(1);
    expect(g.byAgent[0].items.map((i) => i.acc.id)).toEqual(['d', 'c']);
    expect(g.closedWeeks).toHaveLength(1);
    expect(g.closedWeeks[0].from).toBe('2026-12-08');
    expect(g.closedWeeks[0].total).toBe(2100);
    expect(groupSaved(accs, r, 2, 'דקל').closedWeeks[0].items.map((i) => i.acc.id)).toEqual(['b']);
  });
});
