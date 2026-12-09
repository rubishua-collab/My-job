// מסכי כניסה (שם משתמש + סיסמה → קוד בדוא״ל), הקמה ראשונית, קבלת הזמנה ושחזור סיסמה. אין אפליקציית אימות ואין קוד גרפי.
import { api, h, raw, $, sheet, toast, field, codeBox, S, bindOtp } from './core.js';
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
      <button class="btn ghost block" id="fg">שכחתי סיסמה</button>
      <hr class="sep">
      <a class="btn sec block" id="act" href="#/activate">קיבלתי הזמנה – הפעלת חשבון</a>`.s;
    if (keep.login) $('#lg', el).value = keep.login;
    $('#fg', el).onclick = () => forgotForm($('#lg', el).value);
    const go = async () => {
      const b = $('#go', el); if (b.disabled) return;
      errBox($('#er', el)); b.disabled = true; b.textContent = 'שולח קוד…';
      const login = $('#lg', el).value;
      try {
        const out = await api('POST', '/api/auth/login', { login, password: $('#pw', el).value }, { public: true });
        loginCode(el, out, {
          onDone: () => { const back = sessionStorage.getItem('after-login'); sessionStorage.removeItem('after-login'); location.hash = back && !/^#\/(login|join|reset|setup|activate)/.test(back) ? back : '#/home'; reload(); },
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

// טופס ״הזמן משתמש״ (מנהל ראשי בלבד). שני ערוצי הזמנה:
// 🟢 וואטסאפ — המנהל שולח מהוואטסאפ הפרטי שלו הודעה מוכנה עם קישור אישי (בלי קוד). הקוד נשלח למוזמן בנפרד בשלב האימות.
// 📧 דוא״ל — השרת שולח למוזמן קישור וקוד. הקוד לא מגיע לדפדפן של המנהל.
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export async function inviteForm(el, onDone) {
  let meta;
  try { meta = await api('GET', '/api/invites/meta'); } catch (e) { el.innerHTML = h`<div class="err-box">${e.message}</div>`; return; }
  const free = meta.partners.filter(p => p.free);
  let ch = 'whatsapp';
  el.innerHTML = h`
    <div class="field"><label>שליחת ההזמנה</label><div class="seg wide" id="ich"><button type="button" data-v="whatsapp" class="on">🟢 בוואטסאפ שלי</button><button type="button" data-v="email">📧 בדואר אלקטרוני</button></div></div>
    <p class="small muted" id="ihelp"></p>
    ${meta.mailConfigured ? '' : h`<div class="err-box small">שירות הדיוור לא מוגדר בשרת: הזמנה ״בדואר אלקטרוני״ וקודי אימות בדוא״ל לא יישלחו. יש להגדיר RESEND_API_KEY ו-MAIL_FROM.</div>`}
    <div id="iph-f">${field('מספר הטלפון של המוזמן (וואטסאפ)', raw('<input id="iph" type="tel" class="ltr" dir="ltr" autocomplete="off" inputmode="tel" placeholder="050-1234567">'))}</div>
    ${field(raw('<span id="ie-l">כתובת הדוא״ל של המוזמן</span>'), raw('<input id="ie" type="email" class="ltr" dir="ltr" autocomplete="off" autocapitalize="none" placeholder="name@example.com">'), raw('<span id="ie-h"></span>'))}
    <div class="field"><label>תפקיד</label>${raw(meta.roles.map((r, k) => `<label class="row small" style="gap:6px;margin:4px 0"><input type="radio" name="irole" value="${r.v}" ${k === 0 ? 'checked' : ''}> ${r.label}</label>`).join(''))}
      <span class="tiny muted">צפייה בלבד: רואה נתונים ולא משנה. אדמין משני בפיקוח: מכין שינויים, וכל שינוי נכנס רק אחרי אישורך.</span></div>
    ${field('משויך לשותף', raw(`<select id="ip">${free.map(p => `<option value="${p.id}">${p.name.replace(/</g, '&lt;')}</option>`).join('')}<option value="none" ${free.length ? '' : 'selected'}>ללא שיוך — לא שותף (עובד, רואה חשבון וכד׳)</option></select>`))}
    <p class="tiny muted" style="margin-top:-6px">משתמש ללא שיוך לא מקבל חלק ברווחים ולא מופיע ברשימת השותפים. ההרשאות שלו לפי התפקיד שבחרת.</p>
    ${field('שם המוזמן (לא חובה)', raw('<input id="in" autocomplete="off">'))}
    <div id="ier"></div><button class="btn block" id="ig"></button><div id="io"></div>`;
  const paint = () => {
    $$('#ich button', el).forEach(b => b.classList.toggle('on', b.dataset.v === ch));
    $('#iph-f', el).hidden = ch !== 'whatsapp';
    $('#ie-l', el).textContent = ch === 'whatsapp' ? 'כתובת הדוא״ל של המוזמן (מומלץ)' : 'כתובת הדוא״ל של המוזמן';
    $('#ie-h', el).textContent = ch === 'whatsapp' ? 'אם תזין כתובת — קוד האימות יוכל להישלח אליה מיד. בלי כתובת: המוזמן יזין כתובת בעצמו, והחשבון ייפתח רק אחרי שתאשר אותה (אלא אם אומת בוואטסאפ במספר שהזמנת).' : '';
    $('#ihelp', el).textContent = ch === 'whatsapp'
      ? `תיפתח הודעת וואטסאפ מוכנה עם קישור אישי (בתוקף ${meta.hours} שעות), ואתה שולח אותה מהוואטסאפ שלך. בהודעה אין קוד: המוזמן בוחר שם משתמש וסיסמה, ואז מקבל קוד בן 6 ספרות ${meta.waConfigured ? 'בוואטסאפ או בדוא״ל' : 'בדוא״ל'}.`
      : `המוזמן יקבל בדוא״ל קישור אישי (בתוקף ${meta.hours} שעות) וקוד אימות בן 6 ספרות (בתוקף ${meta.codeMinutes} דקות). ההזמנה תקפה רק לכתובת הזו ולתפקיד שתבחר.`;
    $('#ig', el).textContent = ch === 'whatsapp' ? 'הכנת הודעת וואטסאפ' : 'שליחת הזמנה בדוא״ל';
  };
  $$('#ich button', el).forEach(b => b.onclick = () => { ch = b.dataset.v; paint(); });
  paint();
  $('#ig', el).onclick = async () => {
    const btn = $('#ig', el); btn.disabled = true; $('#ier', el).innerHTML = ''; $('#io', el).innerHTML = '';
    try {
      const out = await api('POST', '/api/invites', { channel: ch, phone: ch === 'whatsapp' ? $('#iph', el).value : undefined, email: $('#ie', el).value, role: el.querySelector('input[name=irole]:checked').value, partnerId: $('#ip', el).value, name: $('#in', el).value });
      if (out.share) { $('#io', el).innerHTML = h`<div class="ok-box">ההזמנה מוכנה. לחץ ״פתיחת וואטסאפ ושליחה״ ושלח את ההודעה למוזמן מהוואטסאפ שלך.</div>`.s; waShareSheet(out); }
      else $('#io', el).innerHTML = out.mail === 'sent'
        ? h`<div class="ok-box">ההזמנה נשלחה אל <span class="num">${out.email}</span>. מצב הדוא״ל: ${out.mailLabel}. ״נמסר״ יופיע רק כשספק הדיוור יאשר מסירה.</div>`.s
        : h`<div class="err-box">ההזמנה נוצרה, אבל הדוא״ל לא נשלח: ${out.mailError || out.mailLabel}. אפשר לשלוח מחדש ממסך ההזמנות.</div>`.s;
      $('#ie', el).value = ''; $('#in', el).value = ''; $('#iph', el).value = '';
      onDone && onDone(out);
    } catch (e) { $('#ier', el).innerHTML = h`<div class="err-box">${e.message}</div>`.s; }
    btn.disabled = false;
  };
}
// הודעת הוואטסאפ למוזמן: פתיחה בוואטסאפ (wa.me) או העתקה. אין בה קוד אימות.
export function waShareSheet(out) {
  const sh = out.share;
  const s = sheet('שליחת ההזמנה בוואטסאפ', h`
    <p class="small">אל ${out.name || 'המוזמן'} · <span class="num ltr" dir="ltr">${out.phone}</span></p>
    <a class="btn block good" id="wa-open" href="${sh.waUrl}" target="_blank" rel="noopener">🟢 פתיחת וואטסאפ ושליחה</a>
    <p class="tiny muted">נפתחת שיחה עם המוזמן בוואטסאפ שלך, וההודעה כבר כתובה. נשאר ללחוץ ״שליחה״.</p>
    <h3>ההודעה</h3><div class="note-box small" style="white-space:pre-line" id="wa-text">${sh.text}</div>
    <div class="row" style="gap:8px;margin-top:8px"><button class="btn sec sm" id="wa-copy">העתקת ההודעה</button><button class="btn ghost sm" id="wa-copyl">העתקת הקישור בלבד</button></div>
    <p class="tiny muted">הקישור אישי ובתוקף עד ${new Date(sh.expiresAt).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' })}. אין בהודעה קוד אימות: הקוד נשלח למוזמן בנפרד, רק לטלפון או לכתובת שאישרת. אם המוזמן יזין כתובת דוא״ל שלא הגדרת, החשבון ייפתח רק אחרי אישורך.</p>`);
  const copy = async (t, msg) => { try { await navigator.clipboard.writeText(t); toast(msg); } catch { toast('ההעתקה נכשלה — סמן את הטקסט והעתק ידנית', true); } };
  $('#wa-copy', s.el).onclick = () => copy(sh.text, 'ההודעה הועתקה');
  $('#wa-copyl', s.el).onclick = () => copy(sh.link, 'הקישור הועתק');
  return s;
}

// ---------- הפעלת חשבון מהזמנה ----------
// שתי דרכים: מהקישור שבדוא״ל (#/join/<קישור>), או ישירות מהאתר (#/activate) עם כתובת הדוא״ל והקוד.
// פתיחת הקישור או רענון הדף לא יוצרים קוד חדש ולא מנצלים את ההזמנה. שלב 1: אימות הקוד. שלב 2: שם משתמש וסיסמה → החשבון נוצר.
const mmss = (ms) => { const t = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const ACT = {
  resend: ['שלחו לי קוד חדש', 'resend'], login: ['למסך ההתחברות', '#/login'], activate: ['קיבלתי הזמנה – הפעלת חשבון', '#/activate'],
  retry: ['נסה שוב', 'retry'], restart: ['אימות הקוד מחדש', 'restart'], home: ['למסך הכניסה', '#/login'], toEmail: ['שלח לי קוד במייל', 'toEmail'],
};
const actionsFor = (kind) => ({
  wrong: [], digits: [], code_expired: ['resend'], superseded: [], code_used: ['resend'], locked: ['resend'], no_code: ['resend'], code_revoked: ['resend'],
  used: ['login'], expired: ['home'], revoked: ['home'], unknown_link: ['activate', 'home'], too_many: ['home'], mail_failed: ['retry'], cooldown: [],
  ticket: ['restart'], bad_email: [],
}[kind] || []);

export function activateView(main, reload) {
  main.innerHTML = h`<div class="auth">${logo}${steps(1, 2)}<div class="card" id="ac"></div></div>`.s;
  activation($('#ac'), { mode: 'email', reload, main });
}

export async function joinView(main, token, reload) {
  main.innerHTML = h`<div class="auth">${logo}${steps(1, 3)}<div class="card" id="jc"><p>בודק את ההזמנה…</p></div></div>`.s;
  const el = $('#jc');
  let info;
  try { info = await api('GET', `/api/join/${encodeURIComponent(token)}`, undefined, { public: true }); }
  catch (e) {
    const kind = e.data?.kind || (e.status === 404 ? 'unknown_link' : '');
    const title = { used: 'החשבון כבר הופעל', expired: 'תוקף ההזמנה פג', revoked: 'ההזמנה בוטלה', too_many: 'יותר מדי ניסיונות' }[kind] || 'לא הצלחנו לזהות את הקישור';
    el.innerHTML = h`<h2>${title}</h2><div class="err-box">${e.message}</div><div id="ea"></div>`.s;
    actionButtons($('#ea', el), kind === 'unknown_link' || !kind ? ['activate', 'home'] : actionsFor(kind), {});
    return;
  }
  joinFlow(el, { token, info, reload, main });
}

// הרשמה מקישור ההזמנה (וואטסאפ או דוא״ל): 1. שם משתמש וסיסמה → 2. בחירת אמצעי האימות → 3. הזנת הקוד והפעלת החשבון.
// קוד שכבר נשלח (למשל במייל ההזמנה) — מדלגים ישר להזנה. וואטסאפ לא זמין — עוברים אוטומטית לדוא״ל.
function joinFlow(el, { token, info, reload, main }) {
  const T = encodeURIComponent(token);
  const acc = { name: info.name || '', username: '', password: '', email: '' };
  let st = info, codeEnd = info.codeActive ? Date.now() + info.codeLeftMs : 0, resendAt = Date.now() + (info.resendIn || 0) * 1000, timer, busy = false, lastNote = '';
  const stepsEl = main.querySelector('.steps');
  const setStep = (n) => { if (stepsEl) stepsEl.innerHTML = [1, 2, 3].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join(''); };
  const absorb = (o) => {
    if (!o) return;
    if (o.channels) st = { ...st, ...o };
    if (o.codeLeftMs !== undefined) codeEnd = o.codeActive ? Date.now() + o.codeLeftMs : 0;
    if (o.resendIn !== undefined) resendAt = Date.now() + o.resendIn * 1000;
  };
  const C = () => st.channels || {};
  const dest = (chn) => chn === 'whatsapp' ? h`בוואטסאפ למספר <span class="num ltr" dir="ltr">${C().phoneMasked}</span>` : C().emailMasked ? h`בדוא״ל לכתובת <span class="num ltr" dir="ltr">${C().emailMasked}</span>` : h`בדוא״ל לכתובת <span class="num ltr" dir="ltr">${acc.email}</span>`;
  const showErr = (e, handlers = {}) => {
    absorb(e.data);
    const kind = e.data?.kind || '';
    const acts = kind === 'wa_failed' || kind === 'wa_unavailable' ? (C().email ? ['toEmail'] : []) : kind === 'email_unavailable' ? [] : actionsFor(kind);
    $('#ae', el).innerHTML = h`<div class="err-box" role="alert">${e.message}</div><div id="aea" class="err-actions"></div>`.s;
    actionButtons($('#aea', el), acts, handlers);
  };

  function awaiting(msg) {
    setStep(3); clearInterval(timer);
    el.innerHTML = h`<h2>ההרשמה ממתינה לאישור</h2><div class="ok-box">${msg || info.message}</div>
      <p class="small muted">הכתובת שהזנת לא הוגדרה מראש בהזמנה, ולכן מנהל המערכת צריך לאשר אותה. כך אי אפשר להשתלט על הזמנה באמצעות קישור שהועבר.</p>
      <a class="btn ghost block" href="#/login">למסך הכניסה</a>`.s;
  }

  // שלב 1: פרטי החשבון
  function stepAccount() {
    setStep(1); clearInterval(timer);
    el.innerHTML = h`<h2>הרשמה לחשבון שותפים</h2>
      <p class="small">${info.name ? h`שלום ${info.name}. ` : ''}בחר שם משתמש וסיסמה קבועים. בשלב הבא יישלח אליך קוד אימות בן 6 ספרות.</p>
      ${field('השם שלך', raw(`<input id="nm" autocomplete="name" value="${String(acc.name).replace(/"/g, '&quot;')}">`))}
      ${C().needEmail ? field('כתובת הדוא״ל שלך', raw(`<input id="em" type="email" class="ltr" dir="ltr" autocomplete="email" autocapitalize="none" spellcheck="false" inputmode="email" value="${acc.email.replace(/"/g, '&quot;')}">`), 'אליה יישלחו קודי הכניסה לחשבון. כתובת שלא הוגדרה בהזמנה תאושר על ידי מנהל המערכת, אלא אם תאמת את מספר הטלפון שהוזמן בוואטסאפ.') : ''}
      ${field('שם משתמש קבוע לכניסה', raw(`<input id="un" class="ltr" dir="ltr" autocapitalize="none" spellcheck="false" autocomplete="username" placeholder="למשל maor.b" value="${acc.username}">`), '3–30 תווים באנגלית, ספרות, נקודה או מקף')}
      ${field('סיסמה', raw('<input id="pw" type="password" autocomplete="new-password">'), 'לפחות 10 תווים, אותיות ומספרים')}
      ${field('הסיסמה שוב', raw('<input id="pw2" type="password" autocomplete="new-password">'))}
      <div id="ae" aria-live="assertive"></div>
      <button class="btn block" id="go">המשך</button>
      <a class="btn ghost block" href="#/login">חזרה למסך הכניסה</a>`.s;
    const go = async () => {
      if (busy) return;
      $('#ae', el).innerHTML = '';
      if ($('#pw', el).value !== $('#pw2', el).value) return showErr({ message: 'הסיסמאות לא זהות', data: {} });
      Object.assign(acc, { name: $('#nm', el).value, username: $('#un', el).value.trim(), password: $('#pw', el).value, email: $('#em', el) ? $('#em', el).value.trim() : acc.email });
      busy = true; $('#go', el).disabled = true;
      try {
        absorb(await api('POST', `/api/join/${T}/check`, { username: acc.username, password: acc.password, email: acc.email }, { public: true }));
        busy = false;
        return st.codeActive ? stepCode(st.codeChannel || 'email') : stepChannel();
      } catch (e) { showErr(e); if (/username/.test(e.data?.kind || '')) $('#un', el).focus(); }
      busy = false; $('#go', el).disabled = false;
    };
    $('#go', el).onclick = go;
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && el.contains(e.target) && e.target.tagName === 'INPUT' && $('#pw2', el)) { e.preventDefault(); go(); } });
    setTimeout(() => ($('#un', el) || $('#nm', el)).focus(), 60);
  }

  // שלב 2: אמצעי האימות
  function stepChannel(note = '') {
    setStep(2); clearInterval(timer);
    const c = C(), both = c.whatsapp && c.email;
    let pick = c.whatsapp ? (c.policy === 'choice' ? null : 'whatsapp') : 'email';
    const waWhy = { not_configured: 'אימות בוואטסאפ אינו זמין כרגע — הקוד יישלח בדוא״ל.', no_phone: 'להזמנה הזו אין מספר טלפון — הקוד יישלח בדוא״ל.', policy: 'לפי הגדרות המערכת הקוד נשלח בדוא״ל.' }[c.waReason] || '';
    el.innerHTML = h`<h2>איך לשלוח לך את קוד האימות?</h2>
      ${note ? h`<div class="ok-box small">${note}</div>` : ''}
      <div class="choice" role="radiogroup">
        <label class="row small opt ${c.whatsapp ? '' : 'off'}" style="gap:8px;margin:6px 0"><input type="radio" name="vch" value="whatsapp" ${c.whatsapp ? '' : raw('disabled')}> 🟢 קבלת קוד אימות בוואטסאפ ${c.phoneMasked ? h`<span class="num ltr tiny" dir="ltr">${c.phoneMasked}</span>` : ''}</label>
        <label class="row small opt ${c.email ? '' : 'off'}" style="gap:8px;margin:6px 0"><input type="radio" name="vch" value="email" ${c.email ? '' : raw('disabled')}> 📧 קבלת קוד אימות בדואר האלקטרוני <span class="num ltr tiny" dir="ltr">${c.emailMasked || acc.email}</span></label>
      </div>
      ${!c.whatsapp && waWhy ? h`<p class="tiny muted" id="wa-why">${waWhy}</p>` : ''}
      ${c.whatsapp && !c.email ? h`<p class="tiny muted">אם הקוד בוואטסאפ לא יגיע, תוכל לבקש אותו בדוא״ל.</p>` : ''}
      ${both && c.autoFallback ? h`<p class="tiny muted">אם השליחה בוואטסאפ תיכשל, הקוד יישלח אוטומטית לדוא״ל.</p>` : ''}
      <div id="ae" aria-live="assertive"></div>
      <button class="btn block" id="send">שלחו לי קוד</button>
      <button class="btn ghost block" id="bk">חזרה לפרטי החשבון</button>`.s;
    const radios = $$('input[name=vch]', el);
    const sync = () => radios.forEach(r => { r.checked = r.value === pick; });
    radios.forEach(r => r.onchange = () => { pick = r.value; });
    sync();
    $('#bk', el).onclick = () => stepAccount();
    $('#send', el).onclick = async () => {
      if (!pick) return showErr({ message: 'בחר איך לקבל את הקוד.', data: {} });
      await send(pick, (m) => stepCode(st.codeChannel || pick, m));
    };
  }

  async function send(chn, after) {
    if (busy) return;
    busy = true; const b = $('#send', el) || $('#rc', el); if (b) b.disabled = true; $('#ae', el) && ($('#ae', el).innerHTML = '');
    try {
      const o = await api('POST', `/api/join/${T}/code`, { channel: chn, email: acc.email }, { public: true });
      absorb(o); busy = false;
      return after(o.message);
    } catch (e) {
      busy = false; if (b) b.disabled = false;
      if (e.data?.kind === 'awaiting_approval') return awaiting(e.message);
      if (e.data?.kind === 'need_email' || e.data?.kind === 'email_taken') { stepAccount(); return showErr(e); }
      showErr(e, { toEmail: () => send('email', after), retry: () => send(chn, after) });
    }
  }

  // שלב 3: הזנת הקוד
  function stepCode(chn, note = '') {
    setStep(3); lastNote = note || lastNote;
    const c = C();
    el.innerHTML = h`<h2>הזנת קוד האימות</h2>
      <div class="ok-box small" id="sent">${lastNote ? h`${lastNote} ` : ''}הקוד נשלח ${dest(chn)}.</div>
      ${field('קוד האימות בן 6 הספרות', raw('<input id="vc" class="otp ltr" dir="ltr" type="text" inputmode="numeric" autocomplete="one-time-code" placeholder="••••••" aria-label="קוד בן 6 ספרות" enterkeyhint="done">'), 'אפשר להדביק את הקוד כמו שהוא — רווחים וסימנים מוסרים אוטומטית')}
      <p class="small" id="cexp" aria-live="polite"></p>
      <div id="ae" aria-live="assertive"></div>
      <button class="btn block good" id="go">הפעלת החשבון</button>
      <div class="row" style="gap:8px;margin-top:8px;align-items:center;flex-wrap:wrap"><button class="btn ghost sm" id="rc">שלחו לי קוד חדש</button><span class="tiny muted" id="rct"></span></div>
      ${chn === 'whatsapp' ? h`<button class="btn sec block" id="wa2mail">לא קיבלתי קוד בוואטסאפ – שלח לי קוד במייל</button>` : ''}
      <button class="btn ghost block" id="chg">שינוי אמצעי האימות</button>
      <p class="tiny muted">הקוד תקף ${st.codeMinutes || 10} דקות ולשימוש חד-פעמי. בשליחת קוד חדש רק הקוד האחרון תקף. ${chn === 'email' ? 'לא מוצאים את ההודעה? בדקו בתיקיית הספאם או ״קידומי מכירות״.' : ''}</p>`.s;
    const vc = $('#vc', el);
    const tick = () => {
      if (!el.isConnected || !$('#rc', el)) return clearInterval(timer);
      const w = resendAt - Date.now();
      $('#rc', el).disabled = w > 0 || busy;
      if ($('#wa2mail', el)) $('#wa2mail', el).disabled = w > 0 || busy;
      $('#rct', el).textContent = w > 0 ? `אפשר לבקש קוד חדש בעוד ${Math.ceil(w / 1000)} שניות` : '';
      $('#cexp', el).innerHTML = codeEnd > Date.now() ? h`הקוד תקף עוד <b class="num">${mmss(codeEnd - Date.now())}</b>`.s : h`<span class="muted">אין כרגע קוד בתוקף. בקש קוד חדש.</span>`.s;
    };
    const fix = bindOtp(vc, () => finish());
    const again = (to) => send(to, (m) => { stepCode(st.codeChannel || to, m); });
    $('#rc', el).onclick = () => again(chn);
    if ($('#wa2mail', el)) $('#wa2mail', el).onclick = () => again('email');
    $('#chg', el).onclick = () => stepChannel();
    const finish = async () => {
      if (busy) return;
      const code = fix();
      if (code.length !== 6) { showErr({ message: 'קוד האימות צריך להכיל 6 ספרות.', data: { kind: 'digits' } }); vc.focus(); return; }
      busy = true; $('#go', el).disabled = true; $('#go', el).textContent = 'מפעיל…'; $('#ae', el).innerHTML = '';
      try {
        const o = await api('POST', `/api/join/${T}/complete`, { code, name: acc.name, username: acc.username, password: acc.password, email: acc.email }, { public: true });
        clearInterval(timer); busy = false;
        history.replaceState(null, '', o.awaitingApproval ? '/#/login' : '/#/home'); // הקישור לא נשאר בהיסטוריה
        if (o.awaitingApproval) return awaiting(o.message);
        toast('החשבון הופעל. בכניסות הבאות: שם משתמש וסיסמה, ואז קוד שיישלח לדוא״ל.');
        return reload();
      } catch (e) {
        busy = false;
        if (['username', 'username_taken', 'password', 'need_email', 'email_taken', 'bad_email'].includes(e.data?.kind)) { stepAccount(); showErr(e); return; }
        if (e.data?.kind === 'awaiting_approval') return awaiting(e.message);
        showErr(e, { resend: () => again(chn), retry: finish }); vc.select?.();
      }
      $('#go', el).disabled = false; $('#go', el).textContent = 'הפעלת החשבון'; tick();
    };
    $('#go', el).onclick = finish;
    vc.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(); } });
    clearInterval(timer); tick(); timer = setInterval(tick, 1000);
    setTimeout(() => vc.focus(), 60);
  }

  if (info.awaitingApproval) return awaiting(info.message);
  stepAccount();
}

function actionButtons(box, list, handlers) {
  box.innerHTML = list.map((k, n) => { const [label, to] = ACT[k]; return to.startsWith('#') ? `<a class="btn ${n ? 'ghost' : ''} block" href="${to}">${label}</a>` : `<button class="btn ${n ? 'ghost' : ''} block" data-act="${k}">${label}</button>`; }).join('');
  box.querySelectorAll('[data-act]').forEach(b => { b.onclick = () => handlers[b.dataset.act]?.(); });
}

function activation(el, { mode, token, info = {}, reload, main }) {
  const T = token ? encodeURIComponent(token) : '';
  let codeEnd = info.codeActive ? Date.now() + info.codeLeftMs : 0, resendAt = Date.now() + (info.resendIn || 0) * 1000, timer, busy = false;
  const stepsEl = main.querySelector('.steps');
  const setStep = (n) => { if (stepsEl) stepsEl.innerHTML = [1, 2].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join(''); };
  const showErr = (e, handlers) => {
    const kind = e.data?.kind || '';
    if (e.data?.codeLeftMs !== undefined) codeEnd = e.data.codeActive ? Date.now() + e.data.codeLeftMs : 0;
    if (e.data?.resendIn !== undefined) resendAt = Date.now() + e.data.resendIn * 1000;
    $('#ae', el).innerHTML = h`<div class="err-box" role="alert">${e.message}</div><div id="aea" class="err-actions"></div>`.s;
    actionButtons($('#aea', el), actionsFor(kind), handlers);
  };

  function stepCode() {
    setStep(1);
    el.innerHTML = h`<h2>${mode === 'token' ? 'הפעלת החשבון' : 'קיבלתי הזמנה – הפעלת חשבון'}</h2>
      ${mode === 'token'
        ? h`<p class="small">${info.name ? h`שלום ${info.name}. ` : ''}ההזמנה נשלחה לכתובת <span class="num ltr" dir="ltr">${info.emailMasked}</span>. הזן את הקוד בן 6 הספרות מהדוא״ל.</p>`
        : h`<p class="small">הזן את כתובת הדוא״ל שאליה נשלחה ההזמנה ואת קוד האימות מהדוא״ל. אין לך קוד בתוקף? לחץ ״שלחו לי קוד חדש״.</p>
          ${field('כתובת הדוא״ל שאליה נשלחה ההזמנה', raw('<input id="em" type="email" class="ltr" dir="ltr" autocomplete="email" autocapitalize="none" spellcheck="false" inputmode="email">'))}`}
      ${field('קוד האימות מהדוא״ל', raw('<input id="vc" class="otp ltr" dir="ltr" type="text" inputmode="numeric" autocomplete="one-time-code" placeholder="••••••" aria-label="קוד בן 6 ספרות" enterkeyhint="done">'), 'אפשר להדביק את הקוד כמו שהוא — רווחים וסימנים מוסרים אוטומטית')}
      <p class="small" id="cexp" aria-live="polite"></p>
      <div id="ae" aria-live="assertive"></div>
      <button class="btn block" id="go">אימות הקוד</button>
      <div class="row" style="gap:8px;margin-top:8px;align-items:center"><button class="btn ghost sm" id="rc">שלחו לי קוד חדש</button><span class="tiny muted" id="rct"></span></div>
      <p class="tiny muted">הקוד תקף ${info.codeMinutes || 10} דקות. בשליחת קוד חדש רק הקוד האחרון תקף. לא מוצאים את ההודעה? בדקו בתיקיית הספאם או ״קידומי מכירות״ וסמנו ״לא ספאם״.</p>
      <a class="btn ghost block" href="#/login">חזרה למסך הכניסה</a>`.s;
    const vc = $('#vc', el), em = $('#em', el);
    const tick = () => {
      if (!el.isConnected || !$('#rc', el)) return clearInterval(timer);
      const w = resendAt - Date.now();
      $('#rc', el).disabled = w > 0 || busy;
      $('#rct', el).textContent = w > 0 ? `אפשר לבקש קוד חדש בעוד ${Math.ceil(w / 1000)} שניות` : '';
      if (mode === 'token') $('#cexp', el).innerHTML = codeEnd > Date.now() ? h`הקוד תקף עוד <b class="num">${mmss(codeEnd - Date.now())}</b>`.s : h`<span class="muted">אין כרגע קוד בתוקף לזיהוי. אם הקוד מהדוא״ל פג — בקש קוד חדש.</span>`.s;
    };
    const fix = bindOtp(vc, () => { if (mode === 'token' || (em && em.value.includes('@'))) verify(); });
    const resend = async () => {
      if (busy) return;
      if (mode === 'email' && !em.value.includes('@')) { showErr({ message: 'הזן קודם את כתובת הדוא״ל שאליה נשלחה ההזמנה.', data: { kind: 'bad_email' } }, {}); em.focus(); return; }
      busy = true; tick(); $('#ae', el).innerHTML = '';
      try {
        const o = mode === 'token' ? await api('POST', `/api/join/${T}/code`, {}, { public: true }) : await api('POST', '/api/activate/code', { email: em.value }, { public: true });
        resendAt = Date.now() + (o.resendIn || 60) * 1000;
        if (o.codeLeftMs) codeEnd = Date.now() + o.codeLeftMs;
        vc.value = '';
        $('#ae', el).innerHTML = h`<div class="ok-box small">${o.message}</div>`.s;
        vc.focus();
      } catch (e) { showErr(e, { retry: resend }); }
      busy = false; tick();
    };
    const verify = async () => {
      if (busy) return;
      const code = fix();
      if (mode === 'email' && !em.value.includes('@')) { showErr({ message: 'הזן את כתובת הדוא״ל שאליה נשלחה ההזמנה.', data: { kind: 'bad_email' } }, {}); em.focus(); return; }
      if (code.length !== 6) { showErr({ message: 'קוד האימות צריך להכיל 6 ספרות.', data: { kind: 'digits' } }, {}); vc.focus(); return; }
      busy = true; $('#go', el).disabled = true; $('#go', el).textContent = 'בודק…'; $('#ae', el).innerHTML = '';
      try {
        const o = mode === 'token' ? await api('POST', `/api/join/${T}/verify`, { code }, { public: true }) : await api('POST', '/api/activate/verify', { email: em.value, code }, { public: true });
        clearInterval(timer); busy = false;
        return stepAccount(o);
      } catch (e) { showErr(e, { resend, retry: verify }); vc.select?.(); }
      busy = false; $('#go', el).disabled = false; $('#go', el).textContent = 'אימות הקוד'; tick();
    };
    $('#go', el).onclick = verify;
    $('#rc', el).onclick = resend;
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id !== 'rc') { e.preventDefault(); verify(); } });
    clearInterval(timer); tick(); timer = setInterval(tick, 1000);
    setTimeout(() => (em || vc).focus(), 60);
  }

  function stepAccount(o) {
    setStep(2);
    const ticketEnd = Date.now() + (o.ticketMinutes || 30) * 60e3;
    el.innerHTML = h`<h2>בחירת שם משתמש וסיסמה</h2>
      <div class="ok-box small">הקוד אומת. הכתובת <span class="num ltr" dir="ltr">${o.emailMasked}</span> אושרה. נשאר לבחור פרטי כניסה קבועים.</div>
      ${field('השם שלך', raw(`<input id="nm" autocomplete="name" value="${String(o.name || '').replace(/"/g, '&quot;')}">`))}
      ${field('שם משתמש קבוע לכניסה', raw('<input id="un" class="ltr" dir="ltr" autocapitalize="none" spellcheck="false" autocomplete="username" placeholder="למשל maor.b">'), '3–30 תווים באנגלית, ספרות, נקודה או מקף')}
      ${field('סיסמה', raw('<input id="pw" type="password" autocomplete="new-password">'), 'לפחות 10 תווים, אותיות ומספרים')}
      ${field('הסיסמה שוב', raw('<input id="pw2" type="password" autocomplete="new-password">'))}
      <div id="ae" aria-live="assertive"></div>
      <button class="btn block good" id="go">הפעלת החשבון</button>`.s;
    const fail = (m, kind = '') => showErr({ message: m, data: { kind } }, { restart: () => stepCode() });
    $('#go', el).onclick = async () => {
      $('#ae', el).innerHTML = '';
      if ($('#pw', el).value !== $('#pw2', el).value) return fail('הסיסמאות לא זהות');
      if (Date.now() > ticketEnd) return fail('עבר זמן רב מדי מאז אימות הקוד. אמת שוב את הקוד מהדוא״ל.', 'ticket');
      const b = $('#go', el); b.disabled = true; b.textContent = 'מפעיל…';
      try {
        await api('POST', '/api/activate/complete', { ticket: o.ticket, name: $('#nm', el).value, username: $('#un', el).value, password: $('#pw', el).value }, { public: true });
        history.replaceState(null, '', '/#/home'); // הקישור לא נשאר בהיסטוריה
        toast('החשבון הופעל. בכניסות הבאות: שם משתמש וסיסמה, ואז קוד שיישלח לדוא״ל.');
        reload();
      } catch (e) {
        showErr(e, { restart: () => stepCode() });
        if (/username/.test(e.data?.kind || '')) $('#un', el).focus();
        b.disabled = false; b.textContent = 'הפעלת החשבון';
      }
    };
    setTimeout(() => $('#un', el).focus(), 60);
  }
  stepCode();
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
