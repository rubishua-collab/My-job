// בדיקת רשומות שהגיעו ממקור (קובץ gta6guide/v1 או חילוץ אוטומטי מעמוד) והבאתן לצורה אחידה.
// כל רשומה שלא שייכת בוודאות ל־GTA VI נדחית כאן.
import { slug } from '../public/js/shared/text.js';
import { regionByName } from '../public/js/shared/regions.js';

export const TYPES = ['mission', 'place', 'money', 'code', 'code_method', 'event', 'fix'];
export const LAYERS = ['mission', 'money', 'collectible', 'secret', 'special', 'shop', 'vehicle', 'event'];

const GLYPHS = {
  cross: 'cross', x: 'cross', '✕': 'cross', circle: 'circle', o: 'circle', '○': 'circle',
  square: 'square', '□': 'square', triangle: 'triangle', '△': 'triangle',
  up: 'up', 'dpad_up': 'up', 'd-pad up': 'up', '↑': 'up', down: 'down', 'dpad_down': 'down', '↓': 'down',
  left: 'left', 'dpad_left': 'left', '←': 'left', right: 'right', 'dpad_right': 'right', '→': 'right',
  l1: 'L1', r1: 'R1', l2: 'L2', r2: 'R2', l3: 'L3', r3: 'R3', options: 'options', touchpad: 'touchpad', create: 'create', share: 'create',
};
export function glyph(g) {
  const k = String(g || '').trim().toLowerCase().replace(/^d-?pad\s*/, '').replace(/^dpad_/, '');
  return GLYPHS[k] || GLYPHS[String(g || '').trim().toLowerCase()] || null;
}

const str = (v, max = 2000) => (v == null || v === '' ? null : String(v).replace(/\s+/g, ' ').trim().slice(0, max));
const strs = (v, max = 40) => (Array.isArray(v) ? v.map((x) => str(x)).filter(Boolean).slice(0, max) : []);
const num = (v) => (v == null || v === '' || Number.isNaN(+v) ? null : +v);
const bool = (v) => (v === true || v === false ? v : null);
const keyOf = (v) => (v ? slug(v) : null);

const GAME_OK = /^(gta\s*(vi|6)|grand theft auto\s*(vi|6))$/i;

// מחזיר { item } או { reject: 'סיבה' }
export function normalizeItem(raw, ctx = {}) {
  if (!raw || typeof raw !== 'object') return { reject: 'רשומה ריקה' };
  const type = String(raw.type || '').toLowerCase();
  if (!TYPES.includes(type)) return { reject: `סוג לא מוכר: ${raw.type}` };
  const game = str(raw.game || ctx.game);
  if (!game || !GAME_OK.test(game)) return { reject: `לא שייך ל־GTA VI (${game || 'חסר שם משחק'})` };
  const mode = (str(raw.mode) || 'story').toLowerCase();
  if (!['story', 'online'].includes(mode)) return { reject: `מצב משחק לא מוכר: ${raw.mode}` };
  const platforms = strs(raw.platforms || ctx.platforms).map((p) => (/^ps\s*5\s*pro$/i.test(p) ? 'PS5 Pro' : /^ps\s*5$/i.test(p) ? 'PS5' : p));
  const base = {
    type, mode, platforms: platforms.length ? platforms : null,
    url: str(raw.url) || ctx.pageUrl || null,
    published_at: str(raw.published_at) || ctx.published_at || null,
    modified_at: str(raw.modified_at) || ctx.modified_at || null,
  };
  const name_en = str(raw.name_en, 200), name_he = str(raw.name_he, 200);
  let it;
  switch (type) {
    case 'mission': {
      if (!name_en && !name_he) return { reject: 'משימה בלי שם' };
      it = { ...base, name_en, name_he, aliases: strs(raw.aliases), order: num(raw.order), chapter: str(raw.chapter),
        start_place: keyOf(raw.start_place), start_he: str(raw.start_he), prerequisites: strs(raw.prerequisites).map(slug),
        reward_he: str(raw.reward_he), reward_money: num(raw.reward_money), est_minutes: num(raw.est_minutes),
        steps: (Array.isArray(raw.steps) ? raw.steps : []).slice(0, 60).map((s, i) => ({
          key: keyOf(s.key || s.title_en || s.title_he || `step-${i + 1}`), title_he: str(s.title_he, 300), title_en: str(s.title_en, 300),
          tags: strs(s.tags).map((t) => t.toLowerCase()), hints: strs(s.hints, 6), solution: strs(s.solution, 30),
          place: keyOf(s.place), buttons: strs(s.buttons).map(glyph).filter(Boolean), buttons_verified: bool(s.buttons_verified) === true,
        })) };
      break;
    }
    case 'place': {
      if (!name_en && !name_he) return { reject: 'מקום בלי שם' };
      const region = regionByName(raw.region);
      let x = num(raw.x), y = num(raw.y);
      // קואורדינטות מתקבלות רק ממקור שהצהיר על מערכת הקואורדינטות של האפליקציה והתיר שימוש במפה
      const coordsOk = ctx.mapSystem === 'leonida-1000' && ctx.mapAllowed && x != null && y != null && x >= 0 && x <= 1000 && y >= 0 && y <= 1000;
      if (!coordsOk) { x = null; y = null; }
      const layer = LAYERS.includes(String(raw.kind || '').toLowerCase()) ? String(raw.kind).toLowerCase() : 'special';
      it = { ...base, name_en, name_he, region: region?.key || null, kind: layer, x, y, area_r: coordsOk ? num(raw.area_r) : null,
        what_he: str(raw.what_he), how_to_get_he: str(raw.how_to_get_he), identify_he: str(raw.identify_he),
        indoor_he: str(raw.indoor_he), floor_he: str(raw.floor_he), time_he: str(raw.time_he), access_he: str(raw.access_he),
        requires_mission: keyOf(raw.requires_mission), cost: num(raw.cost), reward_he: str(raw.reward_he), reward_money: num(raw.reward_money),
        repeatable: bool(raw.repeatable), mission: keyOf(raw.mission), money: keyOf(raw.money), guide_url: str(raw.guide_url),
        items: (Array.isArray(raw.items) ? raw.items : []).slice(0, 30).map((t, i) => ({
          key: keyOf(t.key || t.title_en || t.title_he || `item-${i + 1}`), title_he: str(t.title_he, 200), title_en: str(t.title_en, 200),
          desc_he: str(t.desc_he), collectible: bool(t.collectible) === true, money: keyOf(t.money),
        })) };
      break;
    }
    case 'money': {
      if (!name_en && !name_he) return { reject: 'הזדמנות כסף בלי שם' };
      const region = regionByName(raw.region);
      it = { ...base, name_en, name_he, place: keyOf(raw.place), region: region?.key || null, start_he: str(raw.start_he), how_he: str(raw.how_he),
        requires_he: str(raw.requires_he), requires_missions: strs(raw.requires_missions).map(slug), one_time: bool(raw.one_time),
        reward_min: num(raw.reward_min ?? raw.reward), reward_max: num(raw.reward_max ?? raw.reward), cost: num(raw.cost),
        minutes: num(raw.minutes), conditions_he: str(raw.conditions_he) };
      break;
    }
    case 'code': {
      if (!name_en && !name_he) return { reject: 'קוד בלי שם' };
      const method = ['buttons', 'phone', 'text', 'menu'].includes(raw.method) ? raw.method : null;
      const inputs = strs(raw.inputs, 30).map(glyph);
      if (method === 'buttons' && (!inputs.length || inputs.includes(null))) return { reject: `רצף כפתורים לא תקין בקוד ${name_en || name_he}` };
      it = { ...base, name_en, name_he, effect_he: str(raw.effect_he), category_he: str(raw.category_he, 60), keywords_he: strs(raw.keywords_he),
        where: ['anywhere', 'place'].includes(raw.where) ? raw.where : null, where_he: str(raw.where_he), place: keyOf(raw.place),
        method, inputs: method === 'buttons' ? inputs : [], phone: str(raw.phone, 40), text: str(raw.text, 80), menu_he: str(raw.menu_he),
        steps_he: strs(raw.steps_he, 12), confirm_he: str(raw.confirm_he), duration_he: str(raw.duration_he), cancel_he: str(raw.cancel_he),
        effects_he: str(raw.effects_he), unlock_he: str(raw.unlock_he) };
      break;
    }
    case 'code_method': {
      const method = ['buttons', 'phone', 'text', 'menu'].includes(raw.method) ? raw.method : null;
      if (!method) return { reject: 'שיטת הזנה לא מוכרת' };
      it = { ...base, method, title_he: str(raw.title_he, 200), steps_he: strs(raw.steps_he, 12), applies_to: strs(raw.applies_to).map(slug) };
      break;
    }
    case 'event': {
      if (!name_en && !name_he) return { reject: 'אירוע בלי שם' };
      it = { ...base, name_en, name_he, starts_at: str(raw.starts_at), ends_at: str(raw.ends_at), place: keyOf(raw.place),
        region: regionByName(raw.region)?.key || null, what_he: str(raw.what_he), reward_he: str(raw.reward_he) };
      break;
    }
    case 'fix': {
      if (!raw.mission) return { reject: 'תיקון בלי משימה מקושרת' };
      it = { ...base, mission: keyOf(raw.mission), title_he: str(raw.title_he, 200), what_he: str(raw.what_he), patch: str(raw.patch, 40) };
      break;
    }
  }
  // מפתח יציב: קוד כפתורים מזוהה לפי הרצף, כדי ששני אתרים שקוראים לו בשמות שונים יתאחדו
  let key = keyOf(raw.key);
  if (!key && type === 'code' && it.inputs.length) key = 'seq-' + it.inputs.join('-').toLowerCase();
  if (!key && type === 'code_method') key = it.method;
  if (!key && type === 'fix') key = it.mission + '-' + (keyOf(it.patch) || 'fix');
  if (!key) key = keyOf(name_en || name_he);
  it.key = key;
  return { item: it };
}

// השדות שחייבים להיות זהים בשני מקורות כדי שקוד ייחשב מאומת
export function criticalSignature(it) {
  if (it.type === 'code') return [it.method, it.inputs.join(','), it.phone, it.text, (it.platforms || []).some((p) => /^PS5/i.test(p))].join('|');
  return '';
}
