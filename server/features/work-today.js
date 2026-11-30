// ״איסוף יום״ של היום: רשומה אחת לכל תאריך בלשונית ״חשבונות״ (״איסוף יום DD.MM.YYYY״) — נפתחת הקיימת, ואם אין — נוצרת ריקה.
// מעבר יום בחצות (שעון ישראל): השרת מודיע לכל המסכים הפתוחים (״day״) — מסך המנהל ודפי הגובים עוברים לתאריך החדש.
// הרשומה של אתמול נשארת כמו שהיא כדוח (גביות, סכומים, הוצאות והיסטוריה) ונפתחת מ״חשבונות״.
import { todayIL, nowMs } from '../clock.js';
import { mainWork } from './day-expense.js';

export async function register(ctx) {
  const { r, err, need, can, listDocs, putDoc, newId, kvSet, once, bus } = ctx;
  const ensureToday = (user) => {
    const date = todayIL(); const W = mainWork(listDocs, date);
    if (W) return { id: W.id, date, created: false };
    const id = newId('a');
    putDoc('accounts', id, { kind: 'work', date, title: 'איסוף יום ' + date.split('-').reverse().join('.'), createdAt: nowMs(), v: 1, entries: [], expenses: [] }, { user, action: 'פתיחת איסוף יום' });
    return { id, date, created: true };
  };
  ctx.ensureTodayWork = ensureToday;
  r.get('/api/today-date', () => ({ date: todayIL() }));
  // ״איסוף כללי״ של היום (הקיצור הקבוע של המנהל): הרשומה שפורסמה להיום — בלי ליצור חדשה
  r.get('/api/work-today', (req, res, { user }) => { need(can.finance(user)); const date = todayIL(), W = mainWork(listDocs, date); return { id: W ? W.id : null, date }; });
  r.post('/api/work-today', (req, res, { user, body }) => { need(can.finance(user)); return once(body.opId, user, () => ensureToday(user)); });

  if (process.env.ALLOW_TEST_CLOCK === '1') { // בדיקות בלבד: הזזת השעון (למשל לחצות)
    r.post('/api/test/clock', (req, res, { body }) => { const t = Date.parse(body.iso); if (!isFinite(t)) throw err(400, 'bad iso'); kvSet('testclock', { skew: t - Date.now() }); tick(); return { ok: true, today: todayIL() }; });
  }
  let last = todayIL();
  const tick = () => { const d = todayIL(); if (d !== last) { last = d; try { bus.emit('change', { col: 'day', id: d, date: d }); } catch { /* */ } } };
  const T = setInterval(tick, +process.env.DAY_TICK_MS || 20000); if (T.unref) T.unref();
}
