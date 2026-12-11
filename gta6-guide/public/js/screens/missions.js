// מסך ״משימות״ — חיפוש בעברית/אנגלית/שפה חופשית, ורמזים מדורגים עד פתרון מלא
import { h, verifyTag, sourcesBlock, glyphSvg, toast, twice } from '../ui.js';
import { S, st, toggleMark, isMarked } from '../store.js';
import { searchMissions, byKey, missionDone, placeXY } from '../shared/logic.js';
import { moneyRange } from '../shared/text.js';
import { go } from '../app.js';

let query = '';
const reveal = new Map(); // stepId → כמה רמזים נחשפו (-1 = פתרון מלא)

export function renderMissions(view, r) {
  if (r.arg) return missionPage(view, r.arg, r.q.get('step'));
  const ms = [...(S.data.entities.mission || [])].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  view.append(h('h1', null, 'משימות'));
  const results = h('div', { class: 'list' });
  const input = h('input', { type: 'search', id: 'mission-q', value: query, placeholder: 'שם משימה, או ״הגעתי לסימון והמשימה לא מתקדמת״', 'aria-label': 'חיפוש משימה',
    oninput: (e) => { query = e.target.value; draw(); } });
  view.append(h('div', { class: 'search' }, input), h('div', { style: { height: '12px' } }), results);

  function draw() {
    results.replaceChildren();
    if (!ms.length) {
      results.append(h('div', { class: 'card' }, h('b', null, 'עדיין אין מדריכי משימות מאומתים'),
        h('p', { class: 'muted small' }, 'המדריכים נוספים אוטומטית מהאתרים שחיברת בהגדרות. בלי חילוץ אוטומטי (מפתח בינה מלאכותית בשרת), אתר רגיל נשמר כקישור למדריך בלבד.'),
        h('a', { class: 'btn secondary', href: '#/settings' }, 'מקורות מידע')));
      return;
    }
    if (!query.trim()) {
      for (const m of ms) results.append(missionRow(m));
      return;
    }
    const found = searchMissions(ms, query);
    if (!found.length) { results.append(h('div', { class: 'empty' }, 'לא מצאתי משימה או שלב שמתאימים. נסה את שם המשימה כפי שמופיע במשחק, או תאר מה קורה במילים אחרות.')); return; }
    if (found.length > 1) results.append(h('div', { class: 'small muted' }, 'נמצאו כמה התאמות — בחר משימה ושלב:'));
    for (const f of found) {
      results.append(h('button', { class: 'item', onclick: () => go(`#/missions/${encodeURIComponent(f.mission.id)}${f.step ? `?step=${encodeURIComponent(f.step.key)}` : ''}`) },
        h('div', { class: 't' }, f.mission.name_he || f.mission.name_en, f.mission.name_en && f.mission.name_he ? h('span', { class: 'en' }, ` · ${f.mission.name_en}`) : null),
        f.step ? h('div', { class: 'small' }, 'שלב: ', f.step.title_he || f.step.title_en) : null,
        h('div', { class: 'tiny dim' }, f.why)));
    }
  }
  draw();
  if (query) { input.focus(); input.setSelectionRange(query.length, query.length); }
}

function missionRow(m) {
  const done = missionDone(S.data, st(), S.marks, m);
  return h('a', { class: 'item', href: `#/missions/${encodeURIComponent(m.id)}` },
    h('div', { class: 'row between' }, h('div', { class: 't' }, m.name_he || m.name_en), done ? h('span', { class: 'tag done' }, '✓ הושלמה') : verifyTag(m)),
    m.name_en ? h('div', { class: 'en small' }, m.name_en) : null);
}

function missionPage(view, id, stepKey) {
  const m = (S.data.entities.mission || []).find((x) => x.id === id);
  if (!m) { view.append(h('div', { class: 'empty' }, 'המשימה לא נמצאה.'), h('a', { class: 'btn secondary', href: '#/missions' }, 'חזרה')); return; }
  const startPl = byKey(S.data, 'place', m.start_place);
  view.append(
    h('a', { class: 'btn ghost', href: '#/missions' }, '→ כל המשימות'),
    h('div', { class: 'card' },
      h('div', { class: 'row between' }, h('span', { class: 'kicker' }, m.chapter || 'משימה'), verifyTag(m)),
      h('div', { class: 'title' }, m.name_he || m.name_en),
      m.name_en ? h('div', null, h('span', { class: 'muted small' }, 'במשחק: '), h('span', { class: 'ltr', style: { fontWeight: 700 } }, m.name_en)) : null,
      h('dl', { class: 'kv' },
        h('dt', null, 'היכן מתחילים'), h('dd', null, startPl ? (startPl.name_he || startPl.name_en) : (m.start_he || 'לא אומת')),
        h('dt', null, 'מה צריך קודם'), h('dd', null, (m.prerequisites || []).length ? m.prerequisites.map((k) => byKey(S.data, 'mission', k)?.name_he || k).join(', ') : 'לא ידוע על דרישה מוקדמת'),
        h('dt', null, 'התגמול הידוע'), h('dd', null, m.reward_he || (m.reward_money != null ? h('span', { class: 'money' }, moneyRange(m.reward_money)) : 'לא אומת'))),
      h('div', { class: 'btns two' },
        startPl && placeXY(S.data, startPl) ? h('button', { class: 'btn secondary', onclick: () => go(`#/map?focus=${encodeURIComponent(startPl.id)}`) }, '⌖ נקודת ההתחלה במפה') : null,
        h('button', { class: 'btn secondary', 'aria-pressed': String(isMarked(m.id, 'done')), onclick: () => toggleMark(m.id, 'done') }, isMarked(m.id, 'done') ? '✓ סיימתי (לחץ לביטול)' : 'סיימתי את המשימה')),
      sourcesBlock(m)));

  view.append(h('h2', null, 'שלבים'));
  if (!(m.steps || []).length) view.append(h('div', { class: 'empty' }, 'למשימה הזאת עדיין אין פירוט שלבים מאומת.'));
  for (const s of m.steps || []) view.append(stepCard(m, s, s.key === stepKey));
  if (stepKey) setTimeout(() => document.querySelector(`[data-step="${CSS.escape(stepKey)}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50);
}

function stepCard(m, s, open) {
  const sid = `${m.id}#${s.key}`;
  const box = h('div', { class: 'card', 'data-step': s.key });
  const pl = byKey(S.data, 'place', s.place);
  const draw = () => {
    const n = reveal.get(sid) ?? (open ? 1 : 0);
    const hints = s.hints || [];
    box.replaceChildren(...[
      h('div', { class: 't', style: { fontWeight: 800 } }, s.title_he || s.title_en || 'שלב'),
      s.title_en && s.title_he ? h('div', { class: 'en small' }, s.title_en) : null,
      n === 0 ? h('p', { class: 'small muted' }, 'הרמזים והפתרון מוסתרים כדי לא להרוס לך את ההפתעה.') : null,
      hints.slice(0, n === -1 ? hints.length : n).map((t, i) => h('p', null, h('b', null, i === 0 ? 'רמז: ' : `רמז ${i + 1}: `), t)),
      n === -1 ? h('div', { class: 'spoiler' }, h('b', null, 'פתרון מלא'),
        h('ol', { class: 'steps' }, (s.solution || []).map((t) => h('li', null, t))),
        !(s.solution || []).length ? h('p', { class: 'muted small' }, 'אין עדיין פתרון מלא מאומת לשלב הזה.') : null) : null,
      (s.buttons || []).length && s.buttons_verified && n !== 0 ? h('div', null, h('div', { class: 'small muted' }, 'לחיצה בשלט:'),
        h('div', { class: 'pad', dir: 'ltr' }, s.buttons.map((g) => h('span', { html: glyphSvg(g) })))) : null,
      h('div', { class: 'btns two' },
        n === 0 ? h('button', { class: 'btn primary', onclick: () => { reveal.set(sid, 1); draw(); } }, 'הצג רמז') : null,
        n > 0 && n < hints.length ? h('button', { class: 'btn secondary', onclick: () => { reveal.set(sid, n + 1); draw(); } }, 'עוד רמז') : null,
        n !== -1 ? h('button', { class: 'btn secondary', onclick: (e) => { if (twice(e.currentTarget, 'ספוילר! לחץ שוב כדי להציג')) { reveal.set(sid, -1); draw(); } } }, 'הצג פתרון מלא') : null,
        n === -1 ? h('button', { class: 'btn secondary', onclick: () => { reveal.set(sid, 0); draw(); } }, 'הסתר ספוילרים') : null,
        pl && placeXY(S.data, pl) ? h('button', { class: 'btn secondary', 'data-act': 'step-map', onclick: () => go(`#/map?focus=${encodeURIComponent(pl.id)}`) }, '⌖ הנקודה במפה') : null),
    ].flat(Infinity).filter((x) => x != null));
  };
  draw();
  return box;
}
export { toast };
