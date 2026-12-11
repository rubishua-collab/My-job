// מסך ״קודים״ — איפה מזינים, אילו קודים אומתו ל־GTA 6 ב־PS5 ואיך מפעילים
import { h, liveSheet, verifyTag, sourcesBlock, padRow, copyRow, fmtDate } from '../ui.js';
import { S, st, saveState, toggleMark, isMarked, platform } from '../store.js';
import { isVerified, searchCodes, codeTopic, codeForPlatform, byKey, placeXY } from '../shared/logic.js';
import { go } from '../app.js';

const PLAT_HE = { PS5: 'PS5', PS5PRO: 'PS5 Pro' };
const METHOD_HE = { buttons: 'רצף כפתורים בשלט', phone: 'מספר בטלפון שבתוך המשחק', text: 'הזנת טקסט', menu: 'דרך תפריט' };
let query = '';

export function renderCodes(view, r) {
  const plat = platform();
  const all = S.data.entities.code || [];
  const verified = all.filter((c) => isVerified(c) && codeForPlatform(c, plat) && c.mode !== 'online');
  const pending = all.filter((c) => !verified.includes(c));
  const methods = (S.data.entities.code_method || []).filter(isVerified);

  view.append(h('button', { class: 'btn primary big block', 'data-act': 'where-enter', onclick: () => whereSheet(verified, methods, plat) }, `איפה מזינים קוד ב־${PLAT_HE[plat]}?`));
  view.append(h('h1', { style: { marginTop: '16px' } }, 'קודים'));
  view.append(h('div', { class: 'small muted' }, `מוצגים רק קודים שאומתו ל־GTA 6 ול־${PLAT_HE[plat]} · `, h('a', { href: '#/settings' }, 'שינוי פלטפורמה')));

  const out = h('div', { class: 'list', style: { marginTop: '12px' } });
  const input = h('input', { type: 'search', id: 'code-q', value: query, placeholder: 'מה אתה רוצה שיקרה? למשל ״כסף״, ״להיפטר מהמשטרה״', 'aria-label': 'חיפוש קוד',
    oninput: (e) => { query = e.target.value; draw(); } });
  const cats = [...new Set(verified.map((c) => c.category_he).filter(Boolean))];
  view.append(h('div', { style: { marginTop: '10px' } }, input));
  if (cats.length) view.append(h('div', { class: 'chips scroll-x', style: { marginTop: '10px' } }, cats.map((c) => h('button', { class: 'chip', onclick: () => { query = c; input.value = c; draw(); } }, c))));
  view.append(out);

  function draw() {
    out.replaceChildren();
    const favs = verified.filter((c) => isMarked(c.id, 'favorite'));
    if (!query.trim()) {
      if (favs.length) { out.append(h('h2', null, '★ המועדפים שלי')); favs.forEach((c) => out.append(codeRow(c))); }
      if (!verified.length) out.append(h('div', { class: 'card warn' }, h('b', null, `עדיין לא נמצאו קודים מאומתים ל־GTA 6 ב־${PLAT_HE[plat]}`),
        h('p', { class: 'small' }, `קוד מוצג כאן רק אחרי שאומת במקור רשמי או בשני מקורות בלתי תלויים עם אותו רצף הפעלה. המקורות נבדקו לאחרונה: ${fmtDate(S.data.lastOk?.finished_at, true)}.`)));
      else { out.append(h('h2', null, 'כל הקודים המאומתים')); verified.filter((c) => !favs.includes(c)).forEach((c) => out.append(codeRow(c))); }
    } else {
      const found = searchCodes(verified, query);
      if (found.length) found.forEach((c) => out.append(codeRow(c)));
      else {
        const topic = codeTopic(query);
        out.append(h('div', { class: 'card warn', 'data-none': '' },
          h('b', null, topic ? `לא נמצא קוד ${topic.he} מאומת ל־GTA 6 ב־${PLAT_HE[plat]}` : `לא נמצא קוד מאומת ל־GTA 6 ב־${PLAT_HE[plat]} עבור ״${query}״`),
          h('p', { class: 'small muted' }, `המקורות נבדקו לאחרונה: ${fmtDate(S.data.lastOk?.finished_at, true)}.`),
          topic?.key === 'money' ? h('div', { class: 'btns' }, h('button', { class: 'btn secondary', onclick: () => go('#/money') }, 'הצג דרכים להרוויח כסף במשחק')) : null));
      }
    }
    if (pending.length) out.append(h('details', { class: 'card small' }, h('summary', null, `ממתינים לאימות (${pending.length})`),
      h('p', { class: 'muted' }, 'קודים שהופיעו במקור אחד בלבד, בלי ציון פלטפורמה מתאים או עם רצפים סותרים. הוראות ההפעלה שלהם לא מוצגות עד שיאומתו.'),
      pending.map((c) => h('div', null, '• ', c.name_he || c.name_en, c.name_en && c.name_he ? h('span', { class: 'en' }, ` · ${c.name_en}`) : null, ' ', verifyTag(c)))));
  }
  draw();
  if (query) input.focus();
  if (r.arg) { const c = verified.find((x) => x.id === r.arg); if (c) codeSheet(c); }
}

function codeRow(c) {
  return h('button', { class: 'item', 'data-code': c.id, onclick: () => codeSheet(c) },
    h('div', { class: 'row between' }, h('span', { class: 't' }, isMarked(c.id, 'favorite') ? '★ ' : '', c.name_he || c.name_en), verifyTag(c)),
    c.name_en && c.name_he ? h('div', { class: 'en small' }, c.name_en) : null,
    c.effect_he ? h('div', { class: 'small' }, c.effect_he) : null);
}

function codeSheet(c) {
  let show = false;
  const plat = platform();
  liveSheet(() => {
    const pl = byKey(S.data, 'place', c.place);
    return h('div', { 'data-code-card': c.id },
      h('div', { class: 'row between' }, h('span', { class: 'kicker' }, c.category_he || 'קוד'), verifyTag(c)),
      h('div', { class: 'title' }, c.name_he || c.name_en), c.name_en ? h('div', { class: 'en' }, c.name_en) : null,
      c.effect_he ? h('p', null, c.effect_he) : null,
      h('dl', { class: 'kv' },
        h('dt', null, 'פלטפורמה'), h('dd', null, (c.platforms || []).join(', '), codeForPlatform(c, plat) ? ` · ✓ מתאים ל־${PLAT_HE[plat]}` : ''),
        h('dt', null, 'מצב משחק'), h('dd', null, c.mode === 'online' ? 'אונליין' : 'מצב סיפור'),
        h('dt', null, 'איך מפעילים'), h('dd', null, METHOD_HE[c.method] || 'לא אומת'),
        h('dt', null, 'איפה הדמות צריכה להיות'), h('dd', null, c.where === 'anywhere' ? 'בכל מקום — אומת' : c.where === 'place' ? (c.where_he || (pl ? pl.name_he || pl.name_en : 'במקום מסוים')) : 'לא אומת'),
        c.unlock_he ? [h('dt', null, 'איך פותחים את הקוד'), h('dd', null, c.unlock_he)] : null),
      c.effects_he ? h('div', { class: 'card warn small' }, h('b', null, 'שים לב לפני שמפעילים: '), c.effects_he) : null,
      !show ? h('div', { class: 'btns' }, h('button', { class: 'btn primary big', 'data-act': 'how', onclick: () => { show = true; window.dispatchEvent(new Event('gta6:refresh')); } }, 'איך מפעילים?')) : h('div', { class: 'stack', style: { marginTop: '12px' } },
        c.method === 'buttons' ? [h('div', { class: 'small muted' }, 'לחץ לפי הסדר, משמאל לימין:'), padRow(c.inputs)] : null,
        c.method === 'phone' && c.phone ? [h('div', { class: 'small muted' }, 'חייג בטלפון שבתוך המשחק:'), copyRow(c.phone)] : null,
        c.method === 'text' && c.text ? [h('div', { class: 'small muted' }, 'הקלד:'), copyRow(c.text)] : null,
        c.menu_he ? h('p', null, c.menu_he) : null,
        (c.steps_he || []).length ? h('ol', { class: 'steps' }, c.steps_he.map((t) => h('li', null, t))) : null,
        h('dl', { class: 'kv' },
          h('dt', null, 'איך תדע שהופעל'), h('dd', null, c.confirm_he || 'לא אומת'),
          h('dt', null, 'כמה זמן זה נמשך'), h('dd', null, c.duration_he || 'לא אומת'),
          h('dt', null, 'איך מבטלים'), h('dd', null, c.cancel_he || 'לא אומת'))),
      h('div', { class: 'btns two' },
        h('button', { class: 'btn secondary', 'aria-pressed': String(isMarked(c.id, 'favorite')), onclick: () => toggleMark(c.id, 'favorite') }, isMarked(c.id, 'favorite') ? '★ במועדפים' : '☆ שמור למועדפים'),
        pl && placeXY(S.data, pl) ? h('button', { class: 'btn secondary', onclick: () => go(`#/map?focus=${encodeURIComponent(pl.id)}`) }, '⌖ הצג נקודת הפעלה במפה') : null),
      sourcesBlock(c));
  });
}

function whereSheet(verified, methods, plat) {
  let pick = '';
  liveSheet(() => {
    const kinds = [...new Set(verified.map((c) => c.method).filter(Boolean))];
    const relevant = (code) => methods.filter((m) => !m.applies_to?.length || (code && m.applies_to.includes(code.key)) || (code && m.method === code.method));
    const chosen = verified.find((c) => c.id === pick);
    const shown = chosen ? relevant(chosen) : methods.filter((m) => !m.applies_to?.length);
    return h('div', { 'data-where': '' },
      h('h2', null, `איפה מזינים קוד ב־${PLAT_HE[plat]}?`),
      !methods.length ? h('div', { class: 'card warn' },
        h('b', null, 'עדיין אין שיטת הזנה מאומתת ל־GTA 6.'),
        h('p', { class: 'small' }, `לא נמצא מקור רשמי, או שני מקורות בלתי תלויים, שמתארים איך מזינים קודים ב־GTA 6 ב־${PLAT_HE[plat]}. המקורות נבדקו לאחרונה: ${fmtDate(S.data.lastOk?.finished_at, true)}.`)) : null,
      methods.length && kinds.length > 1 ? h('div', null, h('label', { class: 'lbl' }, 'השיטה תלויה בקוד — בחר קוד:'),
        h('select', { onchange: (e) => { pick = e.target.value; window.dispatchEvent(new Event('gta6:refresh')); } }, h('option', { value: '' }, 'בחר קוד…'),
          verified.map((c) => h('option', { value: c.id, selected: c.id === pick }, c.name_he || c.name_en)))) : null,
      shown.map((m) => h('div', { class: 'card' }, h('div', { class: 'row between' }, h('b', null, m.title_he || METHOD_HE[m.method]), verifyTag(m)),
        h('ol', { class: 'steps' }, (m.steps_he || []).map((t) => h('li', null, t))), sourcesBlock(m))),
      chosen ? h('div', { class: 'btns' }, h('button', { class: 'btn secondary', onclick: () => codeSheet(chosen) }, `הוראות מדויקות ל״${chosen.name_he || chosen.name_en}״`)) : null);
  });
}
export { saveState };
