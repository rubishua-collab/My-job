// ״שאל את המאמן״: שיחה חופשית בעברית עם מודל AI, בתוך המסך הנוכחי.
// התשובה מוצגת בהדרגה, השיחות נשמרות בחשבון, והמאמן לא משנה דבר בלי ״אשר שינוי״.
import { S, today, activeSession, setsOfSession, exposures, planAt, plannedFor, doneSessions, saveChat, db } from '../store.js';
import { ACT, UI, h, sheet, closeSheet, toast } from './common.js';
import { EX, EXERCISES, MUSCLES } from '../engine/exercises.js';
import { GOALS, EXPERIENCE, shortenTemplate, templateMinutes } from '../engine/plan.js';
import { DAYS_HE, addDays, uid, toUnit, fmtDate } from '../engine/util.js';
import { answer as ruleAnswer } from '../engine/coach.js';
import { liveWorkout, applyEntry, swapToday } from './workout.js';

// ---------- הכפתור הקבוע ----------
export function coachFab(show) {
  let b = document.getElementById('coachFab');
  if (!b) {
    b = document.createElement('button'); b.id = 'coachFab'; b.className = 'coachFab'; b.dataset.act = 'coachOpen';
    b.innerHTML = '<span aria-hidden="true">💬</span> שאל את המאמן'; document.body.appendChild(b);
  }
  b.hidden = !show;
}

// ---------- ההוראות למודל ----------
const RULES = `אתה המאמן האישי באפליקציית אימוני הכוח APEX Coach. ענה בעברית פשוטה, בלשון ניטרלית מגדרית, בלי כותרות ובלי רשימות ארוכות.
חוקים:
1. השתמש רק בנתונים שבהקשר (JSON שלמטה): פרופיל, תוכנית, אימונים שהושלמו, היסטוריית תרגילים ומצב האימון הפעיל. אסור להמציא ביצועים, משקלים, חזרות או תאריכים. אם אין נתון — אמור שאין.
2. אם חסר נתון שמשנה את ההמלצה (למשל איך הרגיש הסט האחרון), שאל שאלה ממוקדת אחת במקום לנחש.
3. שאלה על ״הפעם הקודמת״: ציין את התאריך, המשקל והחזרות כפי שמופיעים ב-lastTime של התרגיל.
4. המלצה למשקל לסט הקרוב: הישען על engineRecommendation, על הסטים שנרשמו היום (loggedToday) ועל טווח החזרות והמאמץ המתוכנן. הסבר במשפט אחד.
5. כשיש activeWorkout: השורה הראשונה היא הנחיה קצרה שאפשר לקרוא בין סטים (למשל ״22 ק״ג לכל יד × 10״). אחריה עד שני משפטי הסבר. סיים ב״רוצה פירוט?״ רק אם יש עוד מה להוסיף. כשמבקשים פירוט — הרחב.
6. כאב או פציעה: אל תאבחן. המלץ לעצור את התרגיל הכואב, להחליף לתרגיל שלא מכאיב, ולפנות לרופא או לפיזיותרפיסט אם הכאב חד, מחמיר, נמשך, או מלווה בנפיחות או חוסר תחושה.
7. אתה לא משנה את התוכנית ולא את הביצועים. כשאתה ממליץ על שינוי שאפשר לבצע עכשיו, הוסף בסוף התשובה שורה אחת בדיוק באחד הפורמטים:
[[שינוי: {"type":"weight","load":<מספר בק"ג>,"reps":<מספר>}]] — המשקל והחזרות לסט הקרוב בתרגיל הפתוח (load בק"ג תמיד; בתרגיל perHand זה המשקל לכל יד; בתרגיל assisted זו כמות הסיוע).
[[שינוי: {"type":"swap","exId":"<exId מתוך swapOptions בלבד>"}]] — החלפת התרגיל הפתוח, רק להיום.
[[שינוי: {"type":"shorten","minutes":<מספר>}]] — קיצור האימון של היום, רק כשאין activeWorkout.
המשתמש יראה מה ישתנה ויאשר בעצמו. אל תכתוב שביצעת שינוי.`;

const fmtSet = (exId, s) => {
  const ex = EX[exId]; const flags = [s.fail ? 'כשל' : '', s.techBreak ? 'טכניקה התפרקה' : '', s.pain ? 'כאב' : ''].filter(Boolean).join(', ');
  const v = ex.load === 'timed' ? `${s.seconds} שנ׳` : ex.load === 'assisted' ? `סיוע ${s.assist} ק"ג × ${s.reps}` : ex.load === 'bodyweight' || ex.load === 'band' ? `${s.reps} חזרות${s.added ? ` + ${s.added} ק"ג` : ''}` : `${s.weight} ק"ג × ${s.reps}`;
  return `${s.type === 'warmup' ? 'חימום ' : ''}${v}${s.rir != null ? ` (נשארו ${s.rir === 'unsure' ? 'לא בטוח' : s.rir})` : ''}${flags ? ` [${flags}]` : ''}`;
};
function exHistory(exId, exclude) { return exposures(exId, exclude).slice(0, 3).map((e) => ({ date: e.date, sets: e.all.map((s) => fmtSet(exId, s)) })); }
function mentioned(q) { const out = []; for (const e of EXERCISES) if (q.includes(e.he) || q.toLowerCase().includes(e.en.toLowerCase())) out.push(e.id); return out.slice(0, 4); }

export function buildContext(question) {
  const p = S.profile; const plan = planAt(today()); const live = liveWorkout();
  const ctx = {
    today: `${today()} (${DAYS_HE[new Date().getDay()]})`, units: S.settings.units,
    profile: p && { goal: GOALS[p.goal], secondaryGoal: p.goal2 ? GOALS[p.goal2] : null, experience: EXPERIENCE[p.experience], age: p.age, location: p.location, emphasis: (p.emphasis || []).map((m) => MUSCLES[m]), limits: p.limits, cardio: p.cardioIncluded ? `${p.cardioMin} דק׳ בתוך האימון` : 'לא בתוך האימון' },
    plan: plan && plan.trainingDays.map((d) => { const t = plan.templates[plan.schedule[d]]; return { day: DAYS_HE[d], name: t.name, minutes: templateMinutes(t), exercises: t.items.map((i) => `${EX[i.exId].he} ${i.sets}×${i.repMin}-${i.repMax}, מנוחה ${i.rest} שנ׳`) }; }),
    completedWorkouts: doneSessions().sort((a, b) => b.startedAt - a.startedAt).slice(0, 5).map((s) => ({ date: s.date, name: s.name, status: s.status === 'done' ? 'הושלם' : 'חלקי', exercises: (s.exercises || []).filter((e) => !e.skipped).map((e) => ({ name: EX[e.exId].he, sets: setsOfSession(s.id).filter((x) => x.exKey === e.key).map((x) => fmtSet(e.exId, x)) })) })),
  };
  const ids = new Set(mentioned(question));
  if (live && live.it) {
    const { ses, it, ex } = live;
    ids.add(it.exId);
    const e = live.entry || {};
    const fld = ex.load === 'assisted' ? 'assist' : ['bodyweight', 'timed'].includes(ex.load) ? 'added' : 'weight';
    ctx.activeWorkout = {
      name: ses.name, startedMinutesAgo: Math.round((Date.now() - ses.startedAt) / 60000), plannedMinutes: (planAt(ses.date).templates[ses.templateId] || {}).minutes,
      restTimer: live.timer, remainingExercises: ses.exercises.filter((x) => setsOfSession(ses.id).filter((s) => s.exKey === x.key && s.type !== 'warmup').length < x.sets).map((x) => EX[x.exId].he),
      openExercise: { exId: it.exId, name: ex.he, loadType: ex.load, primaryMuscle: MUSCLES[ex.primary], plan: `${it.sets} סטים × ${it.repMin}-${it.repMax}, מנוחה ${it.rest} שנ׳, להשאיר ${it.rirLo}-${it.rirHi} חזרות ברזרבה`,
        currentSet: `סט ${live.setNumber} מתוך ${it.sets}`, loggedToday: live.sets.map((s) => fmtSet(it.exId, s)),
        typedButNotSaved: { [fld]: e[fld] ?? null, reps: e.reps ?? null, seconds: ex.load === 'timed' ? e.seconds : undefined },
        lastTime: live.last ? { date: live.last.date, sets: live.last.all.map((s) => fmtSet(it.exId, s)) } : 'אין ביצוע קודם בתרגיל הזה',
        engineRecommendation: live.rec ? { title: live.rec.title, detail: live.rec.detail, target: live.rec.target } : null,
        technique: { setup: ex.setup, cues: ex.cues, mistake: ex.mistake, fix: ex.fix } },
      swapOptions: live.swaps.map((x) => ({ exId: x.id, name: x.he })),
    };
  } else {
    const nx = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => addDays(today(), i)).map((d) => ({ d, p: plannedFor(d) })).find((x) => x.p && ['planned', 'movedIn'].includes(x.p.status));
    if (nx) ctx.nextWorkout = { date: nx.d, name: nx.p.template.name, minutes: templateMinutes(nx.p.template), exercises: nx.p.template.items.map((i) => EX[i.exId].he) };
  }
  ctx.exerciseHistory = [...ids].map((id) => ({ exercise: EX[id].he, loadType: EX[id].load, last3: exHistory(id, live && live.ses && live.ses.id) }));
  return ctx;
}

// ---------- שיחה ----------
function currentConv() {
  let c = S.chats.find((x) => x.id === UI.chatId) || S.chats[0];
  if (!c) c = { id: uid('chat_'), title: 'שיחה חדשה', messages: [], createdAt: Date.now() };
  UI.chatId = c.id; return c;
}
const PROP_RE = /\[\[\s*שינוי:\s*(\{[\s\S]*?\})\s*\]\]/;
const visible = (t) => (t || '').replace(PROP_RE, '').replace(/\[\[[^\]]*$/, '').trim();

ACT.coachOpen = () => openChat();
export function openChat() {
  const th = document.getElementById('toastHost'); if (th) th.innerHTML = '';
  const conv = currentConv(); const live = liveWorkout();
  sheet('המאמן', `<div class="row wrap" style="margin-bottom:8px">
      ${S.chats.length ? `<select id="chatPick" data-chg="chatPick" aria-label="שיחות קודמות" style="flex:1;min-width:0">${[conv, ...S.chats.filter((c) => c.id !== conv.id)].map((c) => `<option value="${c.id}" ${c.id === conv.id ? 'selected' : ''}>${h(c.title)} · ${new Date(c.updatedAt || c.createdAt).toLocaleDateString('he-IL')}</option>`).join('')}</select>` : ''}
      <button class="btn sm" data-act="chatNew">שיחה חדשה</button></div>
    ${live && live.it ? `<p class="tiny muted" id="chatCtx">בהקשר: ${h(live.ex.he)} · סט ${live.setNumber} מתוך ${live.it.sets} · ${live.sets.filter((s) => s.type !== 'warmup').length} סטים נרשמו</p>` : ''}
    <div class="chat" id="chatLog" aria-live="polite"></div>
    <div class="row" style="margin-top:10px;position:sticky;bottom:0;background:var(--bg);padding:6px 0">
      <textarea id="chatIn" rows="2" placeholder="למשל: כמה עשיתי בפעם הקודמת וכמה לשים עכשיו?" aria-label="שאלה למאמן" style="flex:1;min-height:52px;padding:10px;border:1px solid var(--line);border-radius:12px;background:var(--surface);resize:none"></textarea>
      <button class="btn pri" data-act="chatSend" style="min-height:52px">שליחה</button></div>
    <p class="tiny muted">המאמן משתמש בנתונים מהחשבון שלך. הוא לא משנה תוכנית או ביצועים בלי אישור, ואינו מחליף ייעוץ רפואי.</p>`,
  { onMount: () => { renderLog(conv); const i = document.getElementById('chatIn'); i.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ACT.chatSend(); } }); } });
}
function renderLog(conv) {
  const el = document.getElementById('chatLog'); if (!el) return;
  el.innerHTML = conv.messages.length ? conv.messages.map((m) => bubble(m)).join('') : '<p class="small muted">אפשר לשאול כל שאלה: מה לשים בסט הבא, טכניקה, זמן מנוחה, חלופה למכשיר תפוס או איך להספיק בזמן שנשאר.</p>';
  el.scrollIntoView({ block: 'end' });
}
function bubble(m) {
  if (m.role === 'user') return `<div class="msg me" data-mid="${m.id}">${h(m.text)}${m.status === 'error' ? `<div class="small" style="margin-top:6px;color:var(--bad)">${h(m.error || 'החיבור נכשל.')}</div><button class="btn sm" data-act="chatRetry" data-mid="${m.id}" style="margin-top:6px">נסה שוב</button>` : ''}</div>`;
  const prop = m.proposal ? proposalCard(m) : '';
  return `<div class="msg bot" data-mid="${m.id}"><span class="txt">${m.text ? h(visible(m.text)) : '<i>המאמן מקליד…</i>'}</span>${prop}${m.fallback ? '<div class="tiny muted">תשובה בסיסית — המאמן המלא לא זמין בתצוגה הזו.</div>' : ''}</div>`;
}
function describe(p) {
  const live = liveWorkout(); const U = S.settings.units === 'lb' ? 'ליב׳' : 'ק״ג';
  if (p.type === 'weight' && live && live.it) {
    const ex = live.ex; const fld = ex.load === 'assisted' ? 'assist' : ['bodyweight', 'timed'].includes(ex.load) ? 'added' : 'weight';
    const cur = live.entry || {}; const label = ex.load === 'assisted' ? 'סיוע' : ex.load === 'perHand' ? 'משקל לכל יד' : 'משקל';
    return { ok: Number(p.load) >= 0 && Number(p.reps) > 0, lines: [`${ex.he} · הסט הקרוב (סט ${live.setNumber})`, `${label}: ${cur[fld] != null ? toUnit(cur[fld], S.settings.units) : '—'} ← ${toUnit(Number(p.load), S.settings.units)} ${U}`, `חזרות: ${cur.reps ?? '—'} ← ${p.reps}`, 'רק הערכים בשדות משתנים. הסט נשמר רק כשלוחצים ״שמור סט״.'] };
  }
  if (p.type === 'swap' && live && live.it) { const ok = live.swaps.some((x) => x.id === p.exId); return { ok, lines: ok ? [`להיום: ${live.ex.he} ← ${EX[p.exId].he}`, 'התוכנית הקבועה לא משתנה, והסטים שכבר נרשמו נשמרים.'] : [] }; }
  if (p.type === 'shorten' && !activeSession()) { const pl = plannedFor(today()); if (!pl || !pl.template) return { ok: false, lines: [] }; const sh = shortenTemplate(pl.template, Number(p.minutes), S.profile, S.settings); return { ok: Number(p.minutes) >= 15, lines: [`אימון היום ב־${p.minutes} דקות`, `נשאר: ${sh.items.map((i) => EX[i.exId].he).join(', ')}`, `ירד: ${sh.dropped.map((i) => EX[i.exId].he).join(', ') || '—'}`] }; }
  return { ok: false, lines: [] };
}
function proposalCard(m) {
  const d = describe(m.proposal);
  if (m.proposalState === 'applied') return '<div class="note ok small">השינוי אושר ובוצע.</div>';
  if (m.proposalState === 'declined') return '<div class="tiny muted">השינוי לא בוצע.</div>';
  if (!d.ok) return '';
  return `<div class="card" style="margin:8px 0 0"><b>מה ישתנה</b><ul style="margin:4px 0;padding-inline-start:18px">${d.lines.map((l) => `<li class="small">${h(l)}</li>`).join('')}</ul>
    <div class="row"><button class="btn sm pri" data-act="propApply" data-mid="${m.id}">אשר שינוי</button><button class="btn sm" data-act="propDecline" data-mid="${m.id}">לא עכשיו</button></div></div>`;
}
ACT.propApply = async (el) => {
  const conv = currentConv(); const m = conv.messages.find((x) => x.id === el.dataset.mid); const p = m.proposal;
  if (!describe(p).ok) { toast('השינוי כבר לא מתאים למצב הנוכחי'); return; }
  if (p.type === 'weight') applyEntry({ load: Number(p.load), reps: Number(p.reps) });
  if (p.type === 'swap') await swapToday(p.exId);
  if (p.type === 'shorten') UI.todayShort = Number(p.minutes);
  UI.rerender(); m.proposalState = 'applied'; await saveChat(conv); renderLog(conv); toast('השינוי בוצע');
};
ACT.propDecline = async (el) => { const conv = currentConv(); const m = conv.messages.find((x) => x.id === el.dataset.mid); m.proposalState = 'declined'; await saveChat(conv); renderLog(conv); };
ACT.chatNew = () => { const c = { id: uid('chat_'), title: 'שיחה חדשה', messages: [], createdAt: Date.now() }; S.chats = [c, ...S.chats]; UI.chatId = c.id; closeSheet(); openChat(); };
ACT.chatPick = (el) => { UI.chatId = el.value; closeSheet(); openChat(); };
ACT.chatSend = async () => {
  const i = document.getElementById('chatIn'); const q = (i.value || '').trim(); if (!q) return;
  i.value = '';
  const conv = currentConv();
  if (!conv.messages.length) conv.title = q.length > 40 ? q.slice(0, 40) + '…' : q;
  const um = { id: uid('m_'), role: 'user', text: q, at: Date.now(), status: 'ok' };
  conv.messages.push(um); await saveChat(conv); renderLog(conv);
  await ask(conv, um);
};
ACT.chatRetry = async (el) => {
  const conv = currentConv(); const um = conv.messages.find((x) => x.id === el.dataset.mid);
  um.status = 'ok'; delete um.error; renderLog(conv); await ask(conv, um);
};

let samplePromise = null;
const getSample = () => { if (!window.claude || typeof window.claude.use !== 'function') return Promise.resolve(null); samplePromise = samplePromise || window.claude.use('sample'); return samplePromise; };
const ERR = { not_granted: 'צריך לאשר למאמן להשתמש ב-Claude. אפשר לנסות שוב ולאשר בחלון שייפתח.', rate_limited: 'יותר מדי שאלות ברגע אחד. אפשר לנסות שוב בעוד רגע.', session_expired: 'החיבור לחשבון פג. אפשר לנסות שוב.', sampling_disabled: 'המאמן כבוי בחשבון הזה.', refused: 'המאמן לא יכול לענות על השאלה הזו.' };

async function ask(conv, um) {
  const am = { id: uid('m_'), role: 'assistant', text: '', at: Date.now(), replyTo: um.id };
  const idx = conv.messages.indexOf(um); conv.messages.splice(idx + 1, 0, am); renderLog(conv);
  const live = !!liveWorkout();
  const history = conv.messages.slice(0, idx).filter((m) => m.status !== 'error' && m.text).slice(-10);
  const turns = []; for (const m of history) { const role = m.role === 'user' ? 'user' : 'assistant'; if (turns.length && turns[turns.length - 1].role === role) turns[turns.length - 1].content += '\n' + m.text; else turns.push({ role, content: role === 'assistant' ? visible(m.text) || '…' : m.text }); }
  if (turns.length && turns[0].role === 'assistant') turns.shift();
  if (turns.length && turns[turns.length - 1].role === 'user') turns.pop();
  const input = [{ role: 'user', content: `${RULES}\n\nנתונים מהחשבון (JSON):\n${JSON.stringify(buildContext(um.text))}` }, { role: 'assistant', content: 'הבנתי. אענה רק לפי הנתונים האלה.' }, ...turns, { role: 'user', content: um.text }];
  const paint = () => { const el = document.querySelector(`#chatLog [data-mid="${am.id}"] .txt`); if (el) el.textContent = visible(am.text) || 'המאמן מקליד…'; };
  try {
    const sample = await getSample();
    if (sample) {
      const r = await sample(input, { cache: false, modelTier: live ? 'quick' : 'default', onText: ({ text }) => { am.text = text; paint(); } });
      am.text = r.text;
    } else {
      let r = null; try { r = await db.serverCoach({ messages: input }); } catch { r = null; }
      if (r && r.answer) am.text = r.answer;
      else { const ra = ruleAnswer(um.text); if (!ra) throw { code: 'unavailable' }; am.text = ra.text; am.fallback = true; }
    }
    const mm = am.text.match(PROP_RE); if (mm) { try { am.proposal = JSON.parse(mm[1]); } catch { /* הצעה לא תקינה — מתעלמים */ } }
    am.status = 'ok';
  } catch (e) {
    conv.messages = conv.messages.filter((x) => x !== am);
    um.status = 'error'; um.error = ERR[e && e.code] || 'לא הצלחנו לקבל תשובה. השאלה נשמרה.';
  }
  await saveChat(conv); renderLog(conv);
}
void fmtDate; void closeSheet;
