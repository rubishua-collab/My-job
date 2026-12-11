// "Money" screen — verified ways to earn money in the game and what pays off at my stage
import { h, verifyTag, sourcesBlock } from '../ui.js';
import { S, st, saveState, setMark, isMarked } from '../store.js';
import { moneyAvailable, moneyCollected, profit, profitRate, placeOfMoney, placeXY, distanceTo, byKey, requirementsMet } from '../shared/logic.js';
import { moneyRange } from '../shared/text.js';
import { go } from '../app.js';

const FILTERS = { now: 'זמין לי עכשיו', quick: 'כסף מהיר', best: 'הכי משתלם', near: 'קרוב לנקודה שסימנתי' };

export function renderMoney(view) {
  const s = st();
  const f = s.moneyFilter || null;
  view.append(h('h1', null, 'איפה יש כסף?'));
  view.append(h('div', { class: 'chips scroll-x' }, Object.entries(FILTERS).map(([k, t]) =>
    h('button', { class: 'chip', 'aria-pressed': String(f === k), onclick: () => saveState({ moneyFilter: f === k ? null : k }) }, t))));
  let list = [...(S.data.entities.money || [])];
  if (!list.length) {
    view.append(h('div', { class: 'card', style: { marginTop: '12px' } }, h('b', null, 'עדיין אין דרכים מאומתות להרוויח כסף'),
      h('p', { class: 'small muted' }, `לא נמצאו עדיין במקורות המחוברים. הבדיקה המוצלחת האחרונה: ${S.data.lastOk ? new Date(S.data.lastOk.finished_at).toLocaleString('he-IL') : 'עוד לא בוצעה'}.`)));
    return;
  }
  const avail = (m) => moneyAvailable(S.data, s, S.marks, m);
  if (f === 'now') list = list.filter(avail);
  if (f === 'quick') list = list.filter((m) => avail(m) && m.minutes != null && m.minutes <= 15).sort((a, b) => a.minutes - b.minutes);
  if (f === 'best') list = list.filter(avail).sort((a, b) => (profitRate(b) ?? profit(b) ?? -1e9) - (profitRate(a) ?? profit(a) ?? -1e9));
  if (f === 'near') {
    if (!s.here) {
      view.append(h('div', { class: 'card warn', style: { marginTop: '12px' } }, 'עוד לא סימנת איפה אתה נמצא. במפה לחץ ״אני כאן״ ואז על המקום של הדמות.',
        h('div', { class: 'btns' }, h('button', { class: 'btn secondary', onclick: () => go('#/map') }, 'למפה'))));
      return;
    }
    list = list.map((m) => ({ m, d: distanceTo(S.data, s.here, placeOfMoney(S.data, m) || { region: m.region }) })).filter((x) => x.d != null).sort((a, b) => a.d - b.d).map((x) => x.m);
  }
  if (!f) list.sort((a, b) => Number(avail(b)) - Number(avail(a)));
  if (!list.length) view.append(h('div', { class: 'empty' }, 'אין הזדמנות שמתאימה לסינון הזה כרגע.'));
  const box = h('div', { class: 'list', style: { marginTop: '12px' } });
  for (const m of list) box.append(moneyCard(m));
  view.append(box);
}

function moneyCard(m) {
  const s = st();
  const pl = placeOfMoney(S.data, m);
  const xy = pl ? placeXY(S.data, pl) : null;
  const ok = moneyAvailable(S.data, s, S.marks, m);
  const collected = m.one_time && moneyCollected(S.data, S.marks, m);
  const missing = (m.requires_missions || []).filter((k) => !requirementsMet(S.data, s, S.marks, [k])).map((k) => byKey(S.data, 'mission', k)?.name_he || k);
  const pr = profit(m);
  return h('div', { class: 'card', 'data-money': m.id },
    h('div', { class: 'row between' }, h('span', { class: 'kicker' }, m.one_time ? 'חד־פעמי' : m.one_time === false ? 'אפשר לחזור' : 'כסף'), verifyTag(m)),
    h('div', { class: 'title' }, m.name_he || m.name_en), m.name_en && m.name_he ? h('div', { class: 'en' }, m.name_en) : null,
    collected ? h('div', { class: 'card ok small', style: { margin: '8px 0' } }, '✓ כבר אספת את הפרס הזה') : !ok ? h('div', { class: 'card warn small', style: { margin: '8px 0' } }, missing.length ? `עוד לא זמין לך — צריך לסיים קודם: ${missing.join(', ')}` : 'עוד לא זמין לך') : null,
    h('dl', { class: 'kv' },
      [h('dt', null, 'איפה מתחילים'), h('dd', null, m.start_he || (pl ? (pl.name_he || pl.name_en) : 'לא אומת'))],
      m.how_he ? [h('dt', null, 'מה עושים'), h('dd', null, m.how_he)] : null,
      [h('dt', null, 'מה נדרש מראש'), h('dd', null, m.requires_he || (missing.length ? missing.join(', ') : 'לא ידוע על דרישה'))],
      m.reward_min != null || m.reward_max != null ? [h('dt', null, 'תגמול'), h('dd', { 'data-reward': '' }, h('span', { class: 'money' }, moneyRange(m.reward_min, m.reward_max)))] : [h('dt', null, 'תגמול'), h('dd', null, 'לא אומת')],
      m.cost != null ? [h('dt', null, 'הוצאה נדרשת'), h('dd', null, h('span', { class: 'money' }, moneyRange(m.cost)))] : null,
      pr != null && m.cost != null ? [h('dt', null, 'רווח אחרי הוצאה'), h('dd', null, h('span', { class: 'money' }, moneyRange(m.reward_min - m.cost, m.reward_max != null ? m.reward_max - m.cost : null)))] : null,
      m.minutes != null ? [h('dt', null, 'זמן משוער'), h('dd', null, `כ־${m.minutes} דקות`)] : null,
      m.conditions_he ? [h('dt', null, 'מה משפיע על הסכום'), h('dd', null, m.conditions_he)] : null),
    h('div', { class: 'btns two' },
      xy ? h('button', { class: 'btn secondary', onclick: () => go(`#/map?focus=${encodeURIComponent(pl.id)}`) }, '⌖ קח אותי לנקודה במפה') : null,
      m.one_time ? h('button', { class: 'btn secondary', 'aria-pressed': String(collected), onclick: () => {
        // ביטול: מבטלים גם את הסימון במקום, אחרת הפרס ייחשב עדיין כנאסף
        if (collected) { setMark(m.id, 'collected', false); setMark(m.id, 'done', false); if (pl && isMarked(pl.id, 'collected')) setMark(pl.id, 'collected', false); }
        else setMark(m.id, 'collected', true);
      } }, collected ? '✓ אספתי (לחץ לביטול)' : 'סימנתי שאספתי') : null),
    sourcesBlock(m));
}
