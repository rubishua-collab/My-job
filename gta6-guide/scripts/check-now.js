// הרצת בדיקת עדכונים ידנית מהשורה: npm run check
import { runCheck } from '../server/ingest.js';
const r = await runCheck('cli');
for (const s of r.sources) console.log(`${s.ok ? '✓' : '✗'} ${s.name} — ${s.ok ? `${s.method}: ${s.records} רשומות, ${s.pages} עמודים, ${s.articles} כתבות` : s.error}`);
console.log(`ישויות: ${r.entities}, אירועים: ${r.events}, ידיעות חדשות: ${r.news.length}`);
