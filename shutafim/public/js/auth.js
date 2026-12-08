// מסכי כניסה, הקמה ראשונית (חשבון → אימות דו-שלבי → טלפון → הזמנת שותף), קבלת הזמנה והגדרת אימות דו-שלבי.
import { api, h, raw, $, sheet, toast, field, S } from './core.js';
import { connectPhoneUI } from './push.js';

const logo = h`<div class="logo"><div class="mark">₪</div><h1 style="margin-top:8px">חשבון שותפים</h1></div>`;
const steps = (n, total = 4) => h`<div class="steps">${Array.from({ length: total }, (_, i) => h`<i class="${i < n ? 'on' : ''}"></i>`)}</div>`;

export function loginView(main, reload) {
  main.innerHTML = h`<div class="auth">${logo}
    <div class="card">
      <h2>כניסה</h2>
      <p class="muted small">האתר פרטי. הכניסה רק למשתמשים שהוזמנו על ידי המנהל הראשי.</p>
      <div id="p1">
        ${field('שם משתמש, דוא״ל או טלפון', raw('<input id="lg" autocomplete="username" class="ltr" autocapitalize="none">'))}
        ${field('סיסמה', raw('<input id="pw" type="password" autocomplete="current-password">'))}
      </div>
      <div id="p2" class="hidden">${field('קוד מאפליקציית האימות', raw('<input id="cd" inputmode="numeric" autocomplete="one-time-code" maxlength="11" placeholder="123456">'), 'אם אין לך גישה לאפליקציה — אפשר להזין קוד גיבוי')}</div>
      <div id="er"></div>
      <button class="btn block" id="go">כניסה</button>
      <button class="btn ghost block" id="fg">שכחתי סיסמה</button>
    </div></div>`;
  $('#fg').onclick = () => forgotForm();
  const go = async () => {
    $('#er').innerHTML = '';
    try {
      const out = await api('POST', '/api/auth/login', { login: $('#lg').value, password: $('#pw').value, code: $('#cd').value || undefined }, { public: true });
      if (out.need2fa) { $('#p2').classList.remove('hidden'); $('#cd').focus(); return; }
      const back = sessionStorage.getItem('after-login'); sessionStorage.removeItem('after-login');
      location.hash = out.me.stage === 'enroll' ? '#/enroll' : back || '#/home'; reload();
    } catch (e) { $('#er').innerHTML = h`<div class="err-box">${e.message}</div>`; if (e.data?.need2fa) $('#p2').classList.remove('hidden'); }
  };
  $('#go').onclick = go;
  main.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
}

// הגדרת אימות דו-שלבי (חובה לשני החשבונות)
export async function enrollTotp(el, done) {
  const t = await api('POST', '/api/auth/totp/start', {});
  let qrSvg = '';
  try { const q = window.qrcode(0, 'M'); q.addData(t.uri); q.make(); qrSvg = q.createSvgTag({ cellSize: 4, margin: 2 }); } catch { /* */ }
  el.innerHTML = h`
    <h2>אימות דו-שלבי</h2>
    <p class="small">מתקינים אפליקציית אימות (באייפון אפשר להשתמש ב״סיסמאות״ המובנית, או ב-Google / Microsoft Authenticator), סורקים את הקוד ומזינים את 6 הספרות שמופיעות.</p>
    <div class="qr">${raw(qrSvg)}</div>
    <p class="small muted">בטלפון שבו פתוח האתר אי אפשר לסרוק — לחץ על הקישור או העתק את המפתח:</p>
    <p><a class="btn sec sm" href="${t.uri}">פתח באפליקציית האימות</a> <span class="code">${t.secret}</span></p>
    ${field('הקוד שמופיע באפליקציה', raw('<input id="tc" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="123456">'))}
    <div id="te"></div>
    <button class="btn block" id="tg">הפעלת אימות דו-שלבי</button>`;
  $('#tg', el).onclick = async () => {
    try {
      const out = await api('POST', '/api/auth/totp/confirm', { code: $('#tc', el).value });
      el.innerHTML = h`<h2>קודי גיבוי</h2>
        <div class="note-box">שמור את הקודים במקום בטוח (לא בטלפון). כל קוד עובד פעם אחת אם הטלפון אבד.</div>
        <div class="codes">${out.recovery.map(c => h`<span class="code">${c}</span>`)}</div>
        <label class="row" style="margin:12px 0"><input type="checkbox" id="saved"> <span>שמרתי את הקודים</span></label>
        <button class="btn block" id="cont" disabled>המשך</button>`;
      $('#saved', el).onchange = (e) => { $('#cont', el).disabled = !e.target.checked; };
      $('#cont', el).onclick = done;
    } catch (e) { $('#te', el).innerHTML = h`<div class="err-box">${e.message}</div>`; }
  };
}

export function enrollView(main, reload) {
  main.innerHTML = h`<div class="auth">${logo}<div class="card" id="en"></div></div>`;
  enrollTotp($('#en'), () => { location.hash = '#/home'; reload(); });
}

// ---------- הקמה ראשונית ----------
export function setupView(main, reload) {
  if (location.hash !== '#/setup') history.replaceState(null, '', '#/setup');
  let step = Number(sessionStorage.getItem('setup-step') || 1);
  const set = (k) => { step = k; sessionStorage.setItem('setup-step', k); render(); };
  async function render() {
    main.innerHTML = h`<div class="auth">${logo}${steps(step)}<div class="card" id="sc"></div></div>`;
    const el = $('#sc');
    if (step === 1) {
      el.innerHTML = h`<h2>שלב 1 · חשבון המנהל הראשי</h2>
        <p class="small muted">ההקמה מתבצעת פעם אחת. קוד ההקמה מופיע ביומן השרת בהפעלה הראשונה (או במשתנה SETUP_CODE). אחרי ההקמה אין אפשרות הרשמה נוספת.</p>
        ${field('קוד הקמה', raw('<input id="sc1" class="ltr" autocomplete="off">'))}
        ${field('השם שלך', raw('<input id="nm" autocomplete="name">'))}
        <div class="grid2">${field('דוא״ל (שם המשתמש)', raw('<input id="em" type="email" class="ltr" autocomplete="email">'))}${field('טלפון', raw('<input id="ph" type="tel" autocomplete="tel">'))}</div>
        ${field('סיסמה', raw('<input id="pw" type="password" autocomplete="new-password">'), 'לפחות 10 תווים, אותיות ומספרים')}
        ${field('שם השותף השני', raw('<input id="pb" placeholder="שותף ב׳">'))}
        <div class="grid2">${field('שם המוצר', raw('<input id="pr" placeholder="המוצר">'))}${field('מחיר מכירה מתוכנן ליחידה', raw('<input id="pp" inputmode="decimal" placeholder="0">'))}</div>
        <div id="er"></div><button class="btn block" id="go">יצירת החשבון</button>`;
      $('#go').onclick = async () => {
        try {
          await api('POST', '/api/setup', { setupCode: $('#sc1').value, name: $('#nm').value, email: $('#em').value, phone: $('#ph').value, password: $('#pw').value, partnerName: $('#pb').value, productName: $('#pr').value, plannedPrice: $('#pp').value }, { public: true });
          set(2);
        } catch (e) { $('#er').innerHTML = h`<div class="err-box">${e.message}</div>`; }
      };
    } else if (step === 2) {
      el.innerHTML = '<p>טוען…</p>';
      try { await enrollTotp(el, async () => { await reload(true); set(3); }); }
      catch (e) { if (/כבר פעיל/.test(e.message)) set(3); else el.innerHTML = h`<div class="err-box">${e.message}</div>`; }
      const t = el.querySelector('h2'); if (t) t.textContent = 'שלב 2 · אימות דו-שלבי';
    } else if (step === 3) {
      el.innerHTML = h`<h2>שלב 3 · חיבור הטלפון שלי</h2><p class="small">כל שינוי שהשותף ישמור ישלח התראה לטלפון הזה, גם כשהאתר סגור.</p><div id="ph"></div>
        <button class="btn sec block" id="skip" style="margin-top:10px">המשך</button>`;
      connectPhoneUI($('#ph', el));
      $('#skip', el).onclick = () => set(4);
    } else {
      el.innerHTML = h`<h2>שלב 4 · הזמנת השותף</h2><div id="inv"></div><button class="btn sec block" id="fin" style="margin-top:10px">סיום — למסך הבית</button>`;
      inviteForm($('#inv', el));
      $('#fin', el).onclick = () => { sessionStorage.removeItem('setup-step'); location.hash = '#/home'; reload(); };
    }
  }
  render();
}

// טופס הזמנת שותף (גם בהגדרות)
export function inviteForm(el, onDone) {
  const other = S.partners[1] || S.partners[0];
  el.innerHTML = h`
    <p class="small muted">ההזמנה אישית, חד-פעמית, בתוקף לזמן מוגבל וקשורה לפרטי הקשר שתזין. השותף יקבל קוד אימות לפרטים האלה לפני הפעלת החשבון. ברירת המחדל: צפייה בלבד.</p>
    ${field('שם המוזמן', raw('<input id="in" autocomplete="off">'))}
    ${field('השותף', raw(`<select id="ip">${S.partners.map(p => `<option value="${p.id}" ${p.id === other?.id ? 'selected' : ''}>${p.name.replace(/</g, '&lt;')}</option>`).join('')}</select>`))}
    <div class="seg wide" id="it" style="margin-bottom:10px"><button class="on" data-v="email">דוא״ל</button><button data-v="phone">טלפון</button></div>
    ${field('פרטי הקשר של השותף', raw('<input id="ic" type="email" class="ltr" placeholder="name@example.com">'))}
    ${field('תוקף ההזמנה', raw('<select id="ih"><option value="24">24 שעות</option><option value="48" selected>48 שעות</option><option value="168">7 ימים</option></select>'))}
    <div id="ie"></div><button class="btn block" id="ig">יצירת הזמנה</button><div id="io"></div>`;
  let type = 'email';
  el.querySelectorAll('#it button').forEach(b => b.onclick = () => { type = b.dataset.v; el.querySelectorAll('#it button').forEach(x => x.classList.toggle('on', x === b)); const i = $('#ic', el); i.type = type === 'email' ? 'email' : 'tel'; i.placeholder = type === 'email' ? 'name@example.com' : '050-0000000'; });
  $('#ig', el).onclick = async () => {
    try {
      const out = await api('POST', '/api/invites', { name: $('#in', el).value, partnerId: $('#ip', el).value, contactType: type, contact: $('#ic', el).value, hours: $('#ih', el).value });
      const link = out.link.startsWith('http') ? out.link : location.origin + '/' + out.link.replace(/^\//, '');
      const text = `הזמנה אישית לחשבון שותפים (תקפה ${$('#ih', el).value} שעות): ${link}`;
      $('#io', el).innerHTML = h`<div class="ok-box">${out.sent === 'email' ? 'ההזמנה נשלחה לדוא״ל של המוזמן. ' : ''}ההזמנה נוצרה. ${out.sent === 'email' ? 'אפשר גם' : ''} לשלוח את הקישור — רק בערוץ פרטי.</div>
        <p><span class="code">${link}</span></p>
        <div class="row"><button class="btn sm" id="cp">העתקת קישור</button><a class="btn sec sm" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">שליחה בוואטסאפ</a>
        ${type === 'email' ? h`<a class="btn sec sm" href="mailto:${$('#ic', el).value}?subject=${encodeURIComponent('הזמנה לחשבון שותפים')}&body=${encodeURIComponent(text)}">שליחה בדוא״ל</a>` : h`<a class="btn sec sm" href="sms:${$('#ic', el).value}?&body=${encodeURIComponent(text)}">שליחה ב-SMS</a>`}</div>`;
      $('#cp', el).onclick = async () => { try { await navigator.clipboard.writeText(link); toast('הקישור הועתק'); } catch { toast('העתק ידנית את הקישור'); } };
      onDone && onDone();
    } catch (e) { $('#ie', el).innerHTML = h`<div class="err-box">${e.message}</div>`; }
  };
}

// ---------- קבלת הזמנה ----------
export async function joinView(main, token, reload) {
  main.innerHTML = h`<div class="auth">${logo}<div class="card" id="jc"><p>בודק את ההזמנה…</p></div></div>`;
  const el = $('#jc');
  let info;
  try { info = await api('GET', `/api/join/${encodeURIComponent(token)}`, undefined, { public: true }); }
  catch (e) { el.innerHTML = h`<h2>ההזמנה לא בתוקף</h2><div class="err-box">${e.message}</div>`; return; }
  const step1 = () => {
    el.innerHTML = h`${steps(1, 3)}<h2>שלום ${info.name}</h2>
      <p class="small">כדי להפעיל את החשבון נאמת את ${info.contactType === 'email' ? 'כתובת הדוא״ל' : 'מספר הטלפון'} שאליו נשלחה ההזמנה (${raw(`<span class="num">${info.contactMasked.replace(/</g, '')}</span>`)}).</p>
      ${field(info.contactType === 'email' ? 'כתובת הדוא״ל שלך' : 'מספר הטלפון שלך', raw(`<input id="ct" class="ltr" type="${info.contactType === 'email' ? 'email' : 'tel'}">`))}
      <div id="je"></div><button class="btn block" id="js">שליחת קוד אימות</button>`;
    $('#js').onclick = async () => {
      try { const o = await api('POST', `/api/join/${encodeURIComponent(token)}/send`, { contact: $('#ct').value }, { public: true }); step2(o); }
      catch (e) { $('#je').innerHTML = h`<div class="err-box">${e.message}</div>`; }
    };
  };
  const step2 = (o) => {
    el.innerHTML = h`${steps(2, 3)}<h2>קוד אימות</h2>
      ${o.manual ? h`<div class="note-box">הקוד הועבר למנהל הראשי. בקש ממנו את הקוד בשיחה ישירה.</div>` : h`<p class="small">שלחנו קוד בן 6 ספרות ${o.via === 'sms' ? 'בהודעת SMS' : 'לדוא״ל'}.</p>`}
      ${field('קוד', raw('<input id="vc" inputmode="numeric" maxlength="6" autocomplete="one-time-code">'))}
      <div id="je"></div><button class="btn block" id="jv">אימות</button>`;
    $('#jv').onclick = async () => {
      try { await api('POST', `/api/join/${encodeURIComponent(token)}/verify`, { code: $('#vc').value }, { public: true }); step3(); }
      catch (e) { $('#je').innerHTML = h`<div class="err-box">${e.message}</div>`; }
    };
  };
  const step3 = () => {
    el.innerHTML = h`${steps(3, 3)}<h2>יצירת סיסמה</h2>
      ${field('השם שלך', raw(`<input id="nm" value="${String(info.name).replace(/"/g, '&quot;')}">`))}
      ${field('שם משתמש קבוע לכניסה', raw('<input id="un" class="ltr" autocapitalize="none" autocomplete="username" placeholder="למשל maor.b">'), '3–30 תווים באנגלית, ספרות, נקודה או מקף. אפשר להיכנס גם עם הדוא״ל.')}
      ${field('סיסמה', raw('<input id="pw" type="password" autocomplete="new-password">'), 'לפחות 10 תווים, אותיות ומספרים')}
      <div id="je"></div><button class="btn block" id="jc2">הפעלת החשבון</button>`;
    $('#jc2').onclick = async () => {
      try { await api('POST', `/api/join/${encodeURIComponent(token)}/complete`, { name: $('#nm').value, username: $('#un').value, password: $('#pw').value }, { public: true }); enrollTotp(el, () => { location.hash = '#/home'; reload(); }); }
      catch (e) { $('#je').innerHTML = h`<div class="err-box">${e.message}</div>`; }
    };
  };
  info.verified ? step3() : step1();
}

// שכחתי סיסמה: עם קוד מאפליקציית האימות או קוד גיבוי. בלי שניהם — המנהל הראשי מפיק קישור איפוס.
function forgotForm() {
  const s = sheet('איפוס סיסמה', h`<p class="small muted">התפקיד וההרשאות שלך נשמרים. אחרי האיפוס כל החיבורים שלך ינותקו.</p>
    ${field('שם משתמש או דוא״ל', raw('<input id="fl" class="ltr" autocapitalize="none">'))}
    ${field('קוד מאפליקציית האימות או קוד גיבוי', raw('<input id="fc" inputmode="numeric" autocomplete="one-time-code">'))}
    ${field('סיסמה חדשה', raw('<input id="fp" type="password" autocomplete="new-password">'), 'לפחות 10 תווים, אותיות ומספרים')}
    <div id="fe"></div><button class="btn block" id="fs">איפוס</button>
    <p class="tiny muted">אין לך גישה לאפליקציית האימות ולקודי הגיבוי? בקש מהמנהל הראשי קישור איפוס.</p>`);
  $('#fs', s.el).onclick = async () => {
    try { await api('POST', '/api/auth/reset', { login: $('#fl', s.el).value, code: $('#fc', s.el).value, password: $('#fp', s.el).value }, { public: true }); s.close(true); toast('הסיסמה אופסה. אפשר להיכנס.'); }
    catch (e) { $('#fe', s.el).innerHTML = h`<div class="err-box">${e.message}</div>`; }
  };
}
// קישור איפוס שהמנהל הפיק
export async function resetView(main, token) {
  main.innerHTML = h`<div class="auth">${logo}<div class="card" id="rc"><p>בודק את הקישור…</p></div></div>`;
  const el = $('#rc');
  let info;
  try { info = await api('GET', `/api/reset/${encodeURIComponent(token)}`, undefined, { public: true }); }
  catch (e) { el.innerHTML = h`<h2>הקישור לא בתוקף</h2><div class="err-box">${e.message}</div>`; return; }
  el.innerHTML = h`<h2>סיסמה חדשה ל${info.name}</h2>${field('סיסמה חדשה', raw('<input id="pw" type="password" autocomplete="new-password">'), 'לפחות 10 תווים, אותיות ומספרים')}
    <div id="re"></div><button class="btn block" id="rs">שמירה</button>`;
  $('#rs').onclick = async () => {
    try { await api('POST', `/api/reset/${encodeURIComponent(token)}`, { password: $('#pw').value }, { public: true }); el.innerHTML = h`<div class="ok-box">הסיסמה נשמרה.</div><a class="btn block" href="#/login">לכניסה</a>`; }
    catch (e) { $('#re').innerHTML = h`<div class="err-box">${e.message}</div>`; }
  };
}

export { sheet };
