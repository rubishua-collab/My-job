// כניסה אישית של גובה: טופס כניסה ומסך ״המכשיר ממתין לאישור״ — משותף לדף ההרשמה (join.html) ולדף הגבייה (coll-auth.js).
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export async function call(method, url, body) {
  let r; try { r = await fetch(url, { method, credentials: 'same-origin', cache: 'no-store', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }); }
  catch { throw Object.assign(new Error('אין חיבור לאינטרנט. נסה שוב.'), { network: true }); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'שגיאה ' + r.status), { status: r.status, ...j });
  return j;
}

// ״המכשיר ממתין לאישור״ — בודק כל כמה שניות; כשהמנהל מאשר נפתח חיבור אוטומטית ו-onApproved נקרא
export function waitApproval(box, { c, username, label, onApproved }) {
  let stop = false, timer = null;
  box.innerHTML = `<div class="ca-wait" id="ca-wait"><div class="ca-dot"></div><h2>המכשיר ממתין לאישור המנהל</h2>
    <p>${c ? `שלום <b>${esc(c)}</b>. ` : ''}${username ? `המשתמש שלך: <b dir="ltr">${esc(username)}</b>. ` : ''}שלחנו למשרד בקשה לאשר את ${label ? `<b>${esc(label)}</b>` : 'המכשיר הזה'}.</p>
    <p>אין צורך לעשות כלום — כשיאשרו, הדף ייפתח מעצמו. אפשר גם לסגור ולחזור לקישור מאוחר יותר.</p>
    <div class="small muted" id="ca-st" aria-live="polite">בודק…</div></div>`;
  const st = box.querySelector('#ca-st');
  const tick = async () => {
    if (stop) return;
    try {
      const j = await call('GET', '/api/public/cdev');
      if (j.status === 'approved' && (j.go || onApproved)) { stop = true; st.textContent = 'אושר! פותח…'; onApproved(j); return; }
      if (j.status === 'blocked') { stop = true; box.innerHTML = '<div class="note err">המכשיר הזה נחסם על ידי המשרד. פנה למשרד.</div>'; return; }
      st.textContent = 'עדיין ממתין · נבדק ב-' + new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch (e) { st.textContent = e.message; }
    timer = setTimeout(tick, 4000);
  };
  tick();
  return () => { stop = true; clearTimeout(timer); };
}

// טופס כניסה (שם משתמש + סיסמה) — onDone נקרא אחרי כניסה; מכשיר חדש עובר למסך ההמתנה
export function loginForm(box, { c, msg, onDone }) {
  box.innerHTML = `<form class="ca-form" id="ca-login" autocomplete="on"><h2>כניסה לדף הגבייה${c ? ` · ${esc(c)}` : ''}</h2>
    ${msg ? `<p class="small muted">${esc(msg)}</p>` : ''}
    <label class="field">שם משתמש<input class="in" name="u" autocomplete="username" autocapitalize="none" spellcheck="false" dir="ltr" required></label>
    <label class="field">סיסמה<input class="in" name="p" type="password" autocomplete="current-password" dir="ltr" required></label>
    <div class="note err" id="ca-err" hidden></div>
    <button class="btn" type="submit" id="ca-go">כניסה</button>
    <p class="small muted">אין לך משתמש או שכחת סיסמה? בקש מהמשרד קישור הרשמה.</p></form>`;
  const f = box.querySelector('#ca-login'), er = box.querySelector('#ca-err'), go = box.querySelector('#ca-go');
  f.onsubmit = async (e) => {
    e.preventDefault(); if (go.disabled) return; go.disabled = true; er.hidden = true;
    try { await call('POST', '/api/login', { username: f.u.value, password: f.p.value }); onDone(); }
    catch (x) {
      if (x.pending) { waitApproval(box, { c, username: f.u.value.trim().toLowerCase(), onApproved: () => onDone() }); return; }
      er.textContent = x.message; er.hidden = false; go.disabled = false;
    }
  };
  setTimeout(() => f.u.focus(), 50);
}

export const CA_CSS = `.ca-ov{position:fixed;inset:0;z-index:80;background:var(--bg,#f6f4ef);overflow:auto}
.ca-box{max-width:420px;margin:8vh auto 0;padding:0 16px 40px}.ca-box .card{padding:20px}
.ca-form{display:grid;gap:12px}.ca-form h2,.ca-wait h2{margin:0;font-size:20px}.ca-form .btn{min-height:48px}
.ca-wait{display:grid;gap:8px;text-align:center}.ca-wait p{margin:0}
.ca-dot{width:14px;height:14px;border-radius:50%;margin:0 auto 6px;background:var(--accent,#0f6e66);animation:ca-p 1.4s ease-in-out infinite}
@keyframes ca-p{0%,100%{opacity:.25;transform:scale(.8)}50%{opacity:1;transform:scale(1.2)}}`;
export function caStyle() { if (document.getElementById('ca-css')) return; const s = document.createElement('style'); s.id = 'ca-css'; s.textContent = CA_CSS; document.head.appendChild(s); }
