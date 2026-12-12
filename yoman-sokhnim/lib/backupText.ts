/**
 * טקסטים להעתקה ממסך הגיבויים: לכל שותף מגובה, לכל מנהל, והכול יחד.
 */
import { formatMoney as M, sum, type BackupPartnerReport, type BackupReport } from './calc';
import { formatDate } from './report';

const LINE = '────────────';
const range = (r: BackupReport) => `${formatDate(r.from)} עד ${formatDate(r.to)}`;

/** שורה אחת לכל תנועה: תאריך, סוכן, ומה קרה לחוב. */
function movementLine(mv: BackupPartnerReport['movements'][number]): string {
  const what =
    mv.debtIncrease > 0
      ? `הפסד ${M(mv.share)} → החוב גדל ב-${M(mv.debtIncrease)}`
      : mv.offset > 0
        ? `רווח ${M(mv.share)} → קוזז ${M(mv.offset)}${mv.share > mv.offset ? ` (ביד ${M(sum([mv.share, -mv.offset]))})` : ''}`
        : `חלק ${M(mv.share)}`;
  return `• ${formatDate(mv.date)} ${mv.agent || 'ללא סוכן'}: ${what} · חוב ${M(mv.debtAfter)}`;
}

export function partnerBackupText(rep: BackupPartnerReport, report: BackupReport): string {
  const out = [`🛡 גיבוי – ${rep.partner}`, range(report), LINE, `חוב בתחילת הטווח: ${M(rep.debtAtStart)}`];
  if (rep.movements.length) {
    out.push('תנועות:');
    for (const mv of rep.movements) out.push(movementLine(mv));
  } else out.push('אין תנועות בטווח');
  out.push(`חוב בסוף הטווח: ${M(rep.debtAtEnd)}`);
  if (rep.split.allocations.length > 1 || rep.split.shortfall > 0) {
    out.push(LINE, 'חלוקת החוב:');
    for (const a of rep.split.allocations) out.push(`• חייב ל${a.manager}: ${M(a.amount)}`);
    if (rep.split.shortfall > 0) out.push(`⚠ הסכומים הקבועים גדולים מהחוב ב-${M(rep.split.shortfall)}`);
  } else if (rep.split.allocations[0]) out.push(`חייב ל: ${rep.split.allocations[0].manager}`);
  return out.join('\n');
}

export function managerBackupText(manager: string, report: BackupReport): string {
  const m = report.managers.find((x) => x.manager === manager);
  const out = [`🛡 גיבויים – ${manager}`, range(report), LINE];
  if (m) {
    out.push(`מקבל (קיזוזי חוב): ${M(m.receives)}`);
    out.push(`מביא (הפסדים של מגובים): ${M(m.brings)}`);
    out.push(`נטו לטווח: ${M(sum([m.receives, -m.brings]))}`);
  }
  const owed = report.partners
    .map((p) => ({ p: p.partner, a: p.split.allocations.find((x) => x.manager === manager)?.amount ?? 0 }))
    .filter((x) => x.a !== 0);
  if (owed.length) {
    out.push(LINE, 'חייבים לו בסוף הטווח:');
    for (const o of owed) out.push(`• ${o.p}: ${M(o.a)}`);
    out.push(`סה"כ: ${M(sum(owed.map((o) => o.a)))}`);
  }
  return out.join('\n');
}

export function fullBackupText(report: BackupReport): string {
  const parts = report.partners.map((p) => partnerBackupText(p, report));
  const mgr = report.managers.map((m) => managerBackupText(m.manager, report));
  return [...parts, ...mgr].join('\n\n');
}
