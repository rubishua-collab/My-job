import { describe, it, expect } from 'vitest';
import { DEFAULT_SETTINGS, type AccountInput, type SheetSettings } from '../lib/calc';
import { buildSheetFile, DELETE_ALL_PHRASE, fileName, parseSheetFile, previewSheetFile, resetPreview, withNewIds } from '../lib/sheetFile';

const S: SheetSettings = { ...DEFAULT_SETTINGS, backerName: 'דניאל' };
const acc = (id: string, date: string, extra: Partial<AccountInput> = {}): AccountInput => ({
  id,
  agent: 'רובי',
  date,
  createdAt: `${date}T10:00:00Z`,
  status: 'saved',
  closesMonth: false,
  losers: [{ id: 'l-' + id, player: 'א', amount: 10000 }],
  winners: [],
  expenses: [{ id: 'e-' + id, name: 'הוצאה', amount: 200 }],
  partners: [
    { name: 'רובי', pct: 50, backed: true, prevDebtManual: id === 'a1' ? 10000 : null },
    { name: 'דניאל', pct: 50, backed: false, prevDebtManual: null },
  ],
  ...extra,
});
const accounts = [acc('a1', '2026-12-01', { status: 'closed' }), acc('a2', '2026-12-08')];
const file = buildSheetFile({
  sheet: { name: 'שותפות דניאל', startDate: '2026-12-01', settings: S },
  accounts,
  agents: [{ name: 'רובי', lastPartners: accounts[1].partners }],
  players: [{ name: 'א', realName: 'אבי', discountPct: 25, commissionPct: null, subAgent: null }],
  subAgents: [{ name: 'יוסי', pct: 10 }],
  splits: [{ partner: 'רובי', lines: [{ manager: 'אבי', fixed: 1000 }, { manager: 'דניאל', fixed: 0 }] }],
  owesTo: { רובי: 'דניאל', דקל: 'אבי' },
  pulls: [{ from: '2026-12-01', to: '2026-12-07' }],
  now: '2026-12-12T12:00:00Z',
});

describe('ייצוא ושחזור דף', () => {
  it('ייצוא ואז קריאה מחזירים אותו דבר', () => {
    const r = parseSheetFile(JSON.stringify(file));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.file).toEqual(file);
    expect(file.debtSplits).toEqual([
      { partner: 'דקל', owesTo: 'אבי', lines: [] },
      { partner: 'רובי', owesTo: 'דניאל', lines: [{ manager: 'אבי', fixed: 1000 }, { manager: 'דניאל', fixed: 0 }] },
    ]);
  });

  it('קובץ לא נכון נדחה עם הודעה בעברית', () => {
    expect(parseSheetFile('לא json')).toEqual({ ok: false, error: 'הקובץ הזה לא קובץ גיבוי תקין (לא JSON).' });
    expect(parseSheetFile('{"a":1}')).toMatchObject({ ok: false, error: 'זה לא קובץ גיבוי של יומן סוכנים.' });
    const broken = { ...file, accounts: [{ ...accounts[0], date: '1.12.2026' }] };
    expect(parseSheetFile(JSON.stringify(broken)).ok).toBe(false);
    const dup = { ...file, accounts: [accounts[0], accounts[0]] };
    expect(parseSheetFile(JSON.stringify(dup))).toMatchObject({ ok: false, error: 'בקובץ יש חשבון שמופיע פעמיים.' });
  });

  it('תצוגה מקדימה: כמות, טווח וחובות', () => {
    const p = previewSheetFile(file, S);
    expect(p).toMatchObject({ name: 'שותפות דניאל', accounts: 2, closed: 1, from: '2026-12-01', to: '2026-12-08', agents: ['רובי'], players: 1, subAgents: 1 });
    // 10,000 → רווח 6,800 → רובי 3,400 → 6,600 → עוד 3,400 → 3,200
    expect(p.debts).toEqual({ רובי: 3200 });
  });

  it('מזהים חדשים לחשבונות ולשורות, בלי לשנות את החישוב', () => {
    let n = 0;
    const fresh = withNewIds(accounts, () => `n${++n}`);
    expect(fresh.map((a) => a.id)).toEqual(['n1', 'n4']);
    expect(fresh[0].losers[0].id).toBe('n2');
    expect(fresh[0].expenses[0].id).toBe('n3');
    expect(previewSheetFile({ ...file, accounts: fresh }, S).debts).toEqual({ רובי: 3200 });
    expect(accounts[0].id).toBe('a1'); // המקור לא השתנה
  });

  it('תצוגת איפוס ושם קובץ', () => {
    expect(resetPreview(accounts, 3)).toEqual({ accounts: 2, closed: 1, from: '2026-12-01', to: '2026-12-08', pulls: 3 });
    expect(fileName('שותפות/דניאל', '2026-12-12', 'ab12cd-99')).toBe('yoman-sokhnim-ab12cd-2026-12-12.json');
    expect(fileName('Daniel 2026', '2026-12-12')).toBe('yoman-sokhnim-Daniel-2026-2026-12-12.json');
    expect(DELETE_ALL_PHRASE).toBe('מחק את כל דפי חשבון הסוכנים');
  });
});
