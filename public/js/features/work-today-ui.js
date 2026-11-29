// ״איסוף יום — היום״: תמיד הרשומה של התאריך הנוכחי (שעון ישראל) — אחת לכל תאריך ב״חשבונות״. בחצות המסך עובר לבד ליום החדש;
// הרשומה של אתמול נשארת כדוח ונפתחת מ״חשבונות״ (עם PDF של התאריך שנבחר).
import { route, more, todayPanel } from '../registry.js';
import { save, uid } from '../api.js';

route('work-today', async (view) => {
  view.innerHTML = '<div class="empty">פותח את איסוף היום…</div>';
  try { const r = await save('POST', '/api/work-today', { opId: uid() }, { queue: false, label: 'איסוף יום' }); location.replace('#/acc/' + encodeURIComponent(r.id) + '?today=1'); }
  catch (e) { view.innerHTML = `<div class="note err">לא הצלחנו לפתוח את איסוף היום: ${String(e.message || e)}</div>`; }
});
todayPanel((d, App) => App.can.finance ? '<a class="btn" id="wt-today" href="#/work-today">איסוף יום · היום</a> ' : '');
more({ href: '#/work-today', label: 'איסוף יום — היום', can: (App) => App.can.finance, order: 5 });
