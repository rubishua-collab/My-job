// "היום שלי": סיכום, שקילת בוקר, שלוש פעולות, הארוחות עם תכננתי / אכלתי / ערוך כמות
import { route, go } from '../app.js';
import { D, refresh, profile, baseProfile, planOn, today, food, foodOf, targetOn, slots, entriesOn, dayDoc, dayTotals, recentComps, waterGoalMl, CUP_ML, chefLib, chefById, likedFoods, chefOnly, chefPending } from '../data.js';
import { TRAIN_BONUS, SLOT_ORDER } from '/shared/nutrition.js';
import { save, del, get } from '../api.js';
import { $, $$, esc, n0, n1, kg, toast, openSheet, meter, on, confirmSheet } from '../ui.js';
import { nutrients, qtyText, unitsFor, STATE, isVegFruit } from '/shared/foods.js';
import { prepInfo } from '/shared/yields.js';
import { chefDay, chefOptions, suggestMeals, budgetForSlot, planDay, nextSlot, swapItem, swapCandidates, familyContext, PLANNER_SOURCES, SWAP_LABEL, sizeMeal, swapChoices, applySwap, substituteFood, famGroup, otherMeal, recipeContext, requiredGroups, mainBlockers, eatingProfileOf, dailyRuleGroups, DIETS } from '/shared/planner.js';
import { COMPONENTS, componentsInText } from '/shared/catalog.js';
import { dayBudget, afterMeal, isSuggestion, isReserved } from '/shared/daybook.js';
import { addDays, dmy, hebDay, israelMinutes, savedAt } from '/shared/dates.js';
import { GOALS } from '/shared/nutrition.js';
import { openFoodPicker, openFoodDetail } from './food.js';
import { openWeightSheet } from './weight.js';
import { openEatingProfile } from './eating.js';
import { recipeFor, recipeHtml } from '../recipe-view.js';
import { compOf } from '/shared/recipe.js';
import { chefView } from '/shared/chef.js';
import { kosherBadge, KOSHER_FILTERS, kosherMatch, FISH_CHOICES } from '/shared/kosher.js';

let curDate = null;

route('today', async (el, [d]) => {
  curDate = d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : today();
  await draw();
});

export async function draw() {
  const { freshView } = await import('../app.js');
  if (((location.hash || '').replace(/^#\/?/, '') || 'today').split('/')[0] !== 'today') return; // המשתמש כבר עבר למסך אחר
  const el = freshView();
  const date = curDate; const isToday = date === today();
  const tgt = targetOn(date); const tot = dayTotals(date); const day = dayDoc(date);
  const w = D.state.weights.find(x => x.date === date);
  const p = profile(date);
  el.innerHTML = `<div class="stack">
    <div class="top"><div><h1>${isToday ? 'היום שלי' : hebDay(date)}</h1><div class="sub">${hebDay(date)} · ${dmy(date)}</div></div>
      <div class="daynav"><button class="iconbtn" data-day="-1" aria-label="יום קודם">›</button>${isToday ? '' : '<button class="btn xs plain" data-day="0">היום</button>'}<button class="iconbtn" data-day="1" aria-label="יום הבא" ${date >= addDays(today(), 7) ? 'disabled' : ''}>‹</button></div></div>
    ${tgt ? `<div class="card sum">${remainHtml(date)}${meter('קלוריות', tot.eaten.kcal, tot.planned.kcal, tgt.kcal, 'קק״ל')}${meter('חלבון', tot.eaten.protein, tot.planned.protein, tgt.protein, 'ג׳')}
      ${tgt.carbs && tgt.fat ? `<div class="grid2 minis">${meter('פחמימות', tot.eaten.carbs, tot.planned.carbs, tgt.carbs, 'ג׳')}${meter('שומן', tot.eaten.fat, tot.planned.fat, tgt.fat, 'ג׳')}</div>` : ''}
      <div class="tiny muted">נספר רק מה שסימנת "אכלתי". סיבים: ${n0(tot.eaten.fiber)} ג׳ · ירקות ופירות: ${n0(tot.eaten.vf)} ג׳${tgt.train ? ` · כולל תוספת יום אימון ${tgt.train} קק״ל` : ''}</div>
      <label class="row small" style="gap:8px;margin-top:8px;cursor:pointer"><input type="checkbox" id="train" style="width:22px;height:22px" ${day.train ? 'checked' : ''}> היום יום אימון כוח (+${TRAIN_BONUS} קק״ל, כפחמימה)</label></div>`
      : `<div class="note warn">אין עדיין יעד יומי לתאריך הזה. <a href="#/targets/new">לחישוב היעדים</a></div>`}
    ${isToday || date < today() ? `<button class="btn block ${w ? 'soft' : 'xl'}" data-weigh>${w ? `⚖️ שקילת בוקר: <span class="num">${kg(w.kg)}</span> ק״ג · עריכה` : '⚖️ רשום שקילת בוקר'}</button>` : ''}
    ${(() => { const pl = planOn(date); return `<div class="card tight row between"><div class="small"><b>${esc(pl ? GOALS[pl.goal] : GOALS[profile(date)?.goal] || '')}</b>${pl ? ` · מ-${dmy(pl.startDate)}` : ''}${(D.state.plans || []).some(x => x.startDate > date) ? ' · <span class="pill">יש תוכנית עתידית</span>' : ''}</div><a class="btn xs soft" href="#/plan-change">🎯 שינוי מטרה ותוכנית</a></div>`; })()}
    <div class="actions3">
      <button class="btn xl" data-act="self"><span class="ic">🔍</span><span class="t">אבחר בעצמי<small>מהמאגר, מועדפים, מתכונים</small></span></button>
      <button class="btn xl soft" data-act="day"><span class="ic">🗓️</span><span class="t">בנה לי יום שלם<small>ממלא רק משבצות פנויות; מה שאכלת ושמרת נשאר</small></span></button>
      <button class="btn xl soft" data-act="next"><span class="ic">✨</span><span class="t">הצע לי את הארוחה הבאה<small>לפי מה שנשאר לך היום</small></span></button>
    </div>
    <button class="btn block plain" data-act="eating">🍽️ בנה מחדש את פרופיל האכילה שלי<small style="display:block;font-weight:400" class="muted">${esc(eatingSummary(date))}</small></button>
    ${mealCountHtml(date)}
    ${slots(date).map(s => mealCard(s, date, day)).join('')}
    ${waterCard(date, day)}
    <label class="card tight row" style="gap:12px;cursor:pointer"><input type="checkbox" id="complete" style="width:26px;height:26px" ${day.complete ? 'checked' : ''}><span class="grow"><b>תיעדתי את כל מה שאכלתי היום</b><br><span class="tiny muted">רק ימים מסומנים נכנסים לממוצע האכילה השבועי. יום לא מסומן לא נחשב כ"אפס".</span></span></label>
    <div class="grid2"><button class="btn" data-pdf="share">📤 שלח PDF בוואטסאפ</button><button class="btn plain" data-pdf="save">⬇ שמור PDF</button></div><div class="small muted" id="pdfmsg"></div>
  </div>`;
  bind(el, date);
}

/** מים: כוסות ליום (כמו ביומן הקודם). גודל הכוס והיעד — בפרופיל */
function waterCard(date, day) {
  const p = profile(date) || {}; const cup = +p.cupMl || CUP_ML; const n = day.cups || 0;
  const w = [...D.state.weights].filter(x => x.date <= date).pop()?.kg; const goal = waterGoalMl(p, w);
  return `<section class="card tight water"><div class="row between"><b>💧 מים</b><button class="btn xs plain" data-wset>הגדרות</button></div>
    <div class="row" style="gap:12px;margin-top:6px"><button class="cupbtn" data-cup="-1" aria-label="הורד כוס">−</button><div><b class="num" style="font-size:22px">${n}</b> <span class="small muted">כוסות</span></div><button class="cupbtn" data-cup="1" aria-label="הוסף כוס">+</button>
    <span class="small muted num">${(n * cup / 1000).toFixed(2)} מתוך ${(goal / 1000).toFixed(goal % 1000 ? 1 : 0)} ליטר</span></div></section>`;
}
function mealCard(s, date, day) {
  const es = entriesOn(date).filter(e => e.meal === s.id);
  const locked = (day.locked || []).includes(s.id);
  const t = es.reduce((a, e) => { const n = nutrients(foodOf(e), e.grams); a.k += n.kcal; a.p += n.protein; if (e.status === 'eaten') { a.ek += n.kcal; } return a; }, { k: 0, p: 0, ek: 0 });
  const allEaten = es.length && es.every(e => e.status === 'eaten');
  return `<section class="card meal" data-meal="${s.id}">
    <div class="mh"><div class="t"><b>${esc(s.label)}</b><div>${s.time}${es.length ? ` · <span class="num">${n0(t.k)}</span> קק״ל · <span class="num">${n0(t.p)}</span> ג׳ חלבון` : ''}${allEaten ? ' · נאכל' : ''}</div></div>
      <button class="lock ${locked ? 'on' : ''}" data-lock aria-pressed="${locked}" title="נעילה: הארוחה לא תוחלף בבניית יום">${locked ? '🔒 נעול' : '🔓'}</button></div>
    ${es.length ? `<ul class="items">${es.map(itemRow).join('')}</ul>${mealRecipeHtml(es, s.id, date, day)}` : '<div class="empty">עוד לא נבחר כלום.</div>'}
    <div class="mf">${es.some(isSuggestion) ? '<button class="btn xs soft" data-mact="replace">↔ החלף בארוחה שבחרתי</button>' : ''}${es.length ? `<button class="btn xs plain" data-mact="planned">תכננתי</button><button class="btn xs" data-mact="eaten">אכלתי</button><button class="btn xs plain" data-mact="edit">ערוך כמות</button>` : ''}
      <button class="btn xs soft" data-mact="add">+ הוסף</button><button class="btn xs soft" data-mact="suggest">✨ הצע</button>${es.length ? '<button class="btn xs plain" data-mact="fixed" aria-label="שמור כארוחה קבועה">☆ קבועה</button>' : ''}</div></section>`;
}
/** "איך מכינים?" לארוחה ביומן — נבנה מהפריטים שבאמת בה, עם מספר המנות וההערות שנשמרו ליום */
function mealRecipeHtml(es, slot, date, day) {
  const saved = day.recipes?.[slot] || {};
  const items = [...es].sort((a, b) => (a.order || 0) - (b.order || 0)).map(e => ({ comp: e.comp, foodId: e.foodId, grams: e.grams, unit: e.unit, qty: e.qty, label: e.label, _f: foodOf(e) }));
  const tid = es.find(e => e.recipe)?.recipe || null;
  const r = chefRecipeOr(tid, items, saved.servings || 1) || recipeFor(items, { templateId: tid, servings: saved.servings || 1, homeRecipes: D.state.recipes || [], source: es.every(e => e.source === 'eatout') ? 'eatout' : null });
  return `<div class="mrec">${recipeHtml(r, `${date}|${slot}`, { editable: true, notes: saved.notes || '', slot })}</div>`;
}
/** מתכון שף לפי הכמויות שבצלחת; אם הוחלף מצרך — מתכון שנבנה מהפריטים, עם הקישור למקור */
function chefRecipeOr(tid, items, servings) {
  if (!tid?.startsWith('chef:')) return null;
  const rc = chefById(tid.slice(5)); if (!rc) return null;
  const v = chefView(rc, items, { servings, foods: D.foods });
  if (v) return v;
  const g = recipeFor(items, { servings, homeRecipes: D.state.recipes || [] });
  return { ...g, source: rc.source, chefChanged: rc.name };
}
// כמה לשקול לפני הבישול (הנחיה בלבד — הערכים נשארים לפי המשקל המוכן)
const prepOf = (f, grams, name = '') => prepInfo(f, grams, name);
const prepHtml = (p, cls = 'prep') => p ? `<small class="${cls} ${p.kind}" data-prep>${esc(p.text)}</small>` : '';
function itemRow(e) {
  const f = foodOf(e); const n = nutrients(f, e.grams);
  const planned = e.status === 'eaten' && e.plannedGrams && Math.abs(e.plannedGrams - e.grams) > 0.5 ? ` · תוכנן ${n0(e.plannedGrams)} ג׳` : '';
  return `<li class="item" data-entry="${e.id}"><div class="nm"><b>${esc(e.label || COMPONENTS[e.comp]?.name || f.n)}</b><small>${esc(qtyText(f, e.grams, e.unit, e.qty))}${f.st ? ' · ' + esc(STATE[f.st].short) : ''}${planned}</small>${prepHtml(prepOf(f, e.grams, `${e.label || ''} ${COMPONENTS[e.comp]?.name || ''}`))}</div>
    <div class="kc"><b class="num">${n0(n.kcal)}</b> קק״ל<br><span class="num">${n1(n.protein)}</span> ג׳ חלבון</div><span class="st ${e.status === 'eaten' ? 'eaten' : isSuggestion(e) ? 'planned sugg' : 'planned saved'}">${e.status === 'eaten' ? 'אכלתי' : isSuggestion(e) ? 'הצעה' : 'שמור להמשך'}</span></li>`;
}

function bind(el, date) {
  const redraw = async () => { await refresh(); draw(); };
  // שינוי ביומן (אכלתי, כמות, מחיקה, תוספת, ביטול) → ההצעות הפתוחות להמשך מתעדכנות לפי היתרה, ואז ציור מחדש
  const after = async () => { await syncOpenSuggestions(date); draw(); };
  on(el, '[data-day]', 'click', (e, b) => { const d = +b.dataset.day; go(d === 0 ? '#/today' : '#/today/' + addDays(date, d)); });
  on(el, '[data-weigh]', 'click', () => openWeightSheet({ date, onSaved: redraw }));
  $('#train', el)?.addEventListener('change', async e => { await save('PUT', '/api/days/' + date, { train: e.target.checked }); await redraw(); toast(e.target.checked ? `יום אימון: היעד עלה ב-${TRAIN_BONUS} קק״ל` : 'הסימון הוסר'); });
  on(el, '[data-cup]', 'click', async (e, b) => { const n = Math.max(0, (dayDoc(date).cups || 0) + +b.dataset.cup); await save('PUT', '/api/days/' + date, { cups: n }); await redraw(); });
  on(el, '[data-wset]', 'click', () => openWaterSettings(date, redraw));
  on(el, '[data-pdf]', 'click', async (e, b) => { const { sendDayPdf } = await import('./pdf.js'); sendDayPdf(date, b.dataset.pdf, $('#pdfmsg', el)); });
  $('#complete', el).addEventListener('change', async e => { await save('PUT', '/api/days/' + date, { complete: e.target.checked }); await refresh(); toast(e.target.checked ? 'היום סומן כמתועד במלואו' : 'הסימון הוסר'); });
  on(el, '[data-mc]', 'click', async (e, b) => { if (await changeMealCount(date, +b.dataset.mc)) { await redraw(); $(`[data-mc="${b.dataset.mc}"]`, el)?.focus(); } });
  on(el, '[data-act]', 'click', (e, b) => {
    const a = b.dataset.act;
    if (a === 'self') openFoodPicker({ date, meal: nextSlot(profile(date), entriesOn(date), date === today() ? israelMinutes() : 0) || slots(date)[0].id, onAdded: after });
    if (a === 'day') openPlanDay(date, () => draw());
    if (a === 'eating') openEatingProfile({ date, onSaved: () => draw() });
    if (a === 'next') { const s = nextSlot(profile(date), entriesOn(date), date === today() ? israelMinutes() : 0); if (!s) return toast('אין משבצת פנויה — כל הארוחות נאכלו או נשמרו. אפשר לבחור משבצת ב"הצע" שבכרטיס'); openSuggest(date, s, after); }
  });
  on(el, '[data-lock]', 'click', async (e, b) => {
    const slot = b.closest('[data-meal]').dataset.meal; const d = dayDoc(date); const set = new Set(d.locked || []);
    set.has(slot) ? set.delete(slot) : set.add(slot);
    await save('PUT', '/api/days/' + date, { locked: [...set] }); await redraw();
  });
  on(el, '[data-mact]', 'click', async (e, b) => {
    const slot = b.closest('[data-meal]').dataset.meal; const es = entriesOn(date).filter(x => x.meal === slot); const a = b.dataset.mact;
    if (a === 'add') return openFoodPicker({ date, meal: slot, onAdded: after });
    if (a === 'suggest') return openSuggest(date, slot, after);
    if (a === 'replace') {
      // אכלתי משהו אחר במקום ההצעה: מה שתבחר נכנס למשבצת, וההצעה הפתוחה שהייתה בה יוצאת
      const old = es.filter(isSuggestion).map(x => x.id);
      return openFoodPicker({ date, meal: slot, title: 'החלף בארוחה שבחרתי', onAdded: async () => { for (const id of old) if (D.state.entries.some(x => x.id === id && isSuggestion(x))) await del('/api/entries/' + id); await refresh(); toast('ההצעה הוחלפה בארוחה שבחרת'); await after(); } });
    }
    if (a === 'planned') { for (const x of es.filter(x => x.status === 'eaten')) await save('PUT', '/api/entries/' + x.id, { status: 'planned' }); await refresh(); await after(); return toast('סומן כמתוכנן — לא נספר כנאכל'); }
    if (a === 'eaten') return openEaten(date, slot, after);
    if (a === 'edit') return openEditAmounts(date, slot, after);
    if (a === 'fixed') {
      const name = prompt('שם לארוחה הקבועה', slots(date).find(s => s.id === slot)?.label || ''); if (!name) return;
      await save('PUT', '/api/fixed-meals', { name, items: es.map(x => ({ foodId: x.foodId, grams: x.status === 'eaten' ? x.grams : (x.plannedGrams || x.grams), unit: x.unit, qty: x.qty, comp: x.comp, ...(x.snapshot?.src === 'manual' ? { manual: { name: x.snapshot.n, k: x.snapshot.k, p: x.snapshot.p, c: x.snapshot.c, f: x.snapshot.f, per: x.snapshot.pp ? 'portion' : '100g', unitName: x.snapshot.u?.[0]?.[0], unitGrams: x.snapshot.pp ? null : x.snapshot.u?.[0]?.[1] } } : {}) })) });
      await refresh(); toast('נשמרה ארוחה קבועה');
    }
  });
  on(el, '[data-rsv]', 'click', async (e, b) => {
    const [slot, d] = b.dataset.rsv.split('|'); const cur = dayDoc(date).recipes?.[slot]?.servings || 1; const n = Math.max(1, Math.min(12, cur + +d));
    if (n === cur) return;
    await save('PUT', '/api/days/' + date, { recipes: { [slot]: { servings: n } } }); await refresh(); draw();
    $(`[data-meal="${slot}"] [data-rsv="${slot}|${d}"]`)?.focus(); toast(`המתכון עודכן ל-${n} ${n === 1 ? 'מנה' : 'מנות'}`);
  });
  on(el, '[data-rnsave]', 'click', async (e, b) => {
    const slot = b.dataset.rnsave; const t = $(`[data-rnotes="${slot}"]`, el);
    await save('PUT', '/api/days/' + date, { recipes: { [slot]: { notes: t.value } } }); await refresh(); toast('ההערות נשמרו');
  });
  on(el, '[data-entry]', 'click', (e, li) => openItem(D.state.entries.find(x => x.id === li.dataset.entry), after));
}

// ---- מה נשאר לי היום (חישוב אחד למסך כולו: shared/daybook.js) ----
const MAC = [['kcal', 'קלוריות', 'קק״ל'], ['protein', 'חלבון', 'ג׳'], ['carbs', 'פחמימות', 'ג׳'], ['fat', 'שומן', 'ג׳']];
export const budgetOn = date => dayBudget({ target: targetOn(date), entries: entriesOn(date), foods: D.foods });
function remainHtml(date) {
  const b = budgetOn(date); const rows = MAC.filter(([k]) => b.target[k] != null && b.target[k] > 0);
  const cell = (v, k) => `<span class="num">${n0(v)}</span>`;
  return `<div class="remain" id="remain"><h2 class="h3" style="font-size:16px;margin:0 0 6px">מה נשאר לי היום</h2>
    <table class="rt"><thead><tr><th></th><th>יעד</th><th>נאכל</th><th>נשאר לאכול</th>${b.hasReserved ? '<th>משוריין</th><th>פנוי להצעות</th>' : ''}</tr></thead><tbody>
    ${rows.map(([k, l, u]) => `<tr data-row="${k}"><th scope="row">${l}</th><td>${cell(b.target[k])}</td><td>${cell(b.eaten[k])}</td>
      <td data-rem="${k}" data-v="${Math.round(b.remain[k])}">${b.over[k] > 0.5 ? `<b class="over">חריגה ${cell(b.over[k])}</b>` : `<b>${cell(b.remain[k])}</b>`}</td>
      ${b.hasReserved ? `<td data-res="${k}" data-v="${Math.round(b.reserved[k])}">${cell(b.reserved[k])}</td><td data-free="${k}" data-v="${Math.round(b.free[k])}">${b.free[k] < -0.5 ? `<span class="over">−${cell(-b.free[k])}</span>` : cell(b.free[k])}</td>` : ''}</tr>`).join('')}
    </tbody></table>
    <div class="tiny muted">נשאר לאכול = יעד פחות מה שסימנת "אכלתי"${b.hasReserved ? '. פנוי להצעות = נשאר לאכול פחות ארוחות ששמרת להמשך' : ''}.</div></div>`;
}
/** ההצעות הפתוחות (לא נאכלו, לא ננעלו, לא נבחרו ידנית) מקבלות כמויות לפי היתרה העדכנית — אותו מתכון, כמויות חדשות */
export async function syncOpenSuggestions(date) {
  const p = profile(date); const tgt = targetOn(date); if (!tgt || !p) return refresh();
  const locked = new Set(dayDoc(date).locked || []); let changed = false;
  for (const s of slots(date)) {
    const items = entriesOn(date).filter(e => e.meal === s.id);
    if (!items.length || locked.has(s.id) || !items.every(isSuggestion) || items.some(e => !COMPONENTS[e.comp])) continue;
    const keys = [...new Set(items.map(e => e.comp))]; if (keys.length !== items.length) continue;
    const b = budgetForSlot({ profile: p, target: tgt, entries: entriesOn(date), foods: D.foods, slot: s.id });
    const sized = sizeMeal(keys, b, D.foods);
    for (const it of sized) {
      const e = items.find(x => x.comp === it.comp);
      if (e && Math.abs(it.grams - e.grams) > Math.max(2, e.grams * 0.03)) { await save('PUT', '/api/entries/' + e.id, { grams: it.grams, unit: it.unit, qty: it.qty }, { quiet: true }); changed = true; }
    }
  }
  await refresh();
  return changed;
}

function openWaterSettings(date, done) {
  const p = profile(date) || {}; const w = [...D.state.weights].filter(x => x.date <= date).pop()?.kg;
  const s = openSheet({ title: 'מים — הגדרות', body: `<label class="field"><span>גודל כוס (מ״ל)</span><input class="in" id="wcup" inputmode="numeric" value="${+p.cupMl || CUP_ML}"></label>
    <label class="field"><span>יעד יומי (מ״ל)</span><input class="in" id="wgoal" inputmode="numeric" value="${waterGoalMl(p, w)}"></label>
    <p class="tiny muted">ברירת המחדל: 33 מ״ל לכל ק״ג משקל, ולפחות 2 ליטר. ביום חם או ביום אימון כדאי יותר.</p>`, foot: '<button class="btn" data-ok>שמור</button>' });
  on(s.el, '[data-ok]', 'click', async () => {
    const cup = +$('#wcup', s.el).value, goal = +$('#wgoal', s.el).value;
    if (!(cup >= 50 && cup <= 1500) || !(goal >= 500 && goal <= 10000)) return toast('ערכים לא סבירים');
    await save('PUT', '/api/profile', { profile: { ...D.state.profile, cupMl: cup, waterGoalMl: goal } }); s.close(); toast('נשמר'); done();
  });
}

/** "אכלתי": אישור הכמות שנאכלה בפועל לכל פריט (ברירת מחדל: מה שתוכנן) */
function openEaten(date, slot, done) {
  const es = entriesOn(date).filter(x => x.meal === slot);
  const s = openSheet({ title: 'אכלתי — כמה בפועל?', body: `<p class="small muted">אם אכלת פחות או יותר ממה שתכננת, תקן כאן. נספר רק מה שתאשר.</p>
    <ul class="list">${es.map(x => { const f = foodOf(x); return `<li class="li"><div class="m"><b>${esc(COMPONENTS[x.comp]?.name || f.n)}</b><small>תוכנן: ${esc(qtyText(f, x.plannedGrams || x.grams, x.unit, x.qty))}</small></div><input class="in" style="width:96px" data-eg="${x.id}" inputmode="decimal" value="${n0(x.status === 'eaten' ? x.grams : (x.plannedGrams || x.grams))}" aria-label="גרמים שנאכלו"><span class="small">ג׳</span></li>`; }).join('')}</ul><div id="eatp" class="note ok"></div>`,
    foot: '<button class="btn" data-ok>אישור — אכלתי</button>' });
  const upd = () => { let k = 0, p = 0; $$('[data-eg]', s.el).forEach(i => { const x = es.find(y => y.id === i.dataset.eg); const g = +i.value.replace(',', '.') || 0; const n = nutrients(foodOf(x), g); k += n.kcal; p += n.protein; const pe = $(`[data-prepfor="${x.id}"]`, s.el); if (pe) pe.innerHTML = prepHtml(prepOf(foodOf(x), g, `${x.label || ''} ${COMPONENTS[x.comp]?.name || ''}`)); }); $('#eatp', s.el).innerHTML = `ייספר: <b>${n0(k)}</b> קק״ל · <b>${n1(p)}</b> ג׳ חלבון`; };
  s.el.addEventListener('input', upd); upd();
  on(s.el, '[data-ok]', 'click', async () => {
    for (const i of $$('[data-eg]', s.el)) { const g = +i.value.replace(',', '.'); if (g > 0) await save('PUT', '/api/entries/' + i.dataset.eg, { status: 'eaten', eatenGrams: g }); else await del('/api/entries/' + i.dataset.eg); }
    await refresh(); s.close(); toast('נרשם. היתרה וההצעה הבאה עודכנו'); done();
  });
}
function openEditAmounts(date, slot, done) {
  const es = entriesOn(date).filter(x => x.meal === slot);
  const s = openSheet({ title: 'ערוך כמות', body: `<ul class="list">${es.map(x => { const f = foodOf(x); return `<li class="li"><div class="m"><b>${esc(x.label || COMPONENTS[x.comp]?.name || f.n)}</b><small>${x.status === 'eaten' ? 'נאכל' : 'מתוכנן'} ·${esc(qtyText(f, x.grams, x.unit, x.qty))}</small><span data-prepfor="${x.id}">${prepHtml(prepOf(f, x.grams, `${x.label || ''} ${COMPONENTS[x.comp]?.name || ''}`))}</span></div><input class="in" style="width:96px" data-g="${x.id}" inputmode="decimal" aria-label="גרמים" value="${n0(x.grams)}"><span class="small">ג׳</span></li>`; }).join('')}</ul><div id="edp" class="note"></div>`, foot: '<button class="btn" data-ok>שמור כמויות</button>' });
  const upd = () => { let k = 0, p = 0; $$('[data-g]', s.el).forEach(i => { const x = es.find(y => y.id === i.dataset.g); const g = +i.value.replace(',', '.') || 0; const n = nutrients(foodOf(x), g); k += n.kcal; p += n.protein; const pe = $(`[data-prepfor="${x.id}"]`, s.el); if (pe) pe.innerHTML = prepHtml(prepOf(foodOf(x), g, `${x.label || ''} ${COMPONENTS[x.comp]?.name || ''}`)); }); $('#edp', s.el).innerHTML = `סה״כ בארוחה: <b>${n0(k)}</b> קק״ל · <b>${n1(p)}</b> ג׳ חלבון`; };
  s.el.addEventListener('input', upd); upd();
  on(s.el, '[data-ok]', 'click', async () => {
    for (const i of $$('[data-g]', s.el)) { const x = es.find(y => y.id === i.dataset.g); const g = +i.value.replace(',', '.'); if (g > 0 && Math.abs(g - x.grams) > 0.05) await save('PUT', '/api/entries/' + x.id, { grams: g, unit: 'g', qty: null }); }
    await refresh(); s.close(); toast('הכמויות עודכנו'); done();
  });
}

function openItem(e, done) {
  const f = foodOf(e); const n = nutrients(f, e.grams);
  const s = openSheet({ title: COMPONENTS[e.comp]?.name || f.n, body: `<div class="small muted">${esc(f.n)}</div>
    <dl class="kv" style="margin-top:10px"><dt>כמות</dt><dd>${esc(qtyText(f, e.grams, e.unit, e.qty))}</dd>${e.plannedGrams ? `<dt>תוכנן</dt><dd>${n0(e.plannedGrams)} ג׳</dd>` : ''}${e.status === 'eaten' ? `<dt>נאכל</dt><dd>${n0(e.grams)} ג׳</dd>` : ''}<dt>קלוריות</dt><dd>${n0(n.kcal)}</dd><dt>חלבון</dt><dd>${n1(n.protein)} ג׳</dd><dt>פחמימות</dt><dd>${n1(n.carbs)} ג׳</dd><dt>שומן</dt><dd>${n1(n.fat)} ג׳</dd><dt>מצב</dt><dd>${e.status === 'eaten' ? 'אכלתי' : 'תכננתי'}</dd></dl>
    ${f.st ? `<p class="small">${esc(STATE[f.st].label)}</p>` : ''}${prepHtml(prepOf(f, e.grams, `${e.label || ''} ${COMPONENTS[e.comp]?.name || ''}`), 'prep block')}<p class="saved">נשמר: ${esc(savedAt(e.updatedAt))} · <a href="#" data-hist>היסטוריה</a></p><div id="hist"></div>`,
    foot: `<button class="btn ${e.status === 'eaten' ? 'plain' : ''}" data-st="${e.status === 'eaten' ? 'planned' : 'eaten'}">${e.status === 'eaten' ? 'תכננתי' : 'אכלתי'}</button><button class="btn plain" data-edit>ערוך כמות</button><button class="btn plain" data-swap>החלף</button><button class="iconbtn" data-del aria-label="מחק">🗑</button>` });
  on(s.el, '[data-st]', 'click', async (ev, b) => { if (b.dataset.st === 'eaten') { s.close(); return openEaten(e.date, e.meal, done); } await save('PUT', '/api/entries/' + e.id, { status: 'planned' }); await refresh(); s.close(); done(); });
  on(s.el, '[data-edit]', 'click', () => { s.close(); openFoodDetail(f, { entry: e, onDone: done }); });
  on(s.el, '[data-swap]', 'click', () => { s.close(); openSwap(e, done); });
  on(s.el, '[data-del]', 'click', async () => { await del('/api/entries/' + e.id); await refresh(); s.close(); toast('הפריט הוסר'); done(); });
  on(s.el, '[data-hist]', 'click', async ev => { ev.preventDefault(); const h = await get('/api/entries/' + e.id + '/history'); $('#hist', s.el).innerHTML = `<ul class="list">${h.map(x => `<li class="li"><div class="m"><b>${x.action === 'create' ? 'נוצר' : x.action === 'status' ? 'שינוי מצב' : 'עדכון'}</b><small>${x.after ? `${n0(x.after.grams)} ג׳ · ${x.after.status === 'eaten' ? 'אכלתי' : 'תכננתי'}` : 'נמחק'}</small></div><div class="a tiny">${esc(savedAt(x.at))}</div></li>`).join('')}</ul>`; });
}

/** החלפת רכיב אחד בלי לבנות מחדש את היום — מציג מיד מה משתנה */
function openSwap(e, done) {
  const of = foodOf(e); const old = nutrients(of, e.grams);
  const date = e.date; const tgt = targetOn(date); const tot = dayTotals(date);
  const mealEs = entriesOn(date).filter(x => x.meal === e.meal);
  const mealOld = mealEs.reduce((a, x) => { const n = nutrients(foodOf(x), x.grams); a.k += n.kcal; a.p += n.protein; return a; }, { k: 0, p: 0 });
  const comp = compOf(e); // גם לרשומות ישנות בלי comp — מזהים לפי המזון
  const cands = comp ? swapCandidates(comp, profile(date)).map(k => ({ k, ...swapItem({ ...e, comp }, k, D.foods) })) : [];
  const counted = e.status === 'eaten';
  const s = openSheet({ title: `החלפת ${COMPONENTS[comp]?.name || of.n}`, body: `
    <p class="small muted">עכשיו: ${esc(qtyText(of, e.grams, e.unit, e.qty))} · ${n0(old.kcal)} קק״ל · ${n1(old.protein)} ג׳ חלבון. ${comp && COMPONENTS[comp].role === 'protein' ? 'מקור חלבון מוחלף לפי כמות החלבון.' : 'הכמות מותאמת לפי הקלוריות.'}</p>
    ${cands.length ? `<ul class="list">${cands.map(c => `<li class="li" data-k="${c.k}"><div class="m"><b>${esc(COMPONENTS[c.k].name)}</b><small>${esc(qtyText(food(c.item.foodId), c.item.grams, c.item.unit, c.item.qty))}${c.item.approx ? ' · ' + esc(c.item.approx) : ''}</small></div><div class="a"><span class="num">${c.delta.kcal >= 0 ? '+' : '−'}${Math.abs(c.delta.kcal)}</span> קק״ל<br><span class="num">${c.delta.protein >= 0 ? '+' : '−'}${Math.abs(c.delta.protein)}</span> ג׳ חלבון</div></li>`).join('')}</ul>` : ''}
    <button class="btn block plain" data-any style="margin-top:10px">חיפוש מזון אחר מהמאגר</button><div id="chg"></div>` });
  const showChange = (item) => {
    const mk = mealOld.k - old.kcal + item.kcal; const mp = mealOld.p - old.protein + item.protein;
    const remK = tgt ? tgt.kcal - (tot.eaten.kcal - (counted ? old.kcal - item.kcal : 0)) : null;
    return `<div class="note ok" style="margin-top:12px"><b>מה ישתנה</b><br>הארוחה: ${n0(mealOld.k)} → <b>${n0(mk)}</b> קק״ל · ${n0(mealOld.p)} → <b>${n0(mp)}</b> ג׳ חלבון${counted && tgt ? `<br>נשאר להיום: <b>${n0(remK)}</b> קק״ל` : '<br>הפריט מתוכנן, ולכן היתרה תשתנה רק אחרי "אכלתי".'}</div>`;
  };
  const apply = async (patch, item) => {
    await save('PUT', '/api/entries/' + e.id, patch);
    await refresh(); s.close();
    openSheet({ title: 'הוחלף', body: showChange(item), foot: '<button class="btn" data-x>סגור</button>' });
    done();
  };
  on(s.el, '[data-k]', 'click', (ev, li) => { const c = cands.find(x => x.k === li.dataset.k); apply({ foodId: c.item.foodId, comp: c.k, grams: c.item.grams, unit: c.item.unit, qty: c.item.qty }, c.item); });
  on(s.el, '[data-any]', 'click', () => openFoodPicker({ title: 'במה להחליף?', onPick: nf => {
    const byP = old.protein >= 10 && nf.p >= 8;
    const g = Math.max(10, Math.round((byP ? old.protein / (nf.p / 100) : old.kcal / (nf.k / 100 || 1)) / 10) * 10);
    const item = { ...nutrients(nf, g) };
    apply({ foodId: nf.id, grams: g, unit: 'g', qty: null }, item);
  } }));
}

// ---- מספר ארוחות ביום ----
function mealCountHtml(date) {
  const n = slots(date).length;
  return `<div class="card tight row between" id="mealcount" role="group" aria-labelledby="mc-lbl">
    <div><b id="mc-lbl">מספר ארוחות ביום</b><div class="tiny muted">נשמר כברירת מחדל לימים הבאים</div></div>
    <div class="row" style="gap:10px">
      <button type="button" class="iconbtn" data-mc="-1" aria-label="פחות ארוחות" ${n <= 2 ? 'disabled' : ''}>−</button>
      <b class="num" style="font-size:22px;min-width:24px;text-align:center" aria-live="polite" aria-label="${n} ארוחות">${n}</b>
      <button type="button" class="iconbtn" data-mc="1" aria-label="עוד ארוחה" ${n >= 6 ? 'disabled' : ''}>+</button>
    </div></div>`;
}
// סדר הוספה והסרה: קודם ארוחות ביניים, צהריים בסוף; בוקר וערב תמיד נשארים
const ADD_ORDER = ['lunch', 'snack', 'snack1', 'night'];
const REMOVE_ORDER = ['night', 'snack1', 'snack', 'lunch'];
/** משנה את מספר הארוחות בכרטיס אחד; מחזיר true אם נשמר */
async function changeMealCount(date, delta) {
  const cur = slots(date).map(s => s.id);
  let ids;
  if (delta > 0) {
    if (cur.length >= 6) return false;
    const add = ADD_ORDER.find(id => !cur.includes(id)); if (!add) return false;
    ids = SLOT_ORDER.filter(id => cur.includes(id) || id === add);
  } else {
    if (cur.length <= 2) return false;
    const es = entriesOn(date); const locked = new Set(dayDoc(date).locked || []);
    const cands = REMOVE_ORDER.filter(id => cur.includes(id));
    // קודם ארוחה ריקה ולא נעולה; אחרת — שואלים לאן להעביר את מה שבה
    let rm = cands.find(id => !locked.has(id) && !es.some(e => e.meal === id));
    if (!rm) {
      rm = cands.find(id => !locked.has(id) && !es.some(e => e.meal === id && e.status === 'eaten')) || cands[0];
      const label = slots(date).find(s => s.id === rm)?.label || rm;
      const items = es.filter(e => e.meal === rm);
      const target = await new Promise(res => {
        let done = false;
        const left = slots(date).filter(s => s.id !== rm);
        const sh = openSheet({ title: `להסיר את ${label}?`, body: `<p>ב${esc(label)} יש ${items.length} פריטים${items.some(e => e.status === 'eaten') ? ' (חלקם סומנו "אכלתי")' : ''}. לאיזו ארוחה להעביר אותם?</p>
          <div class="stack">${left.map(s => `<button type="button" class="btn block soft" data-to="${s.id}">העבר ל${esc(s.label)} · ${esc(s.time)}</button>`).join('')}</div>`,
          foot: '<button class="btn plain" data-cancel>ביטול — השאר את מספר הארוחות</button>', onClose: () => { if (!done) res(null); } });
        on(sh.el, '[data-to]', 'click', (e, b) => { done = true; sh.close(); res(b.dataset.to); });
        on(sh.el, '[data-cancel]', 'click', () => { done = true; sh.close(); res(null); });
      });
      if (!target) return false;
      for (const x of items) await save('PUT', '/api/entries/' + x.id, { meal: target });
      if (locked.has(rm)) { locked.delete(rm); locked.add(target); await save('PUT', '/api/days/' + date, { locked: [...locked] }); }
      toast(`${items.length} פריטים הועברו`);
    }
    ids = cur.filter(id => id !== rm);
  }
  await save('PUT', '/api/profile', { profile: { ...(baseProfile() || {}), mealIds: ids, mealIdsAt: Date.now() } });
  await refresh();
  return true;
}

// ---- הצעות: כרטיסי ארוחה עם החלפת רכיב ----
const amtText = i => { const f = D.foods.get(i.foodId); if (f && i.qty && i.unit && !unitsFor(f).some(u => u.key === i.unit)) return `${i.qty} ${i.unit} (${n0(i.grams)} ג׳)`; const a = f && i.qty ? qtyText(f, i.grams, i.unit, i.qty) : `${n0(i.grams)} גרם${i.approx ? ` (${i.approx})` : ''}`; return a; };
const stText = i => !i.st || !STATE[i.st] ? '' : i.st === 'cooked' ? `${/אפוי|בתנור/.test(i.name) ? 'אפוי' : 'מבושל'} — משקל אחרי הכנה` : i.st === 'raw' || i.st === 'dry' ? `${STATE[i.st].short} — משקל לפני בישול` : STATE[i.st].short;
const macroLine = x => `${n0(x.kcal)} קק״ל · ח ${n1(x.protein)} · פ ${n1(x.carbs)} · ש ${n1(x.fat)}`;
const amtLine = i => { const f = D.foods.get(i.foodId); const p = f ? prepOf(f, i.grams, i.name) : null; return `${esc(amtText(i))}${stText(i) ? ` · ${esc(stText(i))}` : ''}${p ? `<br>${prepHtml(p)}` : ''}`; };
const GROUP_TAG = { poultry: '🍗 עוף', fish: '🐟 דג', beef: '🥩 בקר רזה', egg: '🥚 ביצים', dairy: '🥛 חלבי', plant: '🌱 צמחי' };
const ALT_LABEL = { poultry: '🍗 מנת עוף', fish: '🐟 מנת דג', beef: '🥩 מנת בקר' };

const swapNotes = o => (o.why || []).filter(w => /^הוחלף|הוצא מהמנה/.test(w));
/** כרטיס ארוחה. key — מזהה הכרטיס בחלון (למשל "d0" ביום שלם, "s1" בהצעות). ui = { open: מספר הפריט שפתוח להחלפה, more, choices } */
export function suggestionHtml(o, key, ui = {}, { addLabel = 'הוסף לתכנון', alts = null, altIdx = 0, swap = true, footer = null } = {}) {
  return `<div class="sugg" data-opt="${key}">
    ${alts ? `<div class="seg" style="margin-bottom:8px">${alts.map((a, i) => `<button type="button" data-alt="${key}|${i}" class="${i === altIdx ? 'on' : ''}" aria-pressed="${i === altIdx}">${ALT_LABEL[famGroup(a.fam)] || esc(a.name)}</button>`).join('')}</div>` : ''}
    <div class="hd"><b data-name class="dish">${esc(o.name)}</b></div>
    ${o.chef ? chefHeadHtml(o) : ''}
    ${o.desc ? `<p class="desc">${esc(o.desc)}</p>` : ''}
    <ul class="sitems">${o.items.map((i, j) => `<li class="si"><div class="m"><b>${esc(i.name)}</b><small>${amtLine(i)}<br>${macroLine(i)}</small></div>${swap && SWAP_LABEL[i.role] ? `<button type="button" class="btn xs soft swb" data-sw="${key}|${j}" aria-expanded="${ui.open === j}">${SWAP_LABEL[i.role]}</button>` : ''}</li>
      ${ui.open === j ? swapPanel(key, j, ui, o) : ''}`).join('')}</ul>
    <div class="tot"><b class="num">${n0(o.totals.kcal)}</b> קק״ל · <b class="num">${n0(o.totals.protein)}</b> ג׳ חלבון · ${n0(o.totals.carbs)} ג׳ פחמימה · ${n0(o.totals.fat)} ג׳ שומן · ${n0(o.totals.fiber)} ג׳ סיבים</div>
    ${o.items?.length ? recipeHtml(chefRecipeOr(o.templateId, o.items, 1) || recipeFor(o.items.map(i => ({ ...i, _f: D.foods.get(i.foodId) || {} })), { templateId: o.templateId && o.templateId !== 'pantry' ? o.templateId : null, title: o.name }), 'sugg|' + key) : ''}
    ${o.chef ? chefChangesHtml(o) : ''}
    ${swapNotes(o).length ? `<div class="why">${swapNotes(o).map(w => `<span>${esc(w)}</span>`).join('')}</div>` : ''}
    ${footer != null ? footer : `<div class="row" style="gap:8px">${swap ? `<button type="button" class="btn sm soft" data-other="${key}">🔄 הצע מנה אחרת</button>` : ''}<button class="btn block sm" style="flex:1" data-addopt="${key}">${addLabel}</button></div>`}</div>`;
}
/** מתכון שף בכרטיס: מטבח, זמן כולל, מקור (קישור למתכון המקורי או "מאגר תפריטי פרו") */
export const chefTimeText = c => { const work = (c.prepMin || 0) + (c.cookMin || 0); return `⏱ ${work} דק׳${c.waitMin ? ` + ${c.waitMin >= 120 ? Math.round(c.waitMin / 60) + ' שעות' : c.waitMin + ' דק׳'} המתנה` : ''}`; };
export function chefHeadHtml(o) {
  const c = o.chef; const src = c.source || {}; const web = src.type === 'web';
  return `<div class="chefhd"><span class="chefbadge">${web ? `👨‍🍳 ${c.kosherOf ? `גרסה כשרה בהשראת ${esc(c.kosherOf)}` : esc(c.chefName || 'מתכון שף')}` : '🍳 מתכון הבית'}${c.cuisine ? ` · ${esc(c.cuisine)}` : ''}</span>${c.kosher ? `<span class="cp-kosher">${esc(kosherBadge(c.kosher))}</span>` : ''}<span class="tiny">${chefTimeText(c)}</span></div>
    <div class="chefsrc small">${web && src.url ? `מקור: <a href="${esc(src.url)}" target="_blank" rel="noopener noreferrer">${esc(src.site || src.title || 'המתכון המקורי')}${src.author && src.author !== src.site ? ` · ${esc(src.author)}` : ''} ↗</a>` : 'מקור: מאגר תפריטי פרו (לא מהרשת)'}</div>
    ${c.units ? `<div class="small"><b>בצלחת שלי:</b> ${esc(c.units)}</div>` : ''}`;
}
export function chefChangesHtml(o) {
  const c = o.chef; const list = [...(c.changes || []).filter(x => !/^ההתאמה שלי/.test(x)), ...(c.swapped ? [] : (c.scaled || []).map(x => 'הותאם ליעד שלך — ' + x)), ...(o.chefSwaps || []).map(x => `החלפת: ${x.to} במקום ${x.from} (ההוראות נבנות מהפריטים שלך)`)];
  return `${c.mine?.length ? `<div class="chefmine small"><b>ההתאמה שלי:</b> ${c.mine.map(esc).join(' · ')}</div>` : ''}${list.length ? `<div class="chefchg small"><b>מה שיניתי בגרסה שלך:</b><ul>${list.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}`;
}
function choiceHtml(key, j, c, o) {
  const meal = `<span class="aft">הארוחה אחרי ההחלפה: ${macroLine(c.meal)}${c.meal.kcal !== o.totals.kcal ? ` — ${c.meal.kcal > o.totals.kcal ? 'עוד' : 'פחות'} ${Math.abs(c.meal.kcal - o.totals.kcal)} קק״ל` : ''}</span>`;
  const tag = c.group && GROUP_TAG[c.group] ? `<span class="gtag">${GROUP_TAG[c.group]}</span>` : '';
  if (c.variants?.length > 1) return `<div class="swo eggs" data-group="${c.group}">${tag}<b>ביצים — בחר צורת הכנה</b>
    <div class="row wrap" style="gap:6px;margin-top:6px">${c.variants.map(v => `<button type="button" class="btn xs soft" data-pick="${key}|${j}|${esc(v.key)}" title="${esc(v.item.name)}">${esc(v.label)} · ${esc(amtText(v.item))} · ${n0(v.item.kcal)} קק״ל</button>`).join('')}</div>
    <small>${macroLine(c.item)} (${esc(c.variants[0].label)})<br>${meal}</small></div>`;
  return `<button type="button" class="swo" data-group="${c.group || ''}" data-pick="${key}|${j}|${esc(c.key)}">${tag}<b>${esc(c.item.name)}</b><small>${amtLine(c.item)}<br>${macroLine(c.item)}${c.note ? `<br><span class="warn">${esc(c.note)}</span>` : ''}<br>${meal}</small></button>`;
}
function swapPanel(key, j, ui, o) {
  const N = 6; const list = ui.more ? ui.choices : ui.choices.slice(0, N);
  return `<li class="swp"><div role="group" aria-label="תחליפים">${list.length ? list.map(c => choiceHtml(key, j, c, o)).join('') : '<div class="small muted">אין תחליף מתאים מהרשימה — אפשר לחפש במאגר.</div>'}</div>
    <div class="row" style="gap:6px;margin-top:6px">${!ui.more && ui.choices.length > N ? `<button type="button" class="btn xs plain grow" data-more="${key}">הצג עוד (${ui.choices.length - N})</button>` : ''}<button type="button" class="btn xs plain grow" data-db="${key}|${j}">חיפוש במאגר</button><button type="button" class="btn xs plain" data-swclose="${key}">סגור</button></div></li>`;
}
/** על מה מבוססת הבחירה — מקורות שאפשר לפתוח */
export async function plannerSourcesHtml() {
  const { sourcesHtml } = await import('./targets.js');
  return `<details class="how" style="margin-top:10px"><summary>על מה מבוססת הבחירה?</summary>${sourcesHtml(PLANNER_SOURCES)}</details>`;
}
/**
 * החלפות בתוך כרטיסים: cards = Map(key → { opt, slot, alts?, altIdx?, seen }). אחרי כל בחירה — שם, רכיבים וסיכומים מחושבים מחדש (redraw).
 * other(key) — מנה חדשה לאותה ארוחה ("הצע מנה אחרת"); dayFams(key) — מקורות החלבון של שאר היום.
 */
function bindSwaps(root, cards, { date, redraw: draw0, other, dayFams }) {
  const ui = new Map(); // key → { open, more, choices }
  // אחרי ציור מחדש הפוקוס עובר לכפתור המתאים (נגישות מקלדת וקורא מסך)
  const redraw = focusSel => { draw0(); if (focusSel) requestAnimationFrame(() => root.querySelector(focusSel)?.focus({ preventScroll: false })); };
  const setOpt = (c, o) => { c.opt = o; if (c.alts) c.alts[c.altIdx] = o; };
  on(root, '[data-sw]', 'click', (e, b) => {
    const [key, j] = b.dataset.sw.split('|'); const c = cards.get(key); const u = ui.get(key);
    if (u?.open === +j) { ui.delete(key); return redraw(`[data-sw="${key}|${j}"]`); }
    const fc = familyContext({ entries: D.state.entries, foods: D.foods, date, slot: c.slot });
    ui.set(key, { open: +j, more: false, choices: swapChoices(c.opt, +j, { foods: D.foods, profile: profile(date), dayFams: dayFams(key), weekFams: fc.weekFams }) }); redraw(`[data-opt="${key}"] .swp button`);
  });
  on(root, '[data-more]', 'click', (e, b) => { ui.get(b.dataset.more).more = true; redraw(`[data-opt="${b.dataset.more}"] .swp [data-db]`); });
  on(root, '[data-swclose]', 'click', (e, b) => { const k = b.dataset.swclose; const j = ui.get(k)?.open; ui.delete(k); redraw(`[data-sw="${k}|${j}"]`); });
  on(root, '[data-pick]', 'click', (e, b) => {
    const [key, j, ck] = b.dataset.pick.split('|'); const c = cards.get(key);
    const ch = ui.get(key).choices.flatMap(x => [x, ...(x.variants || [])]).find(x => x.key === ck);
    setOpt(c, applySwap(c.opt, +j, ch.item, { drop: ch.drops || [] })); ui.delete(key); redraw(`[data-sw="${key}|${j}"]`);
  });
  on(root, '[data-db]', 'click', (e, b) => {
    const [key, j] = b.dataset.db.split('|'); const c = cards.get(key); const old = c.opt.items[+j];
    openFoodPicker({ title: SWAP_LABEL[old.role] + ' — חיפוש במאגר', onPick: f => { setOpt(c, applySwap(c.opt, +j, substituteFood(old, f))); ui.delete(key); redraw(); } });
  });
  on(root, '[data-alt]', 'click', (e, b) => { const [key, i] = b.dataset.alt.split('|'); const c = cards.get(key); c.altIdx = +i; c.opt = c.alts[+i]; ui.delete(key); redraw(`[data-alt="${key}|${i}"]`); });
  on(root, '[data-other]', 'click', (e, b) => {
    const key = b.dataset.other; const c = cards.get(key); c.seen.add(c.opt.templateId);
    let o = other(key, c.seen);
    if (!o) { c.seen.clear(); c.seen.add(c.opt.templateId); o = other(key, c.seen); } // עברנו על כל המנות — מתחילים סבב חדש
    if (!o) return toast('אין מנה נוספת שמתאימה ליעד');
    c.alts = null; c.opt = o; ui.delete(key); redraw(`[data-other="${key}"]`);
  });
  return ui;
}

/** "הצע מנה אחרת" למנת העוף/הדג היחידה ביום: גם החלופה מאותן קבוצות (העדפת הפרופיל) */
function keepGroup(opt, otherFams, p) {
  const req = requiredGroups(p, D.foods); const g = famGroup(opt.fam);
  if (!req.includes(g) || otherFams.some(f => req.includes(famGroup(f)))) return {};
  return { wantGroup: req, strict: true };
}
/** שורת סיכום לכפתור: סוג תזונה + כלל יומי */
function eatingSummary(date) {
  const e = eatingProfileOf(profile(date) || {}); const lbl = DIETS.find(d => d[0] === e.diet)?.[1] || '';
  const g = dailyRuleGroups(e.diet, e.sources, e.daily);
  return `${lbl}${g.length ? ` · כל יום ${g.map(x => x === 'poultry' ? 'עוף' : 'דג').join(' או ')}` : ''}`;
}
/** ראש החלון "יום שלם": מה חוסם עוף/דג (אם משהו) + כפתור לפרופיל האכילה */
function menuPrefsHtml(date) {
  const bl = mainBlockers(profile(date)); const LBL = { poultry: 'עוף', fish: 'דג', beef: 'בקר' };
  const e = eatingProfileOf(profile(date) || {});
  const blocked = Object.entries(bl).filter(([g, why]) => why !== 'אלרגיה' && !e.sources.includes(g));
  return `<div class="card tight" id="mprefs">${blocked.length && e.diet === 'none' ? `<div class="note warn" style="margin-bottom:8px">${blocked.map(([g]) => LBL[g]).join(', ')} לא מוצעים: ${esc(blocked[0][1])}.</div>` : ''}
    <button type="button" class="btn block soft" data-eating>🍽️ בנה מחדש את פרופיל האכילה שלי<small style="display:block;font-weight:400" class="muted">${esc(eatingSummary(date))}</small></button></div>`;
}

/** הוספה ליומן. מתכון שף מהרשת או מהצ׳אט = בחירה שלי (נשמר גם ב"בנה לי יום שלם"); הצעה רגילה = הצעה פתוחה */
export async function addOption(date, slot, o, { replace, status, once } = {}) {
  const existing = entriesOn(date).filter(e => e.meal === slot && e.status !== 'eaten');
  if (existing.length && replace === undefined) {
    replace = await confirmSheet('יש כבר תכנון לארוחה', `<p>בארוחה הזו כבר מתוכננים ${existing.length} פריטים. להחליף אותם בהצעה?</p>`, 'החלף', 'הוסף בנוסף');
  }
  if (replace) for (const x of existing) await del('/api/entries/' + x.id);
  await save('POST', '/api/entries', { entries: o.items.map((i, k) => ({ date, meal: slot, foodId: i.foodId, grams: i.grams, unit: i.unit, qty: i.qty, comp: i.comp, status: status || 'planned', source: once ? 'chef' : 'suggestion', ...(o.templateId && o.templateId !== 'pantry' ? { recipe: o.templateId } : {}), ...(o.chef ? { label: i.name } : {}), ...(once ? { once } : {}), order: Date.now() + k })) });
  await refresh();
}

/**
 * "הצעות לארוחה": שתי לשוניות זו לצד זו — "🔄 הצע מנה אחרת" (המאגר הרגיל, ברירת המחדל) ו"👨‍🍳 מתכוני שף" (חיפוש ברשת).
 * מוצגת הצעה אחת בכל פעם. מעבר בין הלשוניות הוא לעיון בלבד ושומר את ההצעה האחרונה בכל אחת; רק "הוסף לתכנון" (בשורה נפרדת) רושם ביומן.
 * לחיצה על הלשונית הרגילה כשהיא כבר פעילה = מנה אחרת מהמאגר.
 */
/**
 * "הצעות לארוחה": שתי לשוניות — "🔄 הצע מנה אחרת" (המאגר הרגיל, ברירת המחדל) ו"👨‍🍳 מתכוני שף".
 * רגיל: הצעה אחת בכל פעם; לחיצה נוספת על הלשונית = מנה אחרת; "הוסף לתכנון" בשורה נפרדת.
 * שף: רשימה מוכנה מיד (מתכונים אמיתיים של שפים שמתאימים לארוחה וליתרה); הקשה על כרטיס = בונה את הארוחה ומשבצת כ"מתוכננת".
 * בסוף הרשימה: "גלה עוד מתכוני שף שמתאימים לי" — המלווה מחפש ברשת בעצמו (גם כשהשדה ריק).
 */
async function openSuggest(date, slot, done) {
  await D.worldReady; // חלק מהרכיבים מגיעים ממאגרי USDA/CoFID שנטענים ברקע
  const p = profile(date); const tgt = targetOn(date);
  if (!tgt) return toast('אין יעד יומי — סיים את השאלון');
  const label = () => slots(date).find(s => s.id === slot)?.label || '';
  let pantry = ''; let noCook = false; let b = null; let pk = null; let fc = null; let base = null; let lastMainNote = ''; let day = null;
  let tab = 'reg';
  const opened = Date.now().toString(36);
  const cards = new Map(); // key → { opt, slot, seen } — "r0…" מהמאגר, "c-<id>" מתכוני שף
  const reg = { keys: [], idx: 0, seq: 0 };
  const chef = { keys: [], busy: false, msg: '', q: '', fresh: new Set(), adding: false, mode: 'one', filter: 'all', alt: {}, day: null };
  const s = openSheet({ title: `הצעות ל${label()}`, body: '<div id="sg"></div>' });
  const fmt = v => [['kcal', 'קק״ל'], ['protein', 'ג׳ חלבון'], ['carbs', 'ג׳ פחמימה'], ['fat', 'ג׳ שומן']].filter(([k]) => v[k] != null).map(([k, u]) => v[k] < -0.5 ? `<span class="over">חריגה ${n0(-v[k])} ${u}</span>` : `<b class="num">${n0(v[k])}</b> ${u}`).join(' · ');
  const afterLine = o => `<p class="after small" data-after>אם תאכל את הארוחה הזאת, יישארו לך היום: ${fmt(afterMeal(day, o.totals))}</p>`;
  const tabsHtml = () => `<div class="stabs" role="tablist" aria-label="סוג ההצעה">
      <button type="button" role="tab" id="tab-reg" aria-controls="sgpanel" aria-selected="${tab === 'reg'}" class="${tab === 'reg' ? 'on' : ''}" data-tab="reg" ${tab === 'reg' ? 'aria-label="הצע מנה אחרת מהמאגר"' : ''}>🔄 הצע מנה אחרת</button>
      <button type="button" role="tab" id="tab-chef" aria-controls="sgpanel" aria-selected="${tab === 'chef'}" class="${tab === 'chef' ? 'on' : ''}" data-tab="chef">👨‍🍳 מתכוני שף</button></div>`;
  const addRow = key => `<div class="addrow"><button class="btn block" data-addopt="${key}">הוסף לתכנון ל${esc(label())}</button></div>`;
  // כרטיס שף ברשימה: כל הכרטיס הוא כפתור בחירה; "פרטים ואיך מכינים" — בנפרד, בלי להוסיף
  const chefCard = key => {
    const o = cards.get(key).opt; const c = o.chef;
    return `<div class="chefitem${chef.fresh.has(c.id) ? ' fresh' : ''}" data-opt="${key}">
      <button type="button" class="chefpick" data-pickchef="${key}" ${chef.adding ? 'disabled' : ''} aria-label="בחר ${esc(o.name)} ל${esc(label())}">
        <span class="cp-name">${chef.fresh.has(c.id) ? '<span class="newtag">חדש</span> ' : ''}${esc(o.name)}</span>
        <span class="cp-chef">👨‍🍳 ${c.kosherOf ? `גרסה כשרה בהשראת ${esc(c.kosherOf)}` : esc(c.chefName || '')}${c.cuisine ? ` · ${esc(c.cuisine)}` : ''}</span>
        ${c.kosher ? `<span class="cp-kosher">${esc(kosherBadge(c.kosher))}</span>` : ''}
        <span class="cp-meta"><span>${chefTimeText(c)}</span><span><b class="num">${n0(o.totals.kcal)}</b> קק״ל</span><span><b class="num">${n0(o.totals.protein)}</b> ג׳ חלבון</span></span>
        ${c.units ? `<span class="cp-units">בצלחת שלי: ${esc(c.units)}</span>` : ''}
        <span class="cp-go">הוסף לארוחה שלי ←</span></button>
      <details class="cp-more"><summary>פרטים ואיך מכינים</summary>${suggestionHtml(o, key, ui.get(key), { footer: '', swap: false })}</details></div>`;
  };
  // מתכון שממתין לבירור: שאלה אחת (איזה דג / מה ברוטב), ורק אחרי תשובה הוא מוצג ככשר
  const pendHtml = r => { const q = r.kosherInfo.pending[0];
    return `<div class="pend" data-pend="${esc(r.id)}"><b>${esc(r.name)}</b> <span class="tiny muted">· ${esc(r.chef || r.source?.author || '')}</span><p class="small" style="margin:4px 0">${esc(q.ask)} — עד שנדע, המתכון לא מוצג ככשר.</p>
      ${q.kind === 'fish' ? `<div class="row" style="gap:6px"><select class="in grow" aria-label="סוג הדג" data-pendsel>${FISH_CHOICES.map(([id, n]) => `<option value="${id}">${n}</option>`).join('')}</select><button type="button" class="btn sm" data-pendok="${esc(r.id)}|${q.k}">אשר</button></div>`
        : `<div class="row" style="gap:6px">${[['meat', 'בשרי'], ['dairy', 'חלבי'], ['parve', 'פרווה']].map(([c, l]) => `<button type="button" class="btn sm soft" data-pendcat="${esc(r.id)}|${q.k}|${c}">${l}</button>`).join('')}</div>`}</div>`; };
  // תפריט שף ליום שלם: ארוחות שנשמרו/נאכלו נשארות, הפנויות מושלמות
  const dayHtml = () => {
    const d = chef.day; if (!d) return '';
    const lbl = id => slots(date).find(x => x.id === id)?.label || id;
    const keptK = entriesOn(date).filter(e => d.keptSlots.includes(e.meal)).reduce((a, e) => a + nutrients(foodOf(e), e.grams).kcal, 0);
    const sum = d.plan.reduce((a, x) => { a.k += x.option.totals.kcal; a.p += x.option.totals.protein; a.c += x.option.totals.carbs; a.f += x.option.totals.fat; return a; }, { k: 0, p: 0, c: 0, f: 0 });
    return `${d.keptSlots.length ? `<div class="note">נשארות כמו שהן (נאכלו, נשמרו או ננעלו): ${d.keptSlots.map(x => esc(lbl(x))).join(', ')} — ${n0(keptK)} קק״ל.</div>` : ''}
      ${d.plan.length ? d.plan.map(x => { const k = 'd-' + x.slot; cards.set(k, { opt: x.option, slot: x.slot, seen: new Set() }); const c = x.option.chef;
        return `<h4 class="dayslot">${esc(lbl(x.slot))}</h4><div class="chefitem" data-opt="${k}"><div class="chefpick static">
          <span class="cp-name">${esc(x.option.name)}</span>
          ${c ? `<span class="cp-chef">👨‍🍳 ${c.kosherOf ? `גרסה כשרה בהשראת ${esc(c.kosherOf)}` : esc(c.chefName || '')}</span><span class="cp-kosher">${esc(kosherBadge(c.kosher))}</span>` : '<span class="cp-chef">מהמאגר הרגיל — אין מתכון שף שמתאים לארוחה הזו</span>'}
          <span class="cp-meta">${c ? `<span>${chefTimeText(c)}</span>` : ''}<span><b class="num">${n0(x.option.totals.kcal)}</b> קק״ל</span><span><b class="num">${n0(x.option.totals.protein)}</b> ג׳ חלבון</span></span></div>
          <div class="row" style="gap:6px;padding:0 12px 8px">${x.count > 1 ? `<button type="button" class="btn xs soft" data-dayalt="${x.slot}">🔄 מנה אחרת</button>` : ''}</div>
          <details class="cp-more"><summary>פרטים ואיך מכינים</summary>${suggestionHtml(x.option, k, ui.get(k), { footer: '', swap: false })}</details></div>`; }).join('') : '<div class="empty-state">כל הארוחות של היום כבר נאכלו, נשמרו או ננעלו.</div>'}
      ${d.plan.length ? `<div class="card tight" style="margin-top:10px">התפריט שהוצע: <b class="num">${n0(sum.k)}</b> קק״ל · ${n0(sum.p)} ג׳ חלבון · ${n0(sum.c)} ג׳ פחמימה · ${n0(sum.f)} ג׳ שומן<br><span class="small muted">נשאר לאכול היום: ${fmt(day.remain)}</span></div>
      <button type="button" class="btn block" data-dayadd style="margin-top:10px" ${chef.adding ? 'disabled' : ''}>הוסף לארוחה שלי — כל התפריט (${d.plan.length} ארוחות)</button>` : ''}`;
  };
  const buildDay = () => { chef.day = chefDay({ profile: { ...p, kosher: true }, target: tgt, foods: D.foods, entries: entriesOn(date), history: D.state.entries, date, locked: dayDoc(date).locked || [], recent: recentComps(date), maxPrep: +p.prepMinutes || 0, chef: chefOnly(), likedFoods: likedFoods(), filter: chef.filter, alt: chef.alt }); };
  const draw = () => {
    const head = `<label class="field"><span>למשבצת</span><select class="in" id="sgslot">${slots(date).map(x => `<option value="${x.id}" ${x.id === slot ? 'selected' : ''}>${esc(x.label)} · ${x.time}</option>`).join('')}</select></label>
      <div class="note" id="sgbud">נשאר לאכול היום: ${fmt(day.remain)}.${day.hasReserved ? ` מתוכם משוריין לארוחות ששמרת: <b class="num">${n0(day.reserved.kcal)}</b> קק״ל.` : ''} לארוחה הזו: כ-<b class="num" data-bk>${n0(b.kcal)}</b> קק״ל ו-<b class="num" data-bp>${n0(b.protein)}</b> ג׳ חלבון${b.open.length > 1 ? ` (נשאר מקום גם ל${b.open.filter(x => x !== slot).map(x => slots(date).find(y => y.id === x)?.label).filter(Boolean).join(', ')})` : ''}.</div>${lastMainNote && tab === 'reg' ? `<div class="note ok" style="margin-top:8px">${esc(lastMainNote)}</div>` : ''}`;
    let panel;
    if (tab === 'reg') {
      const key = reg.keys[reg.idx];
      panel = `<form id="pf" class="row" style="margin:10px 0"><input class="in grow" id="pt" aria-label="מה יש לי בבית" value="${esc(pantry)}" placeholder="יש לי בבית… (ביצים, קוטג׳, פיתה)"><button class="btn sm">מה אפשר?</button></form>
        <label class="row small" style="gap:8px;margin-bottom:10px"><input type="checkbox" id="nc" ${noCook ? 'checked' : ''} style="width:22px;height:22px"> בלי לבשל</label>
        ${pk ? `<p class="small">זיהיתי: ${pk.map(k => esc(COMPONENTS[k].name)).join(', ') || '—'}</p>` : ''}
        ${key ? suggestionHtml(cards.get(key).opt, key, ui.get(key), { footer: `${afterLine(cards.get(key).opt)}${tabsHtml()}${addRow(key)}` }) : `<div class="sugg"><div class="empty-state">לא מצאתי הצעה שמתאימה. נסה בלי סינון או הוסף מוצרים.</div>${tabsHtml()}</div>`}
        <p class="tiny muted">"החלף חלבון" שומר את התוספות ומחשב כמות שנותנת חלבון דומה. "🔄 הצע מנה אחרת" מחליף את כל הארוחה במנה אחרת מהמאגר. מעבר בין הלשוניות לא משנה את היומן.</p>`;
    } else {
      const pend = chefPending();
      panel = `${tabsHtml()}
        <div class="seg chefmode" role="group" aria-label="מה להציע" style="margin-top:10px"><button type="button" data-cmode="one" class="${chef.mode === 'one' ? 'on' : ''}" aria-pressed="${chef.mode === 'one'}">🍽️ מנה אחת</button><button type="button" data-cmode="day" class="${chef.mode === 'day' ? 'on' : ''}" aria-pressed="${chef.mode === 'day'}">📅 תפריט שף ליום שלם</button></div>
        <div class="chips kfilter" role="group" aria-label="סינון לפי כשרות">${KOSHER_FILTERS.map(([k, l]) => `<button type="button" class="chip ${chef.filter === k ? 'on' : ''}" aria-pressed="${chef.filter === k}" data-kf="${k}">${l}</button>`).join('')}</div>
        <p class="tiny muted" style="margin:4px 0 8px">כל המנות כאן כשרות: נבדק כל מצרך, כולל ציר, רוטב, מרינדה ותוספות. כשצריך — גרסה כשרה עם הערכים מחושבים מחדש.</p>
        ${chef.mode === 'one' ? `<p class="small muted" style="margin:0 0 6px">מתכוני שף ל${esc(label())} שמתאימים לטעם וליתרה — הכמויות והערכים למנה שלך.</p>
        <div class="cheflist">${chef.keys.length ? chef.keys.map(chefCard).join('') : '<div class="empty-state">אין כרגע מתכון שף שמתאים ליתרה ולסינון. אפשר לשנות סינון או לגלות עוד למטה.</div>'}</div>` : dayHtml()}
        ${pend.length ? `<div class="pendlist"><h4>⏳ ממתינים לבירור כשרות</h4>${pend.map(pendHtml).join('')}</div>` : ''}
        <div class="discover"><form id="wf" class="row chefmore"><input class="in grow" id="wq" aria-label="משהו מסוים? (לא חובה)" value="${esc(chef.q)}" placeholder="משהו מסוים? (לא חובה)" ${chef.busy ? 'disabled' : ''}></form>
          <button type="button" class="btn block soft" data-discover ${chef.busy ? 'disabled' : ''}>${chef.busy ? '<span class="spin" aria-hidden="true"></span> מחפש ברשת…' : '🔎 גלה עוד מתכוני שף שמתאימים לי'}</button>
          <div class="small" role="status" aria-live="polite" style="margin-top:6px">${esc(chef.msg)}</div></div>`;
    }
    $('#sg', s.el).innerHTML = `${head}<div id="sgpanel" role="tabpanel" aria-labelledby="tab-${tab}">${panel}</div>`;
    if (tab === 'reg') {
      $('#pf', s.el).onsubmit = e => { e.preventDefault(); pantry = $('#pt', s.el).value.trim(); run(); };
      $('#nc', s.el).onchange = e => { noCook = e.target.checked; run(); };
    } else $('#wf', s.el).onsubmit = e => { e.preventDefault(); discover(); };
    $('#sgslot', s.el).onchange = e => { slot = e.target.value; $('h2', s.el).textContent = `הצעות ל${label()}`; run(); };
  };
  const ctxNow = () => {
    const entries = entriesOn(date); // היומן העדכני — לא רושם כלום עד שבוחרים
    day = dayBudget({ target: tgt, entries, foods: D.foods });
    b = budgetForSlot({ profile: p, target: tgt, entries, foods: D.foods, slot });
    pk = pantry ? componentsInText(pantry) : null;
    fc = familyContext({ entries: D.state.entries, foods: D.foods, date, slot });
    base = { foods: D.foods, slot, profile: p, maxPrep: noCook ? 5 : +p.prepMinutes || 0, recent: recentComps(date), pantry: pk, noCook, anySlot: !!pk, ...fc, ...recipeContext({ entries: D.state.entries, date, slot }), likedFoods: likedFoods() };
    // הארוחה העיקרית האחרונה של היום ועדיין אין עוף או דג (לא נאכל ולא מתוכנן) — מציעים אותם עכשיו
    const req = requiredGroups(p, D.foods); const order = slots(date).map(x => x.id);
    const laterMain = order.slice(order.indexOf(slot) + 1).some(id => ['lunch', 'dinner'].includes(id) && !entries.some(e => e.meal === id && !isSuggestion(e)));
    lastMainNote = '';
    if (!pk && ['lunch', 'dinner'].includes(slot) && req.length && !laterMain && ![...fc.dayFams.keys()].some(f => req.includes(famGroup(f)))) {
      Object.assign(base, { wantGroup: req, strict: true });
      lastMainNote = `עוד לא היה היום ${req.map(g => g === 'poultry' ? 'עוף' : g === 'fish' ? 'דג' : 'בקר').join(' או ')} — אלה ההצעות לארוחה העיקרית האחרונה.`;
    }
  };
  // רשימת השף: כל המתכונים מהספרייה (מיובאים + שהמלווה גילה) שמתאימים לארוחה וליתרה, מותאמים למנה שלי
  const buildChef = () => {
    for (const k of chef.keys) { cards.delete(k); ui.delete(k); }
    const opts = chefOptions({ ...base, profile: { ...p, kosher: true }, pantry: null, noCook: false, chef: chefOnly() }, b).filter(o => kosherMatch(o.chef.kosher, chef.filter));
    const ordered = [...opts.filter(o => chef.fresh.has(o.chef.id)), ...opts.filter(o => !chef.fresh.has(o.chef.id))];
    chef.keys = ordered.map(o => { const k = 'c-' + o.chef.id; cards.set(k, { opt: o, slot, seen: new Set() }); return k; });
  };
  const run = () => {
    ctxNow();
    for (const k of reg.keys) { cards.delete(k); ui.delete(k); }
    reg.keys = []; reg.idx = 0;
    const opts = suggestMeals({ ...base, diverse: true }, b, 3);
    for (const o of opts) { const k = 'r' + (reg.seq++); cards.set(k, { opt: o, slot, seen: new Set() }); reg.keys.push(k); }
    buildChef(); if (chef.mode === 'day') buildDay();
    draw();
  };
  const nextReg = () => {
    const cur = cards.get(reg.keys[reg.idx]);
    if (reg.idx < reg.keys.length - 1) { reg.idx++; return draw(); }
    const seen = new Set(reg.keys.map(k => cards.get(k).opt.templateId));
    const o = otherMeal({ ...base, avoidMethod: cur?.opt.method, avoidSauce: cur?.opt.sauce, ...(base.strict || !cur ? {} : keepGroup(cur.opt, [...fc.dayFams.keys()], p)) }, b, seen);
    if (!o) { reg.idx = 0; toast('עברנו על כל המנות שמתאימות — מתחילים מההתחלה'); return draw(); }
    const k = 'r' + (reg.seq++); cards.set(k, { opt: o, slot, seen: new Set() }); reg.keys.push(k); reg.idx = reg.keys.length - 1; draw();
  };
  // "גלה עוד": המלווה מנסח חיפוש לבד — לפי הארוחה, הטעם, המנות שכבר הוצעו והיתרה; שומר במאגר רק מתכון מלא
  const discover = async () => {
    if (chef.busy) return;
    chef.q = $('#wq', s.el)?.value.trim() || '';
    const ai = D.session.ai && (D.session.user?.aiConsent || (await (await import('./chat.js')).openAiConsent()));
    if (!ai) { chef.msg = D.session.ai ? 'כדי לחפש ברשת צריך לאשר שליחה לספק ה-AI.' : 'החיפוש ברשת לא פעיל כרגע (אין חיבור ל-Claude). המתכונים ברשימה נשארים זמינים.'; return draw(); }
    chef.busy = true; chef.msg = 'המלווה מנסח חיפוש לפי הארוחה, הטעם והיתרה שלך, פותח את עמודי המתכונים ובודק אותם… זה יכול לקחת דקה-שתיים.'; draw();
    const before = new Set(chefOnly().map(r => r.id));
    try {
      const r = await save('POST', '/api/chef/search', { slot, request: chef.q, discover: true, exclude: chefOnly().map(x => x.name).slice(0, 60) }, { quiet: true });
      await refresh(); ctxNow();
      const got = (r.cards || []).filter(c => c.type === 'meal' && c.chef?.id);
      const added = got.filter(c => !before.has(c.chef.id)).map(c => c.chef.id);
      for (const id of got.map(c => c.chef.id)) chef.fresh.add(id);
      buildChef();
      const shown = got.filter(c => chef.keys.includes('c-' + c.chef.id));
      chef.msg = shown.length ? `${added.length ? 'נוסף לספרייה' : 'כבר היה בספרייה'}: ${shown.map(c => c.name).join(', ')} — למעלה ברשימה.` : ([r.notice, r.text].filter(Boolean).join(' ') || 'לא נמצא מתכון שמתאים ליתרה. אפשר לנסות שוב או לכתוב משהו מסוים.');
    } catch (e) { chef.msg = 'החיפוש נכשל: ' + e.message; }
    chef.busy = false; draw();
    requestAnimationFrame(() => s.el.querySelector('.chefitem')?.scrollIntoView({ block: 'nearest' }));
  };
  // הקשה על מתכון שף: בונה את הארוחה ומשבצת אותה כ"מתוכננת" בארוחה שממנה נפתח החלון — פעם אחת בלבד
  const pickChef = async key => {
    if (chef.adding) return; chef.adding = true;
    s.el.querySelectorAll('[data-pickchef]').forEach(x => { x.disabled = true; });
    const o = cards.get(key).opt;
    try {
      const mine = entriesOn(date).filter(e => e.meal === slot && e.status !== 'eaten');
      const own = mine.filter(e => !isSuggestion(e));
      if (own.length && !(await confirmSheet('יש כבר תכנון לארוחה', `<p>ב${esc(label())} כבר שמרת ${own.length} פריטים. להחליף אותם ב"${esc(o.name)}"?</p>`, 'החלף', 'ביטול'))) { chef.adding = false; return draw(); }
      for (const x of mine) await del('/api/entries/' + x.id);
      await addOption(date, slot, o, { replace: false, once: `pick:${opened}:${slot}` });
      s.close(); toast(`${o.name} — שובץ ב${label()} כמתוכנן. סמן "אכלתי" אחרי הארוחה`); done();
    } catch (e) { chef.adding = false; toast(e.message); draw(); }
  };
  const ui = bindSwaps(s.el, cards, { date, redraw: draw, dayFams: () => fc.dayFams, other: () => null });
  on(s.el, '[data-tab]', 'click', (e, bt) => {
    const t = bt.dataset.tab;
    if (t === 'reg') { if (tab === 'reg') return nextReg(); tab = 'reg'; draw(); return $('#tab-reg', s.el)?.focus(); }
    if (tab === 'chef') return;
    tab = 'chef'; draw(); $('#tab-chef', s.el)?.focus();
  });
  on(s.el, '[data-pickchef]', 'click', (e, bt) => pickChef(bt.dataset.pickchef));
  on(s.el, '[data-cmode]', 'click', (e, bt) => { chef.mode = bt.dataset.cmode; if (chef.mode === 'day') buildDay(); draw(); s.el.querySelector(`[data-cmode="${chef.mode}"]`)?.focus(); });
  on(s.el, '[data-kf]', 'click', (e, bt) => { chef.filter = bt.dataset.kf; ctxNow(); buildChef(); if (chef.mode === 'day') buildDay(); draw(); s.el.querySelector(`[data-kf="${chef.filter}"]`)?.focus(); });
  on(s.el, '[data-dayalt]', 'click', (e, bt) => { const sl = bt.dataset.dayalt; chef.alt[sl] = (chef.alt[sl] || 0) + 1; buildDay(); draw(); s.el.querySelector(`[data-dayalt="${sl}"]`)?.focus(); });
  // "הוסף לארוחה שלי — כל התפריט": כל ארוחה פעם אחת; הצעות פתוחות באותן משבצות מתחלפות
  on(s.el, '[data-dayadd]', 'click', async (e, bt) => {
    if (chef.adding || !chef.day?.plan.length) return; chef.adding = true; bt.disabled = true;
    try {
      for (const x of chef.day.plan) {
        for (const en of entriesOn(date).filter(en => en.meal === x.slot && en.status !== 'eaten' && isSuggestion(en))) await del('/api/entries/' + en.id);
        await addOption(date, x.slot, x.option, { replace: false, once: `day:${opened}:${x.slot}` });
      }
      s.close(); toast(`תפריט השף נוסף: ${chef.day.plan.length} ארוחות כמתוכננות`); done();
    } catch (err) { chef.adding = false; toast(err.message); draw(); }
  });
  on(s.el, '[data-pendok]', 'click', async (e, bt) => { const [id, k] = bt.dataset.pendok.split('|'); const foodId = bt.closest('[data-pend]').querySelector('[data-pendsel]').value; await save('PUT', `/api/chef/${id}/resolve`, { k: +k, foodId }); await refresh(); ctxNow(); buildChef(); if (chef.mode === 'day') buildDay(); chef.msg = 'תודה — המתכון נבדק ונוסף לרשימה.'; draw(); });
  on(s.el, '[data-pendcat]', 'click', async (e, bt) => { const [id, k, cat] = bt.dataset.pendcat.split('|'); await save('PUT', `/api/chef/${id}/resolve`, { k: +k, cat }); await refresh(); ctxNow(); buildChef(); draw(); });
  on(s.el, '[data-discover]', 'click', () => discover());
  on(s.el, '[data-addopt]', 'click', async (e, bt) => { const c = cards.get(bt.dataset.addopt); bt.disabled = true; await addOption(date, slot, c.opt); s.close(); toast(`נוסף ל${label()}. סמן "אכלתי" אחרי הארוחה`); done(); });
  run();
}

async function openPlanDay(date, done) {
  await D.worldReady;
  const p = profile(date); const tgt = targetOn(date);
  if (!tgt) return toast('אין יעד יומי — סיים את השאלון');
  const day = dayDoc(date);
  const plan = planDay({ profile: p, target: tgt, foods: D.foods, entries: entriesOn(date), history: D.state.entries, date, locked: day.locked || [], recent: recentComps(date), maxPrep: +p.prepMinutes || 0, chef: chefLib(), likedFoods: likedFoods() });
  const keep = slots(date).filter(s => !plan.some(x => x.slot === s.id));
  const keptEntries = entriesOn(date).filter(e => keep.some(s => s.id === e.meal));
  const kept = keptEntries.reduce((a, e) => { const n = nutrients(foodOf(e), e.grams); a.k += n.kcal; a.p += n.protein; a.c += n.carbs; a.f += n.fat; return a; }, { k: 0, p: 0, c: 0, f: 0 });
  const cards = new Map(plan.map((x, i) => ['d' + i, { opt: x.option, slot: x.slot, budget: x.budget, alts: x.alts ? [...x.alts] : null, altIdx: 0, seen: new Set() }]));
  const s = openSheet({ title: 'יום שלם', body: '<div id="pdb"></div>', foot: plan.length ? '<button class="btn" data-all>הוסף את כל היום לתכנון</button>' : '' });
  const added = new Set();
  const draw = () => {
    const sum = [...cards.values()].reduce((a, c) => { a.k += c.opt.totals.kcal; a.p += c.opt.totals.protein; a.c += c.opt.totals.carbs; a.f += c.opt.totals.fat; return a; }, { ...kept });
    $('#pdb', s.el).innerHTML = `${menuPrefsHtml(date)}${keep.length ? `<div class="note">נשארות כמו שהן (נאכלו, נשמרו להמשך או ננעלו): ${keep.map(k => esc(k.label)).join(', ')}</div>` : ''}
      ${plan.length ? [...cards.entries()].map(([key, c]) => `<h3 style="margin-top:14px">${esc(slots(date).find(x => x.id === c.slot)?.label)}</h3>${c.alts ? '<div class="small muted">יש ארוחה עיקרית אחת היום — בחר מה מתחשק:</div>' : ''}${suggestionHtml(c.opt, key, ui.get(key), { alts: c.alts, altIdx: c.altIdx, addLabel: added.has(key) ? 'נוסף ✓ — לחץ שוב לעדכון' : 'הוסף לתכנון' })}`).join('') : '<div class="empty-state">כל הארוחות נעולות או נאכלו.</div>'}
      <div class="card tight" style="margin-top:12px" id="daysum">סה״כ ביום: <b>${n0(sum.k)}</b> / ${tgt.kcal} קק״ל · <b>${n0(sum.p)}</b> / ${tgt.protein} ג׳ חלבון · ${n0(sum.c)} ג׳ פחמימה · ${n0(sum.f)} ג׳ שומן</div>`;
  };
  // מקורות החלבון של שאר היום: ארוחות שנשארות + שאר הכרטיסים (אחרי עוף בצהריים — דג או בקר בערב)
  const dayFams = key => {
    const m = new Map(familyContext({ entries: keptEntries, foods: D.foods, date, slot: null }).dayFams);
    for (const [k, c] of cards) if (k !== key && c.opt.fam) m.set(c.opt.fam, (m.get(c.opt.fam) || 0) + 1);
    return m;
  };
  const ui = bindSwaps(s.el, cards, {
    date, redraw: draw, dayFams,
    other: (key, seen) => { const c = cards.get(key); const fc = familyContext({ entries: D.state.entries, foods: D.foods, date, slot: c.slot });
      const dayT = new Set([...cards.entries()].filter(([k]) => k !== key).map(([, x]) => x.opt.templateId));
      const rc = recipeContext({ entries: D.state.entries.filter(e => e.date !== date), date, slot: c.slot });
      return otherMeal({ foods: D.foods, slot: c.slot, profile: p, maxPrep: +p.prepMinutes || 0, recent: recentComps(date), dayFams: dayFams(key), weekFams: fc.weekFams, ...rc, dayT, chef: chefLib(), likedFoods: likedFoods(), avoidMethod: c.opt.method, avoidSauce: c.opt.sauce, ...keepGroup(c.opt, [...dayFams(key).keys()], p) }, c.budget, new Set([...seen, ...dayT])); },
  });
  // אחרי שמירת פרופיל האכילה: הארוחות כבר נבנו מחדש — פותחים את החלון מחדש כדי לראות את ההצעות המעודכנות
  on(s.el, '[data-eating]', 'click', () => openEatingProfile({ date, onSaved: () => { s.close(); done(); openPlanDay(date, done); } }));
  // כל ארוחה נשמרת פעם אחת: הוספה (או הוספה חוזרת) מחליפה את מה שתוכנן לאותה ארוחה
  on(s.el, '[data-addopt]', 'click', async (e, b) => { const c = cards.get(b.dataset.addopt); await addOption(date, c.slot, c.opt, { replace: true }); added.add(b.dataset.addopt); draw(); done(); });
  on(s.el, '[data-all]', 'click', async () => { for (const c of cards.values()) await addOption(date, c.slot, c.opt, { replace: true }); s.close(); toast('היום נבנה. אפשר לשנות כל רכיב'); done(); });
  draw();
}
