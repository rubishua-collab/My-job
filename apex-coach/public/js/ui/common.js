// רכיבי ממשק משותפים: פעולות מואצלות, חלונות, הודעות, ״למה זו ההמלצה?״
import { esc, toUnit, unitLabel, fmtClock } from '../engine/util.js';
import { SOURCES, TOPICS, TYPE_LABEL } from '../engine/sources.js';
import { EX, LOAD_LABEL } from '../engine/exercises.js';
import { S } from '../store.js';

export const ACT = {};
export const UI = { rerender: () => {}, tab: 'today' };
export const h = esc;

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
  const fn = ACT[el.dataset.act]; if (!fn) return;
  e.preventDefault();
  try { await fn(el, e); } catch (err) { console.error(err); toast('משהו השתבש: ' + (err.message || err)); }
});
document.addEventListener('change', async (e) => {
  const el = e.target.closest('[data-chg]'); if (!el) return;
  const fn = ACT[el.dataset.chg]; if (fn) { try { await fn(el, e); } catch (err) { console.error(err); toast('משהו השתבש'); } }
});

let sheetStack = [];
export function sheet(title, body, opt = {}) {
  const host = document.getElementById('sheets'); const th = document.getElementById('toastHost'); if (th) th.innerHTML = '';
  const bg = document.createElement('div'); bg.className = 'sheetBg';
  bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${h(title)}"><div class="sh"><h2>${h(title)}</h2><button class="iconBtn" data-act="closeSheet" aria-label="סגירה">✕</button></div><div class="sb">${body}</div></div>`;
  bg.addEventListener('click', (e) => { if (e.target === bg && !opt.modal) closeSheet(); });
  host.appendChild(bg); sheetStack.push({ bg, onClose: opt.onClose });
  if (opt.onMount) opt.onMount(bg.querySelector('.sb'));
  bg.querySelector('.sheet').focus?.();
  return bg.querySelector('.sb');
}
export function closeSheet() { const s = sheetStack.pop(); if (s) { s.bg.remove(); s.onClose && s.onClose(); } }
export function closeAllSheets() { while (sheetStack.length) closeSheet(); }
ACT.closeSheet = () => closeSheet();

let toastT = null;
export function toast(msg, opt = {}) {
  const host = document.getElementById('toastHost');
  host.innerHTML = `<div class="toast" role="status"><span class="grow">${h(msg)}</span>${opt.undo ? '<button data-act="toastUndo">בטל</button>' : ''}</div>`;
  ACT.toastUndo = async () => { host.innerHTML = ''; await opt.undo(); UI.rerender(); };
  clearTimeout(toastT); toastT = setTimeout(() => { host.innerHTML = ''; }, opt.ms || (opt.undo ? 4000 : 3000));
}

export function whyBtn(topic, label = 'למה זו ההמלצה?', extra = '') { return `<button class="why" data-act="why" data-topic="${topic}" data-extra="${h(extra)}">${h(label)}</button>`; }
ACT.why = (el) => showWhy(el.dataset.topic, el.dataset.extra);
export function showWhy(topic, extra = '') {
  const t = TOPICS[topic] || TOPICS.plan_goal;
  const first = SOURCES[t.ids[0]];
  const body = `${extra ? `<p>${h(extra)}</p>` : ''}<p>${h(first.short)}</p>
  <details><summary>המקורות והרחבה</summary>${t.ids.map((id) => srcBlock(SOURCES[id])).join('')}</details>
  <p class="tiny muted">סימון: <span class="srcType research">ממצא מחקרי</span> <span class="srcType coach">שיטה מעשית של מאמן</span> <span class="srcType app">ברירת מחדל של האפליקציה</span> <span class="srcType guideline">הנחיה מקצועית</span></p>`;
  sheet(t.title, body);
}
export function srcBlock(s) {
  return `<div class="card"><span class="srcType ${s.type}">${TYPE_LABEL[s.type]}</span>
    <h3 style="margin-top:6px">${h(s.title)}</h3>
    <div class="small">${h(s.who)}${s.year ? ' · ' + s.year : ''}${s.where ? ' · ' + h(s.where) : ''}</div>
    <div class="small"><b>אוכלוסייה:</b> ${h(s.population)} · <b>סוג ראיה:</b> ${h(s.evidence)}</div>
    <p class="small">${h(s.short)}</p>${s.url ? `<a class="small" href="${h(s.url)}" target="_blank" rel="noopener">למקור</a>` : ''}</div>`;
}

// הצגת שינויים לאישור לפני ביצוע
export function confirmChanges(title, lines, okLabel, onOk, extraHtml = '') {
  const body = `${lines.length ? `<ul>${lines.map((l) => `<li>${h(l)}</li>`).join('')}</ul>` : '<p class="muted">אין שינוי בתרגילים או בימים.</p>'}${extraHtml}
    <div class="row" style="margin-top:12px"><button class="btn pri grow" data-act="cfmOk">${h(okLabel)}</button><button class="btn grow" data-act="closeSheet">ביטול</button></div>`;
  sheet(title, body);
  ACT.cfmOk = async (el) => { el.disabled = true; await onOk(); closeSheet(); UI.rerender(); };
}

// תצוגת סט
export function units() { return S.settings.units; }
export function setText(exId, s) {
  const ex = EX[exId]; const u = units(); const U = unitLabel(u);
  if (!s) return '';
  if (ex.load === 'timed') return `${s.seconds || 0} שנ׳${s.added ? ` + ${toUnit(s.added, u)} ${U}` : ''}`;
  if (ex.load === 'bodyweight') return `${s.reps || 0} חזרות${s.added ? ` + ${toUnit(s.added, u)} ${U}` : ''}`;
  if (ex.load === 'band') return `${s.reps || 0} חזרות${s.band ? ` · ${s.band}` : ''}`;
  if (ex.load === 'assisted') return `סיוע ${toUnit(s.assist, u)} ${U} × ${s.reps || 0}`;
  return `${toUnit(s.weight, u)} ${U}${ex.load === 'perHand' ? ' ליד' : ''} × ${s.reps || 0}`;
}
export function loadHint(exId) {
  const ex = EX[exId]; const U = unitLabel(units());
  return { perHand: `${U} לכל יד (משקולת אחת)`, singleDB: `${U} — משקל המשקולת`, barbell: `${U} — כולל המוט`, machine: `${U} במכונה`, cable: `${U} בכבל`, assisted: `${U} סיוע — פחות זה קשה יותר`, bodyweight: 'משקל גוף', timed: 'שניות', band: 'גומייה' }[ex.load] || LOAD_LABEL[ex.load];
}
export function restText(sec) { return sec >= 60 ? `${fmtClock(sec)} דק׳` : `${sec} שנ׳`; }
export function showRIRTerm() { const st = S.settings.showRIR; if (st === 'always') return true; if (st === 'never') return false; return S.profile && ['intermediate', 'advanced'].includes(S.profile.experience); }
export function effortText(it) {
  if (it.timed || EX[it.exId].load === 'timed') return 'לעצור לפני שהטכניקה נפגעת';
  return `לסיים כשנשארות ${it.rirLo}–${it.rirHi} חזרות טובות${showRIRTerm() ? ` (RIR ${it.rirLo}–${it.rirHi})` : ''}`;
}
