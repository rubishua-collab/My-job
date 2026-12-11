// אזורי מדינת לאונידה (Leonida) כפי ששמותיהם פורסמו באתר GTA VI הרשמי של Rockstar.
// שמות האזורים מאומתים מול העמוד הרשמי בכל בדיקה (ראו server/ingest.js → confirmRegions).
// הפריסה על המפה היא סכמטית בלבד: אין עדיין מפת בסיס מאומתת שמותרת לשימוש,
// ולכן אין להסיק ממנה מרחקים או מיקומים מדויקים. כל נקודה עם קואורדינטות מגיעה ממקור שסיפק אותן.
export const MAP_SIZE = 1000;

export const REGIONS = [
  { key: 'mount-kalaga', name_en: 'Mount Kalaga National Park', aliases: ['Mount Kalaga'], name_he: 'הפארק הלאומי הר קלאגה',
    poly: [[300, 60], [520, 30], [680, 70], [660, 220], [470, 235], [320, 210]] },
  { key: 'port-gellhorn', name_en: 'Port Gellhorn', name_he: 'פורט גלהורן',
    poly: [[70, 230], [300, 210], [330, 300], [320, 430], [160, 440], [60, 360]] },
  { key: 'ambrosia', name_en: 'Ambrosia', name_he: 'אמברוסיה',
    poly: [[330, 220], [470, 235], [660, 222], [650, 420], [480, 435], [330, 425], [340, 300]] },
  { key: 'grassrivers', name_en: 'Grassrivers', name_he: 'גראסריברס',
    poly: [[320, 435], [480, 437], [650, 425], [640, 600], [600, 720], [400, 720], [330, 620]] },
  { key: 'vice-city', name_en: 'Vice City', name_he: 'וייס סיטי',
    poly: [[650, 425], [800, 420], [900, 470], [910, 620], [860, 730], [700, 740], [600, 720], [640, 600]] },
  { key: 'leonida-keys', name_en: 'Leonida Keys', name_he: 'איי לאונידה',
    poly: [[420, 790], [560, 770], [720, 800], [860, 790], [880, 850], [700, 900], [520, 930], [380, 880]] },
];

export const LAND = [[60, 360], [70, 230], [300, 60], [520, 30], [680, 70], [700, 230], [800, 420], [900, 470], [910, 620],
  [860, 730], [700, 740], [600, 720], [400, 720], [330, 620], [320, 440], [160, 440]];

export function regionCenter(r) {
  const p = r.poly; let x = 0, y = 0;
  for (const [a, b] of p) { x += a; y += b; }
  return [x / p.length, y / p.length];
}

export function regionByName(name) {
  if (!name) return null;
  const n = String(name).toLowerCase().replace(/[^a-z]/g, '');
  return REGIONS.find((r) => r.key.replace(/-/g, '') === n || r.name_en.toLowerCase().replace(/[^a-z]/g, '') === n
    || r.name_he === name || n.includes(r.name_en.toLowerCase().replace(/[^a-z]/g, '').replace('nationalpark', ''))) || null;
}

export function pointInPoly([x, y], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
