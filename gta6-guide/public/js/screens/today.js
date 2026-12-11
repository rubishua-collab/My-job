// מסך ״היום״ — מה כדאי לעשות עכשיו
import { h, fmtDate, verifyTag } from '../ui.js';
import { S, st, saveState, setMark, isMarked } from '../store.js';
import { recommend, GOALS, missionDone, placeXY } from '../shared/logic.js';
import { go } from '../app.js';

const TIMES = [10, 20, 40, 60, 120];
const STAGES = { start: 'רק התחלתי', early: 'תחילת הסיפור', mid: 'אמצע הסיפור', late: 'קרוב לסוף', finished: 'סיימתי את הסיפור' };
const INTERESTS = { story: 'הסיפור', money: 'כסף', explore: 'גילוי מקומות', collect: 'פריטי אספנות', codes: 'קודים', events: 'אירועים' };

export function unreadNews() {
  const seen = st().newsSeenAt || '';
  const topics = st().notifTopics;
  return (S.data.news || []).filter((n) => n.created_at > seen && (!topics || topics.includes(n.topic))).length;
}

export function renderToday(view) {
  const s = st();
  if (!s.onboarded) { view.append(onboarding()); return; }
  const unread = unreadNews();
  view.append(h('div', { class: 'topbar' },
    h('h1', null, 'מה עושים עכשיו?'),
    h('div', { class: 'row' },
      h('a', { class: 'iconbtn', href: '#/news', 'aria-label': 'מה חדש' }, '🔔', h('span', null, 'מה חדש'), unread ? h('span', { class: 'badge' }, unread) : null),
      h('a', { class: 'iconbtn', href: '#/settings', 'aria-label': 'הגדרות' }, '⚙'))),
    h('div', { style: { height: '12px' } }));

  const goal = s.goal || 'any', minutes = s.minutes || 20;
  view.append(h('div', { class: 'card stack' },
    h('div', { class: 'small muted' }, 'המטרה שלי עכשיו'),
    h('div', { class: 'chips' }, Object.entries(GOALS).map(([k, t]) => h('button', { class: 'chip', 'aria-pressed': String(goal === k), onclick: () => saveState({ goal: k, skipped: [] }) }, t))),
    h('div', { class: 'small muted' }, 'כמה זמן יש לי'),
    h('div', { class: 'chips' }, TIMES.map((m) => h('button', { class: 'chip', 'aria-pressed': String(minutes === m), onclick: () => saveState({ minutes: m, skipped: [] }) }, m >= 120 ? 'שעתיים+' : `${m} דק׳`)))));

  const recs = recommend(S.data, s, S.marks, { goal, minutes, exclude: s.skipped || [] });
  if (!recs.length) {
    const any = ['mission', 'money', 'place'].some((t) => S.data.entities[t]?.length);
    view.append(h('div', { class: 'card hero' },
      h('div', { class: 'kicker' }, 'ההמלצה שלי'),
      h('div', { class: 'title' }, any ? 'אין כרגע המלצה שמתאימה לבחירה שלך' : 'עדיין אין מספיק מידע מאומת כדי להמליץ'),
      h('p', { class: 'muted' }, any
        ? 'נסה מטרה אחרת או יותר זמן. אם דילגת על הכול — אפס את הדילוגים.'
        : `לא נמצאו עדיין משימות, הזדמנויות כסף או נקודות מפה מהמקורות המחוברים. הבדיקה המוצלחת האחרונה: ${fmtDate(S.data.lastOk?.finished_at, true)}.`),
      h('div', { class: 'btns two' },
        (s.skipped || []).length ? h('button', { class: 'btn secondary', onclick: () => saveState({ skipped: [] }) }, 'אפס דילוגים') : null,
        h('a', { class: 'btn secondary', href: '#/settings' }, 'חבר אתר מידע'))));
  } else {
    view.append(recCard(recs[0], true));
    if (recs.length > 1) {
      view.append(h('h2', null, 'או אולי'));
      for (const r of recs.slice(1, 3)) view.append(recCard(r, false));
    }
  }

  // ההתקדמות שלי
  const ms = S.data.entities.mission || [];
  const done = ms.filter((m) => missionDone(S.data, s, S.marks, m)).length;
  view.append(h('div', { class: 'card small', style: { marginTop: '16px' } },
    h('div', { class: 'row between' }, h('b', null, 'ההתקדמות שלי'), h('button', { class: 'btn ghost', onclick: () => saveState({ onboarded: false }) }, 'עדכן')),
    h('div', { class: 'muted' }, `שלב: ${STAGES[s.profile?.stage] || 'לא צוין'}`,
      ms.length ? ` · משימות שסיימתי: ${done} מתוך ${ms.length} שיש עליהן מידע` : ''),
    h('div', { class: 'dim tiny' }, `המידע נבדק לאחרונה: ${fmtDate(S.data.lastOk?.finished_at, true)} · בדיקה אוטומטית כל ${S.data.intervalHours} שעות`)));
}

function recCard(r, hero) {
  const s = st();
  const e = r.entity;
  const xy = r.place ? placeXY(S.data, r.place) : null;
  const doneKind = r.kind === 'money' && e.one_time ? 'collected' : r.kind === 'place' ? 'visited' : 'done';
  const label = { mission: 'משימה', money: 'כסף', place: 'מקום' }[r.kind];
  return h('div', { class: `card ${hero ? 'hero' : ''}`, 'data-rec': r.id },
    h('div', { class: 'row between' }, h('span', { class: 'kicker' }, hero ? `ההמלצה שלי · ${label}` : label), verifyTag(e)),
    h('div', { class: 'title' }, r.title, r.name_en && r.name_en !== r.title ? h('div', { class: 'en small' }, r.name_en) : null),
    h('p', null, h('b', null, 'למה זה כדאי: '), r.why),
    r.first ? h('p', null, h('b', null, 'הצעד הראשון: '), r.first) : null,
    h('div', { class: `btns ${hero ? 'two' : 'three'}` },
      xy ? h('button', { class: 'btn secondary', onclick: () => go(`#/map?focus=${encodeURIComponent(r.place.id)}`) }, '⌖ הצג במפה') : null,
      r.kind === 'mission' ? h('button', { class: 'btn secondary', onclick: () => go(`#/missions/${encodeURIComponent(e.id)}`) }, 'פתח מדריך') : null,
      h('button', { class: 'btn primary', onclick: () => setMark(e.id, doneKind, true).then(() => window.gta6toast('מעולה! סימנתי — ההמלצות עודכנו')) }, '✓ סיימתי'),
      h('button', { class: 'btn secondary', onclick: () => saveState({ skipped: [...(s.skipped || []), e.id] }) }, 'הצע משהו אחר')),
    isMarked(e.id, doneKind) ? h('div', { class: 'tag done' }, 'סומן') : null);
}

function onboarding() {
  const s = st();
  const prof = { stage: s.profile?.stage || null, lastMission: s.profile?.lastMission || null, interests: s.profile?.interests || [] };
  const ms = [...(S.data.entities.mission || [])].sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
  const box = h('div', { class: 'stack' });
  const draw = () => {
    box.replaceChildren(
      h('h1', null, 'ברוך הבא למדריך שלך ל־GTA 6'),
      h('p', { class: 'muted' }, 'כמה שאלות קצרות כדי שההמלצות יתאימו למקום שבו אתה נמצא במשחק. אפשר לדלג ולעדכן אחר כך.'),
      h('label', { class: 'lbl' }, 'באיזה שלב אני במשחק?'),
      h('div', { class: 'chips' }, Object.entries(STAGES).map(([k, t]) => h('button', { class: 'chip', 'aria-pressed': String(prof.stage === k), onclick: () => { prof.stage = k; draw(); } }, t))),
      h('label', { class: 'lbl', for: 'lastm' }, 'המשימה האחרונה שסיימתי'),
      ms.length
        ? h('select', { id: 'lastm', onchange: (ev) => { prof.lastMission = ev.target.value || null; } },
          h('option', { value: '' }, 'לא בטוח / עוד לא סיימתי משימה'),
          ms.map((m) => h('option', { value: m.id, selected: prof.lastMission === m.id }, `${m.name_he || m.name_en}${m.name_en && m.name_he ? ` (${m.name_en})` : ''}`)))
        : h('p', { class: 'small muted' }, 'עדיין אין רשימת משימות מאומתת מהמקורות המחוברים — אפשר לעדכן זאת בהמשך.'),
      h('label', { class: 'lbl' }, 'מה מעניין אותי עכשיו?'),
      h('div', { class: 'chips' }, Object.entries(INTERESTS).map(([k, t]) => h('button', { class: 'chip', 'aria-pressed': String(prof.interests.includes(k)),
        onclick: () => { prof.interests = prof.interests.includes(k) ? prof.interests.filter((x) => x !== k) : [...prof.interests, k]; draw(); } }, t))),
      h('div', { class: 'btns two' },
        h('button', { class: 'btn primary big', onclick: () => saveState({ onboarded: true, profile: prof }) }, 'שמור והתחל'),
        h('button', { class: 'btn secondary big', onclick: () => saveState({ onboarded: true, profile: { ...prof, skipped: true } }) }, 'דלג')));
  };
  draw();
  return box;
}
