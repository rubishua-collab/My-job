// ״N אימונים בשבוע ▾״: שינוי מספר האימונים והימים מתוך התוכנית הפעילה, בלי השאלון.
import { S, today, planAt, profileAt, suggestDays, lockedWeekdays, withDayCount, setWeeklyCount, db } from '../store.js';
import { ACT, UI, h, sheet, closeSheet, toast } from './common.js';
import { generatePlan, splitLabel, templateMinutes } from '../engine/plan.js';
import { DAYS_HE } from '../engine/util.js';

const countLabel = (n) => (n === 1 ? 'אימון אחד בשבוע' : `${n} אימונים בשבוע`);
export function daysBtn(n, mode) {
  return `<button class="btn sm daysBtn" data-act="daysOpen" data-mode="${mode}" aria-haspopup="dialog" aria-label="מספר האימונים בשבוע: ${n}. לשינוי">${countLabel(n)} ▾</button>`;
}

ACT.daysOpen = (el) => {
  const mode = el.dataset.mode;
  const p = mode === 'draft' ? S.draft : profileAt(today());
  const current = mode === 'draft' ? (UI.obPreview || generatePlan(p, S.settings)).trainingDays : planAt(today()).trainingDays;
  const rest = p.restDays || [];
  const locked = mode === 'draft' ? [] : lockedWeekdays();
  UI.dc = { mode, p, current, rest, locked, n: current.length, days: [...current] };
  sheet('אימונים בשבוע', '<div id="dcBody"></div>', { onMount: renderDc });
};
function renderDc() {
  const el = document.getElementById('dcBody'); if (!el) return;
  const c = UI.dc; const sel = new Set(c.days); const ok = sel.size === c.n;
  let preview = '';
  if (ok) {
    const pl = generatePlan(withDayCount(c.p, c.n, c.days), S.settings, { overrides: S.overrides, edits: S.edits });
    preview = `<div class="card" id="dcPreview"><b>${splitLabel(pl.split)}</b>${pl.trainingDays.map((d) => { const t = pl.templates[pl.schedule[d]]; return `<div class="small">${DAYS_HE[d]}: ${h(t.name.split(' (')[0])} · ${t.items.length} תרגילים · כ־${templateMinutes(t)} דק׳</div>`; }).join('')}
      <p class="tiny muted" style="margin:6px 0 0">${h(pl.splitWhy)}</p></div>`;
  }
  el.innerHTML = `<p class="muted small">כמה אימונים בשבוע?</p>
    <div class="chips">${[1, 2, 3, 4, 5, 6].map((n) => `<button class="chip ${n === c.n ? 'on' : ''}" data-act="dcN" data-n="${n}" aria-pressed="${n === c.n}">${n}</button>`).join('')}</div>
    <p class="muted small" style="margin-top:14px">באילו ימים? לחיצה על יום מוסיפה או מורידה אותו.</p>
    <div class="dcDays">${DAYS_HE.map((d, wd) => {
      const isRest = c.rest.includes(wd); const isLocked = c.locked.includes(wd); const on = sel.has(wd);
      const tag = isRest ? 'מנוחה קבועה' : isLocked ? 'בוצע השבוע' : on ? (c.current.includes(wd) ? 'קבוע' : 'חדש') : 'פנוי';
      return `<button class="opt ${on ? 'on' : ''}" data-act="dcDay" data-wd="${wd}" ${isRest || isLocked ? 'disabled' : ''} aria-pressed="${on}"><b>${DAYS_HE[wd]}</b><small>${tag}</small></button>`; }).join('')}</div>
    <p class="small" id="dcStatus" style="margin:8px 0">${ok ? `${c.n} ימים נבחרו.` : sel.size < c.n ? `צריך לבחור עוד ${c.n - sel.size} ${c.n - sel.size === 1 ? 'יום' : 'ימים'}.` : `צריך להוריד ${sel.size - c.n} ${sel.size - c.n === 1 ? 'יום' : 'ימים'}.`}</p>
    ${c.locked.length ? '<p class="tiny muted">אימון שכבר הושלם השבוע נספר כחלק מהאימונים ונשאר כמו שהוא. רק אימונים שעוד לא התחלת מתעדכנים.</p>' : ''}
    ${preview}
    <button class="btn pri big" data-act="dcSave" ${ok ? '' : 'disabled'}>שמור</button>
    <p class="tiny muted" style="margin-top:6px">${c.mode === 'draft' ? 'השינוי ייכנס לתוכנית כשתשמור את השאלון.' : 'הבחירה נשמרת מהשבוע הזה והלאה. ההיסטוריה, המשקלים והחזרות נשמרים.'}</p>`;
}
ACT.dcN = (b) => { const c = UI.dc; c.n = Number(b.dataset.n); c.days = suggestDays(c.n, c.current, c.rest, c.locked); renderDc(); };
ACT.dcDay = (b) => { const c = UI.dc; const wd = Number(b.dataset.wd); c.days = c.days.includes(wd) ? c.days.filter((x) => x !== wd) : [...c.days, wd].sort((a, x) => a - x); renderDc(); };
ACT.dcSave = async (b) => {
  const c = UI.dc; b.disabled = true;
  if (c.mode === 'draft') {
    UI.obPrevPreview = UI.obPreview;
    S.draft = withDayCount(c.p, c.n, c.days);
    await db.kvSet('draft', { profile: S.draft, step: UI.obStep, mode: UI.obMode });
  } else await setWeeklyCount(c.n, c.days);
  closeSheet(); UI.rerender(); toast(`נשמר: ${countLabel(c.n)}`);
};
