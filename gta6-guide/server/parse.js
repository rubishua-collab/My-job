// פענוח RSS/Atom ו־HTML בלי תלויות חיצוניות, ובדיקת שיוך ל־GTA VI וסינון שמועות.

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
export function decode(s) {
  return String(s ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z#0-9]+);/gi, (m, e) => ENT[e.toLowerCase()] ?? m);
}
export function stripTags(html) {
  return decode(String(html ?? '')
    .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\f\v]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}
const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i')); return m ? decode(m[1]).trim() : null; };
const attr = (s, name) => { const m = s.match(new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, 'i')); return m ? decode(m[1]) : null; };
const iso = (d) => { if (!d) return null; const t = new Date(d); return Number.isNaN(+t) ? null : t.toISOString(); };

export function isFeed(ct, body) {
  return /xml|rss|atom/i.test(ct) || /^\s*(<\?xml[^>]*>\s*)?<(rss|feed|rdf:RDF)[\s>]/i.test(body);
}

export function parseFeed(xml, baseUrl) {
  const items = [];
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const b of blocks) {
    let link = tag(b, 'link');
    if (!link || /^\s*$/.test(link)) { const l = b.match(/<link[^>]*href=["']([^"']+)["'][^>]*>/i); link = l ? decode(l[1]) : null; }
    if (!link) continue;
    try { link = new URL(link.trim(), baseUrl).href; } catch { continue; }
    const desc = tag(b, 'description') || tag(b, 'summary') || tag(b, 'content') || tag(b, 'content:encoded') || '';
    items.push({
      url: link, title: stripTags(tag(b, 'title') || ''), text: stripTags(desc),
      published_at: iso(tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'dc:date')),
      modified_at: iso(tag(b, 'updated') || tag(b, 'atom:updated')),
    });
  }
  return items;
}

export function parseHtml(html, baseUrl) {
  const meta = (p) => {
    const re = new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${p}["'][^>]*>`, 'i');
    const m = html.match(re); return m ? attr(m[0], 'content') : null;
  };
  const title = stripTags(meta('og:title') || tag(html, 'title') || tag(html, 'h1') || '');
  let published = meta('article:published_time') || meta('datePublished') || meta('pubdate');
  let modified = meta('article:modified_time') || meta('og:updated_time') || meta('dateModified');
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const j = JSON.parse(m[1]);
      for (const o of [j].flat().concat(j['@graph'] || [])) {
        published ||= o?.datePublished; modified ||= o?.dateModified;
      }
    } catch { /* מתעלמים מ־JSON-LD שבור */ }
  }
  if (!published) { const t = html.match(/<time[^>]+datetime=["']([^"']+)["']/i); if (t) published = t[1]; }
  const feeds = [];
  for (const m of html.matchAll(/<link[^>]+>/gi)) {
    const l = m[0];
    if (/rel=["']?alternate/i.test(l) && /(rss|atom)\+xml/i.test(l)) {
      const h = attr(l, 'href'); if (h) try { feeds.push(new URL(h, baseUrl).href); } catch { /* */ }
    }
    if (/rel=["']?gta6guide/i.test(l)) { const h = attr(l, 'href'); if (h) try { feeds.push(new URL(h, baseUrl).href); } catch { /* */ } }
  }
  const links = [];
  for (const m of html.matchAll(/<a\s[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    try { links.push({ url: new URL(decode(m[1]), baseUrl).href, text: stripTags(m[2]).slice(0, 200) }); } catch { /* */ }
  }
  const body = html.match(/<(article|main)[\s>][\s\S]*?<\/\1>/i)?.[0] || html.match(/<body[\s\S]*<\/body>/i)?.[0] || html;
  return { title, published_at: iso(published), modified_at: iso(modified), text: stripTags(body), feeds, links };
}

// ===== שיוך למשחק הנכון =====
const VI = /\b(gta\s*(vi|6)|grand theft auto\s*(vi|6))\b|leonida|לאונידה|ג'?י\.?טי\.?איי\s*6|gta\s*6/i;
const OLD = /\b(gta\s*(v|5)|grand theft auto\s*(v|5)|los santos|san andreas|blaine county|gta online|gtao|red dead)\b/gi;
const VI_ONLINE = /gta\s*(vi|6)\s*online|online\s*(for|of)\s*gta\s*(vi|6)/i;

// מחזיר { ok, reason } — דוחה תוכן שלא מזכיר את GTA VI, או שעיקרו GTA V / GTA Online הקודם
export function gameCheck(title, text) {
  const all = `${title || ''}\n${text || ''}`;
  if (!VI.test(all)) return { ok: false, reason: 'העמוד לא מזכיר את GTA VI' };
  const viCount = (all.match(new RegExp(VI.source, 'gi')) || []).length;
  const oldCount = (all.match(OLD) || []).length;
  if (VI_ONLINE.test(title || '')) return { ok: false, reason: 'תוכן GTA Online ל־GTA VI — אין עדיין מצב אונליין מאומת' };
  if (/\b(gta\s*(v|5)|grand theft auto\s*(v|5))\b/i.test(title || '') && !VI.test(title || '')) return { ok: false, reason: 'הכותרת עוסקת ב־GTA V' };
  if (oldCount > viCount * 2) return { ok: false, reason: 'רוב העמוד עוסק ב־GTA V / GTA Online הקודם' };
  return { ok: true };
}

// ===== סינון שמועות וקליקבייט =====
const RUMOR = /\b(rumou?r|leak(ed|s)?|reportedly|allegedly|insider|unconfirmed|speculat\w*|could be|might be|fan theory|theory)\b|שמוע|הדלפ|לכאורה|לא מאומת|תאוריה/i;
const BAIT = /you won'?t believe|shocking|insane|this changes everything|\?\?|!!|(top|best) \d+ (things|secrets) .*(missed|know)|לא תאמינו|מטורף/i;
export function noiseCheck(title, text) {
  const t = `${title || ''} ${String(text || '').slice(0, 400)}`;
  if (RUMOR.test(t)) return { ok: false, reason: 'שמועה / מידע לא מאומת' };
  if (BAIT.test(title || '')) return { ok: false, reason: 'כותרת קליקבייט' };
  return { ok: true };
}

// עמוד שנראה רלוונטי למדריך (לפי כתובת או טקסט הקישור)
export function relevantLink(u, text) {
  return /gta-?(vi|6)|grand-theft-auto-(vi|6)|leonida|vice-city|\/vi\b|\/VI\b/i.test(u) || /gta\s*(vi|6)|leonida/i.test(text || '');
}
