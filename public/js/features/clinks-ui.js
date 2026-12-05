// ״קישורי גובים״: כל הקישורים שנשלחו לגובים, לפי גובה — קבוע (״הגבייה שלי״) ויומיים. ״בטל קישור״ / ״החזר קישור״.
import { get, save } from '../api.js';
import { $$, esc, dmy, when, toast } from '../ui.js';
import { route, more } from '../registry.js';

const CSS = `.cl-g{margin-top:10px}.cl-i{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;border:1px solid var(--line);border-radius:10px;padding:9px 11px;margin-top:6px;background:var(--surface);min-height:44px}
.cl-i .g{flex:1;min-width:140px}.cl-i .m{color:var(--muted);font-size:13px}.cl-i.off{opacity:.65;background:var(--field)}.cl-tag{border-radius:6px;padding:1px 7px;font-size:12.5px;font-weight:700;background:#e8eef8;color:#14305a}
.cl-tag.off{background:#fde8e8;color:#a11}.cl-tag.ro{background:#fff3e0;color:#8a4b00}.cl-i .btn{min-height:40px}`;
let styled = false; const style = () => { if (styled) return; styled = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); };

async function render(view) {
  style(); view.innerHTML = '<div class="empty">טוען…</div>';
  let L; try { L = await get('/api/clinks'); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message || 'שגיאה')}</div>`; return; }
  const by = new Map(); L.forEach(x => { if (!by.has(x.c)) by.set(x.c, []); by.get(x.c).push(x); });
  view.innerHTML = `<div class="band"><div class="grow"><div class="eyebrow">ניהול</div><h1>קישורי גובים</h1></div></div>
    <div class="card"><div class="small muted">כאן רואים כל קישור שנשלח לגובה. ״בטל קישור״ — הקישור מפסיק לעבוד (למשל גובה שעזב); הנתונים לא נמחקים ואפשר להחזיר. קישור של יום שעבר פתוח לצפייה בלבד.</div></div>
    ${[...by].map(([c, xs]) => `<div class="card cl-g" data-clc="${esc(c)}"><h2>${esc(c)}</h2>${xs.map(x => `<div class="cl-i${x.off ? ' off' : ''}" data-cl="${esc(x.id)}">
      <span class="cl-tag">${x.perm ? 'הגבייה שלי (קבוע)' : 'יומי · ' + esc(dmy(x.date))}</span>${x.off ? `<span class="cl-tag off">מבוטל${x.offBy ? ' · ' + esc(x.offBy) : ''}</span>` : x.past ? '<span class="cl-tag ro">לצפייה בלבד</span>' : ''}
      <span class="g m">נוצר ${esc(when(x.created))}${x.by ? ' · ' + esc(x.by) : ''}</span>
      ${x.off ? `<button class="btn ghost sm" data-clon="${esc(x.id)}">החזר קישור</button>` : `<button class="btn ghost sm" data-clcopy="${esc(x.url)}">העתק</button><button class="btn danger sm" data-cloff="${esc(x.id)}">בטל קישור</button>`}</div>`).join('')}</div>`).join('') || '<div class="empty">עוד לא נשלחו קישורים לגובים</div>'}`;
  const act = async (id, off, b) => { b.disabled = true; try { await save('POST', `/api/clinks/${encodeURIComponent(id)}/off`, { off }, { queue: false, label: off ? 'ביטול קישור' : 'החזרת קישור' }); toast(off ? 'הקישור בוטל' : 'הקישור הוחזר'); render(view); } catch (e) { b.disabled = false; toast(e.message || 'שגיאה'); } };
  $$('[data-cloff]', view).forEach(b => b.onclick = () => { const x = L.find(y => y.id === b.dataset.cloff); if (confirm(`לבטל את ${x.perm ? 'הקישור הקבוע ״הגבייה שלי״' : 'הקישור של ' + dmy(x.date)} של ${x.c}? הגובה לא יוכל לפתוח אותו עד שתחזיר.`)) act(x.id, true, b); });
  $$('[data-clon]', view).forEach(b => b.onclick = () => act(b.dataset.clon, false, b));
  $$('[data-clcopy]', view).forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.clcopy); toast('הקישור הועתק'); } catch { toast(b.dataset.clcopy, 6000); } });
}
route('clinks', render);
more({ href: '#/clinks', label: 'קישורי גובים — צפייה וביטול', can: A => A.can.finance, order: 22 });
