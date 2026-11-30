// צילומי מסכי הניהול החדשים (מצב נתוני לייב, דוח בקשות, אזורים). דורש שירותים פעילים על 8080.
import { createRequire } from 'node:module';
import { totp } from '../../src/lib/crypto.js';
const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch();
const a = await (await b.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
const errs = []; a.on('pageerror', (e) => errs.push(e.message));
await a.goto('http://admin.localhost:8080/'); await a.fill('#u', 'owner'); await a.fill('#p', 'Owner!2345'); await a.click('button'); await a.waitForSelector('#c');
await a.fill('#c', totp(await a.$eval('#secret', (e) => e.textContent))); await a.click('button'); await a.waitForSelector('.feed-card');
for (const [h, f] of [['#/health', 'admin-live-health'], ['#/reviews-report', 'admin-reviews-report'], ['#/region', 'admin-region'], ['#/reviews', 'admin-reviews-list']]) {
  await a.goto('http://admin.localhost:8080/' + h); await a.waitForTimeout(1200); await a.screenshot({ path: `docs/screenshots/${f}.png` });
}
console.log('errors', errs);
await b.close();
