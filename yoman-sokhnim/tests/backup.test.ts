import { describe, it, expect } from 'vitest';
import { backupReport, calcSheet, DEFAULT_SETTINGS, type AccountInput, type DebtSplit, type PartnerLine, type SheetSettings } from '../lib/calc';
import { fullBackupText, managerBackupText, partnerBackupText } from '../lib/backupText';

const S: SheetSettings = { ...DEFAULT_SETTINGS, backerName: 'דניאל' };
let seq = 0;
function account(p: Partial<AccountInput> & { agent: string; date: string }): AccountInput {
  seq++;
  return {
    id: p.id ?? `b-${seq}`,
    createdAt: `2026-01-01T00:00:${String(seq).padStart(2, '0')}Z`,
    status: 'saved',
    closesMonth: false,
    losers: [],
    winners: [],
    expenses: [],
    partners: [],
    ...p,
  };
}
const partner = (name: string, pct: number, backed = false, prevDebtManual: number | null = null, paidTo: string | null = null): PartnerLine => ({
  name,
  pct,
  backed,
  prevDebtManual,
  paidTo,
});

// רובי: חוב 10,000. שבוע 1 רווח 7,000 (קיזוז 3,500). שבוע 2 הפסד 2,000 (החוב גדל ב-1,000).
const rubi1 = account({ id: 'r1', agent: 'רובי', date: '2026-01-06', losers: [{ id: 'l1', player: 'א', amount: 10000 }], partners: [partner('רובי', 50, true, 10000), partner('דניאל', 50)] });
const rubi2 = account({ id: 'r2', agent: 'רובי', date: '2026-01-13', winners: [{ id: 'w1', player: 'ב', amount: 2000 }], partners: [partner('רובי', 50, true), partner('דניאל', 50)] });

describe('מסך גיבויים', () => {
  it('תנועות, חוב בתחילה ובסוף, וסה"כ למנהל', () => {
    const sheet = calcSheet({ settings: S, accounts: [rubi1, rubi2], subAgents: [] });
    const rep = backupReport(sheet, '2026-01-06', '2026-01-19', { backerName: 'דניאל' });
    const r = rep.partners.find((x) => x.partner === 'רובי')!;
    expect(r.debtAtStart).toBe(10000);
    expect(r.movements.map((m) => m.debtAfter)).toEqual([6500, 7500]);
    expect(r.debtAtEnd).toBe(7500);
    expect(rep.managers).toEqual([{ manager: 'דניאל', receives: 3500, brings: 1000, debtHeld: 7500 }]);
  });

  it('טווח של שבוע אחד: החוב בתחילת הטווח הוא מהשבוע הקודם', () => {
    const sheet = calcSheet({ settings: S, accounts: [rubi1, rubi2], subAgents: [] });
    const rep = backupReport(sheet, '2026-01-13', '2026-01-19', { backerName: 'דניאל' });
    expect(rep.partners[0].debtAtStart).toBe(6500);
    expect(rep.partners[0].movements).toHaveLength(1);
  });

  it('"חייב ל": החוב עובר למנהל אחר', () => {
    const sheet = calcSheet({ settings: S, accounts: [rubi1, rubi2], subAgents: [], owesTo: { רובי: 'אבי' } });
    const rep = backupReport(sheet, '2026-01-06', '2026-01-19', { backerName: 'דניאל', owesTo: { רובי: 'אבי' } });
    expect(rep.partners[0].split.allocations).toEqual([{ manager: 'אבי', amount: 7500 }]);
    expect(rep.managers.map((m) => m.manager)).toEqual(['אבי']);
  });

  it('פיצול: שינוי בחוב הולך לשורה האחרונה, ו"שולם ל" מעביר אותו למנהל אחר', () => {
    const split: DebtSplit = { partner: 'רובי', lines: [{ manager: 'אבי', fixed: 4000 }, { manager: 'דניאל', fixed: 0 }] };
    const sheet = calcSheet({ settings: S, accounts: [rubi1, rubi2], subAgents: [], splits: [split] });
    // בלי "שולם ל" כל השינויים הולכים לדניאל (השורה האחרונה)
    expect(sheet.byId.r1.partners[0].debtManager).toBe('דניאל');
    let rep = backupReport(sheet, '2026-01-06', '2026-01-19', { backerName: 'דניאל', splits: [split] });
    expect(rep.partners[0].split.allocations).toEqual([
      { manager: 'אבי', amount: 4000 },
      { manager: 'דניאל', amount: 3500 },
    ]);

    // הקיזוז של שבוע 1 "שולם ל" אבי: הסכום הקבוע שלו יורד ב-3,500
    const r1paid = { ...rubi1, partners: [partner('רובי', 50, true, 10000, 'אבי'), partner('דניאל', 50)] };
    const sheet2 = calcSheet({ settings: S, accounts: [r1paid, rubi2], subAgents: [], splits: [split] });
    rep = backupReport(sheet2, '2026-01-06', '2026-01-19', { backerName: 'דניאל', splits: [split] });
    expect(rep.partners[0].split.allocations).toEqual([
      { manager: 'אבי', amount: 500 },
      { manager: 'דניאל', amount: 7000 },
    ]);
    expect(rep.managers.find((m) => m.manager === 'אבי')).toMatchObject({ receives: 3500, brings: 0 });
  });

  it('פיצול גדול מהחוב: מוצג ההפרש המדויק', () => {
    const split: DebtSplit = { partner: 'רובי', lines: [{ manager: 'אבי', fixed: 9000 }, { manager: 'דניאל', fixed: 0 }] };
    const sheet = calcSheet({ settings: S, accounts: [rubi1, rubi2], subAgents: [], splits: [split] });
    const rep = backupReport(sheet, '2026-01-06', '2026-01-19', { backerName: 'דניאל', splits: [split] });
    expect(rep.partners[0].split.shortfall).toBe(1500);
  });

  it('טקסט להעתקה לשותף ולמנהל', () => {
    const sheet = calcSheet({ settings: S, accounts: [rubi1, rubi2], subAgents: [] });
    const rep = backupReport(sheet, '2026-01-06', '2026-01-19', { backerName: 'דניאל' });
    const t = partnerBackupText(rep.partners[0], rep);
    expect(t).toContain('גיבוי – רובי');
    expect(t).toContain('חוב בתחילת הטווח: 10,000.00 ₪');
    expect(t).toContain('קוזז 3,500.00 ₪');
    expect(t).toContain('החוב גדל ב-1,000.00 ₪');
    expect(t).toContain('חוב בסוף הטווח: 7,500.00 ₪');
    const m = managerBackupText('דניאל', rep);
    expect(m).toContain('נטו לטווח: 2,500.00 ₪');
    expect(m).toContain('• רובי: 7,500.00 ₪');
    expect(fullBackupText(rep)).toContain(t);
  });
});
