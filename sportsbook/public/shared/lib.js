// כלים משותפים לאתר השחקנים ולפאנל הניהול
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const money = (ag, { sign = false } = {}) => {
  const v = Number(ag || 0) / 100;
  const s = v.toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `<span class="num">${sign && v > 0 ? '+' : ''}${s} ₪</span>`;
};
export const moneyText = (ag) => `${(Number(ag || 0) / 100).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₪`;
export const fmtOdds = (o) => Number(o).toFixed(2);
const TZ = 'Asia/Jerusalem';
export const fmtTime = (d) => new Date(d).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
export const fmtTimeS = (d) => new Date(d).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: TZ });
export const fmtDate = (d) => new Date(d).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', timeZone: TZ });
export const fmtDateTime = (d) => `${fmtDate(d)} ${fmtTime(d)}`;
export const isoDay = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ });
export const flag = (code) => `<img class="flag" src="/flags/${esc(code || 'un')}.svg" alt="" loading="lazy">`;
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^A-Za-z0-9_-]/g, '');

export class ApiError extends Error { constructor(status, err) { super(err?.message || 'שגיאה'); this.status = status; this.code = err?.code; this.extra = err || {}; } }

export async function api(path, { method = 'GET', body, timeout = 15000 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(path, { method, headers: { 'content-type': 'application/json', 'x-orbet': '1' }, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl.signal, credentials: 'same-origin' });
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    if (!res.ok) throw new ApiError(res.status, data?.error);
    return data;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    const ne = new ApiError(0, { code: 'NETWORK', message: 'אין חיבור לשרת' });
    ne.network = true;
    throw ne;
  } finally { clearTimeout(t); }
}

let toastWrap;
export function toast(html, kind = '', ms = 3800) {
  if (!toastWrap) { toastWrap = document.createElement('div'); toastWrap.className = 'toast-wrap'; toastWrap.setAttribute('role', 'status'); toastWrap.setAttribute('aria-live', 'polite'); document.body.append(toastWrap); }
  const el = document.createElement('div');
  el.className = `toast ${kind}`; el.innerHTML = html;
  toastWrap.append(el);
  setTimeout(() => el.remove(), ms);
}

export const LOGO = `<svg viewBox="0 0 168 36" aria-label="ORBET" role="img" direction="ltr"><defs><linearGradient id="lg" x1="0" x2="1"><stop offset="0" stop-color="#3ff0c2"/><stop offset="1" stop-color="#14b892"/></linearGradient><linearGradient id="lg2" x1="0" x2="1"><stop offset="0" stop-color="#ffd36e"/><stop offset="1" stop-color="#f39c2b"/></linearGradient></defs>
<g transform="translate(2 3)"><circle cx="15" cy="15" r="12" fill="none" stroke="url(#lg)" stroke-width="5"/><ellipse cx="15" cy="15" rx="18" ry="6.5" fill="none" stroke="url(#lg2)" stroke-width="2.2" transform="rotate(-24 15 15)"/><circle cx="31" cy="8" r="3.2" fill="#ffc44d"/></g>
<text x="42" y="26" text-anchor="start" direction="ltr" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="23" fill="#eaf0ff" letter-spacing="1">ORBET</text></svg>`;

// ---- WebSocket חי: התחברות מחדש, סנכרון שעון, מדידת זמן הצגה ----
export class LiveSocket {
  constructor({ onMessage, onState, device }) {
    this.onMessage = onMessage; this.onState = onState || (() => {});
    this.topics = new Set(); this.offset = 0; this.samples = []; this.device = device; this.retry = 0; this.open = false;
    window.__lat = window.__lat || [];
    this.connect();
    setInterval(() => this.flush(), 2000);
    setInterval(() => { if (this.open && document.visibilityState === 'visible') this.send({ op: 'active' }); }, 60000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !this.open) this.connect(); });
  }
  connect() {
    if (this.ws && this.ws.readyState <= 1) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => { this.open = true; this.retry = 0; this.onState('open'); this.sendTopics(); this.syncClock(); };
    ws.onclose = (e) => {
      this.open = false; this.onState('closed', e.code);
      if (e.code === 4401) { this.onState('unauthorized'); return; }
      const wait = Math.min(10000, 500 * 2 ** this.retry++);
      setTimeout(() => this.connect(), wait);
    };
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.op === 'pong') { const now = Date.now(); this.pongs.push({ rtt: now - m.t, off: m.server - (m.t + now) / 2 }); return; }
      if (m.op === 'hello') return;
      this.onMessage(m);
      if (m.t_recv && (m.t === 'match' || m.t === 'markets')) {
        // נמדד אחרי שהדפדפן צייר את העדכון
        requestAnimationFrame(() => setTimeout(() => {
          const ms = Date.now() + this.offset - m.t_recv;
          const s = { ms, topic: m.t === 'match' ? (m.event?.type || 'state') : (m.reason || 'odds'), id: m.id || m.match_id, at: Date.now(), event: m.event?.text_he };
          this.samples.push(s); window.__lat.push(s); if (window.__lat.length > 2000) window.__lat.shift();
        }, 0));
      }
    };
  }
  syncClock() {
    this.pongs = [];
    for (let i = 0; i < 5; i++) setTimeout(() => this.send({ op: 'ping', t: Date.now() }), i * 150);
    setTimeout(() => { if (this.pongs.length) { const best = this.pongs.sort((a, b) => a.rtt - b.rtt)[0]; this.offset = best.off; window.__clockOffset = this.offset; } }, 1200);
  }
  send(o) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(o)); }
  setTopics(list) { const next = new Set(list); if ([...next].sort().join() === [...this.topics].sort().join()) return; this.topics = next; this.sendTopics(); }
  sendTopics() { this.send({ op: 'sub', topics: [...this.topics] }); }
  flush() { if (!this.samples.length || !this.open) return; const batch = this.samples.splice(0, 50); this.send({ op: 'lat', device: this.device, samples: batch }); }
}
