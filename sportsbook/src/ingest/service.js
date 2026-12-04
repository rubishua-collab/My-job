// שירות הקליטה — תהליך קבוע ונפרד (ECS service משלו). ממשיך לעבוד גם כשאף משתמש לא מחובר.
import http from 'node:http';
import { pool } from '../db/pool.js';
import { subscribe } from '../db/bus.js';
import { config, pgOptions } from '../lib/config.js';
import { migrate } from '../db/migrate.js';
import { Pipeline } from './pipeline.js';
import { DemoWorld } from './providers/demo.js';

const log = (...a) => console.log(new Date().toISOString(), ...a);

async function buildProvider(deliver) {
  const useDemo = config.providers.odds === 'demo' || config.providers.liveData === 'demo';
  const parts = {};
  if (useDemo) {
    const world = new DemoWorld({ deliver, random: process.env.DEMO_RANDOM !== '0', log });
    parts.demo = world;
    parts.recoverLive = (ld, seq) => world.recoverLive(ld, seq);
    parts.recoverOdds = (id) => world.recoverOdds(id);
    parts.start = () => world.start();
    parts.command = (c, a) => world.command(c, a);
  }
  if (config.providers.odds === 'sportradar') {
    const { SportradarUOF } = await import('./providers/sportradar-uof.js');
    const uof = new SportradarUOF({ deliver: (m) => deliver('odds', m), log });
    parts.recoverOdds = (id, after) => uof.recover(id, after);
    const prev = parts.start; parts.start = async () => { await prev?.(); await uof.start(); };
  }
  if (config.providers.liveData === 'sportradar') {
    const { SportradarLiveData } = await import('./providers/sportradar-ld.js');
    const ld = new SportradarLiveData({ deliver: (m) => deliver('live_data', m), log });
    parts.recoverLive = (id, seq) => ld.recover(id, seq);
    const prev = parts.start; parts.start = async () => { await prev?.(); await ld.start(); };
  }
  return parts;
}

// מופע פעיל אחד בלבד: נעילת מנהיג במסד הנתונים. מופע נוסף ממתין כגיבוי ונכנס לפעולה אם הראשון נופל.
const LOCK_SQL = `SELECT pg_try_advisory_lock(hashtext('orbet_ingest_leader')) ok`;
async function lockClient() {
  const pg = (await import('pg')).default;
  const c = new pg.Client(pgOptions());
  c.on('error', () => {}); // שגיאות מטופלות בשמירה על הנעילה (watchLock)
  await c.connect();
  return c;
}

async function acquireLeadership() {
  const c = await lockClient();
  for (let announced = false; ; announced = true) {
    const r = await c.query(LOCK_SQL);
    if (r.rows[0].ok) { watchLock(c); return c; }
    if (!announced) log('מופע קליטה אחר פעיל — ממתין כגיבוי');
    await new Promise((res) => setTimeout(res, 2000));
  }
}

// חיבור הנעילה נקטע (למשל תחזוקה קצרה של מסד הנתונים): מנסים לחדש את הנעילה בלי לעצור את השירות.
// אם מופע אחר כבר תפס את ההובלה — יוצאים בצורה מסודרת, כדי שלא יפעלו שניים. אם המסד לא חוזר תוך 90 שניות — יציאה והפעלה מחדש.
function watchLock(c) {
  let handled = false;
  const hb = setInterval(() => c.query('SELECT 1').catch((e) => lost(e.message)), 30000); // דופק — שהחיבור לא ייסגר כשהוא שקט
  async function lost(why) {
    if (handled) return; handled = true; clearInterval(hb);
    c.end().catch(() => {});
    log(`[leader] החיבור שמחזיק את נעילת המנהיג נקטע (${why}) — מחדש את הנעילה`);
    const until = Date.now() + 90000;
    while (Date.now() < until) {
      let n;
      try {
        n = await lockClient();
        const r = await n.query(LOCK_SQL);
        if (r.rows[0].ok) { log('[leader] הנעילה חודשה — השירות ממשיך לפעול'); watchLock(n); return; }
        log('[leader] מופע אחר כבר מוביל — יציאה מסודרת כדי שלא יפעלו שני מופעים');
        await n.end().catch(() => {});
        process.exit(0);
      } catch (e) {
        n?.end().catch(() => {});
        await new Promise((res) => setTimeout(res, 3000));
      }
    }
    log('[leader] אין חיבור למסד הנתונים 90 שניות — יציאה והפעלה מחדש');
    process.exit(1);
  }
  c.on('error', (e) => lost(e.message));
  c.on('end', () => lost('end'));
}

export async function startIngest() {
  await migrate();
  await acquireLeadership();
  // TifoSports: ערוץ אחד לנתוני משחק וליחסים — מנגנון קליטה משלו (REST + WebSocket, רצף, אות חיים, שחזור)
  if (config.providers.odds === 'tifo' || config.providers.liveData === 'tifo') {
    const { TifoFeed } = await import('./providers/tifo.js');
    // מעבר מספק ההדגמה: משחקי הדגמה פתוחים נסגרים, וטפסים פתוחים עליהם מקבלים החזר לפי כללי הביטול
    const { applyBetCancel } = await import('../domain/feed.js');
    const old = (await pool.query(`SELECT id, uof_id FROM matches WHERE tf_event_id IS NULL AND status IN ('scheduled','live','interrupted','postponed')`)).rows;
    for (const m of old) if (m.uof_id) await applyBetCancel({ uof_id: m.uof_id, msg_id: `provider-switch-${m.id}`, markets: null, reason: 'מעבר לספק נתונים אמיתי' }).catch((e) => log('cleanup', e.message));
    if (old.length) { await pool.query(`UPDATE matches SET status='cancelled' WHERE id = ANY($1)`, [old.map((m) => m.id)]); log(`מעבר ל-TifoSports: נסגרו ${old.length} משחקי הדגמה`); }
    const tf = new TifoFeed({ log });
    // דופק השירות — כבר מההפעלה (גם בזמן ההמתנה ללחיצה על ״התחל חיבור״)
    setInterval(() => pool.query(`INSERT INTO settings(key,value) VALUES ('ingest_heartbeat',$1) ON CONFLICT (key) DO UPDATE SET value=$1, updated_at=now()`,
      [JSON.stringify({ at: new Date().toISOString(), stats: tf.stats, state: tf.state, provider: 'tifosports' })]).catch(() => {}), 3000);
    (await import('../domain/health.js')).startClockMonitor('ingest');
    await tf.start();
    log('שירות הקליטה פעיל — ספק: TifoSports');
    const port = Number(process.env.INGEST_HEALTH_PORT || 8090);
    http.createServer((req, res) => {
      const ok = tf.subscribed && Date.now() - tf.lastAlive < 30000;
      res.writeHead(ok ? 200 : 503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok, state: tf.state, provider_status: tf.providerStatus, stats: tf.stats }));
    }).on('error', (e) => log('health port:', e.message)).listen(port);
    return { pipeline: tf, provider: tf };
  }
  let pipeline;
  const provider = await buildProvider((feed, msg) => pipeline.onMessage(feed, msg));
  pipeline = new Pipeline(provider, { log });
  if (provider.demo) {
    // עולם הדגמה חדש בכל הפעלה: משחקי ההדגמה הקודמים מבוטלים, וטפסים פתוחים עליהם מקבלים החזר לפי כללי הביטול
    const { applyBetCancel } = await import('../domain/feed.js');
    const old = (await pool.query(`SELECT id, uof_id FROM matches WHERE status IN ('scheduled','live','interrupted')`)).rows;
    for (const m of old) if (m.uof_id) await applyBetCancel({ uof_id: m.uof_id, msg_id: `demo-reset-${Date.now()}`, markets: null, reason: 'איפוס ספק ההדגמה' });
    if (old.length) await pool.query(`UPDATE matches SET status='cancelled' WHERE id = ANY($1)`, [old.map((m) => m.id)]);
    if (old.length) log(`ספק הדגמה: בוטלו ${old.length} משחקי הדגמה קודמים`);
  }
  await pipeline.init();
  await provider.start();
  (await import('../domain/health.js')).startClockMonitor('ingest');
  log(`שירות הקליטה פעיל — נתוני משחק: ${config.providers.liveData}, יחסים: ${config.providers.odds}`);

  // פקודות מהפאנל (ספק ההדגמה בלבד)
  const runCommand = async (id) => {
    const cmd = (await pool.query(`UPDATE commands SET done_at=now() WHERE id=$1 AND target='ingest' AND done_at IS NULL RETURNING *`, [id])).rows[0];
    if (!cmd) return;
    let result;
    try {
      result = provider.command ? await provider.command(cmd.cmd, cmd.args) : { error: 'פקודות הדגמה זמינות רק עם ספק ההדגמה' };
    } catch (e) { result = { error: e.message }; }
    await pool.query('UPDATE commands SET result=$2 WHERE id=$1', [id, result]);
    log('[command]', cmd.cmd, JSON.stringify(cmd.args), '→', JSON.stringify(result));
  };
  await subscribe((m) => { if (m.t === 'command') runCommand(m.id).catch((e) => log('command', e.message)); });
  // פקודות שנשלחו בזמן שהשירות היה למטה
  for (const r of (await pool.query(`SELECT id FROM commands WHERE target='ingest' AND done_at IS NULL AND created_at > now() - interval '1 minute' ORDER BY id`)).rows) await runCommand(r.id);

  // דופק שירות + בדיקת תקינות ל-ECS
  setInterval(() => pool.query(`INSERT INTO settings(key,value) VALUES ('ingest_heartbeat',$1) ON CONFLICT (key) DO UPDATE SET value=$1, updated_at=now()`,
    [JSON.stringify({ at: new Date().toISOString(), stats: pipeline.stats, state: pipeline.state })]).catch(() => {}), 3000);
  // מדדים ל-CloudWatch (Embedded Metric Format דרך הלוגים): עיכוב לכל חיבור ומצב החיבור — עליהם מוגדרות ההתראות
  if (process.env.EMF_METRICS !== '0') setInterval(() => {
    const now = Date.now(); const ST = { up: 0, recovering: 1, delayed: 2, down: 3 };
    for (const f of ['live_data', 'odds']) {
      process.stdout.write(JSON.stringify({ _aws: { Timestamp: now, CloudWatchMetrics: [{ Namespace: 'Orbet/Ingest', Dimensions: [['Feed']], Metrics: [{ Name: 'FeedLagSeconds', Unit: 'Seconds' }, { Name: 'FeedState', Unit: 'None' }] }] },
        Feed: f, FeedLagSeconds: pipeline.lastSeen[f] ? (now - pipeline.lastSeen[f]) / 1000 : 9999, FeedState: ST[pipeline.state[f]] ?? 3 }) + '\n');
    }
  }, 10000);
  const port = Number(process.env.INGEST_HEALTH_PORT || 8090);
  http.createServer((req, res) => {
    const ok = Date.now() - Math.max(pipeline.lastSeen.live_data, pipeline.lastSeen.odds) < 60000;
    res.writeHead(ok ? 200 : 503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok, state: pipeline.state, stats: pipeline.stats }));
  }).on('error', (e) => log('health port:', e.message)).listen(port);
  return { pipeline, provider };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startIngest().catch((e) => { console.error(e); process.exit(1); });
  process.on('SIGTERM', () => process.exit(0));
  process.on('unhandledRejection', (e) => console.error('[unhandled]', e?.message || e));
}
