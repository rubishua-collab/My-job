import { describe, it, expect } from 'vitest';
import {
  round2,
  sum,
  formatMoney,
  calcLoser,
  calcSheet,
  chainDebtBefore,
  resolveManualDebt,
  allocateDebt,
  backupReport,
  weekRange,
  DEFAULT_SETTINGS,
  type AccountInput,
  type SheetSettings,
  type PartnerLine,
} from '../lib/calc';

const S: SheetSettings = { ...DEFAULT_SETTINGS, backerName: 'דניאל' };

let seq = 0;
function account(p: Partial<AccountInput> & { agent: string; date: string }): AccountInput {
  seq++;
  return {
    id: p.id ?? `acc-${seq}`,
    createdAt: p.createdAt ?? `2026-01-01T00:00:${String(seq).padStart(2, '0')}Z`,
    status: 'saved',
    closesMonth: false,
    losers: [],
    winners: [],
    expenses: [],
    partners: [],
    ...p,
  };
}
const partner = (name: string, pct: number, backed = false, prevDebtManual: number | null = null): PartnerLine => ({
  name,
  pct,
  backed,
  prevDebtManual,
});
const loser = (amount: number, extra: object = {}) => ({ id: `l${++seq}`, player: 'שחקן', amount, ...extra });
const p = (r: ReturnType<typeof calcSheet>, id: string, name: string) => r.byId[id].partners.find((x) => x.name === name)!;

describe('כסף ועיגול', () => {
  it('מעגל ל-2 ספרות', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(-1.005)).toBe(-1.01);
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(sum([0.1, 0.2, 0.3])).toBe(0.6);
  });
  it('מציג 1,234.56 ₪', () => {
    expect(formatMoney(1234.56)).toBe('1,234.56 ₪');
    expect(formatMoney(1234.5)).toBe('1,234.50 ₪');
    expect(formatMoney(-1000)).toBe('-1,000.00 ₪');
    expect(formatMoney(0)).toBe('0.00 ₪');
  });
});

describe('מפסיד וזוכה', () => {
  it('דוגמה מהאפיון: 1,000 × 4, הנחה 30%, עמלה 10% → 2,520', () => {
    const r = calcLoser({ id: 'a', player: 'x', points: 1000, multiplier: 4, discountPct: 30, commissionPct: 10 }, S);
    expect(r.gross).toBe(4000);
    expect(r.afterDiscount).toBe(2800);
    expect(r.commission).toBe(280);
    expect(r.net).toBe(2520);
  });
  it('עמלה לפני ההנחה כשנבחר בהגדרות', () => {
    const r = calcLoser({ id: 'a', player: 'x', points: 1000, multiplier: 4, commissionPct: 10 }, { ...S, commissionBase: 'beforeDiscount' });
    expect(r.commission).toBe(400);
    expect(r.net).toBe(2400);
  });
  it('סכום שהוקלד ישירות גובר על נקודות; פי 2', () => {
    expect(calcLoser({ id: 'a', player: 'x', points: 50, multiplier: 2, amount: 1000 }, S).afterDiscount).toBe(700);
    expect(calcLoser({ id: 'a', player: 'x', points: 50, multiplier: 2 }, S).gross).toBe(100);
  });
  it('תוצאה נטו = מפסידים נטו − זוכים − הוצאות', () => {
    const a = account({
      agent: 'א',
      date: '2026-01-05',
      losers: [loser(10000)],
      winners: [{ id: 'w', player: 'ז', points: 500, multiplier: 2 }],
      expenses: [{ id: 'e', name: 'מונית', amount: 200 }],
      partners: [partner('א', 100)],
    });
    const r = calcSheet({ settings: S, accounts: [a], subAgents: [] }).byId[a.id];
    expect(r.totalLosersNet).toBe(7000);
    expect(r.totalWinners).toBe(1000);
    expect(r.net).toBe(5800);
    expect(r.partners[0].share).toBe(5800);
  });
});

describe('שותף מגובה וחוב', () => {
  it('רווח: חוב 10,000, רווח 7,000, 50% → חוב 6,500', () => {
    const a = account({ agent: 'רובי', date: '2026-01-05', losers: [loser(10000)], partners: [partner('רובי', 50, true, 10000), partner('דניאל', 50, true)] });
    const r = calcSheet({ settings: S, accounts: [a], subAgents: [] });
    const rubi = p(r, a.id, 'רובי');
    expect(rubi.share).toBe(3500);
    expect(rubi.offset).toBe(3500);
    expect(rubi.cash).toBe(0);
    expect(rubi.newDebt).toBe(6500);
    // המגבה עצמו לא צובר חוב גם אם סומן מגובה
    expect(p(r, a.id, 'דניאל').hasDebt).toBe(false);
    expect(p(r, a.id, 'דניאל').cash).toBe(3500);
  });
  it('הפסד: 2,000 הפסד, 50% → מינוס 1,000, חוב 11,000, המגבה מביא', () => {
    const a = account({
      agent: 'רובי',
      date: '2026-01-05',
      winners: [{ id: 'w', player: 'ז', amount: 2000 }],
      partners: [partner('רובי', 50, true, 10000), partner('דניאל', 50)],
    });
    const r = calcSheet({ settings: S, accounts: [a], subAgents: [] });
    const rubi = p(r, a.id, 'רובי');
    expect(r.byId[a.id].net).toBe(-2000);
    expect(rubi.share).toBe(-1000);
    expect(rubi.newDebt).toBe(11000);
    const daniel = r.byId[a.id].managers.find((m) => m.manager === 'דניאל')!;
    expect(daniel.covered).toBe(1000);
    expect(daniel.brings).toBe(2000); // 1,000 שלו + 1,000 של רובי
  });
  it('רווח גדול מהחוב: מקזז את כל החוב ומקבל את השאר ביד', () => {
    const a = account({ agent: 'רובי', date: '2026-01-05', losers: [loser(10000)], partners: [partner('רובי', 50, true, 1000), partner('דניאל', 50)] });
    const rubi = p(calcSheet({ settings: S, accounts: [a], subAgents: [] }), a.id, 'רובי');
    expect(rubi.offset).toBe(1000);
    expect(rubi.cash).toBe(2500);
    expect(rubi.newDebt).toBe(0);
  });
  it('סיכום מנהל: מקבל את החלק שלו + קיזוזים', () => {
    const a = account({ agent: 'רובי', date: '2026-01-05', losers: [loser(10000)], partners: [partner('רובי', 50, true, 10000), partner('דניאל', 50)] });
    const m = calcSheet({ settings: S, accounts: [a], subAgents: [] }).byId[a.id].managers;
    expect(m).toEqual([{ manager: 'דניאל', ownShare: 3500, offsets: 3500, covered: 0, receives: 7000, brings: 0 }]);
  });
  it('"חייב ל" מנהל אחר במקום המגבה', () => {
    const a = account({ agent: 'רובי', date: '2026-01-05', losers: [loser(10000)], partners: [partner('רובי', 50, true, 10000), partner('דניאל', 50)] });
    const r = calcSheet({ settings: S, accounts: [a], subAgents: [], owesTo: { רובי: 'אבי' } });
    expect(p(r, a.id, 'רובי').debtManager).toBe('אבי');
  });
});

describe('בדיקת החובה: תיקון שמתגלגל (רובי ודקל)', () => {
  const rubiAcc = () =>
    account({
      id: 'rubi',
      agent: 'רובי',
      date: '2026-01-05',
      createdAt: '2026-01-05T10:00:00Z',
      losers: [loser(10000)],
      partners: [partner('רובי', 50, true, 10000), partner('דניאל', 50, true)],
    });
  const dekelAcc = (amount = 20000) =>
    account({
      id: 'dekel',
      agent: 'דקל',
      date: '2026-01-05',
      createdAt: '2026-01-05T11:00:00Z',
      losers: [loser(amount)],
      partners: [partner('דקל', 25), partner('אביאל', 15), partner('רובי', 10, true), partner('דניאל', 50, true)],
    });

  it('שלב 1: רובי יורד ל-6,500, אצל דקל לרובי 1,400 והחוב 5,100', () => {
    const r = calcSheet({ settings: S, accounts: [rubiAcc(), dekelAcc()], subAgents: [] });
    expect(p(r, 'rubi', 'רובי').newDebt).toBe(6500);
    expect(r.byId.dekel.net).toBe(14000);
    expect(p(r, 'dekel', 'רובי').share).toBe(1400);
    expect(p(r, 'dekel', 'רובי').prevDebt).toBe(6500);
    expect(p(r, 'dekel', 'רובי').newDebt).toBe(5100);
  });

  it('שלב 2: הוצאה של 200 אצל רובי → דקל נפתח עם 6,600 והחוב 5,200', () => {
    const rubi = { ...rubiAcc(), expenses: [{ id: 'e', name: 'הוצאה', amount: 200 }] };
    const r = calcSheet({ settings: S, accounts: [dekelAcc(), rubi], subAgents: [] }); // הסדר בקלט לא משנה
    expect(p(r, 'rubi', 'רובי').newDebt).toBe(6600);
    expect(p(r, 'dekel', 'רובי').prevDebt).toBe(6600);
    expect(p(r, 'dekel', 'רובי').newDebt).toBe(5200);
  });

  it('שלב 3: אצל דקל 20,000 → 21,000 → החוב 5,130', () => {
    const rubi = { ...rubiAcc(), expenses: [{ id: 'e', name: 'הוצאה', amount: 200 }] };
    const r = calcSheet({ settings: S, accounts: [rubi, dekelAcc(21000)], subAgents: [] });
    expect(p(r, 'dekel', 'רובי').share).toBe(1470);
    expect(p(r, 'dekel', 'רובי').newDebt).toBe(5130);
    expect(r.debts['רובי']).toBe(5130);
  });

  it('שלב 4: משיכה חוזרת של גיבויים → 5,130, כל חשבון פעם אחת', () => {
    const rubi = { ...rubiAcc(), expenses: [{ id: 'e', name: 'הוצאה', amount: 200 }] };
    const input = { settings: S, accounts: [rubi, dekelAcc(21000)], subAgents: [] };
    const first = backupReport(calcSheet(input), '2026-01-01', '2026-01-31', { backerName: 'דניאל' });
    const again = backupReport(calcSheet(input), '2026-01-01', '2026-01-31', { backerName: 'דניאל' });
    expect(again).toEqual(first);
    const rep = again.partners.find((x) => x.partner === 'רובי')!;
    expect(rep.movements.map((m) => m.accountId)).toEqual(['rubi', 'dekel']);
    expect(rep.debtAtStart).toBe(10000);
    expect(rep.debtAtEnd).toBe(5130);
    expect(rep.split.allocations).toEqual([{ manager: 'דניאל', amount: 5130 }]);
  });

  it('חשבון שנשמר ואחר כך נסגר נספר פעם אחת', () => {
    const closed = { ...dekelAcc(), status: 'closed' as const };
    const r = calcSheet({ settings: S, accounts: [rubiAcc(), closed], subAgents: [] });
    expect(r.accounts).toHaveLength(2);
    expect(r.debts['רובי']).toBe(5100);
  });

  it('חוב קודם ידני נשאר כמו שהוא גם כשמתקנים חשבון קודם', () => {
    const dekel = dekelAcc();
    dekel.partners = dekel.partners.map((x) => (x.name === 'רובי' ? { ...x, prevDebtManual: 9000 } : x));
    const rubi = { ...rubiAcc(), expenses: [{ id: 'e', name: 'הוצאה', amount: 200 }] };
    const r = calcSheet({ settings: S, accounts: [rubi, dekel], subAgents: [] });
    expect(p(r, 'dekel', 'רובי').prevDebt).toBe(9000);
    expect(p(r, 'dekel', 'רובי').prevDebtIsManual).toBe(true);
    expect(p(r, 'dekel', 'רובי').newDebt).toBe(7600);
  });

  it('הקלדת חוב זהה לשרשרת לא נחשבת ידנית', () => {
    const chain = chainDebtBefore({ settings: S, accounts: [rubiAcc(), dekelAcc()], subAgents: [] }, dekelAcc());
    expect(chain['רובי']).toBe(6500);
    expect(resolveManualDebt(6500, chain['רובי'])).toBeNull();
    expect(resolveManualDebt(7000, chain['רובי'])).toBe(7000);
    expect(resolveManualDebt(null, 6500)).toBeNull();
  });

  it('סדר לפי תאריך ואז שעת יצירה', () => {
    const later = { ...rubiAcc(), id: 'later', date: '2026-01-12', partners: [partner('רובי', 50, true), partner('דניאל', 50)] };
    const r = calcSheet({ settings: S, accounts: [later, dekelAcc(), rubiAcc()], subAgents: [] });
    expect(r.accounts.map((a) => a.id)).toEqual(['rubi', 'dekel', 'later']);
    expect(p(r, 'later', 'רובי').prevDebt).toBe(5100);
    expect(p(r, 'later', 'רובי').newDebt).toBe(1600);
  });
});

describe('עמלה חודשית לסוכני משנה', () => {
  const sub = [{ name: 'משה', pct: 10 }];
  // שבוע 1: הפסד בית 4,000 (זוכה של משה)
  const w1 = () => account({ id: 'w1', agent: 'דקל', date: '2026-02-01', winners: [{ id: 'x', player: 'פ', amount: 4000, subAgent: 'משה' }], partners: [partner('דניאל', 100)] });
  // שבוע 2: רווח בית 9,000 (מפסיד 12,857.14 אחרי 30% ≈ 9,000) – נשתמש בהנחה 0 כדי לקבל בדיוק 9,000
  const w2 = (closes: boolean) =>
    account({ id: 'w2', agent: 'דקל', date: '2026-02-08', closesMonth: closes, losers: [loser(9000, { discountPct: 0, subAgent: 'משה' })], partners: [partner('דניאל', 100)] });

  it('שבוע 1: מצטבר −4,000, עמלה 0', () => {
    const r = calcSheet({ settings: S, accounts: [w1()], subAgents: sub }).byId.w1;
    expect(r.subAgents).toEqual([{ name: 'משה', pct: 10, week: -4000, monthToDate: -4000, estimatedCommission: 0 }]);
  });

  it('שבוע 2: מצטבר 5,000, עמלה בסגירה 500 שיורדת לפני החלוקה', () => {
    const r = calcSheet({ settings: S, accounts: [w1(), w2(true)], subAgents: sub }).byId.w2;
    expect(r.subAgents[0]).toEqual({ name: 'משה', pct: 10, week: 9000, monthToDate: 5000, estimatedCommission: 500 });
    expect(r.monthlyCommission).toBe(500);
    expect(r.net).toBe(8500);
  });

  it('בלי סגירה: העמלה רק משוערת ולא יורדת', () => {
    const r = calcSheet({ settings: S, accounts: [w1(), w2(false)], subAgents: sub }).byId.w2;
    expect(r.subAgents[0].estimatedCommission).toBe(500);
    expect(r.monthlyCommission).toBe(0);
    expect(r.net).toBe(9000);
  });

  it('אחרי סגירה החודש הבא מתחיל מאפס', () => {
    const w3 = account({ id: 'w3', agent: 'דקל', date: '2026-02-15', winners: [{ id: 'y', player: 'פ', amount: 1000, subAgent: 'משה' }], partners: [partner('דניאל', 100)] });
    const r = calcSheet({ settings: S, accounts: [w1(), w2(true), w3], subAgents: sub }).byId.w3;
    expect(r.subAgents[0].monthToDate).toBe(-1000);
  });

  it('מצטבר שלילי בסגירה → עמלה 0', () => {
    const r = calcSheet({ settings: S, accounts: [{ ...w1(), closesMonth: true }], subAgents: sub }).byId.w1;
    expect(r.monthlyCommission).toBe(0);
  });

  it('שבוע שנערך ונשמר שוב נספר פעם אחת (לפי מזהה)', () => {
    const edited = { ...w1(), winners: [{ id: 'x', player: 'פ', amount: 3000, subAgent: 'משה' }] };
    const r = calcSheet({ settings: S, accounts: [edited, w2(true)], subAgents: sub }).byId.w2;
    expect(r.subAgents[0].monthToDate).toBe(6000);
    expect(r.monthlyCommission).toBe(600);
  });

  it('המפסיד נספר לסוכן המשנה אחרי הנחה (בלי עמלת סוכן שבועית)', () => {
    const a = account({ id: 'z', agent: 'דקל', date: '2026-02-01', losers: [loser(10000, { subAgent: 'משה', commissionPct: 10 })], partners: [partner('דניאל', 100)] });
    expect(calcSheet({ settings: S, accounts: [a], subAgents: sub }).byId.z.subAgents[0].week).toBe(7000);
  });
});

describe('פיצול חוב בין מנהלים', () => {
  const split = { partner: 'רובי', lines: [{ manager: 'אבי', fixed: 2000 }, { manager: 'דניאל', fixed: 0 }] };
  it('השורה האחרונה לוקחת את השאר', () => {
    expect(allocateDebt(5130, split, 'דניאל')).toEqual({
      allocations: [{ manager: 'אבי', amount: 2000 }, { manager: 'דניאל', amount: 3130 }],
      shortfall: 0,
    });
  });
  it('סכומים קבועים גדולים מהחוב → ההפרש המדויק', () => {
    expect(allocateDebt(1500.5, split, 'דניאל')).toEqual({
      allocations: [{ manager: 'אבי', amount: 2000 }, { manager: 'דניאל', amount: 0 }],
      shortfall: 499.5,
    });
  });
  it('"שולם ל" מנהל מסוים: השינוי הולך אליו ולא לשורה האחרונה', () => {
    const a = account({
      id: 'a',
      agent: 'רובי',
      date: '2026-01-05',
      losers: [loser(1000, { discountPct: 0 })],
      partners: [{ ...partner('רובי', 50, true, 10000), paidTo: 'אבי' }, partner('דניאל', 50)],
    });
    const sheet = calcSheet({ settings: S, accounts: [a], subAgents: [] });
    const rep = backupReport(sheet, '2026-01-01', '2026-01-31', { backerName: 'דניאל', splits: [split] });
    // חוב 10,000 → 9,500. אבי: 2,000 − 500 = 1,500. דניאל: השאר 8,000.
    expect(rep.partners[0].split.allocations).toEqual([
      { manager: 'אבי', amount: 1500 },
      { manager: 'דניאל', amount: 8000 },
    ]);
    expect(rep.managers.find((m) => m.manager === 'אבי')!.receives).toBe(500);
  });
});

describe('גיבויים בטווח', () => {
  it('חוב בתחילת הטווח ובסופו, רק תנועות מהטווח', () => {
    const a1 = account({ id: 'a1', agent: 'רובי', date: '2026-01-05', losers: [loser(10000)], partners: [partner('רובי', 50, true, 10000), partner('דניאל', 50)] });
    const a2 = account({ id: 'a2', agent: 'רובי', date: '2026-01-12', winners: [{ id: 'w', player: 'ז', amount: 2000 }], partners: [partner('רובי', 50, true), partner('דניאל', 50)] });
    const sheet = calcSheet({ settings: S, accounts: [a1, a2], subAgents: [] });
    const rep = backupReport(sheet, '2026-01-11', '2026-01-17', { backerName: 'דניאל' });
    const r = rep.partners[0];
    expect(r.movements.map((m) => m.accountId)).toEqual(['a2']);
    expect(r.debtAtStart).toBe(6500);
    expect(r.debtAtEnd).toBe(7500);
    expect(rep.managers).toEqual([{ manager: 'דניאל', receives: 0, brings: 1000, debtHeld: 7500 }]);
  });
  it('שבוע הגיבויים: שלישי עד שני, וחשבון של יום שלישי שייך לשבוע שמתחיל בו', () => {
    expect(weekRange('2026-12-08')).toEqual({ from: '2026-12-08', to: '2026-12-14' }); // שלישי
    expect(weekRange('2026-12-09')).toEqual({ from: '2026-12-08', to: '2026-12-14' }); // רביעי
    expect(weekRange('2026-12-14')).toEqual({ from: '2026-12-08', to: '2026-12-14' }); // שני
    expect(weekRange('2026-12-15')).toEqual({ from: '2026-12-15', to: '2026-12-21' }); // שלישי הבא
    expect(weekRange('2026-12-09', 0)).toEqual({ from: '2026-12-06', to: '2026-12-12' }); // אפשר לשנות בהגדרות
  });
});

describe('אזהרות', () => {
  it('אחוזים שלא מסתכמים ל-100', () => {
    const a = account({ agent: 'א', date: '2026-01-05', partners: [partner('א', 40), partner('ב', 50)] });
    expect(calcSheet({ settings: S, accounts: [a], subAgents: [] }).accounts[0].warnings[0]).toContain('90%');
  });
});
