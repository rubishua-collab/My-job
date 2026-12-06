// וואטסאפ: שליחה מרוכזת, מסך חיבור, תבניות, הסכמות ומעקב מסירה
import { get, save, uid } from './api.js';
import { $, $$, esc, fmt, money, dmy, when, toast, openSheet, closeSheet, viewState } from './ui.js';
import { App, onLive, STATUS, statusPill } from './app.js';
import { fmtPhone } from './phone.js';

const VARS = ['שם פרטי', 'שם', 'סכום', 'תאריך', 'שעה', 'פירוט', 'גובה'];
const VKEY = { 'שם פרטי': 'first', 'שם': 'name', 'סכום': 'amount', 'תאריך': 'date', 'שעה': 'time', 'פירוט': 'details', 'גובה': 'collector' };
const DEF_DRAFT = 'שלום {שם}, תזכורת: התשלום שלך בסך {סכום} לתאריך {תאריך}. הגובה {גובה} יגיע בשעה {שעה}. תודה!';
const draft = () => { try { return localStorage.getItem('yh_wa_draft') || DEF_DRAFT; } catch { return DEF_DRAFT; } };
const fillDraft = (t, v) => String(t).replace(/\{([^{}]+)\}/g, (m, k) => (VKEY[k.trim()] ? (v[VKEY[k.trim()]] || (k.trim() === 'שעה' ? 'במהלך היום' : '—')) : m));

// ---------- גיליון שליחה ----------
// מסך אחד: מי השולח, נוסח (תבנית מאושרת או נוסח משלי), תצוגה מקדימה לכל לקוח, תיקון מספר ליד השם, ולחיצה אחת ששולחת לכולם.
const TEXT = '__text';
const ownText = () => { try { return localStorage.getItem('yh_wa_own') || DEF_DRAFT; } catch { return DEF_DRAFT; } };
export const senderLine = (sd) => !sd ? '' : sd.ok
  ? `<div class="small" id="wsender">שולח מ־<b class="num" dir="ltr">${esc(sd.display || '')}</b>${sd.name ? ' · ' + esc(sd.name) : ''}</div>`
  : `<div class="note err" id="wsender"><b>${esc((sd.problems[0] || {}).text || 'המספר השולח לא מוכן')}</b>${sd.display && !String((sd.problems[0] || {}).text || '').includes(sd.display) ? ` <span class="small">(מחובר כרגע: <span dir="ltr">${esc(sd.display)}</span>)</span>` : ''} <a href="#/wa" data-close class="btn sm ghost">לתיקון החיבור</a></div>`;
export async function openSendSheet(items, source, { split } = {}) {
  const batchId = uid(); // נוצר פעם אחת לכל משלוח: לחיצה כפולה או ניסיון חוזר לא יוצרים משלוח נוסף
  const st = { merge: true, template: viewState.get('wa').template || '', exclude: new Set(), sending: false, text: ownText() };
  const s = openSheet(`<div class="hd"><h2>שליחה בוואטסאפ</h2><button class="x" data-close>×</button></div><div id="ws">טוען…</div>`);
  let status = null;
  try { status = await get('/api/wa/status'); } catch (e) { $('#ws', s.el).innerHTML = `<div class="note err">${esc(e.message)}</div>`; return; }
  const approved = status.templates.filter(t => t.status === 'APPROVED');
  if (!st.template || (st.template !== TEXT && !approved.some(t => t.name + '|' + t.language === st.template))) st.template = approved[0] ? approved[0].name + '|' + approved[0].language : TEXT;
  const run = async () => {
    const own = st.template === TEXT;
    const [tn, tl] = own ? ['', ''] : (st.template || '|').split('|');
    let p;
    try { p = await save('POST', '/api/wa/prepare', { items: items.map(slim), merge: st.merge, template: tn, language: tl, sender: true, ...(own ? { text: st.text } : {}) }, { queue: false }); }
    catch (e) { $('#ws', s.el).innerHTML = `<div class="note err">${esc(e.message)}</div>`; return; }
    const sd = p.sender;
    const tpl = p.template;
    const blockedBy = (r) => r.optOut ? 'ביקש הסרה' : r.needsOptIn ? 'אין הסכמה מתועדת' : own && !r.window ? 'דורש תבנית מאושרת — לא ייכלל' : '';
    const sendable = () => p.recipients.filter(r => !blockedBy(r) && !st.exclude.has(r.phone));
    const needs = p.recipients.filter(r => r.needsOptIn && !r.optOut);
    const noWin = own ? p.recipients.filter(r => !r.window && !r.optOut && !r.needsOptIn).length : 0;
    const preview = (r) => own ? fillDraft(st.text, r.vars) : tpl ? r.preview : '';
    const ready = () => sd && sd.ok && (own ? st.text.trim() : tpl);
    const label = () => `שלח ל־${sendable().length} לקוחות`;
    $('#ws', s.el).innerHTML = `
    ${senderLine(sd)}
    <div class="grid" style="grid-template-columns:1fr">
      <label class="f">סגנון ההודעה<select class="in" id="wt">${approved.map(t => `<option value="${esc(t.name + '|' + t.language)}" ${st.template === t.name + '|' + t.language ? 'selected' : ''}>תבנית מאושרת: ${esc(t.name)} (${esc(t.language)})</option>`).join('')}<option value="${TEXT}" ${own ? 'selected' : ''}>✍️ נוסח משלי</option></select></label>
      ${own ? `<div><textarea class="in" id="wtext" style="min-height:110px">${esc(st.text)}</textarea>
        <div class="small muted">משתנים: ${VARS.map(v => `<button class="chip" data-v="${v}">{${v}}</button>`).join(' ')}</div>
        <div class="note info small">נוסח חופשי מגיע רק ללקוח שכתב לעסק ב-24 השעות האחרונות (כלל של WhatsApp). לשאר הלקוחות צריך תבנית מאושרת.${noWin ? ` <b>${noWin} מהנבחרים לא ייכללו בנוסח הזה.</b>` : ''}</div></div>`
      : `<div class="row"><button class="btn ghost sm" id="wedit">נוסח חדש לאישור</button><span class="small muted">${tpl ? esc(tpl.body).slice(0, 90) + '…' : 'אין תבנית מאושרת — אפשר לבחור ״נוסח משלי״ או לשלוח נוסח לאישור'}</span></div>`}
      ${split ? `<label class="row" style="font-weight:600"><input type="checkbox" id="wm" ${st.merge ? 'checked' : ''} style="width:22px;height:22px"> לקוח עם כמה שורות — הודעה אחת עם פירוט וסכום כולל</label>` : ''}
    </div>
    <h3>הנמענים (${p.recipients.length}) — כל לקוח מקבל הודעה פרטית</h3>
    <div class="list">${p.recipients.map(r => { const bl = blockedBy(r); return `<div class="li" data-rc="${esc(r.phone)}"><input type="checkbox" class="ck" data-ex="${esc(r.phone)}" ${st.exclude.has(r.phone) || bl ? '' : 'checked'} ${bl ? 'disabled' : ''}><div class="t">${esc(r.name)} ${r.count > 1 ? `<span class="pill acc">${r.count} שורות אוחדו</span>` : ''}${bl ? ` <span class="pill ${r.optOut ? 'err' : 'warn'}">${esc(bl)}</span>` : ''}${r.resolved ? ' <span class="pill">מספר מההיסטוריה</span>' : ''}${r.fixed ? ' <span class="pill ok">מספר מתוקן</span>' : ''}</div><div class="a">${esc(r.vars.amount)}</div>
      <div class="m"><span class="num" dir="ltr">${esc(fmtPhone(r.phone))}</span>${r.vars.details && r.count > 1 ? `<span>${esc(r.vars.details)}</span>` : ''}${r.vars.time ? `<span>שעה ${esc(r.vars.time)}</span>` : ''}</div>
      <div class="preview small" data-pv="${esc(r.phone)}" style="grid-column:1/-1;max-height:4.6em;overflow:hidden">${esc(preview(r))}</div></div>`; }).join('') || '<div class="empty">אין נמענים תקינים</div>'}</div>
    ${p.skipped.length ? `<div class="note warn"><b>מספר חסר או לא תקין (${p.skipped.length}) — תקן כאן, השאר יישלחו בכל מקרה:</b>${p.skipped.map((x, i) => `<div class="row" style="margin-top:6px;flex-wrap:wrap" data-fix="${i}"><span style="min-width:110px;font-weight:600">${esc(x.name)}</span><span class="small muted">${esc(x.reason)}${x.phone ? ` (${esc(x.phone)})` : ''}</span><input class="in" data-fixin="${i}" inputmode="tel" dir="ltr" placeholder="054-1234567" style="max-width:170px" value="${esc(x.phone || '')}"><button class="btn sm" data-fixgo="${i}">שמור</button></div>`).join('')}</div>` : ''}
    ${needs.length ? `<div class="note warn"><b>${needs.length} נמענים בלי הסכמה מתועדת לקבל הודעות.</b> Meta מחייבת הסכמה של הלקוח. אם הלקוחות האלה הסכימו (בעל-פה, בחוזה או בהודעה), תעד זאת:
      <div class="row" style="margin-top:6px"><input class="in" id="wsrc" placeholder="איך התקבלה ההסכמה? למשל: אישרו בעל-פה לגובה" style="flex:1;min-width:200px"><button class="btn sm" id="woptin">תעד הסכמה ל-${needs.length}</button></div></div>` : ''}
    ${p.blocked.length ? `<div class="note err"><b>נעצר — אותו מספר משויך ליותר מלקוח אחד (${p.blocked.length}):</b>${p.blocked.map(b => `<div class="row" style="margin-top:6px"><span class="num">${esc(fmtPhone(b.phone))}</span>: ${b.names.map(n => `<button class="btn sm ghost" data-own="${esc(b.phone)}|${esc(n)}">שייך ל-${esc(n)}</button>`).join(' ')}</div>`).join('')}<div class="small">אחרי אישור השיוך המספר יישלח רק לשם שבחרת.</div></div>` : ''}
    <div id="werr"></div>
    <div class="actionbar" style="bottom:0;flex-direction:column;align-items:stretch;gap:4px">${sd && sd.ok ? senderLine(sd).replace('id="wsender"', '') : ''}<button class="btn wa xl" id="wgo" ${sendable().length && ready() ? '' : 'disabled'}>${label()}</button></div>`;
    const wgo = $('#wgo', s.el);
    const refresh = () => { wgo.textContent = label(); wgo.disabled = !sendable().length || !ready(); };
    const wt = $('#wt', s.el); wt.onchange = () => { st.template = wt.value; viewState.set('wa', { template: wt.value }); run(); };
    const wm = $('#wm', s.el); if (wm) wm.onchange = () => { st.merge = wm.checked; run(); };
    $$('[data-ex]', s.el).forEach(c => c.onchange = () => { c.checked ? st.exclude.delete(c.dataset.ex) : st.exclude.add(c.dataset.ex); refresh(); });
    const ta = $('#wtext', s.el);
    if (ta) {
      const upd = () => { st.text = ta.value; try { localStorage.setItem('yh_wa_own', st.text); } catch { /* */ } p.recipients.forEach(r => { const el = s.el.querySelector(`[data-pv="${CSS.escape(r.phone)}"]`); if (el) el.textContent = preview(r); }); refresh(); };
      ta.oninput = upd;
      $$('[data-v]', s.el).forEach(b => b.onclick = () => { const q = ta.selectionStart; ta.value = ta.value.slice(0, q) + '{' + b.dataset.v + '}' + ta.value.slice(ta.selectionEnd); upd(); ta.focus(); });
    }
    const we = $('#wedit', s.el); if (we) we.onclick = () => templateEditor(() => run());
    $$('[data-fixgo]', s.el).forEach(b => b.onclick = async () => {
      const i = b.dataset.fixgo, x = p.skipped[i], v = $(`[data-fixin="${i}"]`, s.el).value.trim();
      if (!v) return $(`[data-fixin="${i}"]`, s.el).focus();
      b.disabled = true;
      try { await save('POST', '/api/wa/phone-fix', { name: x.name, phone: v }, { queue: false }); items.forEach(it => { if (it.name === x.name) it.phone = v; }); toast('המספר של ' + x.name + ' תוקן'); run(); }
      catch (e) { b.disabled = false; toast(e.message); }
    });
    const oi = $('#woptin', s.el); if (oi) oi.onclick = async () => {
      const src = $('#wsrc', s.el).value.trim(); if (!src) { $('#wsrc', s.el).focus(); return toast('כתוב איך התקבלה ההסכמה'); }
      try { await save('POST', '/api/wa/consent', { phones: needs.map(r => r.phone), status: 'opt_in', source: src }, { queue: false }); toast('ההסכמה תועדה'); run(); } catch (e) { toast(e.message); }
    };
    $$('[data-own]', s.el).forEach(b => b.onclick = async () => { const [phone, name] = b.dataset.own.split('|'); try { await save('POST', '/api/wa/phone-owner', { phone, name: name.trim().toLowerCase().replace(/\s+/g, ' ') }, { queue: false }); toast('השיוך אושר'); run(); } catch (e) { toast(e.message); } });
    wgo.onclick = async () => {
      if (st.sending) return; st.sending = true; wgo.disabled = true; wgo.textContent = 'שולח…';
      const exclude = [...st.exclude, ...p.recipients.filter(r => blockedBy(r)).map(r => r.phone)];
      try {
        const r = await save('POST', '/api/wa/batches', { batchId, opId: batchId, items: items.map(slim), merge: st.merge, template: tn, language: tl, exclude, source, ...(own ? { text: st.text } : {}) }, { queue: false });
        closeSheet(); location.hash = '#/batch/' + r.id;
      } catch (e) {
        st.sending = false;
        if (e.status === 409) { $('#werr', s.el).innerHTML = senderLine({ ok: false, problems: [{ text: e.message }] }); wgo.textContent = label(); wgo.disabled = true; return; }
        wgo.disabled = false; wgo.textContent = 'שלח שוב (לא יישלח פעמיים)';
        $('#werr', s.el).innerHTML = `<div class="note err">${esc(e.network ? 'לא ברור אם הבקשה נקלטה בגלל בעיית קליטה. לחץ שוב — המשלוח לא ייווצר פעמיים.' : e.message)}</div>`;
      }
    };
  };
  run();
}
const slim = (i) => ({ ref: i.ref, name: i.name, phone: i.phone, amount: i.amount, time: i.time, collector: i.collector, date: i.date });

function templateEditor(done) {
  const s = openSheet(`<div class="hd"><h2>נוסח ההודעה</h2><button class="x" data-close>×</button></div>
    <p class="small muted">משתנים: ${VARS.map(v => `<button class="chip" data-v="${v}">{${v}}</button>`).join(' ')}</p>
    <textarea class="in" id="td" style="min-height:140px">${esc(draft())}</textarea>
    <div class="preview" id="tp"></div>
    <div class="note info small">וואטסאפ עסקי מאפשר לשלוח ללקוחות הודעה יזומה רק בנוסח שאושר מראש על ידי Meta. שינוי נוסח = תבנית חדשה שנשלחת לאישור (בדרך כלל דקות עד שעות). המשתנים יכולים להשתנות לכל לקוח בלי אישור חדש.</div>
    ${App.can.waConfig ? `<div class="grid"><label class="f">שם התבנית באנגלית (אותיות קטנות וקו תחתון)<input class="in" id="tn" value="collection_reminder_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}" dir="ltr"></label>
    <label class="f">סוג<select class="in" id="tc"><option value="UTILITY">שירות / תזכורת תשלום (UTILITY)</option><option value="MARKETING">שיווקי (MARKETING)</option></select></label></div>
    <div id="terr"></div><div class="row" style="margin-top:10px"><button class="btn" id="tsub">שמור ושלח לאישור Meta</button><button class="btn ghost" id="tsave">שמור טיוטה בלבד</button></div>` : '<button class="btn" id="tsave">שמור טיוטה</button>'}`);
  const upd = () => { $('#tp', s.el).textContent = fillDraft($('#td', s.el).value, { first: 'ישראל', name: 'ישראל ישראלי', amount: '1,250 ₪', date: '21.11.2026', time: '18:30', details: '800 ₪ + 450 ₪', collector: 'בן' }); };
  $('#td', s.el).oninput = upd; upd();
  $$('[data-v]', s.el).forEach(b => b.onclick = () => { const t = $('#td', s.el); const p = t.selectionStart; t.value = t.value.slice(0, p) + '{' + b.dataset.v + '}' + t.value.slice(t.selectionEnd); upd(); t.focus(); });
  $('#tsave', s.el).onclick = () => { try { localStorage.setItem('yh_wa_draft', $('#td', s.el).value); } catch { /* */ } toast('הטיוטה נשמרה'); s.close(); done && done(); };
  const sub = $('#tsub', s.el); if (sub) sub.onclick = async () => {
    sub.disabled = true;
    try { localStorage.setItem('yh_wa_draft', $('#td', s.el).value); await save('POST', '/api/wa/templates', { name: $('#tn', s.el).value.trim(), category: $('#tc', s.el).value, language: 'he', text: $('#td', s.el).value }, { queue: false }); toast('נשלח לאישור Meta'); await save('POST', '/api/wa/templates/sync', {}, { queue: false }).catch(() => {}); s.close(); done && done(); }
    catch (e) { sub.disabled = false; $('#terr', s.el).innerHTML = `<div class="note err">${esc(e.message)}</div>`; }
  };
}

// ---------- מסך וואטסאפ: חיבור, תבניות, הסכמות, משלוחים ----------
export async function renderWa(view) {
  const [st, batches, consent] = await Promise.all([get('/api/wa/status'), get('/api/wa/batches'), get('/api/wa/consent')]);
  const ph = st.phone;
  view.innerHTML = `<div class="band"><div class="grow"><div class="eyebrow">WhatsApp Business Platform</div><h1>וואטסאפ עסקי</h1></div></div>
  ${App.can.finance ? `<div class="card" id="wa-coll"><h2>שליחת רשימה לגובה</h2><p class="small muted" style="margin:4px 0 8px">לכל גובה — רק הרשימה שלו ליום שנבחר, למספר הוואטסאפ שלו (נפתחת שיחה איתו והשליחה נעשית בוואטסאפ).</p>
    <div class="row"><label class="field" style="flex:1;min-width:150px">תאריך<input class="in" type="date" id="wa-cd" value="${esc(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' }))}"></label><a class="btn wa" id="wa-cgo" href="#/ledger">בחר גובה ושלח</a></div></div>` : ''}
  ${senderCard(st.sender)}
  <div class="card"><div class="row sp"><h2>חיבור החשבון העסקי</h2>${st.configured && !st.error ? '<span class="pill ok">מחובר</span>' : '<span class="pill warn">לא הושלם</span>'}</div>
    ${ph ? `<dl class="kv"><dt>מספר עסקי</dt><dd class="num">${esc(ph.display_phone_number)}</dd><dt>שם מאומת</dt><dd>${esc(ph.verified_name || '')}</dd><dt>איכות</dt><dd>${esc(ph.quality_rating || '')}</dd>${ph.messaging_limit_tier ? `<dt>מכסת שליחה</dt><dd>${esc(ph.messaging_limit_tier)}</dd>` : ''}</dl>` : ''}
    ${st.error ? `<div class="note err">${esc(st.error)}</div>` : ''}
    <ul style="list-style:none;padding:0;margin:8px 0">${st.items.map(i => `<li style="padding:6px 0;border-top:1px solid var(--line)">${i.ok ? '✅' : '⬜'} <b dir="ltr">${esc(i.key)}</b> — ${esc(i.label)}</li>`).join('')}</ul>
    ${!st.configured ? `<details><summary>מה צריך לעשות כדי לחבר?</summary><ol class="small" style="padding-inline-start:20px">
      <li>ב-Meta Business Suite: צור/בחר חשבון WhatsApp Business ורשום מספר טלפון עסקי (מספר שאינו פעיל באפליקציית וואטסאפ רגילה).</li>
      <li>ב-developers.facebook.com: צור אפליקציה מסוג Business והוסף את המוצר WhatsApp.</li>
      <li>ב-Business Settings ← System Users: צור משתמש מערכת, שייך אותו לאפליקציה ולחשבון הוואטסאפ, והפק אסימון קבוע עם ההרשאות whatsapp_business_messaging ו-whatsapp_business_management.</li>
      <li>העתק מתוך WhatsApp ← API Setup את Phone number ID ואת WhatsApp Business Account ID, ומתוך App Settings ← Basic את ה-App Secret.</li>
      <li>הזן את הערכים בהגדרות השרת (משתני סביבה) והפעל מחדש.</li>
      <li>ב-WhatsApp ← Configuration הגדר Webhook לכתובת <b dir="ltr">${esc(st.webhookUrl || 'https://<הכתובת-שלך>/webhooks/whatsapp')}</b> עם אותה סיסמת אימות, וסמן את השדה messages.</li></ol></details>` : ''}
    ${st.webhookUrl ? `<p class="small">כתובת ה-Webhook: <b dir="ltr">${esc(st.webhookUrl)}</b> · דיווח אחרון: ${st.lastWebhookAt ? when(st.lastWebhookAt) : 'עוד לא התקבל'}</p>` : ''}
    ${st.configured ? `<div class="row" style="margin-top:6px"><span id="whst" class="small muted">בודק רישום לדיווחי מסירה…</span>${App.can.waConfig ? '<button class="btn ghost sm" id="whsub">רישום לדיווחי מסירה (messages)</button>' : ''}</div>` : ''}
    ${st.configured && App.can.waConfig ? `<details style="margin-top:8px"><summary>רישום המספר לשליחה (אם מופיעה שגיאה 133010)</summary><p class="small muted">בחר קוד PIN בן 6 ספרות ושמור אותו. Meta תשתמש בו כקוד אבטחה למספר הזה.</p><div class="row"><input class="in n" id="regpin" inputmode="numeric" pattern="[0-9]*" placeholder="6 ספרות" style="max-width:220px;letter-spacing:4px;font-size:20px" autocomplete="one-time-code"><span id="regcnt" class="small muted">0/6</span><button class="btn sm" id="regbtn">רשום את המספר</button></div><div id="regmsg"></div></details>` : ''}</div>
  <div class="card"><div class="row sp"><h2>תבניות (${st.templates.length})</h2><div class="row"><button class="btn ghost sm" id="tsync" ${st.configured ? '' : 'disabled'}>סנכרון מ-Meta</button><button class="btn sm" id="tnew">נוסח חדש</button></div></div>
    ${st.templates.length ? `<div class="list">${st.templates.map(t => `<div class="li noc"><div class="t">${esc(t.name)} <span class="pill ${t.status === 'APPROVED' ? 'ok' : t.status === 'REJECTED' ? 'err' : 'warn'}">${esc({ APPROVED: 'מאושרת', PENDING: 'ממתינה לאישור', REJECTED: 'נדחתה', PAUSED: 'מושהית' }[t.status] || t.status)}</span></div><div class="a small">${esc(t.language)}</div><div class="m"><span>${esc(t.body)}</span></div>
      ${App.can.waConfig ? `<div class="m">משתנים לפי הסדר: <input class="in" style="min-height:32px;max-width:340px" data-map="${esc(t.name + '|' + t.language)}" value="${esc(((st.maps[t.name + ':' + t.language] || {}).order || []).map(k => Object.entries(VKEY).find(([, v]) => v === k)?.[0] || k).join(', '))}" placeholder="שם, סכום, תאריך, שעה"></div>` : ''}</div>`).join('')}</div>` : '<div class="empty">אין תבניות עדיין. צור נוסח ושלח לאישור Meta.</div>'}</div>
  <div class="card"><h2>הסכמה והסרה</h2>
    ${App.can.waConfig ? `<label class="row" style="font-weight:600"><input type="checkbox" id="reqopt" ${st.requireOptIn ? 'checked' : ''} style="width:22px;height:22px"> לשלוח רק ללקוחות שההסכמה שלהם מתועדת (מומלץ, לפי דרישות Meta)</label>` : ''}
    <p class="small muted">לקוח שמשיב ״הסר״ / ״הסרה״ / STOP מוסר אוטומטית ולא יקבל הודעות. לקוח שמשיב ״הרשמה״ נרשם כמסכים.</p>
    <div class="row"><input class="in" id="ooph" placeholder="מספר להסרה ידנית" style="max-width:220px" inputmode="tel"><button class="btn ghost sm" id="oobtn">הסר מהודעות</button></div>
    ${consent.length ? `<details style="margin-top:8px"><summary>${consent.filter(c => c.status === 'opt_out').length} הוסרו · ${consent.filter(c => c.status === 'opt_in').length} הסכימו</summary><div class="list">${consent.map(c => `<div class="li noc"><div class="t num">${esc(fmtPhone(c.phone))}</div><div class="a">${c.status === 'opt_out' ? '<span class="pill err">הוסר</span>' : '<span class="pill ok">הסכים</span>'}</div><div class="m"><span>${esc(c.source || '')}</span><span>${when(c.at)}</span><span>${esc(c.by || '')}</span></div></div>`).join('')}</div></details>` : ''}</div>
  <div class="card"><h2>משלוחים אחרונים</h2>${batches.length ? `<div class="list">${batches.map(b => `<a class="li noc link" href="#/batch/${b.id}" style="text-decoration:none;color:inherit"><div class="t">${esc(b.source_title || 'משלוח')} · ${b.total} נמענים</div><div class="a small">${when(b.created_at)}</div><div class="m">${countsLine(b.counts)}</div></a>`).join('')}</div>` : '<div class="empty">עוד לא נשלחו הודעות</div>'}</div>`;
  const sx = $('#sxsave'); if (sx) sx.onclick = async () => { sx.disabled = true; try { await save('POST', '/api/wa/sender/expected', { phone: $('#sxin').value }, { queue: false }); toast('נשמר'); renderWa(view); } catch (e) { sx.disabled = false; toast(e.message); } };
  const sr = $('#sxre'); if (sr) sr.onclick = async () => { sr.disabled = true; await get('/api/wa/sender?fresh=1').catch(() => {}); renderWa(view); };
  const cd = $('#wa-cd'), cgo = $('#wa-cgo'); if (cd && cgo) { const upd = () => { cgo.href = '#/ledger?d=' + encodeURIComponent(cd.value || ''); }; cd.oninput = upd; upd(); }
  const whst = $('#whst');
  const showWh = (w) => { if (!whst) return; whst.innerHTML = w.error ? `<span class="neg">${esc(w.error)}</span>` : (w.messages ? '<span class="pill ok">רשום לדיווחי מסירה ✓</span>' : '<span class="pill warn">לא רשום ל-messages</span>'); };
  if (whst) get('/api/wa/webhooks').then(showWh).catch(e => showWh({ error: e.message }));
  const whsub = $('#whsub'); if (whsub) whsub.onclick = async () => { whsub.disabled = true; try { const w = await save('POST', '/api/wa/webhooks/subscribe', {}, { queue: false }); showWh(w); toast(w.messages ? 'נרשם לדיווחי מסירה' : 'הבקשה נשלחה'); } catch (e) { showWh({ error: e.message }); } whsub.disabled = false; };
  const pinVal = () => String($('#regpin')?.value || '').replace(/[٠-٩۰-۹]/g, d => '0123456789'[(d.charCodeAt(0) & 15)]).replace(/\D/g, '');
  const rp = $('#regpin'); if (rp) rp.oninput = () => { $('#regcnt').textContent = pinVal().length + '/6'; };
  const regbtn = $('#regbtn'); if (regbtn) regbtn.onclick = async () => { if (pinVal().length !== 6) { $('#regmsg').innerHTML = `<div class="note err">הוקלדו ${pinVal().length} ספרות — צריך בדיוק 6</div>`; return; } regbtn.disabled = true; try { await save('POST', '/api/wa/phone/register', { pin: pinVal() }, { queue: false }); $('#regmsg').innerHTML = '<div class="note ok">המספר נרשם ✓ עכשיו אפשר לנסות שוב את ההודעות שנכשלו.</div>'; $('#regpin').value = ''; } catch (e) { $('#regmsg').innerHTML = `<div class="note err">${esc(e.message)}</div>`; } regbtn.disabled = false; };
  const ts = $('#tsync'); ts.onclick = async () => { ts.disabled = true; try { const r = await save('POST', '/api/wa/templates/sync', {}, { queue: false }); toast(r.count + ' תבניות סונכרנו'); renderWa(view); } catch (e) { toast(e.message); ts.disabled = false; } };
  $('#tnew').onclick = () => templateEditor(() => renderWa(view));
  const ro = $('#reqopt'); if (ro) ro.onchange = async () => { await save('POST', '/api/wa/settings', { requireOptIn: ro.checked }, { queue: false }); toast('נשמר'); };
  $('#oobtn').onclick = async () => { const p = $('#ooph').value; if (!p) return; try { await save('POST', '/api/wa/consent', { phones: [p], status: 'opt_out', source: 'הסרה ידנית' }, { queue: false }); toast('הוסר'); renderWa(view); } catch (e) { toast(e.message); } };
  $$('[data-map]', view).forEach(inp => inp.onchange = async () => {
    const [name, language] = inp.dataset.map.split('|');
    const order = inp.value.split(/[,،]/).map(x => x.trim()).filter(Boolean).map(x => VKEY[x] || x);
    if (order.some(k => !Object.values(VKEY).includes(k))) return toast('משתנה לא מוכר. אפשר: ' + VARS.join(', '));
    await save('POST', '/api/wa/templates/map', { name, language, order }, { queue: false }); toast('המיפוי נשמר');
  });
}
// כרטיס ״המספר השולח״: מאיזה מספר יוצאות ההודעות, האם זה מספר בדיקה, ומה נשאר לעשות — במסך אחד
function senderCard(sd) {
  if (!sd) return '';
  const mode = !sd.connected ? '<span class="pill warn">לא מחובר</span>' : sd.test ? '<span class="pill err">מספר בדיקה של Meta</span>' : sd.ok ? '<span class="pill ok">פעיל</span>' : '<span class="pill warn">דורש טיפול</span>';
  return `<div class="card" id="wa-sender"><div class="row sp"><h2>המספר השולח</h2>${mode}</div>
    ${sd.display ? `<dl class="kv"><dt>שולח מ־</dt><dd class="num" dir="ltr">${esc(sd.display)}</dd>${sd.name ? `<dt>שם</dt><dd>${esc(sd.name)}</dd>` : ''}${sd.mode ? `<dt>מצב</dt><dd>${sd.mode === 'SANDBOX' ? 'בדיקה (Sandbox)' : sd.mode === 'LIVE' ? 'פעיל (Live)' : esc(sd.mode)}</dd>` : ''}${sd.expected ? `<dt>המספר שצריך לשלוח</dt><dd class="num" dir="ltr">${esc(sd.expected)}</dd>` : ''}</dl>` : ''}
    ${sd.problems.map(p => `<div class="note ${sd.ok ? 'warn' : 'err'}">${esc(p.text)}</div>`).join('')}
    ${sd.test || !sd.connected || sd.problems.some(p => p.code === 'mismatch') ? `<details open><summary><b>מה נשאר לעשות — פעם אחת</b></summary><div class="small" style="line-height:1.7">
      <p>כרגע ההודעות יוצאות ${sd.test ? 'ממספר הבדיקה ש-Meta נותנת לכל אפליקציה חדשה. מספר כזה שולח רק ל-5 מספרים שהוגדרו מראש, ולכן כל שאר הלקוחות קיבלו שגיאה 131030' : 'ממספר שאינו המספר שלך'}. כדי שההודעות יצאו מהמספר שלך צריך לחבר אותו פעם אחת. יש שתי דרכים, ושתיהן דורשות את האישור שלך:</p>
      <ol style="padding-inline-start:20px">
        <li><b>להשאיר את הוואטסאפ בטלפון (מומלץ):</b> להעביר את המספר מוואטסאפ רגיל לאפליקציית WhatsApp Business בטלפון (אותו מספר, השיחות נשמרות — לגבות קודם), ואז לחבר אותו בסריקת QR דרך ספק מורשה של Meta (Tech Provider / BSP). אחרי החיבור אותו מספר עובד גם בטלפון וגם במערכת.</li>
        <li><b>להעביר את המספר כולו למערכת:</b> לרשום אותו ישירות ב-Cloud API. הוואטסאפ בטלפון על המספר הזה יפסיק לעבוד.</li>
      </ol>
      <p>אחרי החיבור: מזינים כאן את Phone number ID החדש בהגדרות השרת. עד אז המערכת עוצרת כל משלוח מראש, ולא נוצרות הודעות שנכשלות.</p></div></details>` : ''}
    ${App.can.waConfig ? `<div class="row" style="margin-top:6px"><label class="field" style="flex:1;min-width:180px">המספר שממנו ההודעות צריכות לצאת<input class="in" id="sxin" dir="ltr" inputmode="tel" value="${esc(sd.expected || '')}" placeholder="054-1234567"></label><button class="btn sm" id="sxsave">שמור</button><button class="btn ghost sm" id="sxre">בדוק שוב</button></div><p class="small muted">אם המספר המחובר שונה מהמספר הזה — השליחה נעצרת לפני שנוצר משלוח.</p>` : ''}</div>`;
}
const countsLine = (c) => {
  const q = (c.queued || 0) + (c.sending || 0), s = c.sent || 0, d = (c.delivered || 0) + (c.read || 0), f = (c.failed || 0) + (c.unknown || 0);
  return `<span>ממתינות ${q}</span><span>נשלחו ${s}</span><span>נמסרו ${d}</span><span class="${f ? 'neg' : ''}">נכשלו ${f}</span>${c.held ? `<span class="neg">נעצרו ${c.held}</span>` : ''}${c.skipped ? `<span>דולגו ${c.skipped}</span>` : ''}`;
};

export async function renderBatch(view, [id]) {
  let timer = null; let filter = viewState.get('batch:' + id).f || '';
  const draw = async () => {
    const b = await get('/api/wa/batches/' + id);
    const c = b.counts; const q = (c.queued || 0) + (c.sending || 0), s = c.sent || 0, d = (c.delivered || 0) + (c.read || 0), f = (c.failed || 0) + (c.unknown || 0), h = c.held || 0, k = c.skipped || 0, T = b.total || 1;
    const fr = (c.failed || 0) + h, un = c.unknown || 0; // ״נסה שוב״: נכשלו + נעצרו בלבד. ״לא ידוע״ — רק בבחירה נפרדת
    const groups = { '': () => true, q: m => ['queued', 'sending'].includes(m.status), s: m => m.status === 'sent', d: m => ['delivered', 'read'].includes(m.status), f: m => ['failed', 'unknown'].includes(m.status), h: m => m.status === 'held', k: m => m.status === 'skipped' };
    let sd = null; if (fr) sd = await get('/api/wa/sender').catch(() => null);
    const ms = b.messages.filter(groups[filter] || groups['']);
    view.innerHTML = `<div class="band"><div class="grow"><div class="eyebrow">משלוח וואטסאפ · ${when(b.created_at)}</div><h1>${esc(b.source_title || 'משלוח')}</h1><div class="small" style="color:var(--band-muted)">${b.kind === 'text' ? 'נוסח חופשי' : 'תבנית ' + esc(b.template_name)} · ${b.total} נמענים · ע״י ${esc(b.created_by)}${b.sender ? ` · נשלח מ־<span dir="ltr">${esc(b.sender)}</span>` : ''}</div></div></div>
    <div class="kpis">${[['q', 'ממתינות', q, ''], ['s', 'נשלחו', s, ''], ['d', 'נמסרו', d, 'good'], ['f', 'נכשלו', f, f ? 'bad' : ''], ...(h ? [['h', 'נעצרו לפני שליחה', h, 'bad']] : []), ...(k ? [['k', 'דולגו', k, '']] : [])].map(([key, l, n, cls]) => `<button class="kpi ${cls}" data-f="${key}" aria-pressed="${filter === key}"><div class="l">${l}</div><div class="v">${n}</div></button>`).join('')}</div>
    <div class="card"><div class="bar"><i style="width:${d / T * 100}%;background:var(--ok-fg)"></i><i style="width:${s / T * 100}%;background:var(--accent)"></i><i style="width:${f / T * 100}%;background:var(--neg)"></i></div>
    <div class="legend" style="margin-top:6px"><span style="--c:var(--ok-fg)">נמסרו/נקראו</span><span style="--c:var(--accent)">נשלחו (ממתין לאישור מסירה)</span><span style="--c:var(--neg)">נכשלו</span></div>
    <p class="small muted">״נשלחה״ מוצג רק אחרי ש-Meta אישרה את קבלת ההודעה. ״נמסרה״ ו״נקראה״ מתעדכנים לפי הדיווח שמגיע מ-Meta. אפשר לסגור את המסך ולחזור מאוחר יותר.</p>
    ${h && sd && !sd.ok ? senderLine(sd) : ''}
    ${fr ? `<button class="btn danger" id="retry" ${sd && !sd.ok ? 'disabled' : ''}>נסה שוב לנכשלים בלבד (${fr})</button>` : ''}
    ${un ? `<details style="margin-top:6px"><summary class="small">${un} הודעות במצב ״לא ידוע״</summary><p class="small muted">לא התקבלה תשובה מ-Meta. ייתכן שההודעה כבר הגיעה ללקוח — שליחה חוזרת עלולה להגיע פעמיים.</p><button class="btn ghost sm" id="retryu">שלח שוב גם את ${un} ה״לא ידוע״</button></details>` : ''}</div>
    <div class="card"><div class="row sp"><h2>${filter ? 'מסונן' : 'כל ההודעות'} (${ms.length})</h2>${filter ? '<button class="btn ghost sm" data-f="">הצג הכול</button>' : ''}</div>
    <div class="list">${ms.map(m => `<div class="li noc"><div class="t">${esc(m.client_name)}</div><div class="a">${statusPill(m.status)}</div><div class="m"><span class="num">${esc(fmtPhone(m.phone))}</span>${m.error_text ? `<span class="neg">${esc(m.error_text)}</span>` : ''}${m.attempts > 1 ? `<span>${m.attempts} ניסיונות</span>` : ''}</div><details style="grid-column:1/-1"><summary class="small">ההודעה</summary><div class="preview">${esc(m.preview)}</div></details></div>`).join('')}</div></div>`;
    $$('[data-f]', view).forEach(x => x.onclick = () => { filter = x.dataset.f; viewState.set('batch:' + id, { f: filter }); draw(); });
    const rt = (btn, unknown) => { if (!btn) return; const op = uid(); btn.onclick = async () => { btn.disabled = true; try { const r = await save('POST', `/api/wa/batches/${id}/retry`, { opId: op, unknown }, { queue: false }); toast(r.requeued + ' הודעות חזרו לתור'); draw(); } catch (e) { btn.disabled = false; toast(e.message); } }; };
    rt($('#retry', view), false); rt($('#retryu', view), true);
    clearTimeout(timer); if (q || s) timer = setTimeout(draw, q ? 2000 : 6000);
  };
  await draw();
  return () => clearTimeout(timer);
}
