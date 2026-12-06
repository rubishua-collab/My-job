// ״אבטחת כניסה״: הפעלת קוד אימות מתחלף (בנוסף לסיסמה) לבעלים ולמנהלים. סריקת קוד QR באפליקציית אימות, אישור עם קוד, קודי גיבוי.
import { get, save } from '../api.js';
import { $, esc, when, toast } from '../ui.js';
import { route, more, loadVendor } from '../registry.js';
import { App } from '../app.js';

const CSS = `.sc-qr{display:flex;justify-content:center;padding:12px;background:#fff;border-radius:12px;border:1px solid var(--line)}.sc-qr svg{width:220px;height:220px}
.sc-key{direction:ltr;text-align:center;font:600 18px/1.4 ui-monospace,Menlo,monospace;letter-spacing:.06em;padding:10px;border:1px dashed var(--line);border-radius:10px;user-select:all;word-break:break-all}
.sc-rec{display:grid;grid-template-columns:repeat(2,1fr);gap:6px;direction:ltr}.sc-rec code{font:600 16px ui-monospace,Menlo,monospace;padding:8px;text-align:center;background:var(--surface2);border-radius:8px}
.sc-steps{margin:0;padding-inline-start:20px;display:grid;gap:6px}.sc-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:8px 0;border-top:1px solid var(--line)}.sc-row .grow{flex:1}`;
let styled = false; const style = () => { if (styled) return; styled = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); };

async function qrSVG(text) {
  await loadVendor('qrcode.js');
  const q = window.qrcode(0, 'M'); q.addData(text); q.make();
  return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}

async function renderSecurity(view) {
  style();
  const recHTML = (rec) => `<div class="card" id="sc-recbox"><h2>קודי גיבוי — לשמור עכשיו</h2>
    <p class="small">אם הטלפון יאבד, אפשר להיכנס עם אחד הקודים האלה במקום הקוד מהאפליקציה. כל קוד עובד פעם אחת. <b>הם מוצגים רק עכשיו</b> — צלם מסך או רשום במקום בטוח (לא באותו טלפון).</p>
    <div class="sc-rec">${rec.map(c => `<code>${esc(c)}</code>`).join('')}</div>
    <div class="row" style="margin-top:10px"><button class="btn ghost" id="sc-copy">העתק את הקודים</button><button class="btn" id="sc-done">שמרתי</button></div></div>`;
  const draw = async (extra = '') => {
    let S; try { S = await get('/api/totp'); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    view.innerHTML = `<div class="band"><div class="grow"><div class="eyebrow">ניהול</div><h1>אבטחת כניסה</h1><div class="small" style="color:var(--band-muted)">קוד אימות מתחלף בנוסף לסיסמה</div></div></div>
    ${extra}
    <div class="card" id="sc-me"><h2>הכניסה שלי (${esc(App.me?.username || '')})</h2>
      ${S.enabled ? `<p><span class="pill ok">פעיל</span> מאז ${when(S.enabledAt)}. בכל כניסה, אחרי הסיסמה, מכניסים את הקוד מהאפליקציה. נשארו <b>${S.recoveryLeft}</b> קודי גיבוי.</p>
        <div class="row"><input class="in" id="sc-code" inputmode="numeric" placeholder="קוד נוכחי" dir="ltr" style="max-width:160px"><button class="btn ghost" id="sc-newrec">קודי גיבוי חדשים</button><button class="btn ghost" id="sc-off">ביטול קוד האימות</button></div>`
      : `<p>כשהאפשרות פעילה, מי שמשיג את הסיסמה שלך עדיין לא יכול להיכנס בלי הטלפון שלך. מתאים במיוחד לבעל התוכנה ולמנהלים — הם רואים את כל הכסף.</p>
        <p class="small muted">צריך אפליקציית אימות בטלפון: Google Authenticator או Microsoft Authenticator (חינם), או ״סיסמאות״ באייפון.</p>
        <button class="btn" id="sc-start">הפעלת קוד אימות</button><div id="sc-setup"></div>`}
    </div>
    ${S.users ? `<div class="card"><h2>בעלים ומנהלים</h2><p class="small muted">מי הפעיל קוד אימות. אם מנהל איבד את הטלפון ואת קודי הגיבוי — אפשר לבטל לו את הקוד מכאן, והוא יפעיל מחדש.</p>
      ${S.users.map(u => `<div class="sc-row"><span class="grow"><b>${esc(u.name)}</b> · ${esc(u.username)} · ${u.role === 'owner' ? 'בעלים' : 'מנהל'}</span><span class="pill ${u.enabled ? 'ok' : ''}">${u.enabled ? 'קוד פעיל' : 'סיסמה בלבד'}</span>${u.enabled && !u.me ? `<button class="btn sm ghost" data-sc-reset="${esc(u.id)}" data-n="${esc(u.name)}">בטל קוד</button>` : ''}</div>`).join('')}</div>` : ''}`;
    const rec = $('#sc-recbox', view);
    if (rec) {
      $('#sc-copy', view).onclick = async () => { const t = [...rec.querySelectorAll('code')].map(c => c.textContent).join('\n'); try { await navigator.clipboard.writeText(t); toast('הקודים הועתקו'); } catch { toast('לא הצלחנו להעתיק — צלם מסך'); } };
      $('#sc-done', view).onclick = () => draw();
    }
    const start = $('#sc-start', view);
    if (start) start.onclick = async () => {
      start.disabled = true;
      try {
        const s = await save('POST', '/api/totp/setup', {}, { queue: false });
        const box = $('#sc-setup', view);
        box.innerHTML = `<ol class="sc-steps" style="margin-top:12px">
          <li>פתח את אפליקציית האימות בטלפון ולחץ <b>+</b> ← <b>סריקת קוד QR</b>, וסרוק:</li></ol>
          <div class="sc-qr" id="sc-qr">טוען…</div>
          <p class="small">בטלפון שבו פתוחה התוכנה? <a href="${esc(s.uri)}" id="sc-uri">לחץ כאן כדי להוסיף לאפליקציה</a>, או הקלד את המפתח ידנית:</p>
          <div class="sc-key" id="sc-key">${esc(s.secret)}</div>
          <ol class="sc-steps" start="2" style="margin-top:12px"><li>הכנס את 6 הספרות שמופיעות עכשיו באפליקציה:</li></ol>
          <div class="row" style="margin-top:6px"><input class="in" id="sc-c1" inputmode="numeric" autocomplete="one-time-code" maxlength="6" dir="ltr" placeholder="123456" style="max-width:160px;font-size:20px;letter-spacing:.2em"><button class="btn" id="sc-en">אישור והפעלה</button></div>`;
        try { $('#sc-qr', view).innerHTML = await qrSVG(s.uri); } catch { $('#sc-qr', view).textContent = 'לא הצלחנו להציג את הקוד — הקלד את המפתח ידנית'; }
        $('#sc-c1', view).focus();
        $('#sc-en', view).onclick = async (e) => {
          e.target.disabled = true;
          try { const r = await save('POST', '/api/totp/enable', { code: $('#sc-c1', view).value }, { queue: false }); toast('קוד האימות הופעל'); draw(recHTML(r.recovery)); }
          catch (x) { e.target.disabled = false; toast(x.message); }
        };
      } catch (x) { start.disabled = false; toast(x.message); }
    };
    const offB = $('#sc-off', view);
    if (offB) offB.onclick = async () => {
      if (!confirm('לבטל את קוד האימות? מעכשיו הכניסה תהיה עם סיסמה בלבד.')) return;
      try { await save('POST', '/api/totp/disable', { code: $('#sc-code', view).value }, { queue: false }); toast('קוד האימות בוטל'); draw(); } catch (x) { toast(x.message); }
    };
    const nr = $('#sc-newrec', view);
    if (nr) nr.onclick = async () => {
      try { const r = await save('POST', '/api/totp/recovery', { code: $('#sc-code', view).value }, { queue: false }); draw(recHTML(r.recovery)); } catch (x) { toast(x.message); }
    };
    view.querySelectorAll('[data-sc-reset]').forEach(b => b.onclick = async () => {
      if (!confirm(`לבטל את קוד האימות של ${b.dataset.n}? הוא ייכנס עם סיסמה בלבד עד שיפעיל מחדש.`)) return;
      try { await save('POST', '/api/totp/disable', { userId: b.dataset.scReset }, { queue: false }); toast('בוטל'); draw(); } catch (x) { toast(x.message); }
    });
  };
  await draw();
}

route('security', (view) => (App.me && (App.me.role === 'owner' || App.me.role === 'manager')) ? renderSecurity(view) : (view.innerHTML = '<div class="empty">אין לך הרשאה למסך הזה</div>'));
more({ href: '#/security', label: 'אבטחת כניסה — קוד אימות בנוסף לסיסמה', can: A => A.can.finance, order: 0 });
