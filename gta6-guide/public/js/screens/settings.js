// הגדרות: מקורות מידע, בדיקת עדכונים, פלטפורמה, כיסוי המפה, מה עדיין לא אומת, והסימונים שלי
import { h, fmtDate, toast, twice } from '../ui.js';
import { S, st, saveState, api, load, setMark } from '../store.js';
import { byId } from '../shared/logic.js';
import { go } from '../app.js';

const KIND_HE = { done: 'סיימתי', visited: 'ביקרתי', collected: 'נאסף', favorite: 'מועדף', dismissed: 'הוסתר' };

export function renderSettings(view) {
  const d = S.data;
  view.append(h('a', { class: 'btn ghost', href: '#/today' }, '→ חזרה'), h('h1', null, 'הגדרות'));

  // ===== מקורות =====
  const urlIn = h('input', { type: 'url', id: 'source-url', placeholder: 'https://…', 'aria-label': 'כתובת אתר המקור', dir: 'ltr' });
  const addBtn = h('button', { class: 'btn primary', onclick: async () => {
    const url = urlIn.value.trim(); if (!url) return;
    addBtn.disabled = true;
    try { await api('/api/sources', { method: 'POST', body: JSON.stringify({ url }) }); urlIn.value = ''; toast('המקור נוסף — בודק אותו עכשיו…'); await checkNow(); }
    catch (e) { toast(e.message); } finally { addBtn.disabled = false; }
  } }, 'חבר אתר');
  const checkBtn = h('button', { class: 'btn secondary block', 'data-act': 'check-now', onclick: () => checkNow() }, d.checking ? 'בודק עכשיו…' : '⟳ בדוק עדכונים עכשיו');
  async function checkNow() {
    checkBtn.disabled = true; checkBtn.textContent = 'בודק את כל המקורות…';
    try { const r = await api('/api/check-now', { method: 'POST' }); toast(r.news?.length ? `נמצאו ${r.news.length} חידושים` : 'הבדיקה הסתיימה — אין חידושים משמעותיים'); }
    catch (e) { toast(e.message); }
    await load({ force: true }).catch(() => {});
  }
  if (window.GTA6_STANDALONE) view.append(h('div', { class: 'card warn' },
    h('b', null, 'גרסה שנפתחת בתוך Claude — בלי שרת'),
    h('p', { class: 'small' }, 'בגרסה הזו האפליקציה לא יכולה לגשת בעצמה לאתרים, ולכן אין בדיקה אוטומטית כל 6 שעות. כדי לעדכן את התוכן או לחבר אתר מדריכים, כתוב לי בשיחה (למשל ״בדוק עדכונים״ או ״חבר את האתר …״). אני אריץ את הבדיקה ואפרסם גרסה מעודכנת. ההתקדמות והסימונים שלך נשמרים.'),
    h('div', { class: 'small muted' }, `התוכן נבדק לאחרונה: ${fmtDate(d.lastOk?.finished_at, true)}`)));
  else view.append(h('div', { class: 'card' },
    h('label', { class: 'lbl', for: 'source-url' }, 'כתובת אתר המקור'),
    h('p', { class: 'small muted' }, 'הדבק אתר מדריכים ל־GTA 6. האפליקציה תייבא רק תוכן שנגיש ומותר לקריאה (לפי robots.txt), דרך RSS או קובץ מובנה כשיש, ותשמור קישור לכל עמוד.'),
    h('div', { class: 'row' }, h('div', { class: 'grow' }, urlIn), addBtn),
    h('div', { style: { marginTop: '12px' } }, checkBtn),
    h('div', { class: 'small muted', style: { marginTop: '8px' } },
      `בדיקה אוטומטית בשרת כל ${d.intervalHours} שעות, גם כשהאפליקציה סגורה. `,
      `הבדיקה המוצלחת האחרונה: ${fmtDate(d.lastOk?.finished_at, true)}`,
      d.lastCheck && !d.lastCheck.ok ? h('div', { class: 'tiny', style: { color: 'var(--orange)' } }, `הבדיקה האחרונה (${fmtDate(d.lastCheck.finished_at, true)}) נכשלה — מוצג המידע האחרון שנשמר.`) : null)));

  view.append(h('h2', null, 'מקורות מחוברים'));
  for (const s of d.sources) {
    view.append(h('div', { class: 'card', 'data-source': s.url },
      h('div', { class: 'row between' }, h('b', null, s.name), h('span', { class: `tag ${s.kind === 'official' ? 'v-official' : ''}` }, s.kind === 'official' ? 'רשמי' : 'שלי')),
      h('div', { class: 'tiny ltr dim' }, s.url),
      h('div', { class: 'small', style: { marginTop: '6px' } },
        !s.last_checked_at ? 'עוד לא נבדק' : s.last_error ? h('span', { style: { color: 'var(--orange)' } }, `לא זמין בבדיקה האחרונה: ${s.last_error}`) : `✓ ${s.last_status || 'נבדק'}${s.method ? ` · ${s.method}` : ''}`),
      h('div', { class: 'tiny dim' }, `בדיקה מוצלחת אחרונה: ${fmtDate(s.last_ok_at, true)}${s.map_allowed ? ' · מתיר הצגת מפה' : ''}`),
      window.GTA6_STANDALONE ? null : h('div', { class: 'row', style: { marginTop: '8px' } },
        h('button', { class: 'btn secondary', onclick: async () => { await api(`/api/sources/${s.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !s.enabled }) }); load({ force: true }); } }, s.enabled ? 'השבת' : 'הפעל'),
        s.kind !== 'official' ? h('button', { class: 'btn ghost', onclick: async (e) => { if (twice(e.currentTarget, 'בטוח? לחץ שוב להסרה')) { await api(`/api/sources/${s.id}`, { method: 'DELETE' }); load({ force: true }); } } }, 'הסר') : null)));
  }

  // ===== פלטפורמה =====
  view.append(h('h2', null, 'הקונסולה שלי'), h('div', { class: 'chips' }, [['PS5', 'PS5'], ['PS5PRO', 'PS5 Pro']].map(([k, t]) =>
    h('button', { class: 'chip', 'aria-pressed': String((st().platform || 'PS5') === k), onclick: () => saveState({ platform: k }) }, t))));

  // ===== כיסוי המפה =====
  view.append(h('h2', null, 'כיסוי המפה'));
  view.append(h('div', { class: 'card small' },
    h('p', null, h('b', null, 'מפת בסיס: '), 'סכמטית (ציור של האפליקציה, לא בקנה מידה). עדיין לא נמצאה מפת בסיס מאומתת שמותרת להצגה באפליקציה.'),
    h('table', { style: { width: '100%', borderCollapse: 'collapse' } },
      h('tr', null, h('th', { style: { textAlign: 'start' } }, 'אזור'), h('th', null, 'שם אומת'), h('th', null, 'מדויקות'), h('th', null, 'משוערות')),
      d.coverage.map((c) => h('tr', null, h('td', null, c.name_he, h('div', { class: 'en tiny' }, c.name_en)), h('td', { style: { textAlign: 'center' } }, c.confirmed ? '✓' : '—'),
        h('td', { style: { textAlign: 'center' } }, c.exact), h('td', { style: { textAlign: 'center' } }, c.approx))))));

  // ===== מה עדיין לא אומת =====
  const e = d.entities;
  const gaps = [];
  if (!e.region?.length) gaps.push('שמות האזורים עוד לא אומתו מול העמוד הרשמי (העמוד לא נקרא בהצלחה).');
  gaps.push('מפת בסיס ומיקומים מדויקים — אין מקור מאומת שמתיר הצגה באפליקציה.');
  if (!(e.code_method || []).some((m) => m.verify_level !== 'single')) gaps.push('שיטת הזנת קודים ב־PS5 — לא אומתה.');
  if (!(e.code || []).some((c) => c.verify_level !== 'single')) gaps.push('קודים — אף קוד עוד לא אומת בשני מקורות או במקור רשמי.');
  if (!e.mission?.length) gaps.push('מדריכי משימות — אין עדיין.');
  if (!e.money?.length) gaps.push('דרכים להרוויח כסף — אין עדיין.');
  if (!d.llm) gaps.push('חילוץ אוטומטי מאתרי מדריכים רגילים כבוי (אין מפתח בינה מלאכותית בשרת) — אתר רגיל נשמר כקישור בלבד; תוכן מובנה מתקבל רק מקובצי gta6guide/v1.');
  gaps.push('התראות דחיפה לטלפון — עדיין לא; החידושים מסומנים על הפעמון במסך ״היום״.');
  view.append(h('h2', null, 'מה עדיין לא אומת'), h('div', { class: 'card warn small' }, h('ul', { style: { margin: 0, paddingInlineStart: '20px' } }, gaps.map((g) => h('li', null, g)))));

  // ===== מדריכים שיובאו =====
  if (d.guides?.length) {
    view.append(h('h2', null, `עמודים שיובאו (${d.guides.length})`));
    view.append(h('details', { class: 'card small' }, h('summary', null, 'הצג'), d.guides.slice(0, 80).map((g) => h('div', { style: { margin: '8px 0' } },
      h('a', { href: g.url, target: '_blank', rel: 'noopener' }, g.title || g.url), g.summary_he ? h('div', null, g.summary_he) : null,
      h('div', { class: 'tiny dim' }, `${g.source} · ${g.published_at ? `פורסם ${fmtDate(g.published_at)} · ` : ''}נבדק ${fmtDate(g.checked_at, true)}`)))));
  }

  // ===== הסימונים שלי =====
  view.append(h('h2', null, 'הסימונים שלי'));
  const rows = [...S.marks].flatMap(([id, set]) => [...set].map((k) => ({ id, k })));
  if (!rows.length) view.append(h('div', { class: 'empty small' }, 'עוד לא סימנת כלום.'));
  else view.append(h('div', { class: 'card small' }, rows.map(({ id, k }) => {
    const base = id.split('#')[0]; const ent = byId(d, base);
    return h('div', { class: 'row between', style: { minHeight: '48px', borderBottom: '1px solid var(--line)' } },
      h('span', null, `${KIND_HE[k] || k}: `, ent ? (ent.name_he || ent.name_en) : base, id.includes('#') ? ` (${id.split('#')[1]})` : ''),
      h('button', { class: 'btn ghost', onclick: () => setMark(id, k, false) }, 'בטל'));
  })));
  view.append(h('div', { class: 'btns' }, h('button', { class: 'btn secondary', onclick: () => { saveState({ onboarded: false }); go('#/today'); } }, 'עדכן שלב במשחק ותחומי עניין')));
}
