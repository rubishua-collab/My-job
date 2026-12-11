// מסך ״מפה״ — גרירה, זום בצביטה, שכבות, חיפוש, כרטיס ״מה יש כאן?״, סיכות אישיות ו״אני כאן״
import { h, liveSheet, closeSheet, verifyTag, sourcesBlock, fmtDate, toast } from '../ui.js';
import { S, st, saveState, toggleMark, isMarked, addPin, delPin } from '../store.js';
import { REGIONS, LAND, MAP_SIZE, regionCenter, pointInPoly } from '../shared/regions.js';
import { placeXY, itemsLeft, byKey, moneyOfPlace, nearby, has, moneyCollected } from '../shared/logic.js';
import { norm, moneyRange } from '../shared/text.js';
import { go } from '../app.js';

export const LAYERS = {
  mission: { he: 'משימות', color: '#ff4f9a', sym: '!' },
  money: { he: 'הזדמנויות כסף', color: '#49d17d', sym: '$' },
  collectible: { he: 'פריטי אספנות', color: '#ffd24a', sym: '★' },
  secret: { he: 'סודות', color: '#b78cff', sym: '?' },
  special: { he: 'מקומות מיוחדים', color: '#ff9a3c', sym: '◆' },
  shop: { he: 'חנויות ושירותים', color: '#5aa8ff', sym: 'S' },
  vehicle: { he: 'כלי רכב', color: '#31d3c5', sym: 'V' },
  event: { he: 'אירועים', color: '#ff5d5d', sym: '⚑' },
};
const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v); for (const c of kids) if (c != null) e.append(c); return e; };

let vb = null; // מצב התצוגה נשמר בין מעברים בין מסכים

export function renderMap(view, r) {
  const s = st();
  let mode = null; // 'here' כשבוחרים ״אני כאן״

  const wrap = h('div', { class: 'mapwrap' });
  const svg = sv('svg', { 'aria-label': 'מפת לאונידה', role: 'img' });
  const g = sv('g'); const marks = sv('g');
  svg.append(sv('rect', { x: -2000, y: -2000, width: 5000, height: 5000, fill: '#0b2233' }), g, marks);
  g.append(sv('polygon', { points: LAND.map((p) => p.join(',')).join(' '), fill: '#1d2b25', stroke: '#3c5a4a', 'stroke-width': 3 }));
  const confirmed = new Set((S.data.entities.region || []).map((x) => x.key));
  for (const reg of REGIONS) {
    const ok = confirmed.has(reg.key);
    g.append(sv('polygon', { points: reg.poly.map((p) => p.join(',')).join(' '), fill: ok ? 'rgba(255,79,154,.10)' : 'rgba(255,255,255,.04)', stroke: ok ? '#ff7fb6' : '#56706a', 'stroke-width': 2, 'stroke-dasharray': ok ? null : '8 6' }));
    const [cx, cy] = regionCenter(reg);
    const t = sv('text', { x: cx, y: cy, 'text-anchor': 'middle', class: 'region-label', 'font-size': 22, 'stroke-width': 4 }); t.textContent = reg.name_he;
    const t2 = sv('text', { x: cx, y: cy + 22, 'text-anchor': 'middle', class: 'region-label', 'font-size': 14, 'stroke-width': 3, direction: 'ltr' }); t2.textContent = reg.name_en + (ok ? '' : ' (טרם אומת)');
    g.append(t, t2);
  }

  // ===== פקדים =====
  const search = h('input', { type: 'search', placeholder: 'חפש מקום או סוג פעילות', 'aria-label': 'חיפוש במפה' });
  const results = h('div', { class: 'map-results', hidden: true });
  const regionSel = h('select', { 'aria-label': 'מעבר לאזור', onchange: (e) => { const reg = REGIONS.find((x) => x.key === e.target.value); if (reg) fitRegion(reg); e.target.value = ''; } },
    h('option', { value: '' }, 'עבור לאזור…'), REGIONS.map((x) => h('option', { value: x.key }, `${x.name_he} · ${x.name_en}`)));
  const top = h('div', { class: 'map-top' }, h('div', { class: 'row' }, h('div', { class: 'grow' }, search)), h('div', { class: 'row' }, h('div', { class: 'grow' }, regionSel),
    h('button', { class: 'iconbtn', onclick: () => { vb = null; fit(); } , 'aria-label': 'מפה מלאה' }, '⤢ מלאה')), results);
  const hereBtn = h('button', { class: 'iconbtn', 'aria-label': 'אני כאן', onclick: () => { mode = mode === 'here' ? null : 'here'; hereBtn.classList.toggle('on', mode === 'here'); if (mode) toast('לחץ על המפה במקום שבו הדמות שלך נמצאת'); } }, '◉ אני כאן');
  const side = h('div', { class: 'map-side' },
    h('button', { class: 'iconbtn', onclick: () => layersSheet() }, '☰ שכבות'),
    hereBtn,
    s.here ? h('button', { class: 'iconbtn', onclick: () => nearbySheet() }, '⌁ קרוב אליי') : null,
    h('div', { class: 'row' }, h('button', { class: 'iconbtn', 'aria-label': 'התקרב', onclick: () => zoomBy(0.6) }, '+'), h('button', { class: 'iconbtn', 'aria-label': 'התרחק', onclick: () => zoomBy(1.6) }, '−')));
  const places = S.data.entities.place || [];
  const exactN = places.filter((p) => p.x != null).length;
  const note = h('div', { class: 'map-note' }, `מפה סכמטית (לא בקנה מידה) · ${exactN} נקודות מדויקות · ${places.length - exactN} במיקום משוער · `, h('a', { href: '#/settings' }, 'כיסוי'));
  wrap.append(svg, top, side, note);
  view.append(wrap);

  // ===== תצוגה =====
  const size = () => wrap.getBoundingClientRect();
  function apply() {
    const { width, height } = size();
    vb.h = vb.w * (height / Math.max(1, width));
    svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    drawMarks();
  }
  function fit() {
    const { width, height } = size();
    const aspect = height / Math.max(1, width);
    const w = Math.max(MAP_SIZE * 1.02, (MAP_SIZE * 1.02) / aspect);
    vb = { x: MAP_SIZE / 2 - w / 2, y: 0, w, h: 0 };
    vb.y = MAP_SIZE / 2 - (w * aspect) / 2;
    apply();
  }
  function centerOn(x, y, w = 260) { const { width, height } = size(); vb = { x: x - w / 2, y: y - (w * height / width) / 2, w, h: 0 }; apply(); }
  function fitRegion(reg) { const xs = reg.poly.map((p) => p[0]), ys = reg.poly.map((p) => p[1]); const w = Math.max(...xs) - Math.min(...xs) + 120; centerOn((Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2, Math.max(w, 280)); }
  function zoomBy(f, cx, cy) {
    if (cx == null) { cx = vb.x + vb.w / 2; cy = vb.y + vb.h / 2; }
    const nw = Math.min(2400, Math.max(60, vb.w * f)); const k = nw / vb.w;
    vb.x = cx - (cx - vb.x) * k; vb.y = cy - (cy - vb.y) * k; vb.w = nw; apply();
  }
  const toMap = (cx, cy) => { const b = size(); return { x: vb.x + ((cx - b.left) / b.width) * vb.w, y: vb.y + ((cy - b.top) / b.height) * vb.h }; };
  const pxToMap = () => vb.w / size().width;

  // ===== סמנים =====
  let hitList = [];
  function visiblePlaces() {
    const layersOn = new Set(st().layers || Object.keys(LAYERS)); const filter = st().mapFilter || 'all';
    return places.filter((p) => layersOn.has(p.kind)).filter((p) => {
      if (filter === 'unvisited') return !isMarked(p.id, 'visited');
      if (filter === 'uncollected') return itemsLeft(p, S.marks) > 0 || moneyOfPlace(S.data, p).some((m) => m.one_time && !moneyCollected(S.data, S.marks, m));
      return true;
    });
  }
  function drawMarks() {
    const k = pxToMap();
    marks.replaceChildren(); hitList = [];
    const approxByRegion = new Map();
    for (const p of visiblePlaces()) {
      const xy = placeXY(S.data, p); if (!xy) continue;
      let { x, y } = xy;
      if (!xy.exact) {
        const n = approxByRegion.get(p.region) || 0; approxByRegion.set(p.region, n + 1);
        if (n === 0) marks.append(sv('circle', { cx: x, cy: y, r: xy.r, fill: 'rgba(255,210,74,.07)', stroke: '#ffd24a', 'stroke-dasharray': `${6 * k} ${5 * k}`, 'stroke-width': 1.6 * k }));
        const a = n * 2.4; x += Math.cos(a) * Math.min(48, 14 + n * 9); y += Math.sin(a) * Math.min(48, 14 + n * 9);
      } else if (p.area_r) marks.append(sv('circle', { cx: x, cy: y, r: p.area_r, fill: 'rgba(255,255,255,.06)', stroke: '#fff', 'stroke-dasharray': `${5 * k} ${4 * k}`, 'stroke-width': 1.2 * k }));
      const L = LAYERS[p.kind] || LAYERS.special;
      const done = isMarked(p.id, 'visited');
      const gEl = sv('g', { class: 'mk', 'data-id': p.id, opacity: done ? 0.55 : 1 });
      gEl.append(sv('circle', { cx: x, cy: y, r: 13 * k, fill: L.color, stroke: xy.exact ? '#fff' : '#ffd24a', 'stroke-width': 2.4 * k, 'stroke-dasharray': xy.exact ? null : `${3 * k} ${2 * k}` }));
      const t = sv('text', { x, y: y + 4.6 * k, 'text-anchor': 'middle', 'font-size': 13 * k, fill: '#111' }); t.textContent = L.sym; gEl.append(t);
      if (isMarked(p.id, 'favorite')) { const st2 = sv('text', { x: x + 12 * k, y: y - 10 * k, 'font-size': 12 * k, fill: '#ffd24a' }); st2.textContent = '★'; gEl.append(st2); }
      marks.append(gEl);
      hitList.push({ type: 'place', id: p.id, x, y });
    }
    for (const pin of S.me.pins || []) {
      const gp = sv('g', { class: 'mk' });
      gp.append(sv('path', { d: `M${pin.x} ${pin.y} l${-9 * k} ${-18 * k} a${10 * k} ${10 * k} 0 1 1 ${18 * k} 0 z`, fill: '#fff', stroke: '#111', 'stroke-width': 1.5 * k }));
      marks.append(gp); hitList.push({ type: 'pin', id: pin.id, x: pin.x, y: pin.y - 14 * k });
    }
    if (st().here) {
      const { x, y } = st().here;
      marks.append(sv('circle', { cx: x, cy: y, r: 22 * k, fill: 'rgba(90,168,255,.25)' }), sv('circle', { cx: x, cy: y, r: 9 * k, fill: '#5aa8ff', stroke: '#fff', 'stroke-width': 3 * k }));
    }
  }

  // ===== מחוות: גרירה, צביטה, גלגלת, הקשה =====
  const ptrs = new Map(); let gesture = null;
  svg.addEventListener('pointerdown', (e) => {
    svg.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) gesture = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: vb.x, vy: vb.y, moved: 0, t: Date.now() };
    else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; gesture = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), w: vb.w, mid: toMap((a.x + b.x) / 2, (a.y + b.y) / 2), moved: 99 }; }
  });
  svg.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId) || !gesture) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture.kind === 'pan' && ptrs.size === 1) {
      const k = pxToMap(); const dx = e.clientX - gesture.sx, dy = e.clientY - gesture.sy;
      gesture.moved = Math.max(gesture.moved, Math.hypot(dx, dy));
      vb.x = gesture.vx - dx * k; vb.y = gesture.vy - dy * k; apply();
    } else if (gesture.kind === 'pinch' && ptrs.size === 2) {
      const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
      const nw = Math.min(2400, Math.max(60, gesture.w * (gesture.d / Math.max(1, d)))); const kk = nw / vb.w;
      vb.x = gesture.mid.x - (gesture.mid.x - vb.x) * kk; vb.y = gesture.mid.y - (gesture.mid.y - vb.y) * kk; vb.w = nw; apply();
    }
  });
  const end = (e) => {
    const g0 = gesture; ptrs.delete(e.pointerId);
    if (ptrs.size === 0) { gesture = null; if (g0?.kind === 'pan' && g0.moved < 8 && Date.now() - g0.t < 600) tap(e.clientX, e.clientY); }
    else if (ptrs.size === 1) { const [p] = [...ptrs.values()]; gesture = { kind: 'pan', sx: p.x, sy: p.y, vx: vb.x, vy: vb.y, moved: 99, t: 0 }; }
  };
  svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  svg.addEventListener('wheel', (e) => { e.preventDefault(); const p = toMap(e.clientX, e.clientY); zoomBy(e.deltaY > 0 ? 1.15 : 0.87, p.x, p.y); }, { passive: false });
  let lastTap = { t: 0, x: 0, y: 0 };
  function tap(cx, cy) {
    const p = toMap(cx, cy);
    // הקשה כפולה באותו מקום = זום פנימה
    if (Date.now() - lastTap.t < 280 && Math.hypot(cx - lastTap.x, cy - lastTap.y) < 30) { zoomBy(0.5, p.x, p.y); lastTap.t = 0; return; }
    lastTap = { t: Date.now(), x: cx, y: cy };
    if (mode === 'here') {
      mode = null; hereBtn.classList.remove('on');
      saveState({ here: { x: Math.round(p.x), y: Math.round(p.y) } }); drawMarks(); nearbySheet(); return;
    }
    const k = pxToMap();
    const hits = hitList.filter((m) => Math.hypot(m.x - p.x, m.y - p.y) < 22 * k);
    if (hits.some((x) => x.type === 'pin') && !hits.some((x) => x.type === 'place')) return pinSheet(hits.find((x) => x.type === 'pin').id);
    const ids = [...new Set(hits.filter((x) => x.type === 'place').map((x) => x.id))];
    if (ids.length) return placeSheet(ids);
    emptySheet(p);
  }

  // ===== חיפוש =====
  search.addEventListener('input', () => {
    const q = norm(search.value); results.replaceChildren();
    if (!q) { results.hidden = true; return; }
    const layerHits = Object.entries(LAYERS).filter(([, L]) => norm(L.he).includes(q));
    const regs = REGIONS.filter((x) => norm(x.name_he).includes(q) || norm(x.name_en).includes(q));
    const pls = places.filter((p) => norm([p.name_he, p.name_en, p.what_he, LAYERS[p.kind]?.he, ...(p.items || []).map((i) => i.title_he)].join(' ')).includes(q)).slice(0, 20);
    for (const reg of regs) results.append(h('button', { onclick: () => { results.hidden = true; search.value = ''; fitRegion(reg); } }, '▣ ', reg.name_he, h('span', { class: 'en' }, ` · ${reg.name_en}`)));
    for (const [key, L] of layerHits) results.append(h('button', { onclick: () => { results.hidden = true; search.value = ''; saveState({ layers: [key] }); toast(`מוצגת רק השכבה: ${L.he}`); } }, `${L.sym} הצג רק ${L.he}`));
    for (const p of pls) results.append(h('button', { onclick: () => { results.hidden = true; search.value = ''; focusPlace(p.id); } }, `${(LAYERS[p.kind] || LAYERS.special).sym} `, p.name_he || p.name_en, p.name_en && p.name_he ? h('span', { class: 'en' }, ` · ${p.name_en}`) : null));
    if (!results.childElementCount) results.append(h('div', { class: 'small muted', style: { padding: '12px' } }, 'לא נמצא מקום מאומת בשם הזה.'));
    results.hidden = false;
  });

  function focusPlace(id) {
    const p = places.find((x) => x.id === id); const xy = placeXY(S.data, p); if (!xy) return;
    centerOn(xy.x, xy.y, xy.exact ? 220 : 380); placeSheet([id]);
  }

  // ===== גיליונות =====
  function placeSheet(ids) {
    liveSheet(() => h('div', null,
      ids.length > 1 ? h('div', null, h('h2', null, `יש כאן ${ids.length} דברים`), h('p', { class: 'small muted' }, 'כל מה שנמצא בנקודה הזאת:')) : null,
      ids.map((id) => placeCard(places.find((x) => x.id === id)))));
  }
  function emptySheet(p) {
    const reg = REGIONS.find((x) => pointInPoly([p.x, p.y], x.poly));
    const noteIn = h('textarea', { placeholder: 'הערה לעצמי (למשל: ״חנות נשק בפינה״)', 'aria-label': 'הערה לסיכה' });
    liveSheet(() => h('div', null,
      h('h2', null, 'מה יש כאן?'),
      reg ? h('div', { class: 'small muted' }, `${reg.name_he} · ${reg.name_en}`) : null,
      h('p', null, 'אין כרגע מידע מאומת על הנקודה הזאת.'),
      noteIn,
      h('div', { class: 'btns' }, h('button', { class: 'btn primary', onclick: async () => { await addPin(Math.round(p.x), Math.round(p.y), noteIn.value.trim()); closeSheet(); toast('הסיכה נשמרה'); } }, '📍 שמור כאן סיכה אישית'))));
  }
  function pinSheet(id) {
    const pin = (S.me.pins || []).find((x) => x.id === id); if (!pin) return;
    liveSheet(() => h('div', null, h('h2', null, '📍 הסיכה שלי'), h('p', null, pin.note || 'בלי הערה'), h('div', { class: 'tiny dim' }, `נשמרה ${fmtDate(pin.created_at, true)}`),
      h('div', { class: 'btns' }, h('button', { class: 'btn secondary', onclick: async () => { await delPin(id); closeSheet(); } }, 'מחק סיכה'))));
  }
  function nearbySheet() {
    liveSheet(() => {
      const list = nearby(S.data, st().here, { limit: 15 });
      return h('div', null, h('h2', null, 'קרוב לנקודה שסימנתי'),
        h('p', { class: 'small muted' }, 'המרחק מחושב על מפת המשחק מהנקודה שסימנת ידנית (לא לפי ה־GPS של הטלפון).'),
        !list.length ? h('p', { class: 'muted' }, 'אין עדיין נקודות מאומתות על המפה.') : null,
        h('div', { class: 'list' }, list.map((n) => h('button', { class: 'item', onclick: () => { closeSheet(); focusPlace(n.place.id); } },
          h('div', { class: 't' }, `${(LAYERS[n.place.kind] || LAYERS.special).sym} `, n.place.name_he || n.place.name_en),
          h('div', { class: 'small muted' }, n.exact ? `כ־${Math.round(n.d)} יחידות מפה` : 'מיקום משוער — רק האזור ידוע')))));
    });
  }
  function layersSheet() {
    liveSheet(() => {
      const on = new Set(st().layers || Object.keys(LAYERS));
      const f = st().mapFilter || 'all';
      return h('div', null, h('h2', null, 'שכבות ומקרא'),
        Object.entries(LAYERS).map(([k, L]) => {
          const n = places.filter((p) => p.kind === k).length;
          return h('label', { class: 'toggle' }, h('span', { class: 'row' }, h('span', { class: 'dot', style: { background: L.color } }), `${L.sym}  ${L.he}`, h('span', { class: 'dim small' }, n ? `(${n})` : '(אין עדיין מידע)')),
            h('input', { type: 'checkbox', checked: on.has(k), onchange: (e) => { const set = new Set(st().layers || Object.keys(LAYERS)); e.target.checked ? set.add(k) : set.delete(k); saveState({ layers: [...set] }); } }));
        }),
        h('h3', null, 'סינון'),
        h('div', { class: 'chips' }, [['all', 'הכול'], ['unvisited', 'מקומות שטרם ביקרתי בהם'], ['uncollected', 'פריטים שעוד לא אספתי']].map(([k, t]) =>
          h('button', { class: 'chip', 'aria-pressed': String(f === k), onclick: () => saveState({ mapFilter: k }) }, t))),
        h('h3', null, 'מקרא'),
        h('div', { class: 'small' }, h('p', null, '● עיגול עם מסגרת לבנה — מיקום מדויק שסופק במקור.'), h('p', null, '◌ עיגול מקווקו צהוב — ידוע רק האזור הכללי (שטח משוער).'),
          h('p', null, 'סמן שקוף — ביקרת שם. ★ — במועדפים. 📍 — סיכה אישית. ● כחול — ״אני כאן״.'),
          h('p', null, 'אזור עם קו מקווקו — שמו עוד לא אומת מול העמוד הרשמי.')),
        h('div', { class: 'btns' }, h('button', { class: 'btn secondary', onclick: () => saveState({ layers: Object.keys(LAYERS), mapFilter: 'all' }) }, 'הצג את כל השכבות')));
    });
  }

  const onRefresh = () => { if (vb) drawMarks(); };
  window.addEventListener('gta6:refresh', onRefresh);
  const onResize = () => { if (vb) apply(); };
  window.addEventListener('resize', onResize);
  requestAnimationFrame(() => {
    if (vb) apply(); else fit();
    const focus = r.q.get('focus');
    if (focus) focusPlace(focus);
  });
  return () => { window.removeEventListener('gta6:refresh', onRefresh); window.removeEventListener('resize', onResize); };
}

// כרטיס ״מה יש כאן?״ — משמש גם ממסכים אחרים
export function placeCard(p) {
  if (!p) return null;
  const L = LAYERS[p.kind] || LAYERS.special;
  const reg = REGIONS.find((x) => x.key === p.region);
  const mission = byKey(S.data, 'mission', p.mission);
  const reqMission = byKey(S.data, 'mission', p.requires_mission);
  const moneys = moneyOfPlace(S.data, p);
  const collectibles = (p.items || []).filter((i) => i.collectible);
  const canCollect = collectibles.length || moneys.some((m) => m.one_time);
  const xy = placeXY(S.data, p);
  return h('div', { class: 'card', 'data-place': p.id, style: { marginTop: '10px' } },
    h('div', { class: 'row between' }, h('span', { class: 'kicker', style: { color: L.color } }, `${L.sym} ${L.he}`), verifyTag(p)),
    h('div', { class: 'title' }, p.name_he || p.name_en),
    p.name_en ? h('div', { class: 'en' }, p.name_en) : null,
    h('div', { class: 'small muted' }, reg ? `${reg.name_he} · ${reg.name_en}` : 'אזור לא ידוע', xy && !xy.exact ? ' · מיקום משוער (ידוע רק האזור)' : ''),
    p.what_he ? h('p', null, h('b', null, 'מה יש כאן: '), p.what_he) : null,
    (p.items || []).length ? h('div', null, h('b', null, 'מה נמצא במקום:'), h('div', { class: 'list', style: { marginTop: '6px' } }, p.items.map((i) => {
      const iid = `${p.id}#${i.key}`; const got = isMarked(p.id, 'collected') || isMarked(iid, 'collected');
      return h('div', { class: 'item' }, h('div', { class: 'row between' }, h('span', { class: 't' }, i.title_he || i.title_en), i.collectible ? h('button', { class: 'chip', 'aria-pressed': String(got), onclick: () => toggleMark(iid, 'collected') }, got ? '✓ נאסף' : 'נאסף?') : null),
        i.title_en && i.title_he ? h('div', { class: 'en small' }, i.title_en) : null, i.desc_he ? h('div', { class: 'small' }, i.desc_he) : null);
    }))) : null,
    h('dl', { class: 'kv' },
      p.how_to_get_he ? [h('dt', null, 'איך מגיעים'), h('dd', null, p.how_to_get_he)] : null,
      p.identify_he ? [h('dt', null, 'איך מזהים'), h('dd', null, p.identify_he)] : null,
      p.indoor_he ? [h('dt', null, 'בתוך מבנה'), h('dd', null, p.indoor_he)] : null,
      p.floor_he ? [h('dt', null, 'קומה'), h('dd', null, p.floor_he)] : null,
      p.time_he ? [h('dt', null, 'שעה במשחק'), h('dd', null, p.time_he)] : null,
      p.access_he || reqMission ? [h('dt', null, 'תנאי גישה'), h('dd', null, [p.access_he, reqMission ? `צריך לסיים קודם: ${reqMission.name_he || reqMission.name_en}` : null].filter(Boolean).join(' · '))] : null,
      p.cost != null ? [h('dt', null, 'עלות'), h('dd', null, h('span', { class: 'money' }, moneyRange(p.cost)))] : null,
      moneys.map((m) => [h('dt', null, 'תגמול'), h('dd', { 'data-money': m.id }, h('span', { class: 'money' }, moneyRange(m.reward_min, m.reward_max)), ` · ${m.name_he || m.name_en}`, m.one_time ? ' · חד־פעמי' : m.one_time === false ? ' · חוזר' : '', m.one_time && moneyCollected(S.data, S.marks, m) ? ' · ✓ כבר אספת' : '')]),
      !moneys.length && (p.reward_he || p.reward_money != null) ? [h('dt', null, 'תגמול'), h('dd', null, p.reward_he || h('span', { class: 'money' }, moneyRange(p.reward_money)))] : null,
      p.repeatable != null ? [h('dt', null, 'אפשר לחזור?'), h('dd', null, p.repeatable ? 'כן' : 'לא — חד־פעמי')] : null),
    h('div', { class: 'btns three' },
      h('button', { class: 'btn secondary', 'aria-pressed': String(isMarked(p.id, 'favorite')), onclick: () => toggleMark(p.id, 'favorite') }, isMarked(p.id, 'favorite') ? '★ במועדפים' : '☆ שמור למועדפים'),
      h('button', { class: 'btn secondary', 'aria-pressed': String(isMarked(p.id, 'visited')), onclick: () => toggleMark(p.id, 'visited') }, isMarked(p.id, 'visited') ? '✓ ביקרתי' : 'ביקרתי כאן'),
      canCollect ? h('button', { class: 'btn secondary', 'data-act': 'collect', 'aria-pressed': String(isMarked(p.id, 'collected')), onclick: () => toggleMark(p.id, 'collected') }, isMarked(p.id, 'collected') ? '✓ נאסף' : 'נאסף') : null),
    mission ? h('div', { class: 'btns' }, h('button', { class: 'btn ghost', onclick: () => go(`#/missions/${encodeURIComponent(mission.id)}`) }, `מדריך המשימה: ${mission.name_he || mission.name_en} ←`)) : null,
    p.guide_url ? h('div', null, h('a', { href: p.guide_url, target: '_blank', rel: 'noopener' }, 'מדריך מקושר ↗')) : null,
    sourcesBlock(p));
}
export { has };
