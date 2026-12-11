// רכיבי ממשק משותפים
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
export const $ = (s, r = document) => r.querySelector(s);

export function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2600);
}

let openSheet = null;
export function sheet(content, { onClose } = {}) {
  closeSheet();
  const root = $('#sheet-root');
  const bg = h('div', { class: 'sheet-bg', onclick: () => closeSheet() });
  const box = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'sheet-head' }, h('div', { class: 'grab' }), h('button', { class: 'iconbtn close', 'aria-label': 'סגירה', onclick: () => closeSheet() }, '✕')),
    content);
  root.append(bg, box);
  openSheet = { bg, box, onClose };
  return box;
}
export function closeSheet(silent = false) {
  if (!openSheet) return;
  openSheet.bg.remove(); openSheet.box.remove();
  const f = openSheet.onClose; openSheet = null; f?.(silent);
}

export function fmtDate(iso, withTime = false) {
  if (!iso) return '—';
  const d = new Date(iso); if (Number.isNaN(+d)) return iso;
  return d.toLocaleString('he-IL', withTime ? { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'numeric', year: 'numeric' });
}

export const VERIFY = {
  official: ['מקור רשמי', 'v-official'], multi: ['אומת בשני מקורות', 'v-multi'], single: ['מקור יחיד — טרם אומת', 'v-single'],
};
export const verifyTag = (e) => { const [t, c] = VERIFY[e?.verify_level] || VERIFY.single; return h('span', { class: `tag ${c}` }, t); };

export function sourcesBlock(e) {
  const list = e?.sources || [];
  if (!list.length) return null;
  return h('div', { class: 'sources' },
    h('div', null, `מקור: `),
    list.slice(0, 4).map((s) => h('div', null,
      h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.source || s.host),
      s.published_at ? ` · פורסם ${fmtDate(s.published_at)}` : '',
      s.modified_at ? ` · עודכן ${fmtDate(s.modified_at)}` : '',
      ` · נבדק ${fmtDate(s.checked_at, true)}`)),
    e.updated_at ? h('div', null, `עדכון אחרון באפליקציה: ${fmtDate(e.updated_at, true)}`) : null);
}

export const names = (e) => h('span', null, e.name_he || e.name_en || e.title_he || '', e.name_he && e.name_en ? h('span', { class: 'en' }, ` · ${e.name_en}`) : null);

// ===== סמלי שלט פלייסטיישן =====
const C = { cross: '#7fb2ff', circle: '#ff6b6b', square: '#ff8fd0', triangle: '#4fe0b0' };
const LABEL = { cross: 'איקס', circle: 'עיגול', square: 'ריבוע', triangle: 'משולש', up: 'למעלה בחצים', down: 'למטה בחצים', left: 'שמאלה בחצים', right: 'ימינה בחצים', options: 'Options', touchpad: 'משטח מגע', create: 'Create' };
export function glyphSvg(g, cls = 'glyph') {
  const wrap = (inner) => `<svg class="${cls}" viewBox="0 0 48 48" role="img" aria-label="${LABEL[g] || g}"><circle cx="24" cy="24" r="22" fill="#232034" stroke="#4a4466" stroke-width="2"/>${inner}</svg>`;
  switch (g) {
    case 'cross': return wrap(`<path d="M15 15 L33 33 M33 15 L15 33" stroke="${C.cross}" stroke-width="4.5" stroke-linecap="round"/>`);
    case 'circle': return wrap(`<circle cx="24" cy="24" r="10" fill="none" stroke="${C.circle}" stroke-width="4.5"/>`);
    case 'square': return wrap(`<rect x="14.5" y="14.5" width="19" height="19" fill="none" stroke="${C.square}" stroke-width="4.5"/>`);
    case 'triangle': return wrap(`<path d="M24 12 L36 33 L12 33 Z" fill="none" stroke="${C.triangle}" stroke-width="4.5" stroke-linejoin="round"/>`);
    case 'up': case 'down': case 'left': case 'right': {
      const rot = { up: 0, right: 90, down: 180, left: 270 }[g];
      return `<svg class="${cls}" viewBox="0 0 48 48" role="img" aria-label="${LABEL[g]}"><rect x="2" y="2" width="44" height="44" rx="10" fill="#232034" stroke="#4a4466" stroke-width="2"/><g transform="rotate(${rot} 24 24)"><path d="M24 11 L34 25 H28 V37 H20 V25 H14 Z" fill="#e8e4f6"/></g></svg>`;
    }
    default: {
      const t = String(g);
      return `<svg class="${cls}" viewBox="0 0 48 48" role="img" aria-label="${LABEL[g] || t}"><rect x="2" y="8" width="44" height="32" rx="10" fill="#232034" stroke="#4a4466" stroke-width="2"/><text x="24" y="29.5" text-anchor="middle" font-size="${t.length > 3 ? 10 : 15}" font-weight="800" fill="#e8e4f6" font-family="system-ui">${t}</text></svg>`;
    }
  }
}
export function padRow(inputs) {
  return h('div', { class: 'pad', dir: 'ltr', 'aria-label': 'רצף לחיצות משמאל לימין' },
    inputs.map((g, i) => h('div', { class: 'press' }, h('span', { html: glyphSvg(g) }), h('span', { class: 'n' }, String(i + 1)))));
}

export function copyRow(text) {
  return h('div', { class: 'copy' }, h('code', null, text),
    h('button', { class: 'btn secondary', onclick: async () => {
      try { await navigator.clipboard.writeText(text); toast('הועתק'); } catch { toast('לא הצלחתי להעתיק — סמן והעתק ידנית'); }
    } }, 'העתק'));
}

// גיליון שמתעדכן מעצמו כשהמצב משתנה (למשל אחרי סימון ״נאסף״)
export function liveSheet(build) {
  const holder = h('div');
  const draw = () => holder.replaceChildren(build());
  draw();
  const onRefresh = () => draw();
  window.addEventListener('gta6:refresh', onRefresh);
  return sheet(holder, { onClose: (silent) => { window.removeEventListener('gta6:refresh', onRefresh); if (!silent) window.dispatchEvent(new Event('gta6:sheetclosed')); } });
}

// אישור בשתי לחיצות (במקום חלון confirm, שלא עובד בכל מקום)
export function twice(btn, ask) {
  if (btn.dataset.armed) return true;
  btn.dataset.armed = '1'; const old = btn.textContent; btn.textContent = ask;
  setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = old; } }, 4000);
  return false;
}
