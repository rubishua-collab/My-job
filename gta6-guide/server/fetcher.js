// הורדת עמודים בצורה מנומסת: robots.txt, מגבלת גודל וזמן, וחסימת כתובות פנימיות.
import dns from 'node:dns/promises';
import net from 'node:net';

export const UA = 'GTA6-Hebrew-Guide-Companion/1.0 (+personal non-commercial reader)';
const MAX_BYTES = 4 * 1024 * 1024;

function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const l = ip.toLowerCase();
  return l === '::1' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80') || l.startsWith('::ffff:127.') || l.startsWith('::ffff:10.') || l.startsWith('::ffff:192.168.');
}

export async function assertPublicUrl(u) {
  const url = new URL(u);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('רק כתובות http/https');
  if (process.env.ALLOW_PRIVATE_SOURCES === '1') return url;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  let addrs;
  try { addrs = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((a) => a.address); }
  catch (e) {
    // מאחורי פרוקסי יוצא (HTTPS_PROXY) השם נפתר בפרוקסי — שם לא יגיע לכתובת פנימית
    if (process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY === '1') return url;
    throw e;
  }
  if (addrs.some(privateIp)) throw new Error('כתובת פנימית — לא מותרת כמקור');
  return url;
}

export async function fetchText(u, { accept = 'text/html,application/xhtml+xml,application/xml,application/json;q=0.9,*/*;q=0.5', timeout = 20000 } = {}) {
  await assertPublicUrl(u);
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(u, { headers: { 'user-agent': UA, accept }, redirect: 'follow', signal: ctl.signal });
    const ct = res.headers.get('content-type') || '';
    const reader = res.body?.getReader();
    const chunks = []; let size = 0;
    if (reader) for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) { ctl.abort(); throw new Error('העמוד גדול מדי'); }
      chunks.push(value);
    }
    const body = Buffer.concat(chunks).toString('utf8');
    return { status: res.status, ok: res.ok, contentType: ct, body, finalUrl: res.url || u,
      lastModified: res.headers.get('last-modified') };
  } finally { clearTimeout(t); }
}

// robots.txt — כללי User-agent: * בלבד (וכללים שמתאימים לשם שלנו)
const robotsCache = new Map();
export function resetRobotsCache() { robotsCache.clear(); }
export async function robotsAllowed(u) {
  const url = new URL(u);
  const origin = url.origin;
  if (!robotsCache.has(origin)) {
    let rules = { allow: [], disallow: [] };
    try {
      const r = await fetchText(origin + '/robots.txt', { accept: 'text/plain', timeout: 10000 });
      if (r.ok) rules = parseRobots(r.body);
    } catch { /* אין robots — מותר */ }
    robotsCache.set(origin, rules);
  }
  const { allow, disallow } = robotsCache.get(origin);
  const p = url.pathname + url.search;
  const match = (list) => list.filter((r) => r && p.startsWith(r)).reduce((m, r) => Math.max(m, r.length), -1);
  return match(allow) >= match(disallow);
}
export function parseRobots(txt) {
  const groups = []; let cur = null; let lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'user-agent') {
      if (!lastWasAgent) { cur = { agents: [], allow: [], disallow: [] }; groups.push(cur); }
      cur.agents.push(v.toLowerCase()); lastWasAgent = true;
    } else { lastWasAgent = false; if (cur && k === 'allow') cur.allow.push(v); if (cur && k === 'disallow') cur.disallow.push(v); }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && UA.toLowerCase().includes(a)));
  const pick = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  return { allow: pick.flatMap((g) => g.allow), disallow: pick.flatMap((g) => g.disallow) };
}
