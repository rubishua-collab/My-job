// בונה קובץ HTML אחד שנפתח בתוך Claude (בלי שרת), עם תמונת מצב של הנתונים מהבדיקה האחרונה.
// שימוש: DATA_DIR=<תיקיית המסד> node scripts/build-standalone.js
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
process.env.DISABLE_SCHEDULER = '1';
const { dataPayload } = await import('../server/index.js');
const snap = dataPayload();
snap.checking = false;

const js = (await build({ entryPoints: [path.join(root, 'standalone/entry.js')], bundle: true, format: 'iife', write: false, minify: true, target: 'es2020' })).outputFiles[0].text;
const font = (f) => 'data:font/woff2;base64,' + fs.readFileSync(path.join(root, 'public/fonts', f)).toString('base64');
let css = fs.readFileSync(path.join(root, 'public/css/app.css'), 'utf8')
  .replace('url(/fonts/heebo-hebrew-wght-normal.woff2)', `url(${font('heebo-hebrew-wght-normal.woff2')})`)
  .replace('url(/fonts/heebo-latin-wght-normal.woff2)', `url(${font('heebo-latin-wght-normal.woff2')})`);
const icon = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(root, 'public/icons/icon.svg')).toString('base64');
let html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8')
  .replace(/<link rel="manifest"[^>]*>\n?/, '').replace(/<link rel="apple-touch-icon"[^>]*>\n?/, '')
  .replace(/<link rel="icon"[^>]*>/, `<link rel="icon" href="${icon}">`)
  .replace('<title>המדריך שלי ל־GTA 6</title>', '<title>המדריך שלי ל־GTA 6</title>\n<meta name="claude:search" content="אפליקציית ליווי בעברית ל־GTA 6 לשימוש באייפון בזמן משחק ב־PS5. חמישה מסכים: המלצה למה לעשות עכשיו, מדריכי משימות עם רמזים, מפה סכמטית של לאונידה עם נקודות וסיכות, דרכים להרוויח כסף וקודים מאומתים. עיצוב כהה מימין לשמאל.">')
  .replace('<link rel="stylesheet" href="/css/app.css">', () => `<style>${css}</style>`)
  .replace('<script type="module" src="/js/app.js"></script>', () =>
    `<script type="application/json" id="gta6-snapshot">${JSON.stringify(snap).replace(/</g, '\\u003c')}</script>\n<script>${js.replace(/<\/script/gi, '<\\/script')}</script>`);
fs.mkdirSync(path.join(root, 'standalone/dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'standalone/dist/index.html'), html);
console.log('standalone/dist/index.html', Math.round(html.length / 1024), 'KB');
