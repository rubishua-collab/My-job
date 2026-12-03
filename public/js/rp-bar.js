// סרגל ״חלוקת הריבית״ לחשבון חודשי עם שותף — אותו עיצוב (כחול וזהב) והתנהגות כמו בחשבון הבוקר.
// הנוסחה לא משתנה: rp = ״יתרת הריבית לחלוקה״ (החלק שבחשבון הבוקר נקרא ״רובי״), 100−rp = ״לקרן הקו״.
// כל חישוב נעשה מחדש מנתוני המקור (calcMorning על השורות של החודש) — בלי לצבור, כך שאין ספירה כפולה.
import { $, money } from './ui.js';
import { calcMorning, mRp, r2 } from './calc.js';

const pctS = (n) => String(Math.round(n * 100) / 100) + '%';
export const typedPct = (v) => { v = String(v ?? '').trim().replace(',', '.').replace('%', ''); if (!/^\d{1,3}(\.\d{0,2})?$/.test(v)) return null; const n = parseFloat(v); return isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : null; };

// rp = האחוז ההתחלתי (null = לא ידוע בוודאות: הסרגל מוצג על 75/25 אבל לא נחשב ״נבחר״ עד שמזיזים או מקלידים)
export function pmBarHTML(rp, { note = '', unknown = false } = {}) {
  const v = rp == null ? 25 : mRp({ rp }), lp = r2(100 - v);
  return `<div class="ish pm-ish no-print" data-pmbar>
    <div class="row sp"><h3>חלוקת הריבית</h3><span class="small muted">לחודש הזה בלבד</span></div>
    ${note ? `<div class="small">${note}</div>` : ''}${unknown ? '<div class="note warn small" data-rpunk role="alert">לא ניתן לזהות בוודאות את החלוקה ששימשה לחישוב המקורי. בחר יחס לפני שמירת חישוב חדש.</div>' : ''}
    <div class="pm-sides"><div class="ish-l"><span>יתרת הריבית לחלוקה</span><b class="num" data-v="r">${pctS(v)}</b><b class="num" data-a="r"></b></div>
      <div class="ish-r"><span>לקרן הקו</span><b class="num" data-v="l">${pctS(lp)}</b><b class="num" data-a="l"></b></div></div>
    <div class="ish-bar"><input type="range" data-rg min="0" max="100" step="1" value="${v}" style="--p:${v}%" aria-label="יתרת הריבית לחלוקה, באחוזים (השאר לקרן הקו)"></div>
    <div class="grid2"><label class="f">לקרן הקו (%)<input class="in num" data-in="l" inputmode="decimal" autocomplete="off" value="${lp}"></label>
      <label class="f">יתרת הריבית לחלוקה (%)<input class="in num" data-in="r" inputmode="decimal" autocomplete="off" value="${v}"></label></div>
    <div class="small muted" data-amt></div></div>`;
}
// box = האלמנט [data-pmbar]; data() = החשבון (שורות, משלוחים, קרן קיימת, הלוואות) לחישוב הסכומים; onChange(rp) בכל שינוי
export function bindPmBar(box, { rp, data, onChange, finalOf }) {
  if (!box) return { get: () => rp };
  let cur = rp == null ? null : mRp({ rp });
  const shown = () => cur == null ? 25 : cur;
  const paint = (skip) => {
    const v = shown(), lp = r2(100 - v), rg = $('[data-rg]', box);
    if (skip !== 'rg') rg.value = String(v);
    rg.style.setProperty('--p', v + '%');
    $('[data-v="r"]', box).textContent = pctS(v); $('[data-v="l"]', box).textContent = pctS(lp);
    if (skip !== 'r') $('[data-in="r"]', box).value = String(v);
    if (skip !== 'l') $('[data-in="l"]', box).value = String(lp);
    const c = calcMorning({ ...(data() || {}), rp: v });
    $('[data-a="r"]', box).innerHTML = money(c.robi); $('[data-a="l"]', box).innerHTML = money(c.line);
    $('[data-amt]', box).innerHTML = `סך הריבית של החודש: <b class="num">${money(c.interest)}</b> · לקרן הקו <b class="num" data-amt-l>${money(c.line)}</b> · יתרת הריבית <b class="num" data-amt-r>${money(c.robi)}</b> · ${finalOf ? 'קרן הקו בסוף החודש' : 'קרן סופית לפי הנתונים'} <b class="num" data-amt-f>${money(finalOf ? finalOf(v) : c.final)}</b>`;
  };
  const set = (v, skip) => { cur = mRp({ rp: v }); const u = $('[data-rpunk]', box); if (u) u.remove(); paint(skip); if (onChange) onChange(cur); };
  $('[data-rg]', box).oninput = (e) => set(+e.target.value, 'rg');
  $('[data-in="r"]', box).oninput = (e) => { const n = typedPct(e.target.value); if (n !== null) set(n, 'r'); };
  $('[data-in="l"]', box).oninput = (e) => { const n = typedPct(e.target.value); if (n !== null) set(r2(100 - n), 'l'); };
  box.querySelectorAll('[data-in]').forEach(i => { i.onblur = () => paint(); });
  paint();
  return { get: () => cur, repaint: () => paint() };
}
