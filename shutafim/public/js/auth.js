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

// טופס ״הזמן משתמש״ (מנהל ראשי בלבד): דוא״ל + תפקיד → השרת שולח למוזמן קישור וקוד אימות בדוא״ל.
// הקוד והקישור לא מגיעים לדפדפן של המנהל — רק מצב השליחה.
export async function inviteForm(el, onDone) {
  let meta;
  try { meta = await api('GET', '/api/invites/meta'); } catch (e) { el.innerHTML = h`<div class="err-box">${e.message}</div>`; return; }
  const free = meta.partners.filter(p => p.free);
  el.innerHTML = h`
    <p class="small muted">המוזמן יקבל בדוא״ל קישור אישי (בתוקף ${meta.hours} שעות) וקוד אימות בן 6 ספרות (בתוקף ${meta.codeMinutes} דקות). ההזמנה תקפה רק לכתובת הזו ולתפקיד שתבחר.</p>
    ${meta.mailConfigured ? '' : h`<div class="err-box small">שירות הדיוור לא מוגדר בשרת, ולכן ההזמנה לא תישלח. יש להגדיר RESEND_API_KEY ו-MAIL_FROM (ראה מדריך ההגדרה).</div>`}
    ${field('כתובת הדוא״ל של המוזמן', raw('<input id="ie" type="email" class="ltr" autocomplete="off" autocapitalize="none" placeholder="name@example.com">'))}
    <div class="field"><label>תפקיד</label>${raw(meta.roles.map((r, k) => `<label class="row small" style="gap:6px;margin:4px 0"><input type="radio" name="irole" value="${r.v}" ${k === 0 ? 'checked' : ''}> ${r.label}</label>`).join(''))}
      <span class="tiny muted">צפייה בלבד: רואה נתונים ולא משנה. אדמין משני בפיקוח: מכין שינויים, וכל שינוי נכנס רק אחרי אישורך.</span></div>
    ${free.length > 1 ? field('משויך לשותף', raw(`<select id="ip">${free.map(p => `<option value="${p.id}">${p.name.replace(/</g, '&lt;')}</option>`).join('')}</select>`)) : ''}
    ${field('שם המוזמן (לא חובה)', raw('<input id="in" autocomplete="off">'))}
    <div id="ier"></div><button class="btn block" id="ig" ${free.length ? '' : raw('disabled')}>שלח הזמנה</button>
    ${free.length ? '' : h`<p class="tiny muted">כל השותפים כבר משויכים למשתמשים.</p>`}<div id="io"></div>`;
  $('#ig', el).onclick = async () => {
    const btn = $('#ig', el); btn.disabled = true; $('#ier', el).innerHTML = '';
    try {
      const out = await api('POST', '/api/invites', { email: $('#ie', el).value, role: el.querySelector('input[name=irole]:checked').value, partnerId: $('#ip', el)?.value || (free[0] && free[0].id), name: $('#in', el).value });
      $('#io', el).innerHTML = out.mail === 'sent'
        ? h`<div class="ok-box">ההזמנה נשלחה אל <span class="num">${out.email}</span>. מצב הדוא״ל: ${out.mailLabel}. ״נמסר״ יופיע רק כשספק הדיוור יאשר מסירה.</div>`
        : h`<div class="err-box">ההזמנה נוצרה, אבל הדוא״ל לא נשלח: ${out.mailError || out.mailLabel}. אפשר לשלוח מחדש ממסך ההזמנות.</div>`;
      $('#ie', el).value = ''; $('#in', el).value = '';
      onDone && onDone(out);
    } catch (e) { $('#ier', el).innerHTML = h`<div class="err-box">${e.message}</div>`; }
    btn.disabled = false;
  };
}

// ---------- הפעלת חשבון מהזמנה ----------
// פתיחת הקישור לא מפעילה דבר. ההפעלה רק עם הקוד מהדוא״ל + שם משתמש וסיסמה.
export async function joinView(main, token, reload) {
  main.innerHTML = h`<div class="auth">${logo}<div class="card" id="jc"><p>בודק את הקישור…</p></div></div>`;
  const el = $('#jc');
  const T = encodeURIComponent(token);
  let info;
  try { info = await api('GET', `/api/join/${T}`, undefined, { public: true }); }
  catch (e) { el.innerHTML = h`<h2>הקישור אינו בתוקף</h2><div class="err-box">${e.message}</div>`; return; }
  el.innerHTML = h`${steps(1, 2)}<h2>הפעלת החשבון</h2>
    <p class="small">שלחנו קוד בן 6 ספרות לכתובת <span class="num ltr">${info.emailMasked}</span>. הקוד תקף ${info.codeMinutes} דקות.</p>
    ${field('קוד האימות מהדוא״ל', raw('<input id="vc" inputmode="numeric" maxlength="6" autocomplete="one-time-code" class="ltr">'))}
    <div class="row" style="margin:-4px 0 10px"><button class="btn ghost sm" id="rc">שלחו לי קוד חדש</button><span class="tiny muted" id="rct"></span></div>
    ${field('השם שלך', raw(`<input id="nm" value="${String(info.name || '').replace(/"/g, '&quot;')}">`))}
    ${field('שם משתמש קבוע לכניסה', raw('<input id="un" class="ltr" autocapitalize="none" autocomplete="username" placeholder="למשל maor.b">'), '3–30 תווים באנגלית, ספרות, נקודה או מקף')}
    ${field('סיסמה', raw('<input id="pw" type="password" autocomplete="new-password">'), 'לפחות 10 תווים, אותיות ומספרים')}
    ${field('הסיסמה שוב', raw('<input id="pw2" type="password" autocomplete="new-password">'))}
    <div id="je"></div><button class="btn block" id="go">הפעלת החשבון</button>`;
  const err = (m) => { $('#je').innerHTML = h`<div class="err-box">${m}</div>`; };
  let wait = info.resendIn || 0, timer;
  const tick = () => { const b = $('#rc'); if (!b) return clearInterval(timer); b.disabled = wait > 0; $('#rct').textContent = wait > 0 ? `אפשר לבקש קוד חדש בעוד ${wait} שניות` : ''; if (wait > 0) wait--; };
  tick(); timer = setInterval(tick, 1000);
  $('#rc').onclick = async () => {
    try { await api('POST', `/api/join/${T}/code`, {}, { public: true }); toast('נשלח קוד חדש. הקוד הקודם כבר לא תקף.'); $('#vc').value = ''; wait = 60; tick(); }
    catch (e) { err(e.message); }
  };
  $('#go').onclick = async () => {
    $('#je').innerHTML = '';
    if ($('#pw').value !== $('#pw2').value) return err('הסיסמאות לא זהות');
    const b = $('#go'); b.disabled = true;
    try {
      await api('POST', `/api/join/${T}/complete`, { code: $('#vc').value, name: $('#nm').value, username: $('#un').value, password: $('#pw').value }, { public: true });
      clearInterval(timer);
      history.replaceState(null, '', location.pathname + '#/enroll'); // הקישור לא נשאר בהיסטוריה
      enrollTotp(el, () => { location.hash = '#/home'; reload(); });
      const t = el.querySelector('h2'); if (t) t.textContent = 'שלב 2 · אימות דו-שלבי';
    } catch (e) { err(e.message); b.disabled = false; }
  };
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
