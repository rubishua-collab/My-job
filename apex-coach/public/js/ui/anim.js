// הדגמה מונפשת מקורית: דמות פרמטרית (קינמטיקה קדמית לפי זוויות מפרקים). אפשר לעצור, להאט, לגרור ולהדגיש שריר.
import { EX } from '../engine/exercises.js';

const LEN = { torso: 50, ua: 26, fa: 24, th: 36, sh: 36, neck: 16 };
const V = (deg, len) => { const r = (deg * Math.PI) / 180; return [Math.sin(r) * len, -Math.cos(r) * len]; };
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const subv = (a, b) => [a[0] - b[0], a[1] - b[1]];
const lerp = (a, b, t) => a + (b - a) * t;

// זוויות מוחלטות: 0 = למעלה, 90 = קדימה (ימינה), 180 = למטה, 270 = אחורה
const STAND = { t: 0, th: 180, sh: 180, ua: 180, fa: 180 };
const P = {
  squat: { anchor: 'ankle', at: [100, 178], A: { ...STAND, ua: 165, fa: 20 }, B: { t: 40, th: 95, sh: 200, ua: 150, fa: 30 } },
  hinge: { anchor: 'ankle', at: [100, 178], A: STAND, B: { t: 75, th: 165, sh: 185, ua: 180, fa: 180 } },
  deadlift: { anchor: 'ankle', at: [100, 178], A: { t: 60, th: 110, sh: 195, ua: 180, fa: 180 }, B: STAND },
  lunge: { anchor: 'ankle', at: [115, 178], A: { ...STAND, th2: 180, sh2: 180 }, B: { t: 5, th: 95, sh: 180, ua: 180, fa: 180, th2: 195, sh2: 265 }, two: true },
  legPress: { anchor: 'hip', at: [70, 140], A: { t: -55, th: 55, sh: 60, ua: 160, fa: 120 }, B: { t: -55, th: 15, sh: 140, ua: 160, fa: 120 }, prop: 'seatBack' },
  hipThrust: { anchor: 'shoulder', at: [60, 128], A: { t: -70, th: 60, sh: 172, ua: 120, fa: 100 }, B: { t: -90, th: 92, sh: 180, ua: 115, fa: 95 }, prop: 'benchLeft' },
  bridge: { anchor: 'shoulder', at: [55, 168], A: { t: -80, th: 50, sh: 165, ua: 100, fa: 95 }, B: { t: -100, th: 75, sh: 178, ua: 100, fa: 95 } },
  bench: { anchor: 'shoulder', at: [78, 122], A: { t: -90, th: 120, sh: 180, ua: 0, fa: 0 }, B: { t: -90, th: 120, sh: 180, ua: 172, fa: 8 }, prop: 'bench' },
  incline: { anchor: 'hip', at: [112, 138], A: { t: -35, th: 95, sh: 180, ua: 0, fa: 0 }, B: { t: -35, th: 95, sh: 180, ua: 168, fa: 5 }, prop: 'incline' },
  seatedPress: { anchor: 'hip', at: [90, 138], A: { t: -8, th: 90, sh: 180, ua: 225, fa: 90 }, B: { t: -8, th: 90, sh: 180, ua: 92, fa: 90 }, prop: 'seat' },
  pushup: { anchor: 'ankle', at: [38, 176], A: { t: 78, th: 258, sh: 258, ua: 180, fa: 180 }, B: { t: 88, th: 268, sh: 268, ua: 225, fa: 155 } },
  ohp: { anchor: 'ankle', at: [100, 178], A: { ...STAND, ua: 150, fa: 0 }, B: { ...STAND, ua: 2, fa: 2 } },
  pulldown: { anchor: 'hip', at: [92, 142], A: { t: -5, th: 90, sh: 180, ua: 8, fa: 8 }, B: { t: -12, th: 90, sh: 180, ua: 165, fa: 25 }, prop: 'seat', bar: true },
  pullup: { anchor: 'hand', at: [100, 24], A: { fa: 0, ua: 0, t: 0, th: 172, sh: 200 }, B: { fa: 18, ua: 205, t: 5, th: 165, sh: 205 }, prop: 'bar' },
  row: { anchor: 'ankle', at: [100, 178], A: { t: 70, th: 165, sh: 185, ua: 180, fa: 180 }, B: { t: 70, th: 165, sh: 185, ua: 245, fa: 180 } },
  seatedRow: { anchor: 'hip', at: [75, 150], A: { t: 10, th: 80, sh: 100, ua: 92, fa: 92 }, B: { t: -2, th: 80, sh: 100, ua: 215, fa: 95 } },
  curl: { anchor: 'ankle', at: [100, 178], A: STAND, B: { ...STAND, ua: 172, fa: 18 } },
  pushdown: { anchor: 'ankle', at: [100, 178], A: { ...STAND, t: 6, ua: 172, fa: 85 }, B: { ...STAND, t: 6, ua: 176, fa: 176 } },
  overheadExt: { anchor: 'ankle', at: [100, 178], A: { ...STAND, ua: 8, fa: 200 }, B: { ...STAND, ua: 8, fa: 6 } },
  skull: { anchor: 'shoulder', at: [78, 122], A: { t: -90, th: 120, sh: 180, ua: 345, fa: 345 }, B: { t: -90, th: 120, sh: 180, ua: 345, fa: 245 }, prop: 'bench' },
  fly: { anchor: 'shoulder', at: [78, 122], A: { t: -90, th: 120, sh: 180, ua: 0, fa: 5 }, B: { t: -90, th: 120, sh: 180, ua: 160, fa: 140 }, prop: 'bench' },
  dip: { anchor: 'hand', at: [112, 96], A: { fa: 180, ua: 180, t: 8, th: 190, sh: 210 }, B: { fa: 165, ua: 245, t: 18, th: 195, sh: 215 }, prop: 'bars' },
  legExt: { anchor: 'hip', at: [88, 132], A: { t: -6, th: 90, sh: 182, ua: 172, fa: 172 }, B: { t: -6, th: 90, sh: 96, ua: 172, fa: 172 }, prop: 'seat' },
  legCurl: { anchor: 'hip', at: [100, 128], A: { t: -90, th: 90, sh: 90, ua: 250, fa: 270 }, B: { t: -90, th: 90, sh: 5, ua: 250, fa: 270 }, prop: 'benchLow' },
  calf: { anchor: 'ankle', at: [100, 178], A: STAND, B: STAND, rise: 10 },
  plank: { anchor: 'ankle', at: [36, 176], A: { t: 76, th: 256, sh: 256, ua: 180, fa: 90 }, B: { t: 77, th: 257, sh: 257, ua: 181, fa: 90 } },
  deadBug: { anchor: 'shoulder', at: [70, 166], A: { t: -90, th: 0, sh: 90, ua: 0, fa: 0, th2: 0, sh2: 90 }, B: { t: -90, th: 70, sh: 78, ua: 300, fa: 300, th2: 0, sh2: 90 }, two: true },
  crunch: { anchor: 'ankle', at: [55, 178], A: { t: 8, th: 180, sh: 270, ua: 30, fa: 200 }, B: { t: 100, th: 175, sh: 270, ua: 110, fa: 280 } },
  kneeRaise: { anchor: 'hand', at: [100, 24], A: { fa: 0, ua: 0, t: 0, th: 180, sh: 185 }, B: { fa: 0, ua: 0, t: -8, th: 80, sh: 175 }, prop: 'bar' },
  pallof: { anchor: 'ankle', at: [100, 178], A: { ...STAND, ua: 165, fa: 50 }, B: { ...STAND, ua: 92, fa: 90 } },
  facePull: { anchor: 'ankle', at: [100, 178], A: { ...STAND, t: -4, ua: 95, fa: 92 }, B: { ...STAND, t: -4, ua: 255, fa: 40 } },
  rearFly: { anchor: 'ankle', at: [100, 178], A: { t: 70, th: 165, sh: 185, ua: 180, fa: 175 }, B: { t: 70, th: 165, sh: 185, ua: 262, fa: 255 } },
  lateralFront: { anchor: 'ankle', at: [100, 178], A: { ...STAND, ua: 172, fa: 175 }, B: { ...STAND, ua: 92, fa: 98 }, front: true },
};
export const ANIM_PATTERNS = Object.keys(P);

function solve(pt, k) {
  const at = pt.at; const j = {};
  if (pt.anchor === 'ankle') { j.a = [at[0], at[1] - (k.rise || 0)]; j.k = subv(j.a, V(k.sh, LEN.sh)); j.h = subv(j.k, V(k.th, LEN.th)); j.s = add(j.h, V(k.t, LEN.torso)); }
  else if (pt.anchor === 'hip') { j.h = at; j.s = add(j.h, V(k.t, LEN.torso)); j.k = add(j.h, V(k.th, LEN.th)); j.a = add(j.k, V(k.sh, LEN.sh)); }
  else if (pt.anchor === 'shoulder') { j.s = at; j.h = subv(j.s, V(k.t, LEN.torso)); j.k = add(j.h, V(k.th, LEN.th)); j.a = add(j.k, V(k.sh, LEN.sh)); }
  else if (pt.anchor === 'hand') { j.w = at; j.e = subv(j.w, V(k.fa, LEN.fa)); j.s = subv(j.e, V(k.ua, LEN.ua)); j.h = subv(j.s, V(k.t, LEN.torso)); j.k = add(j.h, V(k.th, LEN.th)); j.a = add(j.k, V(k.sh, LEN.sh)); }
  if (!j.e) { j.e = add(j.s, V(k.ua, LEN.ua)); j.w = add(j.e, V(k.fa, LEN.fa)); }
  j.head = add(j.s, V(k.t, LEN.neck));
  if (k.th2 != null) { j.k2 = add(j.h, V(k.th2, LEN.th)); j.a2 = add(j.k2, V(k.sh2, LEN.sh)); }
  if (pt.anchor === 'ankle' && k.th2 != null) { // רגל קדמית מעוגנת; רגל אחורית יוצאת מהאגן
    j.k2 = add(j.h, V(k.th2, LEN.th)); j.a2 = add(j.k2, V(k.sh2, LEN.sh));
  }
  return j;
}
function poseAt(pt, t) {
  const k = {}; for (const key of new Set([...Object.keys(pt.A), ...Object.keys(pt.B)])) k[key] = lerp(pt.A[key] ?? pt.B[key], pt.B[key] ?? pt.A[key], t);
  if (pt.rise) k.rise = pt.rise * t;
  return k;
}

const seg = (a, b, cls, w) => `<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" class="${cls}" stroke-width="${w}" stroke-linecap="round"/>`;
const mid = (a, b, f) => [lerp(a[0], b[0], f), lerp(a[1], b[1], f)];

function draw(pt, t, ex, hi) {
  const j = solve(pt, poseAt(pt, t));
  const prim = hi ? ex.primary : null; const sec = hi ? ex.secondary : [];
  const cls = (m) => (m === prim ? 'mHi' : sec.includes(m) ? 'mSec' : 'limb');
  const parts = [];
  // אביזרים קבועים
  const prop = pt.prop;
  if (prop === 'bench') parts.push('<rect x="50" y="128" width="100" height="8" rx="3" class="prop"/><rect x="62" y="136" width="6" height="42" class="prop"/><rect x="132" y="136" width="6" height="42" class="prop"/>');
  if (prop === 'benchLow') parts.push('<rect x="40" y="134" width="120" height="8" rx="3" class="prop"/><rect x="52" y="142" width="6" height="36" class="prop"/><rect x="142" y="142" width="6" height="36" class="prop"/>');
  if (prop === 'benchLeft') parts.push('<rect x="20" y="134" width="50" height="8" rx="3" class="prop"/><rect x="30" y="142" width="6" height="36" class="prop"/>');
  if (prop === 'incline') parts.push('<line x1="118" y1="146" x2="80" y2="92" class="prop" stroke-width="8" stroke-linecap="round"/><rect x="95" y="144" width="40" height="7" rx="3" class="prop"/><rect x="110" y="151" width="6" height="27" class="prop"/>');
  if (prop === 'seat' || prop === 'seatBack') parts.push('<rect x="70" y="144" width="44" height="7" rx="3" class="prop"/><rect x="88" y="151" width="6" height="27" class="prop"/>' + (prop === 'seatBack' ? '<line x1="66" y1="148" x2="38" y2="110" class="prop" stroke-width="7" stroke-linecap="round"/>' : ''));
  if (prop === 'bar') parts.push('<line x1="50" y1="24" x2="150" y2="24" class="prop" stroke-width="5" stroke-linecap="round"/>');
  if (prop === 'bars') parts.push('<line x1="85" y1="100" x2="150" y2="100" class="prop" stroke-width="5" stroke-linecap="round"/><rect x="140" y="100" width="5" height="78" class="prop"/>');
  parts.push('<line x1="10" y1="180" x2="190" y2="180" class="ground" stroke-width="2"/>');
  const front = pt.front;
  if (front) {
    const off = 14, hoff = 8;
    const sL = [j.s[0] - off, j.s[1]], sR = [j.s[0] + off, j.s[1]];
    const hL = [j.h[0] - hoff, j.h[1]], hR = [j.h[0] + hoff, j.h[1]];
    const k = poseAt(pt, t);
    const eR = add(sR, V(180 - (180 - k.ua), LEN.ua)); const wR = add(eR, V(k.fa, LEN.fa));
    const eL = add(sL, V(360 - k.ua, LEN.ua)); const wL = add(eL, V(360 - k.fa, LEN.fa));
    parts.push(seg(hL, [hL[0], hL[1] + 36], cls('quads'), 9), seg([hL[0], hL[1] + 36], [hL[0], 178], cls('calves'), 8));
    parts.push(seg(hR, [hR[0], hR[1] + 36], cls('quads'), 9), seg([hR[0], hR[1] + 36], [hR[0], 178], cls('calves'), 8));
    parts.push(seg(sL, hL, 'limb', 12), seg(sR, hR, 'limb', 12), seg(sL, sR, cls('chest'), 10));
    parts.push(seg(sR, eR, cls('triceps') === 'limb' ? cls('biceps') : cls('triceps'), 8), seg(eR, wR, 'limb', 7), seg(sL, eL, cls('biceps'), 8), seg(eL, wL, 'limb', 7));
    for (const s of [sL, sR]) if (prim === 'shoulders' || sec.includes('shoulders')) parts.push(`<circle cx="${s[0]}" cy="${s[1]}" r="7" class="${cls('shoulders')}F"/>`);
    parts.push(`<circle cx="${j.head[0]}" cy="${j.head[1] - 6}" r="10" class="head"/>`);
    parts.push(tool(ex, wR), tool(ex, wL));
    return parts.join('');
  }
  if (j.k2) parts.push(seg(j.h, j.k2, cls('quads') === 'limb' ? cls('hamstrings') : cls('quads'), 10), seg(j.k2, j.a2, cls('calves'), 8));
  // גו: חלק עליון (חזה/גב), חלק תחתון (ליבה)
  const up = mid(j.s, j.h, 0.45);
  parts.push(seg(j.s, j.h, prim === 'back' ? 'mHi' : sec.includes('back') ? 'mSec' : 'limb', 14));
  if (prim === 'chest' || sec.includes('chest')) parts.push(seg(j.s, up, cls('chest'), 14));
  if (prim === 'core' || sec.includes('core')) parts.push(seg(up, j.h, cls('core'), 14));
  const legCls = ['quads', 'hamstrings'].includes(prim) ? 'mHi' : (sec.includes('quads') || sec.includes('hamstrings')) ? 'mSec' : 'limb';
  parts.push(seg(j.h, j.k, legCls, 11), seg(j.k, j.a, cls('calves'), 9));
  parts.push(seg(j.a, add(j.a, [10, 0]), 'limb', 6));
  if (prim === 'glutes' || sec.includes('glutes')) parts.push(`<circle cx="${j.h[0]}" cy="${j.h[1]}" r="9" class="${cls('glutes')}F"/>`);
  const armCls = ['biceps', 'triceps'].includes(prim) ? 'mHi' : (sec.includes('biceps') || sec.includes('triceps')) ? 'mSec' : 'limb';
  parts.push(seg(j.s, j.e, armCls, 9), seg(j.e, j.w, 'limb', 7));
  if (prim === 'shoulders' || sec.includes('shoulders')) parts.push(`<circle cx="${j.s[0]}" cy="${j.s[1]}" r="8" class="${cls('shoulders')}F"/>`);
  parts.push(`<circle cx="${j.head[0]}" cy="${j.head[1]}" r="10" class="head"/>`);
  if (pt.bar) parts.push(`<line x1="${j.w[0] - 20}" y1="${j.w[1]}" x2="${j.w[0] + 20}" y2="${j.w[1]}" class="prop" stroke-width="4" stroke-linecap="round"/>`);
  parts.push(tool(ex, j.w));
  return parts.join('');
}
function tool(ex, w) {
  if (['perHand', 'singleDB'].includes(ex.load)) return `<rect x="${w[0] - 9}" y="${w[1] - 3}" width="18" height="6" rx="2" class="tool"/><rect x="${w[0] - 11}" y="${w[1] - 6}" width="5" height="12" rx="1" class="tool"/><rect x="${w[0] + 6}" y="${w[1] - 6}" width="5" height="12" rx="1" class="tool"/>`;
  if (ex.load === 'barbell') return `<circle cx="${w[0]}" cy="${w[1]}" r="11" class="tool"/><circle cx="${w[0]}" cy="${w[1]}" r="3" class="toolIn"/>`;
  if (['machine', 'cable', 'band', 'assisted'].includes(ex.load) && !['pullup', 'dip'].includes(ex.anim)) return `<circle cx="${w[0]}" cy="${w[1]}" r="4" class="tool"/>`;
  return '';
}

// רכיב הדגמה: מחזיר HTML ומחבר שליטה (הפעלה/עצירה, מהירות, גרירה, הדגשת שריר)
export function demoHTML(exId) {
  return `<div class="demo" data-demo="${exId}">
    <svg viewBox="0 0 200 190" role="img" aria-label="הדגמת ${EX[exId].he}"><g class="fig"></g></svg>
    <div class="demoCtl">
      <button class="btn sm" data-dact="play" aria-label="עצור או הפעל">⏸</button>
      <input type="range" min="0" max="100" value="0" data-dact="scrub" aria-label="נקודה בתנועה">
      <button class="btn sm" data-dact="speed" aria-label="מהירות">1×</button>
      <button class="btn sm on" data-dact="hi" aria-label="הדגשת השריר העיקרי">שריר</button>
    </div></div>`;
}
const running = new Set();
export function mountDemos(root) {
  root.querySelectorAll('[data-demo]').forEach((el) => {
    if (el._m) return; el._m = true;
    const ex = EX[el.dataset.demo]; const pt = P[ex.anim] || P.squat;
    const g = el.querySelector('.fig'); const sc = el.querySelector('[data-dact=scrub]');
    const st = { phase: 0, playing: true, speed: 1, hi: true, last: performance.now() };
    const render = () => { const t = (1 - Math.cos(st.phase * 2 * Math.PI)) / 2; g.innerHTML = draw(pt, t, ex, st.hi); };
    const loop = (now) => {
      if (!document.body.contains(el)) { running.delete(el); return; }
      const dt = (now - st.last) / 1000; st.last = now;
      if (st.playing) { st.phase = (st.phase + dt * st.speed / 3) % 1; sc.value = Math.round(st.phase * 100); render(); }
      requestAnimationFrame(loop);
    };
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-dact]'); if (!b) return;
      const a = b.dataset.dact;
      if (a === 'play') { st.playing = !st.playing; b.textContent = st.playing ? '⏸' : '▶'; st.last = performance.now(); }
      if (a === 'speed') { st.speed = st.speed === 1 ? 0.5 : st.speed === 0.5 ? 0.25 : 1; b.textContent = st.speed + '×'; }
      if (a === 'hi') { st.hi = !st.hi; b.classList.toggle('on', st.hi); render(); }
    });
    sc.addEventListener('input', () => { st.playing = false; el.querySelector('[data-dact=play]').textContent = '▶'; st.phase = sc.value / 100; render(); });
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { st.playing = false; el.querySelector('[data-dact=play]').textContent = '▶'; st.phase = 0.25; }
    render(); running.add(el); requestAnimationFrame(loop);
  });
}
