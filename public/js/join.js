// הרשמה של גובה מקישור הזמנה: בוחר שם משתמש וסיסמה → המכשיר ממתין לאישור המנהל → אחרי האישור נפתח ״הגבייה שלי״.
// הקישור (#טוקן) לשימוש אחד, בתוקף 72 שעות. הטוקן אחרי # — לא נשלח בכתובת לשרתים / לוגים.
import { call, esc, waitApproval, caStyle } from './cauth.js';

caStyle();
const box = document.getElementById('jn');
const tok = decodeURIComponent((location.hash || '').slice(1));
const api = '/api/public/cjoin/' + encodeURIComponent(tok);
const err = (m) => { box.innerHTML = `<h2 style="margin:0 0 10px">לא ניתן להירשם</h2><div class="note err">${esc(m)}</div>`; };
const go = (j) => { location.replace(j.go || '/coll.html'); };

async function main() {
  if (!tok) return err('הקישור חסר. בקש מהמשרד קישור הרשמה חדש.');
  let I; try { I = await call('GET', api); } catch (e) { return err(e.message); }
  if (I.used) return waitApproval(box, { c: I.c, onApproved: go });
  const ex = I.existing;
  box.innerHTML = `<form class="ca-form" id="jf" autocomplete="on"><h2>הרשמה לדף הגבייה · ${esc(I.c)}</h2>
    <p class="small muted">${ex ? `כבר יש לך משתמש: <b dir="ltr">${esc(ex.username)}</b>. בחר סיסמה חדשה — המכשיר הזה יתווסף אחרי שהמשרד יאשר.` : 'בחר שם משתמש וסיסמה. אחרי שהמשרד יאשר את המכשיר — תיכנס אוטומטית.'}</p>
    ${ex ? `<input type="hidden" name="u" value="${esc(ex.username)}" autocomplete="username">` : `<label class="field">שם משתמש (באנגלית או מספר טלפון)<input class="in" name="u" required minlength="3" maxlength="30" autocomplete="username" autocapitalize="none" spellcheck="false" dir="ltr"></label>`}
    <label class="field">סיסמה (8 תווים לפחות)<input class="in" name="p" type="password" required minlength="8" autocomplete="new-password" dir="ltr"></label>
    <label class="field">שוב את הסיסמה<input class="in" name="p2" type="password" required minlength="8" autocomplete="new-password" dir="ltr"></label>
    <div class="note err" id="je" hidden></div>
    <button class="btn" type="submit" id="jg">${ex ? 'שמור סיסמה ושלח לאישור' : 'הרשמה ושליחה לאישור'}</button></form>`;
  const f = box.querySelector('#jf'), e = box.querySelector('#je'), b = box.querySelector('#jg');
  f.onsubmit = async (ev) => {
    ev.preventDefault(); if (b.disabled) return; e.hidden = true;
    if (f.p.value !== f.p2.value) { e.textContent = 'שתי הסיסמאות לא זהות'; e.hidden = false; return; }
    b.disabled = true;
    try {
      const j = await call('POST', api, { username: f.u.value, password: f.p.value, password2: f.p2.value });
      if (j.status === 'approved') return go(j);
      waitApproval(box, { c: j.c, username: j.username, label: j.label, onApproved: go });
    } catch (x) { e.textContent = x.message; e.hidden = false; b.disabled = false; }
  };
}
main();
