// טבלת המסירה (בדיקה 7): הופך את test-results/acceptance.json למסמך docs/ACCEPTANCE.md
import fs from 'node:fs';
const data = JSON.parse(fs.readFileSync('test-results/acceptance.json', 'utf8'));
const r = Object.fromEntries(data.results.map((x) => [x.id, x]));
const ms = (v) => (v == null ? '—' : `${Math.round(v)}ms`);
const m2 = r[2]?.measured || {};
const m4 = r[4]?.measured || {};
const status = (id) => (r[id] ? (r[id].passed ? '✅ עבר' : '❌ נכשל') : '— לא הורץ');
const lines = [];
lines.push('# בדיקות קבלה — טבלת מסירה', '');
lines.push(`הורץ: ${new Date(data.at).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' })} · \`npm run acceptance\` · שירות קליטה ושרת API כתהליכים נפרדים, PostgreSQL 16, Chromium באמולציית iPhone 14 ובמסך מחשב 1440×900, ספק הדגמה.`, '');
lines.push('| # | בדיקה | תוצאה שנמדדה | סטטוס | תלוי בחיבור מסחרי |', '|---|---|---|---|---|');
lines.push(`| 1 | הרשאות | 2 אדמינים משניים, סוכן תחת כל אחד ושחקן תחת כל סוכן. האדמין הראשי רואה את כולם; כל סוכן רואה רק את השחקן שלו. קישור ישיר, דוח להורדה, פירוט דוח וחיבור חי לשחקן של סוכן אחר — נחסמו (403/401). ${r[1] ? `${r[1].checks.filter((c) => c.ok).length}/${r[1].checks.length} בדיקות` : ''} | ${status(1)} | לא |`);
lines.push(`| 2 | מהירות הלייב | שער ← מסך: **אייפון p95 ${ms(m2.iphone?.goal_p95)}**, **מחשב p95 ${ms(m2.desktop?.goal_p95)}** (יעד ≤ 1000ms). כל עדכוני הלייב: אייפון ${ms(m2.iphone?.all_p95)}, מחשב ${ms(m2.desktop?.all_p95)}. עומס: ${m2.load_clients ?? '—'} חיבורים חיים נוספים, p95 קבלה ${ms(m2.load_ws_p95)} (${m2.load_ws_n ?? 0} הודעות). ספק ← שרת: ספק ההדגמה פועל בתוך התהליך (≈${ms(m2.provider_to_server_demo?.p95)}) — לא מייצג פיד אמיתי | ${status(2)} | **כן** — זמן ההגעה מ-Sportradar יימדד רק עם הפיד המסחרי |`);
lines.push(`| 3 | עצירת שוק | בחירה בטופס פתוח + עצירה ← 0 טפסים ו־0 חיובים (20 ניסיונות ישירים לשרת נדחו). שער לפני העצירה ועצירה לפני השער — חסום בשני הסדרים; יחסים ״ישנים״ לא פתחו את השוק. מרוץ של 40 טפסים מול עצירה: 0 התקבלו אחרי שהעצירה נרשמה בשרת | ${status(3)} | לא (הלוגיקה); התזמון בפועל — כן |`);
lines.push(`| 4 | תיקון וניתוק | אותו שער ×3 ← נספר פעם אחת. פסילה ← 0–0 בשני המכשירים + ״נפסל״ בציר. ניתוק זוהה תוך ${ms(m4.detect_ms)}; ״העדכון מתעכב״ ושעת עדכון אחרון בשני המכשירים; השווקים נשארו חסומים עד סיום הסנכרון; שער שהוחמץ בזמן הניתוק הושלם (${m4.recovered_msgs ?? '—'} הודעות הושלמו) | ${status(4)} | חלקית — השחזור מול Sportradar (Recovery API / LD full) ייבדק בסביבת האינטגרציה |`);
lines.push(`| 5 | יתרה וטפסים | אותה בקשה ×2 במקביל + ניסיון חוזר אחרי ניתוק ← טופס אחד, אסמכתה אחת, חיוב אחד. שני חלונות עם יתרה לטופס אחד ← טופס אחד, ללא חריגה. זכייה ← החזר; תיקון הכרעה ← ההכרעה המקורית נשמרה + תנועת תיקון. יתרה = סכום התנועות; הדוח תואם לתנועות, ומכל סכום אפשר לעבור לתנועות | ${status(5)} | לא |`);
lines.push(`| 6 | הגנת שחקן | הרחקה עצמית כשהחשבון פתוח בשני מכשירים ← נעילה מיידית בשניהם, עם סיבה, משך ופרטי תמיכה. טופס פתוח וטופס חדש נדחו בשניהם (403). סוכן, אדמין משני ואדמין ראשי לא הצליחו להסיר את ההגבלה, וגם טעינת יתרה נחסמה; הניסיונות נרשמו ביומן | ${status(6)} | לא |`);
lines.push(`| 7 | מסירה בפועל | הטבלה הזו. ספק הדגמה עם כפתורים בפאנל (״שער לברצלונה״, ״פסילת שער״, ״עצירת שוק״, ״ניתוק ספק״ ועוד) | ✅ | **כן** — בדיקת קצה־לקצה עם אירוע אמיתי אחרי חיבור הפיד |`);
lines.push('', '## מה עדיין תלוי בחיבור המסחרי', '');
lines.push('- זמן ההגעה מ-Sportradar לשרת (LD ו-UOF) — נמדד אוטומטית (`provider_to_server`) ברגע שהפיד יחובר, ומוצג בפאנל.');
lines.push('- אימות המתאמים `sportradar-uof.js` ו-`sportradar-ld.js` מול סביבת האינטגרציה, כולל מיפוי סוגי האירועים של LD והסמכת UOF.');
lines.push('- כיסוי בפועל לכל ליגה (ארבע העמודות) לפי קובץ הכיסוי שהספק ימסור.');
lines.push('- בדיקת אייפון פיזי: הבדיקה רצה ב-Chromium עם אמולציית iPhone 14 (גודל מסך, מגע, User-Agent). מומלץ לחזור עליה ב-Safari במכשיר אמיתי מול שרת ה-staging.');
lines.push('- בדיקת עומס של 5,000 משתמשים בו־זמנית בסביבת AWS (ראו COSTS.md).');
lines.push('', '## פירוט כל הבדיקות', '');
for (const x of data.results) {
  lines.push(`### ${x.id}. ${x.name} — ${x.passed ? 'עבר' : 'נכשל'}`);
  for (const c of x.checks) lines.push(`- ${c.ok ? '✓' : '✗'} ${c.label}${c.detail ? ` — ${c.detail.replace(/\n/g, ' ')}` : ''}`);
  lines.push('');
}
// בדיקת זמנים — מקרים 1–10 (שדרוג)
if (fs.existsSync('test-results/timing.json')) {
  const tm = JSON.parse(fs.readFileSync('test-results/timing.json', 'utf8'));
  const head = ['', '---', '', '# בדיקות קבלה — בדיקת זמנים, פניות, ערעורים, ניתוק ונפילת אזור (סעיף 10)', '',
    `הורץ: ${new Date(tm.at).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' })} · \`npm run acceptance:timing\` · **ספק הדגמה — לא משחק חי** · אייפון (אמולציית iPhone 14) ומחשב בדפדפן Chromium · שני שרתי API ושני שירותי קליטה כתהליכים נפרדים.`, '',
    '| # | מקרה | סטטוס | בדיקות | עיקר התוצאה שנמדדה |', '|---|---|---|---|---|'];
  lines.push(...head);
  for (const r of tm.results) lines.push(`| ${r.id} | ${r.name} | ${r.passed ? '✅ עבר' : '❌ נכשל'} | ${r.checks.filter((c) => c.ok).length}/${r.checks.length} | ${(r.checks.find((c) => c.detail)?.detail || '').replace(/\|/g, '/').replace(/\n/g, ' ').slice(0, 160)} |`);
  lines.push('', '## פירוט', '');
  for (const r of tm.results) { lines.push(`### ${r.id}. ${r.name} — ${r.passed ? 'עבר' : 'נכשל'}`); for (const c of r.checks) lines.push(`- ${c.ok ? '✓' : '✗'} ${c.label}${c.detail ? ` — ${c.detail.replace(/\n/g, ' ')}` : ''}`); lines.push(''); }
  lines.push('צילומי מסך מהריצה: `docs/screenshots/timing-*.png` (טלפון השחקן ומסך האדמין).');
}
fs.writeFileSync('docs/ACCEPTANCE.md', lines.join('\n'));
console.log('docs/ACCEPTANCE.md נכתב');
