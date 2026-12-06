// ״מכשירים וכניסות״ (מנהל): הזמנת גובה לכניסה אישית, אישור / חסימה של מכשירים, ״חובה להיכנס״ לכל גובה, ויומן כניסות.
// ברירת המחדל: כל גובה ממשיך לפתוח את דף הגבייה מהקישור שקיבל, בלי כניסה — בדיוק כמו קודם.
import { get, save, uid } from '../api.js';
import { $, $$, esc, when, toast, openSheet } from '../ui.js';
import { normPhone, phoneProblem, fmtPhone } from '../phone.js';
import { route, more } from '../registry.js';
import { App, onLive } from '../app.js';

const CSS = `.dv-c{display:grid;gap:8px}.dv-c .hd{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.dv-c .hd h2{margin:0;flex:1}
.dv-tag{align-self:start;font-size:13px;padding:3px 9px;border-radius:999px;background:var(--surface2);color:var(--muted);white-space:nowrap}.dv-tag.on{background:var(--brand,#0f6e66);color:#fff}.dv-tag.w{background:#fff3cd;color:#7a5a00}
.dv-d{display:grid;grid-template-columns:1fr auto;gap:2px 8px;padding:8px 0;border-top:1px solid var(--line)}.dv-d .s{font-size:13px;color:var(--muted)}
.dv-acts{grid-column:1/-1;display:flex;gap:6px;flex-wrap:wrap}
.dv-sw{display:flex;align-items:center;gap:10px;padding:10px;border:1px solid var(--line);border-radius:12px;background:var(--surface)}.dv-sw input{width:22px;height:22px;flex:none}
.dv-inv{border:1px dashed var(--line);border-radius:12px;padding:10px;display:grid;gap:8px}.dv-inv input{direction:ltr;text-align:left}
.dv-add{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.dv-add .btn{min-height:48px}
.dv-st{font-size:14px;padding:8px 10px;border-radius:10px;background:var(--surface2)}.dv-st.ok{background:#e3f4ee;color:#0f5a4f}.dv-st.w{background:#fff3cd;color:#7a5a00}
.dv-c.dv-hi{outline:3px solid var(--brand,#0f6e66);outline-offset:2px;transition:outline-color 2s}
.dv-f input[type=tel]{direction:ltr;text-align:right}.dv-fb{display:grid;gap:8px;margin-top:6px}
.dv-log{width:100%;border-collapse:collapse;font-size:14px}.dv-log td{padding:6px 4px;border-top:1px solid var(--line);vertical-align:top}.dv-log .bad{color:var(--danger,#b42318)}`;
let styled = false; const style = () => { if (styled) return; styled = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); };
const ST = { approved: 'מאושר', pending: 'ממתין לאישור', blocked: 'חסום' };

async function renderDevices(view) {
  style();
  let off = null, timer = null, invite = {}, focus = ''; // invite[ck] = {url, expires, existing}; focus = כרטיס להציג אחרי ציור
  const draw = async () => {
    let D; try { D = await get('/api/devices'); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    let phones = {}; try { phones = await get('/api/collectors/phones'); } catch { /* */ }
    const y = window.scrollY;
    const devHTML = (d) => `<div class="dv-d" data-dev="${esc(d.id)}"><div><b>${esc(d.label || 'מכשיר')}</b> · משתמש ${esc(d.username || '')}
        <div class="s">נרשם ${when(d.created)}${d.lastSeen ? ' · שימוש אחרון ' + when(d.lastSeen) : ''}${d.decBy ? ` · ${d.status === 'blocked' ? 'נחסם' : 'אושר'} על ידי ${esc(d.decBy)} ${when(d.decAt)}` : ''}</div></div>
      <span class="dv-tag ${d.status === 'approved' ? 'on' : d.status === 'pending' ? 'w' : ''}">${ST[d.status] || esc(d.status)}</span>
      <div class="dv-acts">${d.status !== 'approved' ? `<button class="btn sm" data-dv-ok="${esc(d.id)}">אשר מכשיר</button>` : ''}${d.status !== 'blocked' ? `<button class="btn sm ghost" data-dv-no="${esc(d.id)}">${d.status === 'approved' ? 'נתק וחסום' : 'חסום'}</button>` : ''}</div></div>`;
    view.innerHTML = `<div class="band"><div class="grow"><div class="eyebrow">ניהול</div><h1>מכשירים וכניסות</h1><div class="small" style="color:var(--band-muted)">כניסה אישית לגובים · אישור מכשירים</div></div></div>
    <div class="card"><p class="small muted" style="margin:0">כברירת מחדל כל גובה פותח את דף הגבייה מהקישור שקיבל, בלי כניסה — כמו היום. כדי שגובה ייכנס עם שם משתמש וסיסמה: שולחים לו <b>הזמנה</b>, הוא בוחר סיסמה, ואתה <b>מאשר את המכשיר</b> שלו. רק אחרי שיש לו מכשיר מאושר כדאי להפעיל ״חובה להיכנס״.</p></div>
    <div class="card dv-add"><button class="btn" type="button" id="dv-new">＋ הוסף גובה חדש</button><span class="small muted">שם וטלפון — נשמר ברשימת הגובים, ואפשר לשלוח לו מיד הזמנה להרשמה.</span></div>
    ${D.pending.length ? `<div class="card" id="dv-pend"><h2>מכשירים שממתינים לאישור (${D.pending.length})</h2>${D.pending.map(d => devHTML({ ...d, label: d.c + ' · ' + (d.label || '') })).join('')}</div>` : ''}
    ${D.rows.map(r => {
      const inv = invite[r.ck];
      const ph = phones[r.ck] || '';
      const waText = inv ? `שלום ${r.c}, זה קישור ההרשמה שלך לדף הגבייה (בתוקף 72 שעות):\n${inv.url}\nבחר סיסמה, ואחרי שהמשרד יאשר את הטלפון — תיכנס אוטומטית.` : '';
      // מצב ההרשמה בכרטיס: טרם הוזמן → הוזמן (ממתין להרשמה) → נרשם (מכשיר ממתין לאישור) → רשום ומאושר
      const live = r.users.filter(u => !u.disabled);
      const st = live.length ? (r.approved ? ['ok', `רשום ומאושר — משתמש ${live.map(u => u.username).join(', ')}`] : r.pending ? ['w', `נרשם (משתמש ${live.map(u => u.username).join(', ')}) — המכשיר ממתין לאישור שלך`] : ['w', `נרשם (משתמש ${live.map(u => u.username).join(', ')}) — אין מכשיר מאושר`])
        : r.invites.length ? ['w', 'הוזמן — ממתין להרשמה'] : ['', 'טרם הוזמן להרשמה'];
      return `<div class="card dv-c" data-dv-c="${esc(r.c)}" data-dv-ck="${esc(r.ck)}"><div class="hd"><h2>${esc(r.c)}</h2>${r.off ? '<span class="dv-tag">לא פעיל</span>' : ''}
        ${r.users.length ? `<span class="dv-tag">משתמש: ${r.users.map(u => esc(u.username) + (u.disabled ? ' (חסום)' : '')).join(', ')}</span>` : '<span class="dv-tag">אין משתמש</span>'}
        <span class="dv-tag ${r.approved ? 'on' : ''}">${r.approved} מכשירים מאושרים</span>${r.pending ? `<span class="dv-tag w">${r.pending} ממתינים</span>` : ''}</div>
        <div class="small">טלפון: ${ph ? `<b dir="ltr" class="num" data-dv-ph>${esc(fmtPhone(ph))}</b>` : '<span class="muted">לא נשמר</span>'}</div>
        <div class="dv-st ${st[0]}" data-dv-st>${esc(st[1])}</div>
        <label class="dv-sw"><input type="checkbox" data-dv-req="${esc(r.c)}" ${r.on ? 'checked' : ''}><span><b>חובה להיכנס כדי לפתוח את דף הגבייה</b><br><span class="small muted">${r.on ? `פעיל${r.onBy ? ' · ' + esc(r.onBy) + ' ' + when(r.onAt) : ''} — הקישור של הגובה נפתח רק אחרי כניסה ממכשיר מאושר.` : 'כבוי — הקישור של הגובה נפתח בלי כניסה, כמו היום.'}</span></span></label>
        ${r.devices.filter(d => d.status !== 'pending').map(devHTML).join('')}
        ${inv ? `<div class="dv-inv"><div class="small"><b>קישור הרשמה</b> — בתוקף עד ${when(inv.expires)}, לשימוש אחד.${inv.existing ? ` לגובה כבר יש משתמש (${esc(inv.existing)}): הקישור יקבע לו סיסמה חדשה ויוסיף את המכשיר שממנו ייפתח.` : ''}</div>
          <input class="in" readonly value="${esc(inv.url)}" data-dv-url>
          <div class="dv-acts"><a class="btn sm wa" data-dv-wa target="_blank" rel="noopener" href="https://wa.me/${esc(ph)}?text=${encodeURIComponent(waText)}">שתף בוואטסאפ${ph ? ' ל־' + esc(fmtPhone(ph)) : ' (בחירת איש קשר)'}</a><button class="btn sm ghost" data-dv-copy="${esc(r.ck)}">העתק קישור</button></div></div>`
        : `<div class="dv-acts"><button class="btn sm ghost" data-dv-inv="${esc(r.c)}">${r.users.length ? 'הזמנה חדשה / איפוס סיסמה' : 'שלח הזמנה להרשמה'}</button>${r.invites.length ? `<span class="small muted" style="align-self:center">${r.invites.length} הזמנות פתוחות</span>` : ''}</div>`}
      </div>`; }).join('') || '<div class="empty">אין גובים ברשימה</div>'}
    <div class="card"><details><summary>יומן כניסות ומכשירים (${D.log.length})</summary>
      <table class="dv-log">${D.log.map(l => `<tr><td style="white-space:nowrap">${when(l.at)}</td><td><b>${esc(l.c)}</b>${l.username ? ' · ' + esc(l.username) : ''}</td><td class="${l.ok ? '' : 'bad'}">${esc(l.what)}${l.dev ? ' · ' + esc(l.dev) : ''}</td></tr>`).join('') || '<tr><td>אין עדיין</td></tr>'}</table></details></div>`;
    window.scrollTo(0, y);
    if (focus) { const el = view.querySelector(`[data-dv-ck="${window.CSS.escape(focus)}"]`); focus = ''; if (el) { el.scrollIntoView({ block: 'start', behavior: 'instant' }); el.classList.add('dv-hi'); setTimeout(() => el.classList.remove('dv-hi'), 2500); } }
    $('#dv-new', view).onclick = () => addSheet();
    const act = async (b, url, body, msg) => { b.disabled = true; try { const r = await save('POST', url, { opId: uid(), ...body }, { queue: false }); if (msg) toast(typeof msg === 'function' ? msg(r) : msg); await draw(); return r; } catch (e) { b.disabled = false; toast(e.message); } };
    $$('[data-dv-ok]', view).forEach(b => b.onclick = () => act(b, `/api/devices/${encodeURIComponent(b.dataset.dvOk)}/decide`, { approve: true }, 'המכשיר אושר — הגובה נכנס'));
    $$('[data-dv-no]', view).forEach(b => b.onclick = () => { if (confirm('לחסום את המכשיר? הגובה ינותק ולא יוכל להיכנס ממנו')) act(b, `/api/devices/${encodeURIComponent(b.dataset.dvNo)}/decide`, { approve: false }, 'המכשיר נחסם'); });
    $$('[data-dv-req]', view).forEach(b => b.onchange = async () => {
      const c = b.dataset.dvReq, r = D.rows.find(x => x.c === c), on = b.checked;
      if (on && !r.approved && !confirm(`ל${c} עוד אין מכשיר מאושר. אם תפעיל עכשיו — הוא לא יוכל לפתוח את דף הגבייה עד שיירשם ותאשר את המכשיר. להפעיל בכל זאת?`)) { b.checked = false; return; }
      if (!on && !confirm(`לבטל את חובת הכניסה ל${c}? הקישור שלו ייפתח שוב בלי כניסה.`)) { b.checked = true; return; }
      await act(b, '/api/coll-access', { c, on }, on ? 'מעכשיו דף הגבייה נפתח רק אחרי כניסה' : 'הקישור נפתח שוב בלי כניסה');
    });
    $$('[data-dv-inv]', view).forEach(b => b.onclick = async () => {
      b.disabled = true;
      try { const r = await save('POST', '/api/cinvites', { c: b.dataset.dvInv, opId: uid() }, { queue: false }); const ck = D.rows.find(x => x.c === b.dataset.dvInv).ck; invite[ck] = r; await draw(); }
      catch (e) { b.disabled = false; toast(e.message); }
    });
    $$('[data-dv-copy]', view).forEach(b => b.onclick = async () => {
      const inp = b.closest('.dv-inv').querySelector('[data-dv-url]');
      try { await navigator.clipboard.writeText(inp.value); toast('הקישור הועתק'); } catch { inp.select(); document.execCommand && document.execCommand('copy'); toast('הקישור הועתק'); }
    });
  };
  const show = async (ck) => { focus = ck; await draw(); };
  // ״＋ הוסף גובה חדש״: שם + טלפון → ״שמור ושלח הזמנה״ / ״שמור בלבד״. הכרטיס מוצג מיד אחרי השמירה (גם אם לא שותף כלום)
  const addSheet = () => {
    const opId = uid(); let busy = false;
    const sh = openSheet(`<div class="hd"><h2>גובה חדש</h2><button class="x" data-close aria-label="סגירה">×</button></div>
      <form class="dv-f" id="dvf" novalidate><label class="f">שם הגובה<input class="in" id="dvf-n" maxlength="40" autocomplete="off"></label>
      <label class="f">מספר טלפון<input class="in" id="dvf-p" type="tel" inputmode="tel" autocomplete="off" placeholder="050-1234567"></label>
      <div id="dvf-err"></div>
      <div class="dv-fb"><button class="btn xl" type="submit" data-inv="1" id="dvf-inv">שמור ושלח הזמנה</button><button class="btn ghost xl" type="submit" data-inv="0" id="dvf-only">שמור בלבד</button></div></form>`);
    const f = $('#dvf', sh.el), errEl = $('#dvf-err', sh.el);
    const fail = (h) => { errEl.innerHTML = `<div class="note err" role="alert">${h}</div>`; busy = false; };
    f.onsubmit = async (ev) => {
      ev.preventDefault(); if (busy) return;
      const inv = (ev.submitter || document.activeElement)?.dataset?.inv === '1';
      const name = $('#dvf-n', sh.el).value.trim(), phone = $('#dvf-p', sh.el).value.trim();
      if (!name) return fail('כתוב את שם הגובה');
      const bad = phoneProblem(phone); if (bad) return fail(esc(bad === 'אין מספר טלפון' ? 'כתוב מספר נייד, למשל 050-1234567' : bad + ' — כתוב מספר נייד, למשל 050-1234567'));
      busy = true; errEl.innerHTML = '';
      try {
        const r = await save('POST', '/api/collectors/create', { name, phone: normPhone(phone), invite: inv, opId }, { queue: false, label: 'גובה חדש' });
        if (r.invite) invite[r.ck] = r.invite;
        sh.close(); toast(inv ? `${r.name} נשמר — שתף את ההזמנה בוואטסאפ או העתק את הקישור` : `${r.name} נשמר ברשימת הגובים`); await show(r.ck);
      } catch (x) {
        if (x.status === 409 && x.exists) { fail(`${esc(x.message)}. <button class="btn sm" type="button" id="dvf-show">פתח את הכרטיס של ${esc(x.exists)}</button>`);
          $('#dvf-show', sh.el).onclick = () => { sh.close(); show(x.ck); }; return; }
        fail(esc(x.network ? 'אין קליטה — לחץ שוב, הגובה לא יישמר פעמיים.' : x.message));
      }
    };
    setTimeout(() => $('#dvf-n', sh.el).focus(), 50);
  };
  await draw();
  off = onLive && onLive((e) => { if (e && (e.col === 'cdevices' || e.col === 'settings') && !document.querySelector('.dv-inv:focus-within')) { clearTimeout(timer); timer = setTimeout(draw, 400); } });
  return () => { clearTimeout(timer); if (typeof off === 'function') off(); };
}

route('devices', (view, args, q) => App.can.finance ? renderDevices(view, args, q) : (view.innerHTML = '<div class="empty">אין לך הרשאה למסך הזה</div>'));
more({ href: '#/devices', label: 'מכשירים וכניסות — הזמנת גובים, אישור מכשירים', can: A => A.can.finance, order: 0 });
