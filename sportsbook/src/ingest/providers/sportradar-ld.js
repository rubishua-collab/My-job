// מתאם Sportradar Live Data (LD) — חיבור נתוני המשחק: תוצאה, שעון, שערים, כרטיסים, שלבים ותיקוני תוצאה.
// חיבור TCP/TLS עם הודעות XML. המתאם מנהל: התחברות, דופק, הרשמה למשחקים, התחברות מחדש והשלמת אירועים.
// ⚠ קודי סוגי האירועים (EVENT_TYPES) ופורמט ההודעות חייבים אימות מול מסמכי ה-LD שמקבלים עם החוזה ומול סביבת הבדיקה.
//    לכן כל המיפוי מרוכז כאן, והמתאם מחזיר הודעות בפורמט הפנימי בלבד.
import tls from 'node:tls';
import { XMLParser } from 'fast-xml-parser';
import { config } from '../../lib/config.js';

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', isArray: (n) => ['event', 'match', 'score'].includes(n) });
const arr = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);

// ⚠ לאמת מול מסמכי LD: מיפוי קוד אירוע → סוג פנימי
export const EVENT_TYPES = {
  30: 'goal', 40: 'yellow_card', 45: 'yellow_red_card', 50: 'red_card', 1012: 'period_start', 1013: 'period_end', 1016: 'match_end',
  1126: 'goal_cancelled', 1127: 'score_correction', 3: 'point',
};
const STATUS = { not_started: 'scheduled', live: 'live', ended: 'ended', postponed: 'postponed', abandoned: 'abandoned', interrupted: 'interrupted', cancelled: 'cancelled' };

export function translateMatch(m) {
  const out = [];
  const score = arr(m.score).find((s) => s.type === 'current') || arr(m.score)[0];
  const sc = score ? { home: Number(score.t1), away: Number(score.t2) } : undefined;
  const clock = m.matchtime ? { minute: Number(String(m.matchtime).split(':')[0]), phase: m.status_name || m.matchstatus } : undefined;
  for (const e of arr(m.event)) {
    const type = EVENT_TYPES[e.type];
    if (!type) continue;
    out.push({ kind: 'event', ld_id: `sr:match:${m.matchid}`, seq: Number(e.seq || e.id), event_id: `sr:match:${m.matchid}:${e.id}`, type,
      team: e.side === 'home' ? 'home' : e.side === 'away' ? 'away' : null, minute: e.mtime ? Number(String(e.mtime).split(':')[0]) : null,
      ref_event_id: e.cancelled_event_id ? `sr:match:${m.matchid}:${e.cancelled_event_id}` : undefined,
      score: sc, clock, status: STATUS[m.status] || undefined, provider_ts: Number(e.time) || Date.now() });
  }
  if (!out.length && (sc || clock)) out.push({ kind: 'match_state', ld_id: `sr:match:${m.matchid}`, seq: Number(m.seq || 0) || undefined, score: sc, clock, status: STATUS[m.status], provider_ts: Number(m.t) || Date.now() });
  return out;
}

export class SportradarLiveData {
  constructor({ deliver, log }) {
    this.deliver = deliver; this.log = log; this.cfg = config.sportradar; this.buf = ''; this.subscribed = new Set(); this.pending = new Map();
    if (!this.cfg.ldHost || !this.cfg.ldUser) throw new Error('חסרים SR_LD_HOST / SR_LD_USER / SR_LD_PASS — נשמרים רק בשרת');
  }
  send(s) { this.sock?.write(s + '\r\n'); }
  async start() {
    const connect = () => {
      this.sock = tls.connect({ host: this.cfg.ldHost, port: this.cfg.ldPort, servername: this.cfg.ldHost }, () => {
        this.send(`<login><credential><loginname value="${this.cfg.ldUser}"/><password value="${this.cfg.ldPass}"/></credential></login>`);
        this.send('<matchlist hoursback="2" hoursforward="120" includeavailable="yes"/>');
        for (const id of this.subscribed) this.send(`<match matchid="${id}" feedtype="delta"/>`);
        this.log('[ld] מחובר');
      });
      this.sock.setEncoding('utf8');
      this.sock.on('data', (d) => this.onData(d));
      this.sock.on('error', (e) => this.log('[ld] error', e.message));
      this.sock.on('close', () => { this.log('[ld] נותק — מתחבר מחדש'); setTimeout(connect, 3000); });
      clearInterval(this.ct); this.ct = setInterval(() => this.send('<ct/>'), 10000); // דופק לקוח
    };
    connect();
  }
  onData(d) {
    this.buf += d;
    // הודעות מופרדות בשורה חדשה; כל שורה היא מסמך XML שלם
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1);
      if (!line) continue;
      try {
        const doc = xml.parse(line);
        if (doc.ct || doc.alive) { this.deliver({ kind: 'alive', provider_ts: Date.now() }); continue; }
        if (doc.matchlist) {
          for (const m of arr(doc.matchlist.match)) {
            this.deliver({ kind: 'fixture', ext_id: `sr:match:${m.matchid}`, sport_key: 'soccer', tournament_ref: m.tournament?.id ? `sr:tournament:${m.tournament.id}` : null,
              home_he: m.t1name, home_en: m.t1name, away_he: m.t2name, away_en: m.t2name, start_at: m.matchdate });
            if (!this.subscribed.has(m.matchid)) { this.subscribed.add(m.matchid); this.send(`<match matchid="${m.matchid}" feedtype="delta"/>`); }
          }
          continue;
        }
        for (const m of arr(doc.match)) {
          const msgs = translateMatch(m);
          const waiter = this.pending.get(String(m.matchid));
          if (waiter && m.feedtype === 'full') { waiter(msgs); this.pending.delete(String(m.matchid)); continue; }
          for (const x of msgs) this.deliver(x);
        }
      } catch (e) { this.log('[ld] parse', e.message); }
    }
  }
  // השלמת אירועים: בקשת מצב מלא למשחק — כולל כל האירועים — והחזרת מה שאחרי מספר הרצף האחרון
  recover(ldId, fromSeq) {
    const id = String(ldId).replace(/^.*:/, '');
    return new Promise((resolve) => {
      const t = setTimeout(() => { this.pending.delete(id); resolve([]); }, 8000);
      this.pending.set(id, (msgs) => { clearTimeout(t); resolve(msgs.filter((x) => !x.seq || x.seq > fromSeq)); });
      this.send(`<match matchid="${id}" feedtype="full"/>`);
    });
  }
}
