// לשונית ״התוכנית״: השבוע, האימונים, הנפח לכל שריר, עריכה ושינוי מטרה עם תצוגה מקדימה של מה ישתנה.
import { S, planAt, today, setKV, saveProfile, previewPlan, deloadOn, volumeTargetFor, eqFor, profileAt } from '../store.js';
import { ACT, UI, h, sheet, closeSheet, whyBtn, confirmChanges, restText, toast } from './common.js';
import { EX, MUSCLES } from '../engine/exercises.js';
import { GOALS, splitLabel, templateMinutes, diffPlans, ROLE_LABEL, swapCandidates } from '../engine/plan.js';
import { DAYS_HE, addDays, weekStart, fmtDate } from '../engine/util.js';
import { startOnboarding } from './onboarding.js';

export function renderPlan() {
  const plan = planAt(today()); const p = profileAt(today());
  const nextWs = addDays(weekStart(today()), 7); const nextPlan = planAt(nextWs);
  const pending = S.profiles.find((v) => v.from > today());
  return `<h2 style="margin:4px 0 8px">התוכנית שלי</h2>
  ${pending ? `<div class="note info">מתחילת השבוע הבא (${fmtDate(pending.from)}): מטרה חדשה — ${GOALS[pending.profile.goal]}. <button class="why" data-act="showNextWeek">מה ישתנה?</button></div>` : ''}
  <div class="card"><div class="row between"><h3>${GOALS[p.goal]}${p.goal2 ? ` · ומשנית: ${GOALS[p.goal2]}` : ''}</h3><button class="btn sm" data-act="goalOpen">שינוי מטרה</button></div>
    ${plan.explanation.map((l) => `<p class="small" style="margin:4px 0">${h(l)}</p>`).join('')}
    <div class="row wrap">${whyBtn('plan_goal')}${whyBtn('split', 'למה החלוקה הזו?')}${p.goal === 'cut' ? whyBtn('cut', 'למה כוח במרכז?') : ''}</div></div>
  <div class="card"><h3>השבוע · ${splitLabel(plan.split)}</h3><div class="week">${DAYS_HE.map((d, wd) => { const t = plan.schedule[wd] != null ? plan.templates[plan.schedule[wd]] : null;
    return `<div class="d ${t ? 't' : 'rest'}"><b>${d}</b><br>${t ? `${h(t.name.split(' (')[0])}<br>${templateMinutes(t)} דק׳` : ((p.restDays || []).includes(wd) ? 'מנוחה קבועה' : 'מנוחה')}</div>`; }).join('')}</div>
    ${deloadOn(today()) ? '<p class="small">השבוע: הורדת עומס.</p>' : ''}
    <div class="row wrap" style="margin-top:8px"><button class="btn sm" data-act="editAnswers">עריכת תשובות השאלון</button><button class="btn sm" data-act="deloadOpen">שבוע הורדת עומס</button></div></div>
  ${Object.values(plan.templates).map((t) => templateCard(t, plan)).join('')}
  ${volumeCard(plan)}`;
}

function templateCard(t, plan) {
  const days = Object.entries(plan.schedule).filter(([, id]) => id === t.id).map(([wd]) => DAYS_HE[wd]);
  return `<details class="card"><summary>${h(t.name)} · ${days.join(', ')} · כ־${templateMinutes(t)} דק׳</summary>
    <p class="small muted">${t.loc === 'home' ? 'בבית' : 'בחדר כושר'} · ${t.minutes} דק׳ זמינות${t.cardioMin ? ` · מתוכן ${t.cardioMin} אירובי` : ''}. המשך כולל חימום, סטים, מנוחות ומעברים. ${whyBtn('short', 'איך מחושב?')}</p>
    ${t.items.map((it, n) => { const ex = EX[it.exId]; return `<div class="exRow"><div class="exNum">${n + 1}</div><div class="grow"><b>${h(ex.he)}</b>${it.emph ? ' <span class="pill acc">דגש</span>' : ''}${it.main ? ' <span class="pill">מרכזי</span>' : ''}
      <div class="small muted">${ROLE_LABEL[it.role] || ''} · ${MUSCLES[ex.primary]} · ${it.sets}×${it.repMin}–${it.repMax}${ex.load === 'timed' ? ' שנ׳' : ''} · מנוחה ${restText(it.rest)}${it.warmupSets ? ` · ${it.warmupSets} סטי חימום` : ''}${it.reducedFrom ? ` · ${it.reducedFrom}→${it.sets} בגלל הזמן` : ''}</div>
      <div class="row wrap"><button class="btn sm ghost" data-act="planSwap" data-t="${t.id}" data-key="${it.key}">החלפה</button><button class="btn sm ghost" data-act="planEdit" data-t="${t.id}" data-key="${it.key}">סטים וחזרות</button><button class="btn sm ghost" data-act="exInfo" data-id="${ex.id}">הדגמה</button></div></div></div>`; }).join('')}
    ${(() => { const g = {}; t.removed.filter((r) => r.exId).forEach((r) => { (g[r.why] = g[r.why] || []).push(EX[r.exId].he); }); return Object.entries(g).map(([w, l]) => `<p class="small muted">לא נכלל (${h(w)}): ${l.map(h).join(', ')}</p>`).join(''); })()}
    ${t.removed.filter((r) => !r.exId).length ? `<p class="small muted">אין תרגיל מתאים לציוד/מגבלות: ${t.removed.filter((r) => !r.exId).map((r) => ROLE_LABEL[r.role]).join(', ')}.</p>` : ''}
    ${t.emphasisCost && (t.emphasisCost.added.length || t.emphasisCost.from.length) ? `<div class="note info small"><b>מאיפה מגיע הזמן לשריר בדגש:</b> ${t.emphasisCost.added.length ? 'נוסף ' + t.emphasisCost.added.map(h).join(', ') + '. ' : ''}${t.emphasisCost.from.length ? 'על חשבון: ' + t.emphasisCost.from.map(h).join('; ') + '.' : 'בלי לוותר על תרגיל אחר.'}</div>` : ''}
  </details>`;
}

function volumeCard(plan) {
  const rows = Object.entries(plan.volume).filter(([, v]) => v.direct + v.indirect > 0 || (S.profile.emphasis || []).includes(v));
  return `<div class="card"><h3>סטים שבועיים לכל שריר</h3><p class="small muted">סטים ישירים (השריר העיקרי בתרגיל) ותרומה עקיפה (חצי סט לכל שריר משני) מוצגים בנפרד.${S.profile.goal === 'mass' ? ' הטווח הוא נקודת פתיחה — נעקוב אחרי התגובה שלך.' : ''}</p>
  <table class="vol"><thead><tr><th>שריר</th><th>ישיר</th><th>עקיף</th><th>טווח פתיחה</th><th></th></tr></thead><tbody>
  ${rows.map(([m, v]) => { const [lo, hi] = v.target; const w = Math.min(100, (v.direct / hi) * 100);
    return `<tr><td>${MUSCLES[m]}${(S.profile.emphasis || []).includes(m) ? ' ★' : ''}</td><td><b>${v.direct}</b></td><td>${v.indirect}</td><td>${lo}–${hi}</td><td><div class="bar"><u style="inset-inline-start:${(lo / hi) * 100}%;width:${100 - (lo / hi) * 100}%"></u><i style="width:${w}%"></i></div></td></tr>`; }).join('')}
  </tbody></table>${whyBtn('volume')}</div>`;
}

ACT.editAnswers = () => { startOnboarding('edit'); UI.rerender(); window.scrollTo(0, 0); };
ACT.showNextWeek = () => {
  const ws = addDays(weekStart(today()), 7); const a = planAt(today()); const b = planAt(ws);
  sheet('מה ישתנה בשבוע הבא', `<ul>${diffPlans(a, b).map((l) => `<li>${h(l)}</li>`).join('') || '<li>אין שינוי</li>'}</ul><p class="small muted">כל היסטוריית הביצועים נשמרת.</p>`);
};
ACT.goalOpen = () => {
  const p = S.profile;
  sheet('שינוי מטרה', Object.entries(GOALS).map(([k, v]) => `<button class="opt ${p.goal === k ? 'on' : ''}" data-act="goalPick" data-g="${k}"><b>${v}</b></button>`).join(''));
  ACT.goalPick = (el) => {
    const g = el.dataset.g; if (g === p.goal) return closeSheet();
    const np = { ...structuredClone(p), goal: g, goal2: p.goal2 === g ? null : p.goal2 };
    const ws = addDays(weekStart(today()), 7);
    const diff = diffPlans(planAt(ws), previewPlan(np, ws));
    closeSheet();
    confirmChanges('מה ישתנה בשבוע הבא', diff, 'לאשר — מהשבוע הבא', async () => { await saveProfile(np, ws); toast('המטרה תתחלף מהשבוע הבא. ההיסטוריה נשמרה.'); },
      `<p class="small muted">כל היסטוריית הביצועים נשמרת. השבוע הנוכחי ממשיך לפי התוכנית הקיימת.</p><button class="btn sm" data-act="goalNow" data-g="${g}">להחליף כבר מהיום</button>`);
    ACT.goalNow = async () => { await saveProfile(np, today()); closeSheet(); UI.rerender(); toast('המטרה הוחלפה מהיום'); };
  };
};
ACT.planSwap = (el) => {
  const plan = planAt(today()); const t = plan.templates[el.dataset.t]; const it = t.items.find((i) => i.key === el.dataset.key);
  const c = swapCandidates(it, S.profile, eqFor(t.loc), t.items.map((i) => i.exId)).slice(0, 8);
  sheet('החלפת ' + EX[it.exId].he, c.map((ex) => `<button class="opt" data-act="planSwapDo" data-id="${ex.id}"><b>${h(ex.he)}</b><small>${MUSCLES[ex.primary]}</small></button>`).join('') || '<p class="muted">אין חלופה מתאימה.</p>');
  ACT.planSwapDo = async (b) => {
    const ov = structuredClone(S.overrides); ov[t.id] = { ...(ov[t.id] || {}), [it.key]: b.dataset.id };
    closeSheet();
    confirmChanges('לאשר החלפה', [`${t.name}: ${EX[it.exId].he} ← ${EX[b.dataset.id].he}`, 'ההיסטוריה של כל תרגיל נשמרת בנפרד'], 'להחליף', async () => { await setKV('overrides', ov); });
  };
};
ACT.planEdit = (el) => {
  const plan = planAt(today()); const t = plan.templates[el.dataset.t]; const it = t.items.find((i) => i.key === el.dataset.key);
  const v = { sets: it.sets, repMin: it.repMin, repMax: it.repMax, rest: it.rest };
  const row = (k, l, st) => `<div class="row between" style="margin:8px 0"><b>${l}</b><div class="row"><button class="btn sm" data-act="pe±" data-k="${k}" data-d="${-st}">−</button><b id="pe_${k}" style="min-width:4ch;text-align:center">${v[k]}</b><button class="btn sm" data-act="pe±" data-k="${k}" data-d="${st}">+</button></div></div>`;
  sheet(EX[it.exId].he, `${row('sets', 'סטים', 1)}${row('repMin', 'חזרות מינימום', 1)}${row('repMax', 'חזרות מקסימום', 1)}${row('rest', 'מנוחה (שנ׳)', 15)}<p class="small muted">שינוי סטים משנה את משך האימון. נציג את המשך החדש לפני האישור.</p><button class="btn pri big" data-act="peSave">המשך</button>`);
  ACT['pe±'] = (b) => { const k = b.dataset.k; v[k] = Math.max(k === 'rest' ? 15 : 1, v[k] + Number(b.dataset.d)); if (v.repMin > v.repMax) v.repMax = v.repMin; document.getElementById('pe_' + k).textContent = v[k]; document.getElementById('pe_repMax').textContent = v.repMax; };
  ACT.peSave = () => {
    const ed = structuredClone(S.edits); ed[t.id] = { ...(ed[t.id] || {}), [it.key]: { ...v, edited: true } };
    closeSheet();
    const before = templateMinutes(t);
    confirmChanges('לאשר שינוי', [`${EX[it.exId].he}: ${it.sets}×${it.repMin}–${it.repMax} ← ${v.sets}×${v.repMin}–${v.repMax}, מנוחה ${it.rest}←${v.rest} שנ׳`, `משך האימון לפני השינוי: כ־${before} דק׳`], 'לשמור', async () => { await setKV('edits', ed); const nt = planAt(today()).templates[t.id]; toast(`נשמר. משך האימון עכשיו כ־${templateMinutes(nt)} דק׳`); });
  };
};
