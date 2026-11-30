// מודל יחסים לספק ההדגמה בלבד (לא בשימוש עם פיד מסחרי). מחשב יחסים סבירים מתוך דירוג, תוצאה וזמן.
const MARGIN = 0.06;
const fac = [1]; for (let i = 1; i < 25; i++) fac[i] = fac[i - 1] * i;
const pois = (l, k) => Math.exp(-l) * l ** k / fac[k];
const Phi = (x) => 0.5 * (1 + erf(x / Math.SQRT2));
function erf(x) { const s = Math.sign(x); x = Math.abs(x); const t = 1 / (1 + 0.3275911 * x); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return s * y; }
const logistic = (x) => 1 / (1 + Math.exp(-x));

export function toOdds(p, noise = 0) {
  if (!(p > 0.012) || p > 0.985) return null;
  const o = 1 / (p * (1 + MARGIN)) * (1 + noise);
  return Math.max(1.01, Math.min(51, Math.round(o * 100) / 100));
}

function goalsMatrix(lh, la, sh, sa) {
  const out = [];
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) out.push({ h: sh + i, a: sa + j, p: pois(lh, i) * pois(la, j) });
  return out;
}

function remainingFrac(sport, clock, status) {
  if (status !== 'live') return 1;
  if (sport === 'soccer') return Math.max(0.01, (90 - Math.min(90, clock.minute || 0)) / 90);
  if (sport === 'ice_hockey') { const per = { P1: 0, P2: 1, P3: 2 }[clock.phase] ?? 2; return Math.max(0.01, (3 - per - 1 + (clock.remaining_sec ?? 1200) / 1200) / 3); }
  if (sport === 'basketball' || sport === 'american_football') {
    const q = { Q1: 0, Q2: 1, Q3: 2, Q4: 3, OT: 3 }[clock.phase] ?? 3;
    const qlen = sport === 'basketball' ? 720 : 900;
    return Math.max(0.01, (4 - q - 1 + (clock.remaining_sec ?? qlen) / qlen) / 4);
  }
  return 1;
}

// מחזיר רשימת שווקים בפורמט הפנימי של הפיד
export function buildMarkets(m, noise = () => 0) {
  const live = m.status === 'live';
  const H = m.home_he, A = m.away_he;
  const mk = [];
  const add = (key, name_he, grp, outs) => mk.push({ key, name_he, grp, status: 'active', outcomes: outs.map(([k, n, p]) => { const odds = toOdds(p, noise()); return { key: k, name_he: n, odds: odds ?? 1.01, active: odds != null }; }) });
  const s = m.score || { home: 0, away: 0 };
  const f = remainingFrac(m.sport, m.clock || {}, m.status);

  if (m.sport === 'soccer' || m.sport === 'ice_hockey') {
    const base = m.sport === 'soccer' ? 1.35 : 2.9;
    const d = (m.rh - m.ra) / 10;
    const lh = (base * Math.exp(0.28 * d) + (m.sport === 'soccer' ? 0.15 : 0.1)) * f;
    const la = base * Math.exp(-0.28 * d) * f;
    const G = goalsMatrix(lh, la, s.home, s.away);
    const P = (fn) => G.reduce((acc, x) => acc + (fn(x) ? x.p : 0), 0);
    const ph = P((x) => x.h > x.a), pd = P((x) => x.h === x.a), pa = P((x) => x.h < x.a);
    add('1x2', m.sport === 'soccer' ? 'תוצאת סיום (1X2)' : 'תוצאה בזמן חוקי (1X2)', 'main', [['1', H, ph], ['X', 'תיקו', pd], ['2', A, pa]]);
    if (m.sport === 'soccer') {
      for (const line of [1.5, 2.5, 3.5]) add(`ou:${line}`, `מעל/מתחת ${line} שערים`, line === 2.5 ? 'main' : 'goals', [['over', `מעל ${line}`, P((x) => x.h + x.a > line)], ['under', `מתחת ${line}`, P((x) => x.h + x.a < line)]]);
      add('dc', 'סיכוי כפול', 'more', [['1X', `${H} או תיקו`, ph + pd], ['12', `${H} או ${A}`, ph + pa], ['X2', `תיקו או ${A}`, pd + pa]]);
      if (live) {
        const n = s.home + s.away + 1, L = lh + la, pAny = 1 - Math.exp(-L);
        add(`next_goal:${n}`, `השער הבא (שער מס׳ ${n})`, 'main', [['1', `${H} תבקיע`, L ? (lh / L) * pAny : 0], ['none', 'אין שער נוסף', 1 - pAny], ['2', `${A} תבקיע`, L ? (la / L) * pAny : 0]]);
      }
      add('btts', 'שתי הקבוצות יבקיעו', 'goals', [['yes', 'כן', P((x) => x.h > 0 && x.a > 0)], ['no', 'לא', P((x) => !(x.h > 0 && x.a > 0))]]);
      if (!live) {
        const Gh = goalsMatrix(lh * 0.45, la * 0.45, 0, 0); const Q = (fn) => Gh.reduce((a2, x) => a2 + (fn(x) ? x.p : 0), 0);
        add('ht_1x2', 'מחצית ראשונה (1X2)', 'half', [['1', H, Q((x) => x.h > x.a)], ['X', 'תיקו', Q((x) => x.h === x.a)], ['2', A, Q((x) => x.h < x.a)]]);
      }
    } else {
      add('ou:5.5', 'מעל/מתחת 5.5 שערים', 'main', [['over', 'מעל 5.5', P((x) => x.h + x.a > 5.5)], ['under', 'מתחת 5.5', P((x) => x.h + x.a < 5.5)]]);
      add('ml_ot', 'מנצחת כולל הארכה ופנדלים', 'more', [['1', H, ph + pd / 2], ['2', A, pa + pd / 2]]);
    }
  } else if (m.sport === 'basketball' || m.sport === 'american_football') {
    const bb = m.sport === 'basketball';
    const meanMargin = (m.rh - m.ra) * (bb ? 0.8 : 0.6) + (bb ? 2.5 : 2);
    const sd = bb ? 12 : 13.5, meanTotal = m.total_line || (bb ? 220 : 45), sdT = bb ? 15 : 10;
    const cur = s.home - s.away, curT = s.home + s.away;
    const mu = cur + meanMargin * f, sig = sd * Math.sqrt(f);
    const pH = Phi(mu / sig);
    add('ml', 'מנצחת (כולל הארכה)', 'main', [['1', H, pH], ['2', A, 1 - pH]]);
    const line = m.spread_line ?? -(Math.round(meanMargin * 2) / 2 + 0.5);
    const pCover = Phi((mu + line) / sig);
    add(`spread:${line}`, `הנדיקפ ${line > 0 ? '+' : ''}${line}`, 'main', [['1', `${H} ${line > 0 ? '+' : ''}${line}`, pCover], ['2', `${A} ${-line > 0 ? '+' : ''}${-line}`, 1 - pCover]]);
    const tl = m.total_line_fixed ?? (Math.round(meanTotal) + 0.5);
    const muT = curT + meanTotal * f, sT = sdT * Math.sqrt(f);
    const pO = 1 - Phi((tl - muT) / sT);
    add(`total:${tl}`, `סה״כ נקודות ${tl}`, 'main', [['over', `מעל ${tl}`, pO], ['under', `מתחת ${tl}`, 1 - pO]]);
  } else if (m.sport === 'tennis') {
    const sets = m.score?.sets || [], games = m.score?.games || [0, 0];
    const setsDiff = (s.home || 0) - (s.away || 0);
    const x = (m.rh - m.ra) / 4 + (live ? 1.6 * setsDiff + 0.35 * ((games[0] || 0) - (games[1] || 0)) : 0);
    const p = logistic(x);
    add('ml', 'מנצח המשחק', 'main', [['1', H, p], ['2', A, 1 - p]]);
    if (!live || sets.length === 0) {
      const p1 = logistic((m.rh - m.ra) / 6 + (live ? 0.5 * ((games[0] || 0) - (games[1] || 0)) : 0));
      add('set1', 'מנצח מערכה 1', 'more', [['1', H, p1], ['2', A, 1 - p1]]);
    }
  }
  return mk;
}

// הכרעה לפי התוצאה הסופית
export function settleResults(m) {
  const s = m.score || { home: 0, away: 0 };
  const res = {};
  const w = (cond) => (cond ? 'won' : 'lost');
  for (const mk of m.marketKeys || []) {
    if (mk === '1x2') res[mk] = { 1: w(s.home > s.away), X: w(s.home === s.away), 2: w(s.home < s.away) };
    else if (mk === 'dc') res[mk] = { '1X': w(s.home >= s.away), 12: w(s.home !== s.away), X2: w(s.home <= s.away) };
    else if (mk === 'btts') res[mk] = { yes: w(s.home > 0 && s.away > 0), no: w(!(s.home > 0 && s.away > 0)) };
    else if (mk.startsWith('ou:')) { const l = Number(mk.slice(3)); res[mk] = { over: w(s.home + s.away > l), under: w(s.home + s.away < l) }; }
    else if (mk === 'ht_1x2') { const h = s.ht || { home: 0, away: 0 }; res[mk] = { 1: w(h.home > h.away), X: w(h.home === h.away), 2: w(h.home < h.away) }; }
    else if (mk === 'ml' || mk === 'ml_ot') res[mk] = { 1: w(s.home > s.away), 2: w(s.home < s.away) };
    else if (mk.startsWith('spread:')) { const l = Number(mk.slice(7)); const d = s.home + l - s.away; res[mk] = d === 0 ? { 1: 'void', 2: 'void' } : { 1: w(d > 0), 2: w(d < 0) }; }
    else if (mk.startsWith('total:')) { const l = Number(mk.slice(6)); res[mk] = { over: w(s.home + s.away > l), under: w(s.home + s.away < l) }; }
    else if (mk.startsWith('next_goal:')) { const n = Number(mk.slice(10)); if (s.home + s.away < n) res[mk] = { 1: 'lost', none: 'won', 2: 'lost' }; }
    else if (mk === 'set1') { const st = (s.sets || [])[0] || [0, 0]; res[mk] = { 1: w(st[0] > st[1]), 2: w(st[0] < st[1]) }; }
  }
  return res;
}
