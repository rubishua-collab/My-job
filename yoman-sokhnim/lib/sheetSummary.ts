/**
 * סיכום דף לארכיון ולמחיקה לצמיתות. משתמש רק בחישוב הקיים (calcSheet) – בלי נוסחאות חדשות.
 */
import { calcSheet, round2, sum, type SheetResult, type SheetSettings } from './calc';
import type { SheetData } from './db';
import { buildReport, formatDate } from './report';

export interface SheetSummary {
  partners: string[];
  agents: string[];
  accounts: number;
  closed: number;
  /** כל השורות ששייכות לדף (חשבונות, סוכנים, שחקנים, סוכני משנה, פיצולים, משיכות גיבוי) */
  records: number;
  /** חובות פתוחים לפי שותף (רק מה שלא אפס) */
  openDebts: Record<string, number>;
  totalOpenDebt: number;
  losersNet: number;
  winners: number;
  expenses: number;
  net: number;
  lastActivity: string | null;
  firstDate: string | null;
}

export function calcOf(data: SheetData, settings: SheetSettings): SheetResult {
  return calcSheet({ settings, accounts: data.accounts, subAgents: data.subAgents, owesTo: data.owesTo, splits: data.splits });
}

export function sheetSummary(data: SheetData, settings: SheetSettings): SheetSummary {
  const r = calcOf(data, settings);
  const partners = new Set<string>();
  for (const a of data.accounts) for (const p of a.partners) if (p.name.trim()) partners.add(p.name.trim());
  for (const ag of data.agents) for (const p of ag.lastPartners) if (p.name.trim()) partners.add(p.name.trim());
  const openDebts = Object.fromEntries(Object.entries(r.debts).filter(([, v]) => Math.abs(v) >= 0.005));
  const dates = data.accounts.map((a) => a.createdAt || a.date).sort();
  const days = data.accounts.map((a) => a.date).sort();
  return {
    partners: [...partners].sort(),
    agents: [...new Set(data.agents.map((a) => a.name).concat(data.accounts.map((a) => a.agent)).filter((x) => x.trim()))].sort(),
    accounts: data.accounts.length,
    closed: data.accounts.filter((a) => a.status === 'closed').length,
    records: data.accounts.length + data.agents.length + data.players.length + data.subAgents.length + data.splits.length + data.pulls.length,
    openDebts,
    totalOpenDebt: round2(sum(Object.values(openDebts))),
    losersNet: round2(sum(r.accounts.map((a) => a.totalLosersNet))),
    winners: round2(sum(r.accounts.map((a) => a.totalWinners))),
    expenses: round2(sum(r.accounts.map((a) => a.totalExpenses))),
    net: round2(sum(r.accounts.map((a) => a.net))),
    lastActivity: dates[dates.length - 1] ?? null,
    firstDate: days[0] ?? null,
  };
}

const STATUS: Record<string, string> = { draft: 'טיוטה', saved: 'שמור', closed: 'סגור' };

/** קובץ לאקסל (CSV עם BOM כדי שהעברית תיפתח נכון) – שורה לכל חשבון, מהחישוב הקיים. */
export function sheetCsv(name: string, data: SheetData, settings: SheetSettings): string {
  const r = calcOf(data, settings);
  const q = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows: (string | number)[][] = [['דף', 'תאריך', 'סוכן', 'מצב', 'מפסידים נטו', 'זוכים', 'הוצאות', 'תוצאה נטו', 'שותפים (חלק / חוב חדש)']];
  for (const a of r.accounts) {
    const acc = data.accounts.find((x) => x.id === a.id);
    rows.push([
      name,
      formatDate(a.date),
      a.agent || 'ללא סוכן',
      STATUS[acc?.status ?? ''] ?? '',
      a.totalLosersNet,
      a.totalWinners,
      a.totalExpenses,
      a.net,
      a.partners.map((p) => `${p.name}: ${p.share}${p.hasDebt ? ` / חוב ${p.newDebt}` : ''}`).join('; '),
    ]);
  }
  return '﻿' + rows.map((row) => row.map(q).join(',')).join('\r\n');
}

/** טקסט מלא של הדף להדפסה / PDF: סיכום ואחריו כל החשבונות. */
export function sheetFullText(name: string, data: SheetData, settings: SheetSettings, filter = ''): string {
  const r = calcOf(data, settings);
  const s = sheetSummary(data, settings);
  const f = filter.trim();
  const head = [
    `דף: ${name}`,
    `שותפים: ${s.partners.join(', ') || '—'}`,
    `סוכנים: ${s.agents.join(', ') || '—'}`,
    `חשבונות: ${s.accounts} (${s.closed} סגורים)`,
    `סה"כ מפסידים נטו: ${s.losersNet} · זוכים: ${s.winners} · הוצאות: ${s.expenses} · רווח/הפסד מצטבר: ${s.net}`,
    `חובות פתוחים: ${Object.entries(s.openDebts).map(([k, v]) => `${k} ${v}`).join(', ') || 'אין'}`,
    '',
  ];
  const body = r.accounts
    .map((res) => ({ res, acc: data.accounts.find((x) => x.id === res.id)! }))
    .filter(({ acc }) => !f || matchesAccount(acc, f))
    .map(({ res, acc }) => buildReport(acc, res, settings));
  return head.join('\n') + body.join('\n\n◆◆◆◆◆◆◆◆◆◆\n\n');
}

/** חיפוש בתוך חשבון: סוכן, שותף, שחקן, הוצאה או תאריך */
export function matchesAccount(acc: SheetData['accounts'][number], f: string): boolean {
  const t = f.trim();
  if (!t) return true;
  const hay = [
    acc.agent,
    acc.date,
    formatDate(acc.date),
    ...acc.partners.map((p) => p.name),
    ...acc.losers.map((l) => l.player),
    ...acc.winners.map((w) => w.player),
    ...acc.expenses.map((e) => e.name),
  ].join(' ');
  return hay.includes(t);
}
