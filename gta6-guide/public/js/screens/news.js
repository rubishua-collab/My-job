// ״מה חדש״ — רק חידושים שאפשר לעשות איתם משהו
import { h, fmtDate } from '../ui.js';
import { S, st, saveState } from '../store.js';
import { go } from '../app.js';

export const TOPICS = { mission: 'משימות חדשות', area: 'אזורים', code: 'קודים חדשים', map: 'תגליות במפה', money: 'הזדמנויות כסף', reward: 'שינויי תגמול', event: 'אירועים מוגבלים בזמן', fix: 'תיקוני תקלות' };

export function linkHash(n) {
  if (!n.link_id) return null;
  switch (n.link_type) {
    case 'mission': return `#/missions/${encodeURIComponent(n.link_id)}`;
    case 'code': return `#/codes/${encodeURIComponent(n.link_id)}`;
    case 'place': return `#/map?focus=${encodeURIComponent(n.link_id)}`;
    case 'money': return '#/money';
    case 'region': return '#/map';
    case 'event': return '#/map';
    default: return null;
  }
}
const LINK_HE = { mission: 'פתח את המשימה', code: 'פתח את הקוד', place: 'פתח במפה', money: 'פתח במסך הכסף', region: 'פתח במפה', event: 'פתח במפה' };

export function renderNews(view) {
  const s = st();
  const topics = s.notifTopics || null;
  const list = (S.data.news || []).filter((n) => !topics || topics.includes(n.topic));
  view.append(h('a', { class: 'btn ghost', href: '#/today' }, '→ חזרה'), h('h1', null, 'מה חדש'));
  view.append(h('details', { class: 'card small' }, h('summary', null, 'נושאים שמעניינים אותי (התראות בתוך האפליקציה)'),
    h('div', { class: 'chips', style: { marginTop: '10px' } }, Object.entries(TOPICS).map(([k, t]) => {
      const on = !topics || topics.includes(k);
      return h('button', { class: 'chip', 'aria-pressed': String(on), onclick: () => {
        const cur = new Set(topics || Object.keys(TOPICS)); on ? cur.delete(k) : cur.add(k); saveState({ notifTopics: [...cur] });
      } }, t);
    })),
    h('p', { class: 'dim tiny' }, 'מספר הידיעות החדשות בנושאים שבחרת מופיע על הפעמון במסך ״היום״.')));
  if (!list.length) {
    view.append(h('div', { class: 'card', style: { marginTop: '12px' } }, h('b', null, 'אין חידושים משמעותיים כרגע'),
      h('p', { class: 'small muted' }, `הבדיקה האחרונה: ${fmtDate(S.data.lastCheck?.finished_at, true)}${S.data.lastCheck && !S.data.lastCheck.ok ? ' (נכשלה)' : ''} · המוצלחת האחרונה: ${fmtDate(S.data.lastOk?.finished_at, true)}`)));
  }
  for (const n of list) {
    const href = linkHash(n);
    view.append(h('div', { class: 'card', 'data-news': n.dedup_key, style: { marginTop: '12px' } },
      h('div', { class: 'row between' }, h('span', { class: 'kicker' }, TOPICS[n.topic] || ''), h('span', { class: 'tiny dim' }, fmtDate(n.date))),
      h('div', { class: 'title' }, n.title_he),
      h('p', null, h('b', null, 'מה השתנה: '), n.changed_he),
      h('p', null, h('b', null, 'למה זה מעניין אותי: '), n.why_he),
      href ? h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: () => go(href) }, LINK_HE[n.link_type] || 'פתח')) : null,
      n.sources?.length ? h('div', { class: 'sources' }, `דווח ב־${n.sources.length} מקורות: `, n.sources.map((x, i) => [i ? ' · ' : '', h('a', { href: x.url, target: '_blank', rel: 'noopener' }, x.host || x.title)])) : null));
  }
  if (s.newsSeenAt !== S.data.serverTime) setTimeout(() => saveState({ newsSeenAt: S.data.serverTime }), 1500);
}
