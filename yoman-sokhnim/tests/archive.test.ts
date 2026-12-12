import { describe, expect, it } from 'vitest';
import { calcSheet, DEFAULT_SETTINGS, round2, sum, type AccountInput } from '../lib/calc';
import type { SheetData } from '../lib/db';
import { matchesAccount, sheetCsv, sheetFullText, sheetSummary } from '../lib/sheetSummary';

const S = { ...DEFAULT_SETTINGS, backerName: 'דניאל' };
let n = 0;
const acc = (p: Partial<AccountInput> & { agent: string; date: string }): AccountInput => ({
  id: `a${++n}`,
  createdAt: `2026-01-01T00:00:${String(n).padStart(2, '0')}Z`,
  status: 'saved',
  closesMonth: false,
  losers: [],
  winners: [],
  expenses: [],
  partners: [],
  ...p,
});
const data = (accounts: AccountInput[]): SheetData => ({ accounts, agents: [], players: [], subAgents: [], splits: [], owesTo: {}, pulls: [] });

describe('סיכום דף לארכיון ולמחיקה', () => {
  const accounts = [
    acc({ agent: 'רפי', date: '2026-01-05', losers: [{ id: 'l1', player: 'יוסי', amount: 10000 }], expenses: [{ id: 'e1', name: 'דלק', amount: 300 }], partners: [{ name: 'רובי', pct: 50, backed: true, prevDebtManual: null }, { name: 'דניאל', pct: 50, backed: false, prevDebtManual: null }] }),
    acc({ agent: 'רפי', date: '2026-01-12', winners: [{ id: 'w1', player: 'משה', amount: 4000 }], partners: [{ name: 'רובי', pct: 50, backed: true, prevDebtManual: null }, { name: 'דניאל', pct: 50, backed: false, prevDebtManual: null }] }),
  ];
  const d = data(accounts);
  const s = sheetSummary(d, S);
  const r = calcSheet({ settings: S, accounts, subAgents: [], owesTo: {}, splits: [] });

  it('המספרים זהים בדיוק לחישוב הקיים (בלי נוסחה חדשה)', () => {
    expect(s.net).toBe(round2(sum(r.accounts.map((a) => a.net))));
    expect(s.expenses).toBe(round2(sum(r.accounts.map((a) => a.totalExpenses))));
    expect(s.losersNet).toBe(round2(sum(r.accounts.map((a) => a.totalLosersNet))));
    expect(s.winners).toBe(round2(sum(r.accounts.map((a) => a.totalWinners))));
    for (const [k, v] of Object.entries(s.openDebts)) expect(v).toBe(r.debts[k]);
  });
  it('שותפים, סוכנים ומספר רשומות', () => {
    expect(s.partners).toEqual(['דניאל', 'רובי']);
    expect(s.agents).toEqual(['רפי']);
    expect(s.accounts).toBe(2);
    expect(s.records).toBe(2);
  });
  it('חיפוש בתוך חשבון: שחקן, הוצאה, שותף, תאריך', () => {
    expect(matchesAccount(accounts[0], 'יוסי')).toBe(true);
    expect(matchesAccount(accounts[0], 'דלק')).toBe(true);
    expect(matchesAccount(accounts[1], 'משה')).toBe(true);
    expect(matchesAccount(accounts[1], 'יוסי')).toBe(false);
    expect(matchesAccount(accounts[0], 'דניאל')).toBe(true);
  });
  it('קובץ אקסל: עברית תקינה ושורה לכל חשבון', () => {
    const csv = sheetCsv('שותפות רפי', d, S);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.split('\r\n')).toHaveLength(3);
    expect(csv).toContain('שותפות רפי');
  });
  it('טקסט ל-PDF כולל סיכום וכל החשבונות, ומסנן לפי חיפוש', () => {
    const all = sheetFullText('שותפות רפי', d, S);
    expect(all).toContain('שותפים: דניאל, רובי');
    expect(all.split('◆◆◆◆◆◆◆◆◆◆').length).toBe(2);
    expect(sheetFullText('שותפות רפי', d, S, 'משה').split('◆◆◆◆◆◆◆◆◆◆').length).toBe(1);
  });
  it('דף ריק', () => {
    const e = sheetSummary(data([]), S);
    expect(e).toMatchObject({ accounts: 0, records: 0, net: 0, totalOpenDebt: 0, lastActivity: null });
  });
});
