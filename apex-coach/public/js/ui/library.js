// ספריית התרגילים: חיפוש בעברית ובאנגלית, סינון, הדגמה מונפשת ודגשי ביצוע, והיסטוריה לכל תרגיל.
import { S, exposures, setKV, saveProfile, today } from '../store.js';
import { ACT, UI, h, sheet, whyBtn, setText, toast } from './common.js';
import { EX, MUSCLES, EQUIPMENT, GROUP_LABELS, searchExercises, exLocation, LOAD_LABEL } from '../engine/exercises.js';
import { fmtDate } from '../engine/util.js';
import { demoHTML, mountDemos } from './anim.js';

const LEVEL = { 1: 'מתחילים', 2: 'בינוני', 3: 'מתקדמים' };
export function renderLibrary() {
  const f = UI.libF || (UI.libF = { q: '', group: '', equip: '', level: '', loc: '' });
  const list = searchExercises(f.q, f);
  return `<h2 style="margin:4px 0 8px">ספריית תרגילים</h2>
  <input type="search" placeholder="חיפוש: סקוואט, squat, חזה…" value="${h(f.q)}" data-chg="libQ" aria-label="חיפוש תרגיל">
  <div class="split2" style="margin-top:8px">
    ${sel('group', 'כל השרירים', GROUP_LABELS, f.group)}${sel('equip', 'כל הציוד', { none: 'בלי ציוד', ...EQUIPMENT }, f.equip)}
    ${sel('level', 'כל הרמות', LEVEL, f.level)}${sel('loc', 'כל מקום', { home: 'אפשרי בבית', gym: 'חדר כושר' }, f.loc)}
  </div>
  <p class="small muted">${list.length} תרגילים</p>
  <div class="card">${list.map((e) => `<button class="opt" data-act="exInfo" data-id="${e.id}" style="margin:6px 0"><b>${h(e.he)}</b><small>${h(e.en)} · ${MUSCLES[e.primary]} · ${e.equip.length ? e.equip.map((q) => EQUIPMENT[q]).join(', ') : 'בלי ציוד'} · ${LEVEL[e.level]}</small></button>`).join('') || '<p class="muted">לא נמצאו תרגילים. אפשר לנקות את הסינון.</p>'}</div>`;
}
function sel(k, all, opts, v) { return `<select data-chg="libSel" data-k="${k}" aria-label="${all}"><option value="">${all}</option>${Object.entries(opts).map(([a, b]) => `<option value="${a}" ${v === a ? 'selected' : ''}>${h(b)}</option>`).join('')}</select>`; }
ACT.libQ = (el) => { UI.libF.q = el.value; UI.rerender(); const i = document.querySelector('[data-chg=libQ]'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } };
ACT.libSel = (el) => { UI.libF[el.dataset.k] = el.value; UI.rerender(); };
// חיפוש מגיב תוך כדי הקלדה
document.addEventListener('input', (e) => { if (e.target.matches('[data-chg=libQ]')) ACT.libQ(e.target); });

export function showExercise(id) {
  const ex = EX[id]; const exps = exposures(id).slice(0, 6); const p = S.profile || {};
  const liked = (p.likes || []).includes(id); const avoid = (p.dislikes || []).includes(id);
  const pain = exps[0] && exps[0].sets.some((s) => s.pain) && !(S.painCleared[id] >= exps[0].date);
  const body = `${demoHTML(id)}
    <p class="tiny muted">הדגמה מקורית · אפשר לעצור, להאט ולגרור לכל נקודה בתנועה. השריר העיקרי מודגש. סטטוס בדיקה מקצועית: ${h(ex.review)}.</p>
    <div class="row wrap"><span class="pill acc">שריר עיקרי: ${MUSCLES[ex.primary]}</span>${ex.secondary.map((m) => `<span class="pill">${MUSCLES[m]}</span>`).join('')}<span class="pill">${LOAD_LABEL[ex.load]}</span><span class="pill">${exLocation(ex) === 'home' ? 'אפשרי בבית' : 'חדר כושר'}</span></div>
    <div class="card"><h3>תנוחת מוצא</h3><p>${h(ex.setup)}</p><h3>דגשי ביצוע</h3><ol>${ex.cues.map((c) => `<li>${h(c)}</li>`).join('')}</ol>
      <h3>טעות נפוצה</h3><p>${h(ex.mistake)}</p><h3>איך מתקנים</h3><p>${h(ex.fix)}</p>${whyBtn('technique', 'מקור ההדרכה')}</div>
    ${ex.load === 'perHand' ? '<div class="note info">בתרגיל הזה מזינים את המשקל של משקולת אחת (לכל יד).</div>' : ''}
    ${ex.load === 'assisted' ? '<div class="note info">במכשיר מתח בסיוע מזינים את כמות הסיוע. ירידה בסיוע פירושה שאתה מרים יותר ממשקל הגוף — זו התקדמות.</div>' : ''}
    ${pain ? `<div class="note bad">סימנת כאב חדש בתרגיל הזה ב־${fmtDate(exps[0].date)}. ההמלצות עצורות. <button class="btn sm" data-act="painClear" data-id="${id}">הכאב חלף — לחזור להמלצות</button></div>` : ''}
    <div class="card"><h3>ההיסטוריה שלי בתרגיל</h3>${exps.length ? exps.map((e) => `<div class="small" style="margin:4px 0"><b>${fmtDate(e.date)}:</b> ${e.all.map((s) => (s.type === 'warmup' ? 'חימום ' : '') + setText(id, s)).join(' · ')}</div>`).join('') : '<p class="small muted">עוד לא בוצע.</p>'}</div>
    ${S.profile ? `<div class="row wrap"><button class="btn sm ${liked ? 'on' : ''}" data-act="exLike" data-id="${id}" data-v="like">❤ ${liked ? 'אהוב' : 'להוסיף לאהובים'}</button><button class="btn sm ${avoid ? 'on' : ''}" data-act="exLike" data-id="${id}" data-v="avoid">✕ ${avoid ? 'נמנע' : 'להימנע ממנו'}</button></div>` : ''}`;
  sheet(ex.he, body, { onMount: (el) => mountDemos(el) });
}
ACT.exInfo = (el) => showExercise(el.dataset.id);
ACT.painClear = async (el) => { await setKV('painCleared', { ...S.painCleared, [el.dataset.id]: today() }); document.querySelector('.sheetBg:last-child [data-act=closeSheet]').click(); showExercise(el.dataset.id); };
ACT.exLike = async (el) => {
  const p = structuredClone(S.profile); const id = el.dataset.id;
  p.likes = (p.likes || []).filter((x) => x !== id); p.dislikes = (p.dislikes || []).filter((x) => x !== id);
  const wasLike = (S.profile.likes || []).includes(id); const wasAvoid = (S.profile.dislikes || []).includes(id);
  if (el.dataset.v === 'like' && !wasLike) p.likes.push(id);
  if (el.dataset.v === 'avoid' && !wasAvoid) p.dislikes.push(id);
  await saveProfile(p, today());
  document.querySelector('.sheetBg:last-child [data-act=closeSheet]').click(); showExercise(id);
  toast('ההעדפה נשמרה. התוכנית מתעדכנת מהיום.');
};
