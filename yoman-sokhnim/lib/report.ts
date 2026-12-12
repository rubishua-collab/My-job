/**
 * דוח טקסט בעברית לחשבון אחד – להעתקה, ל-PDF ולוואטסאפ.
 * גם גרסה נפרדת לכל מנהל.
 */
import { formatMoney as M, lineGross, type AccountInput, type AccountResult, type SheetSettings } from './calc';

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}.${m}.${y}` : iso;
}

const pct = (n: number | null | undefined) => `${Number(n ?? 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`;
const LINE = '────────────';

function resultWord(net: number) {
  return net > 0 ? 'רווח לבית' : net < 0 ? 'הפסד לבית' : 'מאוזן';
}

/** שמות המנהלים שמופיעים בחשבון (מי שמקבל קיזוזים או מביא כסף). */
export function managersOf(r: AccountResult): string[] {
  return r.managers.map((m) => m.manager);
}

export function buildReport(acc: AccountInput, r: AccountResult, settings: SheetSettings, opts: { manager?: string } = {}): string {
  const out: string[] = [];
  const title = acc.agent.trim() || 'חשבון ללא סוכן';
  out.push(`📒 חשבון ${title} · ${formatDate(acc.date)}`);
  if (opts.manager) out.push(`גרסה עבור: ${opts.manager}`);
  out.push(LINE);

  if (!opts.manager) {
    if (r.losers.length) {
      out.push('מפסידים:');
      acc.losers.forEach((l, i) => {
        const x = r.losers[i];
        const src = l.amount != null ? '' : `${l.points ?? 0}×${l.multiplier ?? settings.defaultMultiplier} = `;
        const parts = [`• ${l.player || 'ללא שם'}${l.site ? ` (${l.site})` : ''}: ${src}${M(x.gross)}`];
        if (x.discount) parts.push(`הנחה ${pct(l.discountPct ?? settings.defaultDiscountPct)} → ${M(x.afterDiscount)}`);
        if (x.commission) parts.push(`עמלה ${pct(l.commissionPct)} −${M(x.commission)}`);
        parts.push(`נטו ${M(x.net)}`);
        out.push(parts.join(' | '));
      });
      out.push(`סה"כ מפסידים נטו: ${M(r.totalLosersNet)}`);
      out.push('');
    }
    if (acc.winners.length) {
      out.push('זוכים:');
      for (const w of acc.winners) {
        const g = lineGross(w, settings.defaultMultiplier);
        const src = w.amount != null ? '' : `${w.points ?? 0}×${w.multiplier ?? settings.defaultMultiplier} = `;
        out.push(`• ${w.player || 'ללא שם'}${w.site ? ` (${w.site})` : ''}: ${src}${M(g)}`);
      }
      out.push(`סה"כ זוכים: ${M(r.totalWinners)}`);
      out.push('');
    }
    if (acc.expenses.length) {
      out.push('הוצאות:');
      for (const e of acc.expenses) out.push(`• ${e.name || 'הוצאה'}: ${M(e.amount)}`);
      out.push(`סה"כ הוצאות: ${M(r.totalExpenses)}`);
      out.push('');
    }
    if (r.monthlyCommission) {
      out.push('עמלה חודשית לסוכני משנה (סגירת חודש):');
      for (const [name, v] of Object.entries(r.monthlyCommissionBySubAgent)) out.push(`• ${name}: ${M(v)}`);
      out.push('');
    }
  }

  out.push(`תוצאה נטו: ${M(r.net)} (${resultWord(r.net)})`);
  out.push(LINE);

  const partners = opts.manager ? r.partners.filter((p) => p.name === opts.manager || p.debtManager === opts.manager) : r.partners;
  if (partners.length) {
    out.push('חלוקה:');
    for (const p of partners) {
      let s = `• ${p.name} ${pct(p.pct)}: ${M(p.share)}`;
      if (p.hasDebt) {
        if (p.offset) s += ` | קיזוז מהחוב ${M(p.offset)}`;
        if (p.debtIncrease) s += ` | החוב גדל ב-${M(p.debtIncrease)}`;
        s += ` | ביד ${M(p.cash)} | חוב: ${M(p.prevDebt)} ← ${M(p.newDebt)}`;
      }
      out.push(s);
    }
  }

  const managers = opts.manager ? r.managers.filter((m) => m.manager === opts.manager) : r.managers;
  if (managers.length) {
    out.push('');
    out.push('סיכום למנהלים:');
    for (const m of managers) out.push(`• ${m.manager}: מקבל ${M(m.receives)} · מביא ${M(m.brings)}`);
  }
  return out.join('\n');
}

export function whatsappLink(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
