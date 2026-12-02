// "איך מכינים?" — תצוגת המתכון בתוך כרטיס הארוחה (בלי לצאת מהתפריט היומי).
// המתכון נבנה מהפריטים שבצלחת (shared/recipe.js); מספר המנות וההערות האישיות נשמרים ביומן היום.
import { buildRecipe } from '/shared/recipe.js';
import { esc } from './ui.js';
import { kosherBadge } from '/shared/kosher.js';

// אילו מתכונים פתוחים — כדי שיישארו פתוחים אחרי שינוי מנות / החלפת תוספת / ציור מחדש
const OPEN = new Set();
let wired = false;
function wire() {
  if (wired) return; wired = true;
  document.addEventListener('toggle', e => {
    const d = e.target; if (!(d instanceof HTMLDetailsElement) || !d.dataset.howkey) return;
    d.open ? OPEN.add(d.dataset.howkey) : OPEN.delete(d.dataset.howkey);
    const s = d.querySelector('summary'); if (s) s.setAttribute('aria-expanded', String(d.open));
  }, true);
}

/** items: [{ comp, foodId, grams, unit, qty, label, _f }] */
export function recipeFor(items, { templateId, servings = 1, homeRecipes = [], source = null, title = null } = {}) {
  return buildRecipe(items, { templateId, servings, homeRecipes, source, title, foodOf: i => i._f || {} });
}

/**
 * key — מזהה יציב לכרטיס (למשל "2026-11-30|dinner" או "sugg|s1").
 * editable — בכרטיס ארוחה ביומן: אפשר לשנות מנות ולכתוב הערות (נשמר). בהצעה: מנה אחת, לקריאה.
 */
export function recipeHtml(r, key, { editable = false, notes = '', slot = '' } = {}) {
  wire();
  const open = OPEN.has(key);
  const id = 'rcp-' + key.replace(/[^a-z0-9]/gi, '');
  const states = r.ingredients.some(i => i.state);
  return `<details class="recipe" data-howkey="${esc(key)}" ${open ? 'open' : ''}>
    <summary class="howbtn" aria-expanded="${open}" aria-controls="${id}"><span aria-hidden="true">👩‍🍳</span> איך מכינים?</summary>
    <div class="rcp" id="${id}">
      <h4 class="rtitle">${esc(r.title)}</h4>
      <div class="rmeta">
        ${editable ? `<span class="rserv" role="group" aria-label="מספר מנות"><button type="button" class="cupbtn sm" data-rsv="${esc(slot)}|-1" aria-label="פחות מנות" ${r.servings <= 1 ? 'disabled' : ''}>−</button><b class="num" data-rservings>${r.servings}</b> ${r.servings === 1 ? 'מנה' : 'מנות'}<button type="button" class="cupbtn sm" data-rsv="${esc(slot)}|1" aria-label="יותר מנות" ${r.servings >= 12 ? 'disabled' : ''}>+</button></span>`
          : `<span>🍽️ <b>${r.servings}</b> ${r.servings === 1 ? 'מנה' : 'מנות'}</span>`}
        <span>⏱ הכנה <b class="num">${r.prepMin}</b> דק׳</span>${r.cookMin ? `<span>🔥 בישול <b class="num">${r.cookMin}</b> דק׳</span>` : '<span>בלי בישול</span>'}
      </div>
      ${r.servings > 1 ? `<p class="tiny muted">הכמויות כאן ל-${r.servings} מנות. הערכים התזונתיים בכרטיס הם למנה אחת.</p>` : ''}
      ${r.kosher ? `<p class="small kline"><b>${esc(kosherBadge(r.kosher))}</b>${r.kosherOf ? ` · גרסה כשרה בהשראת ${esc(r.kosherOf)}` : ''}</p>${r.kosher.changes?.length ? `<p class="tiny muted">ההחלפה לכשרות: ${esc(r.kosher.changes.join(' · '))}. השלבים והערכים עודכנו בהתאם.</p>` : ''}` : ''}
      ${r.chefName ? `<p class="small" style="margin:4px 0">👨‍🍳 ${esc(r.chefName)}${r.waitMin ? ` · זמן עבודה ${r.prepMin + r.cookMin} דק׳ · המתנה ${r.waitMin >= 120 ? Math.round(r.waitMin / 60) + ' שעות' : r.waitMin + ' דק׳'}` : ''}</p>` : ''}
      ${r.options ? `<p class="small">🔁 ${esc(r.options)}</p>` : ''}${r.partNote ? `<p class="small">🧩 ${esc(r.partNote)}</p>` : ''}
      ${r.batch ? `<h5>כמה להכין — המתכון המקורי${r.serves ? ` (${r.serves} ${r.units ? 'יחידות' : 'מנות'})` : ''}</h5>${r.servesNote ? `<p class="tiny muted">${esc(r.servesNote)}</p>` : ''}<ul class="ring batch">${r.batch.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <h5>${r.batch ? `כמה לשים בצלחת שלי${r.units ? `: ${esc(r.units)}` : ''}` : 'מצרכים'}</h5>
      <ul class="ring">${r.ingredients.map(i => `<li><span class="amt">${esc(i.amount)}</span> <span class="nm">${esc(i.name)}</span>${i.mine ? ' <span class="stt mine">ההתאמה שלי</span>' : ''}${i.state ? ` <span class="stt ${i.state === 'לפני בישול' ? 'raw' : 'ck'}">${esc(i.state)}</span>` : ''}${i.prep ? `<small class="prepn ${esc(i.prepKind || '')}" data-rprep>${i.prepKind === 'cook' ? '⚖️ ' : ''}${esc(i.prep)}</small>` : ''}${i.note ? `<small>${esc(i.note)}</small>` : ''}${i.hechsher?.length ? `<small class="hech">✡︎ ${esc(i.hechsher.join(' · '))}</small>` : ''}</li>`).join('')}</ul>
      ${states ? '<p class="tiny muted">"אחרי בישול" / "לפני בישול" — לפי איזה משקל חושבו הערכים התזונתיים. כשכתוב "אחרי בישול" שוקלים את המוכן בצלחת.</p>' : ''}
      ${r.spices ? `<p class="small"><b>תבלינים</b> (לא משנים את הערכים): ${esc(r.spices)}</p>` : ''}
      ${r.notes.map(n => `<div class="note"><b>המתכון הביתי שלך: ${esc(n.name)}</b>${n.items.length ? `<ul class="ring">${n.items.map(x => `<li><span class="amt">${esc(x.amount)}</span> ${esc(x.name)}</li>`).join('')}</ul>` : ''}${n.text ? `<p style="white-space:pre-line;margin:6px 0 0">${esc(n.text)}</p>` : ''}</div>`).join('')}
      <h5>שלבי הכנה</h5>
      <ol class="rsteps">${r.steps.map(s => `<li><b class="st-t">${esc(s.title)}</b><p>${esc(s.text)}</p>
        ${s.heat || s.time || s.done ? `<div class="rchips">${s.heat ? `<span>🔥 ${esc(s.heat)}</span>` : ''}${s.time ? `<span>${s.wait ? '⏳ המתנה' : '⏱'} ${esc(s.time)}</span>` : ''}${s.done ? `<span>✔ מוכן כש: ${esc(s.done)}</span>` : ''}</div>` : ''}
        ${s.par ? `<div class="rpar">↔ ${esc(s.par)}</div>` : ''}</li>`).join('')}</ol>
      ${r.tip ? `<div class="note ok cheftip"><b>👨‍🍳 טיפ שף:</b> ${esc(r.tip)}</div>` : ''}
      ${r.chefChanged ? `<p class="tiny muted">החלפת מצרך במתכון "${esc(r.chefChanged)}", ולכן ההוראות כאן נבנו מהפריטים שבצלחת שלך.</p>` : ''}
      ${r.source?.type === 'web' && r.source.url ? `<p class="small">המתכון המקורי: <a href="${esc(r.source.url)}" target="_blank" rel="noopener noreferrer">${esc(r.source.site || r.source.title || 'קישור')} ↗</a></p>` : ''}
      ${editable ? `<label class="small" for="${id}-n"><b>ההערות שלי למתכון</b></label>
        <textarea class="in" id="${id}-n" data-rnotes="${esc(slot)}" rows="2" maxlength="2000" placeholder="למשל: פחות חריף, 5 דקות יותר בתנור">${esc(notes)}</textarea>
        <button type="button" class="btn xs soft" data-rnsave="${esc(slot)}" style="margin-top:6px">שמור הערות</button>` : ''}
    </div></details>`;
}
