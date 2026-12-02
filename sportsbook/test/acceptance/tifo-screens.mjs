// צילומי מסך מהדמיית TifoSports (שרת מדומה): כרטיס ההפעלה, חיווי הספק, ליין רץ ועמוד משחק.
// הרצה: node test/acceptance/tifo-screens.mjs <תיקיית פלט>
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import pg from 'pg';
import { totp } from '../../src/lib/crypto.js';
import { waitFor, sleep, PORT, DB } from './helpers.js';
import { FakeTifo, barcaEvent, KEY } from './tifo-fake.js';

const out = process.argv[2] || 'docs/screenshots';
const { chromium } = createRequire(import.meta.url)('playwright');
const FPORT = PORT + 18;
const ENV = { ...process.env, DATABASE_URL: DB, PORT: String(PORT), APP_MODE: 'demo', SEED_DEMO_USERS: '1', EMF_METRICS: '0', INGEST_HEALTH_PORT: String(PORT + 11),
  ODDS_PROVIDER: 'tifo', LIVE_DATA_PROVIDER: 'tifo', TIFOSPORTS_API_KEY: KEY, TIFO_API_BASE: `http://127.0.0.1:${FPORT}/v1`,
  TIFO_WS_URL: `ws://127.0.0.1:${FPORT}/app/284f4b1f03a30d287df0?protocol=7`, TIFO_SPORTS: 'soccer' };
const admin = new pg.Client({ connectionString: DB.replace(/\/[^/]+$/, '/postgres') }); await admin.connect();
await admin.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='orbet_test' AND pid <> pg_backend_pid()`);
await admin.query('DROP DATABASE IF EXISTS orbet_test'); await admin.query('CREATE DATABASE orbet_test'); await admin.end();
execFileSync(process.execPath, ['src/db/seed.js'], { env: ENV, stdio: 'ignore' });

const fake = await new FakeTifo().start(FPORT);
const ev = fake.addEvent(barcaEvent({ startInMin: 1 }));
const mk2 = (id, h, a, mins, league = { id: 271538469, name: 'Premier League' }, country = { id: 28, name: 'England' }) => {
  const e = barcaEvent({ id, startInMin: mins }); e.home.name = h; e.away.name = a; e.league = league; e.country = country;
  e.markets.forEach((m, i) => { m.id = id * 10 + i; m.outcomes.forEach((o, j) => { o.id = id * 100 + i * 10 + j; o.name = o.name === 'Barcelona' ? h : o.name === 'Real Madrid' ? a : o.name; }); });
  return fake.addEvent(e);
};
mk2(150000001, 'Arsenal', 'Chelsea', 180); mk2(150000002, 'Liverpool', 'Everton', 300);
const procs = ['src/ingest/service.js', 'src/api/server.js'].map((f) => spawn(process.execPath, [f], { env: ENV, stdio: 'ignore' }));
const b = await chromium.launch();
try {
  const a = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await waitFor(async () => { try { await a.goto(`http://admin.localhost:${PORT}/`); return true; } catch { return false; } }, { timeout: 20000 });
  await a.fill('#u', 'owner'); await a.fill('#p', 'Owner!2345'); await a.click('button'); await a.waitForSelector('#c');
  await a.fill('#c', totp(await a.$eval('#secret', (e) => e.textContent))); await a.click('button');
  await a.waitForSelector('#tfGo'); await a.screenshot({ path: `${out}/tifo-1-activate.png` });
  await a.check('#tfOk'); await a.click('#tfGo');
  const db = new pg.Client({ connectionString: DB }); await db.connect();
  await waitFor(async () => (await db.query(`SELECT state FROM feed_status WHERE feed='odds'`)).rows[0].state === 'up', { timeout: 20000 });
  fake.updateEvent(ev.id, { state: 'live', score: { home: 1, away: 0 }, clock: { period: '1H', minute: 23, seconds: 1385, running: true, countdown: false } });
  await sleep(500); fake.setOutcome(437158296, { price: 1.55 }); fake.setOutcome(495837261, { price: 1.6 }); fake.setMarketStatus(793518264, 'open');
  await sleep(1500);
  await a.goto(`http://admin.localhost:${PORT}/#/`); await a.waitForSelector('.feed-card'); await sleep(800);
  await a.screenshot({ path: `${out}/tifo-2-admin-status.png` });
  const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await p.goto(`http://localhost:${PORT}/`); const i = await p.$$('input'); await i[0].fill('player1'); await i[1].fill('Player!2345'); await p.keyboard.press('Enter');
  await p.waitForSelector('.sport'); await p.goto(`http://localhost:${PORT}/#/live`); await sleep(1500);
  fake.setOutcome(428359617, { price: 6.2 }); await sleep(700);
  await p.screenshot({ path: `${out}/tifo-3-live.png` });
  const mid = (await db.query('SELECT id FROM matches WHERE tf_event_id=$1', [ev.id])).rows[0].id;
  await p.goto(`http://localhost:${PORT}/#/match/${mid}`); await p.waitForSelector('.scoreboard'); await sleep(800);
  fake.setMarketStatus(768214593, 'suspended'); await sleep(800);
  await p.screenshot({ path: `${out}/tifo-4-match-suspended.png` });
  await db.end();
} finally { await b.close(); procs.forEach((x) => x.kill('SIGKILL')); fake.stop(); }
process.exit(0);
