// עזרים משותפים לבדיקות הדפדפן
const H = { URL: '' };
const URLX = () => H.URL;
const btn = (p, text) => p.locator('button', { hasText: text }).first();
async function next(p) { await p.locator('[data-act=obNext]').click(); }
async function onboard(p, o) {
  await p.goto(URLX() + '/'); await p.waitForSelector('text=מה המטרה העיקרית שלך?');
  await btn(p, o.goal).click(); await next(p);
  await next(p); // מטרה משנית — דילוג
  await p.locator('[data-k=age]').fill(String(o.age)); await p.locator('[data-k=age]').press('Tab');
  await btn(p, o.exp).click(); await next(p);
  if (o.exp !== 'אין ניסיון') { await p.locator('[data-k=recentFreq][data-v="4"]').click(); await btn(p, 'בשבוע האחרון').click(); await next(p); await next(p); }
  await next(p); // גוף — לבחירה
  await p.locator(`[data-k=daysPerWeek][data-v="${o.days}"]`).click();
  for (const d of o.toggleRest || []) await p.locator(`[data-k=restDays][data-v="${d}"]`).click();
  await next(p);
  const dec = o.minutes < 45; const clicks = Math.abs(o.minutes - 45) / 5;
  const n = await p.locator(`[data-act=obStep][data-k=dur][data-s="${dec ? -5 : 5}"]`).count();
  for (let i = 0; i < n; i++) for (let c = 0; c < clicks; c++) await p.locator(`[data-act=obStep][data-k=dur][data-s="${dec ? -5 : 5}"]`).nth(i).click();
  if (o.cardio) { await btn(p, 'כן, חלק מהזמן הוא אירובי').click(); for (let c = 0; c < (o.cardio - 10) / 5; c++) await p.locator('[data-act=obStep][data-k=cardioMin][data-s="5"]').click(); }
  await next(p);
  await btn(p, o.where).click(); await next(p);
  if (o.where === 'בית') {
    await p.locator('[data-k=homeEq][data-v=dumbbells]').click(); await btn(p, 'מתכווננות').click();
    await p.locator('[data-k=dbMax]').fill('24'); await p.locator('[data-k=dbMax]').press('Tab'); await next(p);
  } else await next(p); // ציוד בחדר הכושר
  await next(p); await next(p); // העדפות, מגבלות
  const no = p.locator('[data-v=no][data-k^="health:"]'); const cnt = await no.count();
  for (let i = 0; i < cnt; i++) await no.nth(i).click();
  await btn(p, 'אף אחד מאלה').click(); await next(p);
  await p.waitForSelector('text=זו התוכנית שבנינו עבורך');
}
async function logSet(p, weight, reps) {
  if (weight != null) { await p.locator('#inW').fill(String(weight)); await p.locator('#inW').press('Tab'); }
  await p.locator('#inR').fill(String(reps)); await p.locator('#inR').press('Tab');
  const before = await p.locator('.exCard.focus .setRow').count();
  await p.locator('[data-act=saveSet]').click();
  await p.waitForFunction((n) => document.querySelectorAll('.exCard.focus .setRow').length > n || !document.querySelector('.exCard.focus'), before);
  await p.waitForTimeout(450); // מנוחה בין סטים (מתחת לזה נחשב לחיצה כפולה)
}


module.exports = { H, btn, next, onboard, logSet };
