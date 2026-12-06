// ״החשבון בינינו״ בדף הגבייה של הגובה — כפתור מעל הדף (מחוץ לרשימת הגבייה עצמה, שלא השתנתה) שפותח את אותו חשבון שהמנהל רואה.
// החזרה לדף — לאותו מקום גלילה. רק בקישור אישי של גובה (לא ב״איסוף כללי״ של המנהל).
import { betweenHTML, bindBetween, bwStyle } from './between-view.js';

const QS = new URLSearchParams(location.search);
const tok = QS.get('all') ? '' : (QS.get('k') || decodeURIComponent((location.hash || '').slice(1)));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const api = async (method, url, body) => {
  let r; try { r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' }); }
  catch { throw Object.assign(new Error('אין חיבור'), { network: true }); }
  const j = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error((j && j.error) || 'שגיאה ' + r.status), { status: r.status, network: r.status >= 500 });
  return j;
};
if (tok) {
  const base = '/api/public/coll/' + encodeURIComponent(tok);
  const st = document.createElement('style');
  st.textContent = `.cb-bar{max-width:640px;margin:0 auto;padding:10px 12px 0;display:flex;justify-content:flex-start}.cb-bar .btn{min-height:44px}
.cb-ov{position:fixed;inset:0;z-index:60;background:var(--bg,#eef1f5);overflow:auto;-webkit-overflow-scrolling:touch}
.cb-in{max-width:640px;margin:0 auto;padding:12px 12px calc(40px + env(safe-area-inset-bottom,0px))}
.cb-hd{display:flex;align-items:center;gap:8px;margin-bottom:10px}.cb-hd h1{margin:0;font-size:22px;flex:1}.cb-hd .btn{min-height:44px}`;
  document.head.appendChild(st); bwStyle();
  const bar = document.createElement('div'); bar.className = 'cb-bar';
  bar.innerHTML = '<button type="button" class="btn ghost" id="cb-open">החשבון בינינו</button>';
  const put = () => { const cp = document.getElementById('cp'); if (cp && !document.querySelector('.cb-bar')) cp.parentNode.insertBefore(bar, cp); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', put); else put();
  let y = 0, ov = null, from = '', to = '';
  const close = () => { if (!ov) return; ov.remove(); ov = null; window.scrollTo(0, y); requestAnimationFrame(() => window.scrollTo(0, y)); };
  const draw = async () => {
    const box = ov.querySelector('#cb-body');
    try {
      const A = await api('GET', base + '/between' + (from ? `?from=${from}&to=${to}` : ''));
      box.innerHTML = betweenHTML(A, { form: true, fix: true });
      bindBetween(box, A, {
        load: (f, t) => { from = f; to = t; draw(); },
        report: async (a, note, opId) => { await api('POST', base + '/handover', { a, note, opId }); draw(); },
        correct: async (ref, want, note, opId) => { await api('POST', base + '/correction', { ref, want, note, opId }); draw(); },
      });
    } catch (e) { box.innerHTML = `<div class="note err">${esc(e.message)}</div>`; }
  };
  document.addEventListener('click', (e) => {
    if (e.target.closest('#cb-open')) {
      y = window.scrollY;
      ov = document.createElement('div'); ov.className = 'cb-ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'החשבון בינינו');
      ov.innerHTML = '<div class="cb-in"><div class="cb-hd"><h1>החשבון בינינו</h1><button type="button" class="btn" id="cb-close">חזרה לדף הגבייה</button></div><div id="cb-body">טוען…</div></div>';
      document.body.appendChild(ov);
      draw();
    } else if (e.target.closest('#cb-close')) close();
  });
}
