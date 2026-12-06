// כניסה לדף הגבייה — רק לגובה שהמנהל סימן לו ״חובה להיכנס״ (מכשירים וכניסות). לגובה אחר אין שום שינוי: הקובץ הזה לא נוגע בדף.
// כשהשרת עונה ״צריך להיכנס״ (401 + needLogin) על בקשה של הדף — נפתח מעל הדף טופס כניסה; אחרי כניסה הדף נטען מחדש כרגיל.
import { loginForm, caStyle } from './cauth.js';

const orig = window.fetch.bind(window);
let shown = false;
function gate(info) {
  if (shown) return; shown = true; caStyle();
  const ov = document.createElement('div'); ov.className = 'ca-ov'; ov.id = 'ca-ov';
  ov.innerHTML = '<div class="ca-box"><div class="card" id="ca-card"></div></div>';
  const put = () => { document.body.appendChild(ov); loginForm(ov.querySelector('#ca-card'), { c: info.c, msg: info.error, onDone: () => location.reload() }); };
  if (document.body) put(); else document.addEventListener('DOMContentLoaded', put);
}
window.fetch = async (...args) => {
  const r = await orig(...args);
  if (r.status === 401) {
    const url = String(args[0] && args[0].url || args[0] || '');
    if (url.includes('/api/public/coll/') || url.startsWith('/api/')) {
      try { const j = await r.clone().json(); if (j && j.needLogin) gate(j); } catch { /* */ }
    }
  }
  return r;
};
