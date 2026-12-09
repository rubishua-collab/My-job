// מסכי כניסה (שם משתמש + סיסמה → קוד בדוא״ל), הקמה ראשונית, קבלת הזמנה ושחזור סיסמה. אין אפליקציית אימות ואין קוד גרפי.
import { api, h, raw, $, sheet, toast, field, codeBox, S } from './core.js';
import { connectPhoneUI } from './push.js';

const logo = h`<div class="logo"><div class="mark">₪</div><h1 style="margin-top:8px">חשבון שותפים</h1></div>`;
const steps = (n, total = 3) => h`<div class="steps">${Array.from({ length: total }, (_, i) => h`<i class="${i < n ? 'on' : ''}"></i>`)}</div>`;
const errBox = (el, m) => { el.innerHTML = m ? h`<div class="err-box">${m}</div>`.s : ''; };

// שלב הקוד של הכניסה (משותף למסך הכניסה ולסוף ההקמה)
function loginCode(el, out, { onDone, onBack }) {
  const ch = out.challenge;
  codeBox(el, {
    info: out,
    onVerify: async (code) => { const r = await api('POST', '/api/auth/login/verify', { challenge: ch, code }, { public: true }); onDone(r); },
    onResend: () => api('POST', '/api/auth/login/resend', { challenge: ch }, { public: true }),
    onBack,
    // מעבר חד-פעמי: רק לחשבון שעוד לא אימת דוא״ל ועדיין מוגדרת לו האפליקציה הישנה. אחרי כניסה בקוד מהדוא״ל זה נעלם לתמיד.
    extra: out.legacyTotp ? (box) => {
      box.innerHTML = h`<details class="small" style="margin-top:10px"><summary>הדוא״ל לא מגיע? כניסה חד-פעמית עם אפליקציית האימות הישנה</summary>
        <p class="tiny muted">אפשרות זמנית למעבר בלבד. אחרי הכניסה הראשונה עם קוד מהדוא״ל היא מבוטלת.</p>
        ${field('קוד מהאפליקציה הישנה', raw('<input id="lgc" class="ltr" inputmode="numeric" maxlength="6" autocomplete="off">'))}
        <div id="lge"></div><button class="btn sec sm" id="lgo">כניסה</button></details>`.s;
      $('#lgo', box).onclick = async () => {
        try { const r = await api('POST', '/api/auth/login/legacy', { challenge: ch, code: $('#lgc', box).value }, { public: true }); onDone(r); }
        catch (e) { errBox($('#lge', box), e.message); }
      };
    } : null,
  });
}

export function loginView(main, reload) {
  main.innerHTML = h`<div class="auth">${logo}<div class="card" id="lc"></div></div>`.s;
  const el = $('#lc');
  const form = (keep = {}) => {
    el.innerHTML = h`<h2>כניסה</h2>
      <p class="muted small">האתר פרטי. הכניסה רק למשתמשים שהוזמנו על ידי המנהל הראשי. אחרי הסיסמה יישלח קוד אימות לדוא״ל הרשום בחשבון.</p>
      ${field('שם משתמש או דוא״ל', raw('<input id="lg" autocomplete="username" class="ltr" autocapitalize="none" spellcheck="false">'))}
      ${field('סיסמה', raw('<input id="pw" type="password" autocomplete="current-password">'))}
      <div id="er"></div>
      <button class="btn block" id="go">המשך</button>
      <button class="btn ghost block" id="fg">שכחתי סיסמה</button>`.s;
    if (keep.login) $('#lg', el).value = keep.login;
    $('#fg', el).onclick = () => forgotForm($('#lg', el).value);
    const go = async () => {
      const b = $('#go', el); if (b.disabled) return;
      errBox($('#er', el)); b.disabled = true; b.textContent = 'שולח קוד…';
      const login = $('#lg', el).value;
      try {
        const out = await api('POST', '/api/auth/login', { login, password: $('#pw', el).value }, { public: true });
        loginCode(el, out, {
          onDone: () => { const back = sessionStorage.getItem('after-login'); sessionStorage.removeItem('after-login'); location.hash = back && !/^#\/(login|join|reset|setup)/.test(back) ? back : '#/home'; reload(); },
          onBack: () => form({ login }),
        });
      } catch (e) { errBox($('#er', el), e.message); b.disabled = false; b.textContent = 'המשך'; }
    };
    $('#go', el).onclick = go;
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && $('#go', el)) go(); });
    setTimeout(() => $(keep.login ? '#pw' : '#lg', el)?.focus(), 50);
  };
  form();
}

// ---------- הקמה ראשונית ----------
export function setupView(main, reload) {
  if (location.hash !== '#/setup') history.replaceState(null, '', '#/setup');
  let step = Number(sessionStorage.getItem('setup-step') || 1);
  if (step > 3) step = 3;
  const set = (k) => { step = k; sessionStorage.setItem('setup-step', k); render(); };
  async function render() {
    main.innerHTML = h`<div class="auth">${logo}${steps(step)}<div class="card" id="sc"></div></div>`;
    const el = $('#sc');
    if (step === 1) {
      el.innerHTML = h`<h2>שלב 1 · חשבון המנהל הראשי</h2>
        <p class="small muted">ההקמה מתבצעת פעם אחת. קוד ההקמה מופיע ביומן השרת בהפעלה הראשונה (או במשתנה SETUP_CODE). אחרי ההקמה אין אפשרות הרשמה נוספת. הכניסה תמיד: שם משתמש וסיסמה, ואז קוד שנשלח לדוא״ל שתזין כאן.</p>
        ${field('קוד הקמה', raw('<input id="sc1" class="ltr" autocomplete="off">'))}
        ${field('השם שלך', raw('<input id="nm" autocomplete="name">'))}
        <div class="grid2">${field('דוא״ל (שם המשתמש, ולשם יישלחו קודי האימות)', raw('<input id="em" type="email" class="ltr" autocomplete="email">'))}${field('טלפון', raw('<input id="ph" type="tel" autocomplete="tel">'))}</div>
        ${field('סיסמה', raw('<input id="pw" type="password" autocomplete="new-password">'), 'לפחות 10 תווים, אותיות ומספרים')}
        ${field('שם השותף השני', raw('<input id="pb" placeholder="שותף ב׳">'))}
        <div class="grid2">${field('שם המוצר', raw('<input id="pr" placeholder="המוצר">'))}${field('מחיר מכירה מתוכנן ליחידה', raw('<input id="pp" inputmode="decimal" placeholder="0">'))}</div>
        <div id="er"></div><button class="btn block" id="go">יצירת החשבון</button>`;
      $('#go').onclick = async () => {
        const b = $('#go'); b.disabled = true;
        const email = $('#em').value, password = $('#pw').value;
        try {
          await api('POST', '/api/setup', { setupCode: $('#sc1').value, name: $('#nm').value, email, phone: $('#ph').value, password, partnerName: $('#pb').value, productName: $('#pr').value, plannedPrice: $('#pp').value }, { public: true });
        } catch (e) { errBox($('#er'), e.message); b.disabled = false; return; }
        // החשבון נוצר. הכניסה הראשונה — כמו תמיד: קוד לדוא״ל שהוזן, וכך הכתובת מאומתת
        const login = async () => {
          try { const out = await api('POST', '/api/auth/login', { login: email, password }, { public: true });
            loginCode(el, out, { onDone: async () => { await reload(true); set(2); }, onBack: () => { location.hash = '#/login'; location.reload(); } }); }
          catch (e) { el.innerHTML = h`<h2>החשבון נוצר</h2><div class="err-box">${e.message}</div><button class="btn block" id="again">נסה לשלוח קוד שוב</button><a class="btn ghost block" href="#/login" onclick="setTimeout(()=>location.reload())">למסך הכניסה</a>`.s; $('#again', el).onclick = login; }
        };
        login();
      };
    } else if (step === 2) {
      el.innerHTML = h`<h2>שלב 2 · חיבור הטלפון שלי</h2><p class="small">כל שינוי שהשותף ישמור ישלח התראה לטלפון הזה, גם כשהאתר סגור.</p><div id="ph"></div>
        <button class="btn sec block" id="skip" style="margin-top:10px">המשך</button>`;
      connectPhoneUI($('#ph', el));
      $('#skip', el).onclick = () => set(3);
    } else {
      el.innerHTML = h`<h2>שלב 3 · הזמנת השותף</h2><div id="inv"></div><button class="btn sec block" id="fin" style="margin-top:10px">סיום — למסך הבית</button>`;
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
    ${field('משויך לשותף', raw(`<select id="ip">${free.map(p => `<option value="${p.id}">${p.name.replace(/</g, '&lt;')}</option>`).join('')}<option value="none" ${free.length ? '' : 'selected'}>ללא שיוך — לא שותף (עובד, רואה חשבון וכד׳)</option></select>`))}
    <p class="tiny muted" style="margin-top:-6px">משתמש ללא שיוך לא מקבל חלק ברווחים ולא מופיע ברשימת השותפים. ההרשאות שלו לפי התפקיד שבחרת.</p>
    ${field('שם המוזמן (לא חובה)', raw('<input id="in" autocomplete="off">'))}
    <div id="ier"></div><button class="btn block" id="ig">שלח הזמנה</button><div id="io"></div>`;
  $('#ig', el).onclick = async () => {
    const btn = $('#ig', el); btn.disabled = true; $('#ier', el).innerHTML = '';
    try {
      const out = await api('POST', '/api/invites', { email: $('#ie', el).value, role: el.querySelector('input[name=irole]:checked').value, partnerId: $('#ip', el).value, name: $('#in', el).value });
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
  el.innerHTML = h`<h2>הפעלת החשבון</h2>
    <p class="small">שלחנו קוד בן 6 ספרות לכתובת <span class="num ltr">${info.emailMasked}</span>. הקוד תקף ${info.codeMinutes} דקות.</p>
    ${field('קוד האימות מהדוא״ל', raw('<input id="vc" class="otp ltr" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="one-time-code" placeholder="••••••">'))}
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
    try { await api('POST', `/api/join/${T}/code`, {}, { public: true }); toast('נשלח קוד חדש. הקוד הקודם כבר לא תקף.'); $('#vc').value = ''; wait = 30; tick(); }
    catch (e) { err(e.message); }
  };
  $('#go').onclick = async () => {
    $('#je').innerHTML = '';
    if ($('#pw').value !== $('#pw2').value) return err('הסיסמאות לא זהות');
    const b = $('#go'); b.disabled = true;
    try {
      await api('POST', `/api/join/${T}/complete`, { code: $('#vc').value, name: $('#nm').value, username: $('#un').value, password: $('#pw').value }, { public: true });
      clearInterval(timer);
      history.replaceState(null, '', location.pathname + '#/home'); // הקישור לא נשאר בהיסטוריה
      toast('החשבון הופעל. בכניסות הבאות: שם משתמש וסיסמה, ואז קוד שיישלח לדוא״ל.');
      reload();
    } catch (e) { err(e.message); b.disabled = false; }
  };
}

// שכחתי סיסמה: שם משתמש/דוא״ל + סיסמה חדשה → קוד לדוא״ל הרשום → הסיסמה מתעדכנת וכל החיבורים מנותקים.
// התשובה זהה גם לחשבון שלא קיים, כדי שאי אפשר יהיה לברר מי רשום.
function forgotForm(login0 = '') {
  const s = sheet('שחזור סיסמה', h`<div id="fw"></div>`);
  const el = $('#fw', s.el);
  el.innerHTML = h`<p class="small muted">נשלח קוד לדוא״ל הרשום בחשבון. התפקיד, ההרשאות וכל הנתונים נשמרים. אחרי השחזור כל החיבורים שלך ינותקו.</p>
    ${field('שם משתמש או דוא״ל', raw('<input id="fl" class="ltr" autocapitalize="none" autocomplete="username">'))}
    ${field('סיסמה חדשה', raw('<input id="fp" type="password" autocomplete="new-password">'), 'לפחות 10 תווים, אותיות ומספרים')}
    ${field('הסיסמה החדשה שוב', raw('<input id="fp2" type="password" autocomplete="new-password">'))}
    <div id="fe"></div><button class="btn block" id="fs">שליחת קוד לדוא״ל</button>`.s;
  $('#fl', el).value = login0;
  $('#fs', el).onclick = async () => {
    const pw = $('#fp', el).value;
    if (pw !== $('#fp2', el).value) return errBox($('#fe', el), 'הסיסמאות לא זהות');
    if (pw.length < 10) return errBox($('#fe', el), 'הסיסמה קצרה מדי: לפחות 10 תווים, אותיות ומספרים');
    const b = $('#fs', el); b.disabled = true;
    try {
      const out = await api('POST', '/api/auth/forgot', { login: $('#fl', el).value }, { public: true });
      const ch = out.challenge;
      codeBox(el, {
        info: out, // בלי ״נשלח״ ובלי כתובת: לא חושפים אם החשבון קיים
        note: out.note,
        onVerify: async (code) => { await api('POST', '/api/auth/forgot/confirm', { challenge: ch, code, password: pw }, { public: true }); s.close(true); toast('הסיסמה עודכנה. אפשר להיכנס עם הסיסמה החדשה.'); },
        onResend: () => api('POST', '/api/auth/forgot/resend', { challenge: ch }, { public: true }),
        onBack: () => s.close(true),
      });
    } catch (e) { errBox($('#fe', el), e.message); b.disabled = false; }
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
