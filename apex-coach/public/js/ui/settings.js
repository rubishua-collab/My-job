// הגדרות, פרטיות ואמינות: יחידות, תצוגה, טיימר, תזכורות, ציוד, ייצוא, שיתוף ומחיקת החשבון.
import { S, setKV, planAt, today, saveProfile, doneSessions, setsOfSession } from '../store.js';
import { ACT, UI, h, sheet, closeSheet, toast, srcBlock } from './common.js';
import { EX, EQUIPMENT, HOME_EQUIPMENT } from '../engine/exercises.js';
import { DAYS_HE, fmtClock, iso, pad, addDays as addDaysISO } from '../engine/util.js';
import { SOURCES } from '../engine/sources.js';
import * as db from '../db.js';

export function applyDisplay() {
  const st = S.settings; const r = document.documentElement;
  if (st.theme === 'auto') r.removeAttribute('data-theme'); else r.dataset.theme = st.theme;
  r.style.setProperty('--scale', st.textSize || 1);
}
const set = async (patch) => { await setKV('settings', { ...S.settings, ...patch }); applyDisplay(); };

export function openSettings() {
  const st = S.settings; const plan = S.profile && planAt(today());
  const seg = (k, opts, v) => `<div class="chips">${opts.map(([a, b]) => `<button class="chip ${String(v) === String(a) ? 'on' : ''}" data-act="stSet" data-k="${k}" data-v="${a}">${b}</button>`).join('')}</div>`;
  const body = `
  <div class="card"><h3>תצוגה</h3>
    <p class="small">יחידות משקל</p>${seg('units', [['kg', 'ק״ג'], ['lb', 'ליברות']], st.units)}
    <p class="small">מצב תצוגה</p>${seg('theme', [['auto', 'לפי המכשיר'], ['light', 'בהיר'], ['dark', 'כהה']], st.theme)}
    <p class="small">גודל טקסט</p>${seg('textSize', [[0.9, 'קטן'], [1, 'רגיל'], [1.15, 'גדול'], [1.3, 'גדול מאוד']], st.textSize)}
    <p class="small">הצגת המונח RIR</p>${seg('showRIR', [['null', 'לפי הניסיון'], ['always', 'תמיד'], ['never', 'אף פעם']], st.showRIR)}</div>
  <div class="card"><h3>טיימר מנוחה</h3>
    ${seg('timerSound', [['true', 'צליל פעיל'], ['false', 'בלי צליל']], st.timerSound)}<div style="height:6px"></div>${seg('timerVibrate', [['true', 'רטט פעיל'], ['false', 'בלי רטט']], st.timerVibrate)}
    ${[['main', 'תרגיל מרכזי (כוח)'], ['compound', 'תרגיל מורכב'], ['isolation', 'תרגיל בידוד'], ['beginnerCompound', 'מורכב — למתחילים'], ['beginnerIsolation', 'בידוד — למתחילים']].map(([k, l]) => `<div class="row between" style="margin:6px 0"><span>${l}</span><div class="row"><button class="btn sm" data-act="stRest" data-k="${k}" data-d="-15">−</button><b style="min-width:4.5ch;text-align:center">${fmtClock(st.rest[k])}</b><button class="btn sm" data-act="stRest" data-k="${k}" data-d="15">+</button></div></div>`).join('')}
    <div class="row between" style="margin:6px 0"><span>מעבר בין תרגילים</span><div class="row"><button class="btn sm" data-act="stTrans" data-d="-15">−</button><b style="min-width:4.5ch;text-align:center">${fmtClock(st.transitionSec)}</b><button class="btn sm" data-act="stTrans" data-d="15">+</button></div></div>
    ${Object.keys(st.restOverride || {}).length ? `<p class="small">מנוחה מותאמת לתרגילים: ${Object.entries(st.restOverride).map(([id, s]) => `${h(EX[id].he)} ${fmtClock(s)}`).join(' · ')} <button class="why" data-act="stRestReset">איפוס</button></p>` : ''}
    <button class="btn sm" data-act="stNotif">התראה כשהמנוחה נגמרת והמסך נעול</button>
    <p class="tiny muted">הטיימר מחושב לפי שעת הסיום, ולכן מציג את הזמן הנכון גם אחרי נעילת מסך. התראה ברקע תלויה בדפדפן ובמערכת ההפעלה.</p></div>
  <div class="card"><h3>התקדמות</h3><p class="small">כמה אימונים רצופים בקצה הטווח לפני העלאת משקל (למתחילים: אימון אחד)</p>${seg('progressionSessions', [[1, '1'], [2, '2'], [3, '3']], st.progressionSessions)}
    <p class="small">מדרגות משקל בחדר כושר (ק״ג)</p>${[['barbell', 'מוט'], ['machine', 'מכונה'], ['cable', 'כבל'], ['assisted', 'מכונת סיוע']].map(([k, l]) => `<div class="row between" style="margin:4px 0"><span>${l}</span><select data-chg="stInc" data-k="${k}" style="max-width:120px">${[1, 1.25, 2, 2.5, 5, 10].map((v) => `<option ${st.increments[k] === v ? 'selected' : ''} value="${v}">${v}</option>`).join('')}</select></div>`).join('')}</div>
  ${S.profile ? `<div class="card"><h3>פרופילי ציוד</h3><p class="small muted">אפשר להגדיר מקום נוסף (למשל ״מלון״ או ״חדר כושר בעבודה״) ולבחור אותו לאימון אחד במסך ״היום״.</p>
    ${Object.entries(S.profile.equipProfiles || {}).filter(([k]) => !['gym', 'home'].includes(k)).map(([k, v]) => `<div class="row between"><span>${h(v.name)}: ${v.items.map((q) => EQUIPMENT[q]).join(', ') || 'בלי ציוד'}</span><button class="btn sm danger" data-act="eqDel" data-k="${k}">מחיקה</button></div>`).join('')}
    <button class="btn sm" data-act="eqAdd">+ מקום חדש</button></div>
  <div class="card"><h3>תזכורות</h3><p class="small muted">בחרו שעה לכל יום אימון. ניצור קובץ לוח שנה עם תזכורת חוזרת — כך היא עובדת גם כשהאפליקציה סגורה.</p>
    ${plan.trainingDays.map((d) => `<div class="row between" style="margin:6px 0"><b>${DAYS_HE[d]}</b><input type="time" style="max-width:140px" data-chg="remT" data-d="${d}" value="${(st.reminders.times || {})[d] || '18:00'}"></div>`).join('')}
    <button class="btn sm" data-act="remIcs">הורדת התזכורות ללוח השנה</button></div>` : ''}
  <div class="card"><h3>פרטיות ונתונים</h3><p class="small muted">הפרופיל, המדידות והיומן פרטיים. הם נשמרים במכשיר ובחשבון שלך בשרת של האפליקציה (הגישה אליו רק עם מפתח שנשמר במכשיר), ולא משותפים עם אף אחד אלא אם תבחרו לשתף.</p>
    <div class="row wrap"><button class="btn sm" data-act="exJson">ייצוא מלא (JSON)</button><button class="btn sm" data-act="exCsv">ייצוא היומן (CSV)</button><button class="btn sm" data-act="exPlan">ייצוא התוכנית</button>${S.profile ? '<button class="btn sm" data-act="share">שיתוף התוכנית</button>' : ''}</div>
    <h3 style="margin-top:12px">מאמן מורחב</h3><p class="small muted">כשמופעל, שאלות שאין להן תשובה מובנית נשלחות לשרת יחד עם סיכום הפרופיל והאימונים האחרונים, ומשם לשירות הבינה המלאכותית של Anthropic. כבוי כברירת מחדל.</p>
    ${seg('coachOn', [['false', 'כבוי'], ['true', 'מופעל']], S.coachOn)}<p class="tiny muted" id="coachAvail"></p>
    <h3 style="margin-top:12px">מחיקת החשבון</h3><p class="small muted">מוחק את כל הנתונים מהמכשיר ומהשרת. לא ניתן לשחזר. כדאי לייצא קודם.</p><button class="btn danger" data-act="delAcc">מחיקת החשבון וכל הנתונים</button></div>
  <div class="card"><h3>הבסיס המקצועי</h3><p class="small muted">המקורות שעליהם נשענות ההמלצות. מקור מחקרי, שיטה של מאמן או ברירת מחדל של האפליקציה מסומנים בנפרד.</p>
    <details><summary>כל המקורות</summary>${Object.values(SOURCES).map(srcBlock).join('')}</details>
    <p class="tiny muted">השראה לחוויית השימוש: הצגת הביצוע הקודם ב־Hevy והטיימר בין סטים ב־Strong. התוכן, ההדגמות והעיצוב מקוריים; שמות המאמנים והחברות מופיעים לייחוס בלבד. ההדגמות וההדרכה טרם נבדקו על ידי איש מקצוע.</p>
    <p class="tiny muted">APEX Coach אינו מחליף ייעוץ רפואי. התוכנית הכללית מיועדת למבוגרים בריאים.</p></div>`;
  sheet('הגדרות', body, { onMount: async () => { try { const r = await fetch('/api/coach/status'); const j = await r.json(); const el = document.getElementById('coachAvail'); if (el) el.textContent = j.available ? 'השרת תומך במאמן המורחב.' : 'השרת לא הוגדר למאמן המורחב — המאמן יענה רק בתשובות המובנות.'; } catch { /* בלי חיבור */ } } });
}
const reopen = () => { closeSheet(); openSettings(); };
ACT.stSet = async (el) => {
  const { k, v } = el.dataset;
  if (k === 'coachOn') { await setKV('coachOn', v === 'true'); return reopen(); }
  const val = v === 'true' ? true : v === 'false' ? false : v === 'null' ? null : isNaN(Number(v)) ? v : Number(v);
  await set({ [k]: val }); UI.rerender(); reopen();
};
ACT.stRest = async (el) => { const r = { ...S.settings.rest }; r[el.dataset.k] = Math.max(30, r[el.dataset.k] + Number(el.dataset.d)); await set({ rest: r }); UI.rerender(); reopen(); };
ACT.stTrans = async (el) => { await set({ transitionSec: Math.max(15, S.settings.transitionSec + Number(el.dataset.d)) }); reopen(); };
ACT.stRestReset = async () => { await set({ restOverride: {} }); reopen(); };
ACT.stInc = async (el) => { await set({ increments: { ...S.settings.increments, [el.dataset.k]: Number(el.value) } }); };
ACT.stNotif = async () => { if (!('Notification' in window)) return toast('הדפדפן לא תומך בהתראות'); const p = await Notification.requestPermission(); toast(p === 'granted' ? 'התראות הופעלו' : 'ההתראות לא אושרו'); };
ACT.remT = async (el) => { await set({ reminders: { enabled: true, times: { ...(S.settings.reminders.times || {}), [el.dataset.d]: el.value } } }); };
ACT.remIcs = () => {
  const plan = planAt(today()); const BY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']; const times = S.settings.reminders.times || {};
  const now = new Date(); const stamp = now.toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const ev = plan.trainingDays.map((d) => {
    const [hh, mm] = (times[d] || '18:00').split(':'); const dt = new Date(); dt.setDate(dt.getDate() + ((d - dt.getDay() + 7) % 7));
    const ds = `${dt.getFullYear()}${pad(dt.getMonth() + 1)}${pad(dt.getDate())}T${hh}${mm}00`;
    const t = plan.templates[plan.schedule[d]];
    // ימים בתקופת מנוחה — בלי תזכורת
    const rp = S.restPeriod; const ex = [];
    if (rp) for (let x = rp.start; x <= rp.end; x = addDaysISO(x, 1)) if (new Date(x + 'T12:00').getDay() === d) ex.push(`EXDATE:${x.replace(/-/g, '')}T${hh}${mm}00`);
    return `BEGIN:VEVENT${ex.length ? '\r\n' + ex.join('\r\n') : ''}\r\nUID:apex-${d}-${stamp}@apex-coach\r\nDTSTAMP:${stamp}\r\nDTSTART:${ds}\r\nDURATION:PT${t.minutes}M\r\nRRULE:FREQ=WEEKLY;BYDAY=${BY[d]}\r\nSUMMARY:אימון: ${t.name}\r\nBEGIN:VALARM\r\nTRIGGER:-PT15M\r\nACTION:DISPLAY\r\nDESCRIPTION:עוד 15 דקות אימון\r\nEND:VALARM\r\nEND:VEVENT`;
  }).join('\r\n');
  download('apex-reminders.ics', `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//APEX Coach//HE\r\n${ev}\r\nEND:VCALENDAR\r\n`, 'text/calendar');
};
ACT.eqAdd = () => {
  sheet('מקום אימון חדש', `<label class="field"><span>שם</span><input type="text" id="eqName" placeholder="למשל: מלון"></label><div class="chips" id="eqItems">${HOME_EQUIPMENT.concat(['cable', 'cardioMachine']).map((k) => `<button class="chip" data-act="eqTog" data-k="${k}">${EQUIPMENT[k]}</button>`).join('')}</div><button class="btn pri big" style="margin-top:12px" data-act="eqSave">שמירה</button>`);
  const items = new Set();
  ACT.eqTog = (b) => { const k = b.dataset.k; items.has(k) ? items.delete(k) : items.add(k); b.classList.toggle('on'); };
  ACT.eqSave = async () => { const name = document.getElementById('eqName').value.trim() || 'מקום נוסף'; const p = structuredClone(S.profile); p.equipProfiles['loc_' + Date.now()] = { name, items: [...items], dbWeights: [], dbStep: 2 }; await saveProfile(p, today()); closeSheet(); reopen(); toast('נשמר'); };
};
ACT.eqDel = async (el) => { const p = structuredClone(S.profile); delete p.equipProfiles[el.dataset.k]; await saveProfile(p, today()); reopen(); };

function download(name, text, type = 'application/json') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
ACT.exJson = async () => download(`apex-export-${iso()}.json`, JSON.stringify(await db.exportAll(), null, 2));
ACT.exCsv = () => {
  const rows = [['תאריך', 'אימון', 'סטטוס', 'תרגיל', 'סוג סט', 'משקל ק״ג', 'חזרות', 'שניות', 'סיוע ק״ג', 'משקל נוסף', 'חזרות ברזרבה', 'כשל', 'טכניקה התפרקה', 'כאב']];
  for (const s of doneSessions().sort((a, b) => a.startedAt - b.startedAt)) for (const x of setsOfSession(s.id)) rows.push([s.date, s.name, s.status === 'partial' ? 'חלקי' : 'מלא', EX[x.exId].he, x.type === 'warmup' ? 'חימום' : 'עבודה', x.weight ?? '', x.reps ?? '', x.seconds ?? '', x.assist ?? '', x.added ?? '', x.rir ?? '', x.fail ? 'כן' : '', x.techBreak ? 'כן' : '', x.pain ? 'כן' : '']);
  download(`apex-log-${iso()}.csv`, '﻿' + rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n'), 'text/csv');
};
function planText() {
  const plan = planAt(today());
  return `התוכנית שלי ב־APEX Coach\n${plan.trainingDays.map((d) => { const t = plan.templates[plan.schedule[d]]; return `\n${DAYS_HE[d]} — ${t.name} (כ־${Math.round(t.estSec / 60)} דק׳)\n${t.items.map((i, n) => `${n + 1}. ${EX[i.exId].he}: ${i.sets}×${i.repMin}–${i.repMax}`).join('\n')}`; }).join('\n')}`;
}
ACT.exPlan = () => download(`apex-plan-${iso()}.txt`, planText(), 'text/plain');
ACT.share = async () => { const text = planText(); if (navigator.share) { try { await navigator.share({ title: 'התוכנית שלי', text }); } catch { /* בוטל */ } } else { await navigator.clipboard.writeText(text); toast('התוכנית הועתקה — אפשר להדביק ולשתף'); } };
ACT.delAcc = () => {
  sheet('למחוק את החשבון?', `<div class="note bad">כל הפרופיל, התוכנית, היומן והמדידות יימחקו מהמכשיר ומהשרת. אי אפשר לשחזר.</div><label class="field"><span>להמשך, כתבו ״מחיקה״</span><input type="text" id="delC"></label><button class="btn danger big" data-act="delDo">מחיקה סופית</button>`);
  ACT.delDo = async (b) => {
    if (document.getElementById('delC').value.trim() !== 'מחיקה') return toast('כדי למחוק צריך לכתוב ״מחיקה״');
    const acc = await db.account();
    if (acc.registered && !navigator.onLine) return toast('צריך חיבור לאינטרנט כדי למחוק גם מהשרת');
    b.disabled = true;
    try { await db.deleteEverything(); try { localStorage.clear(); } catch { /* */ } location.reload(); } catch (e) { b.disabled = false; toast('המחיקה נכשלה: ' + e.message); }
  };
};
