// חיבור הטלפון של המנהל הראשי להתראות Push, התראת בדיקה והנחיות לאייפון.
import { api, h, raw, $, toast, dt } from './core.js';

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const iosVer = () => { const m = /OS (\d+)_(\d+)/.exec(navigator.userAgent); return m ? Number(m[1]) + Number(m[2]) / 10 : 0; };
const b64ToU8 = (s) => { const p = '='.repeat((4 - s.length % 4) % 4); const b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };

export async function currentSub() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  const reg = await navigator.serviceWorker.getRegistration(); return reg ? reg.pushManager.getSubscription() : null;
}

function iosSteps() {
  const v = iosVer();
  return h`<div class="note-box"><b>שלבי הפעלה באייפון</b>
    <ol class="steps-ios">
      ${v && v < 16.4 ? h`<li class="bad">גרסת iOS במכשיר (${v}) ישנה מדי. יש לעדכן ל-iOS 16.4 ומעלה (הגדרות ← כללי ← עדכון תוכנה).</li>` : ''}
      <li>פתח את האתר בדפדפן <b>Safari</b> (לא בתוך וואטסאפ, ג׳ימייל או דפדפן אחר).</li>
      <li>לחץ על כפתור השיתוף <b>⬆︎</b> בתחתית המסך ← <b>״הוספה למסך הבית״</b> ← ״הוספה״.</li>
      <li>סגור את Safari ופתח את <b>״חשבון שותפים״</b> מהאייקון שנוסף למסך הבית. התחבר שוב.</li>
      <li>חזור למסך הזה ולחץ <b>״חיבור הטלפון שלי״</b>. כשתופיע השאלה — בחר <b>״אפשר״</b>.</li>
      <li>אם לא מופיעה התראה: הגדרות ← התראות ← חשבון שותפים ← ״אפשר התראות״, וסמן ״מסך הנעילה״ ו״באנרים״. ודא שמצב ״ריכוז״ / ״נא לא להפריע״ לא חוסם אותה.</li>
    </ol></div>`;
}

export function connectPhoneUI(el) {
  async function render() {
    let st = null; try { st = await api('GET', '/api/push/devices' + (await currentSub().then(s => s ? '?endpoint=' + encodeURIComponent(s.endpoint) : '').catch(() => ''))); } catch (e) { el.innerHTML = h`<div class="err-box">${e.message}</div>`; return; }
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    const here = st.devices.find(d => d.here);
    const needInstall = isIOS() && !standalone();
    const perm = supported ? Notification.permission : 'unsupported';
    const next = !supported && !isIOS() ? 'לפתוח את האתר בדפדפן שתומך בהתראות' : needInstall ? 'להוסיף את האתר למסך הבית ולפתוח אותו משם (שלבים למטה)'
      : perm === 'denied' ? 'לאפשר התראות בהגדרות המכשיר' : !here ? 'ללחוץ ״חיבור הטלפון שלי״ ולבחור ״אפשר״' : 'ללחוץ ״שלח התראת בדיקה״ ולוודא שההתראה הופיעה בטלפון';
    el.innerHTML = h`
      <div class="note-box small">מצב: <b class="${here ? 'good' : 'warn'}">${here ? 'המכשיר הזה מחובר' : 'המכשיר הזה לא מחובר'}</b> · השלב הבא: <b>${next}</b></div>
      ${needInstall || (isIOS() && !supported) ? iosSteps() : ''}
      ${!supported && !isIOS() ? h`<div class="err-box">הדפדפן הזה לא תומך בהתראות. נסה Chrome באנדרואיד או Safari באייפון (אחרי הוספה למסך הבית).</div>` : ''}
      ${supported && Notification.permission === 'denied' ? h`<div class="err-box">ההתראות חסומות בהגדרות המכשיר לאתר הזה. יש לאפשר אותן בהגדרות ואז לנסות שוב.</div>` : ''}
      <div class="row" style="margin:8px 0">
        <button class="btn" id="pc" ${!supported || needInstall ? raw('disabled') : ''}>${here ? 'חיבור מחדש של הטלפון' : 'חיבור הטלפון שלי'}</button>
        <button class="btn sec" id="pt" ${st.devices.length ? '' : raw('disabled')}>שלח התראת בדיקה</button>
      </div>
      <div id="pr"></div>
      <h3 style="margin-top:12px">מכשירים שמקבלים התראות</h3>
      ${st.devices.length ? h`<ul class="list">${st.devices.map(d => h`<li><div class="main"><b>${d.label}${d.here ? ' (המכשיר הזה)' : ''}</b>
          <span class="tiny muted">חובר ${dt(d.created_at)} · ${d.last_at ? (d.last_ok ? `נמסר לאחרונה ${dt(d.last_at)}` : `כשל אחרון ${dt(d.last_at)}: ${d.last_err || d.last_status}`) : 'עוד לא נשלחה התראה'}</span></div>
          <button class="btn ghost sm" data-rm="${d.id}">ניתוק</button></li>`)}</ul>` : h`<p class="muted small">עדיין לא חובר מכשיר.</p>`}
      ${st.pending ? h`<p class="small warn">${st.pending} התראות ממתינות לשליחה חוזרת.</p>` : ''}${st.failed ? h`<p class="small bad">${st.failed} התראות לא נמסרו אחרי כל הניסיונות — מופיעות במרכז ההתראות.</p>` : ''}`;
    $('#pc', el).onclick = connect;
    $('#pt', el).onclick = async () => {
      try { const ev = await api('POST', '/api/push/test', {}); $('#pr', el).innerHTML = ev.delivery === 'sent' ? h`<div class="ok-box">השרת שלח את ההתראה ושירות ההתראות של Apple/Google קיבל אותה. זה עדיין לא אישור שהיא הופיעה — בדוק בעיניים שהגיעה לטלפון. אם לא הופיעה תוך כמה שניות — בדוק את הגדרות ההתראות במכשיר.</div>` : h`<div class="err-box">השליחה נכשלה (${ev.deliveries.map(d => d.last_error || d.last_status).join(', ')}). ננסה שוב אוטומטית.</div>`; render(); }
      catch (e) { $('#pr', el).innerHTML = h`<div class="err-box">${e.message}</div>`; }
    };
    el.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => { await api('POST', '/api/push/remove', { id: b.dataset.rm }); render(); });
  }
  async function connect() {
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { $('#pr', el).innerHTML = h`<div class="err-box">לא ניתן אישור להתראות. אפשר לאשר בהגדרות המכשיר.</div>`; return; }
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' }); await navigator.serviceWorker.ready;
      const { key } = await api('GET', '/api/push/key');
      let sub = await reg.pushManager.getSubscription();
      if (sub) { const cur = sub.options?.applicationServerKey; if (cur && btoa(String.fromCharCode(...new Uint8Array(cur))).replace(/=+$/, '') !== btoa(String.fromCharCode(...b64ToU8(key))).replace(/=+$/, '')) { await sub.unsubscribe(); sub = null; } }
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(key) });
      const label = isIOS() ? 'אייפון' : /Android/.test(navigator.userAgent) ? 'אנדרואיד' : 'מחשב';
      await api('POST', '/api/push/subscribe', { sub: sub.toJSON(), label });
      toast('הטלפון חובר להתראות');
      render();
    } catch (e) { $('#pr', el).innerHTML = h`<div class="err-box">${e.message || 'החיבור נכשל'}</div>`; }
  }
  render();
}
