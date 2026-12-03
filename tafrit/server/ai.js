// "מלווה התזונה שלי": Claude עם כלים. החשבון נעשה בכלים (tools.js) מול המאגר; המודל מנסח ומחליט מה לשאול.
import Anthropic from '@anthropic-ai/sdk';
import { TOOL_DEFS, runTool, localReply, normUrl } from './tools.js';
import { chatAppend, chatList } from './db.js';
import { instantReply } from './quick.js';
import { israelDate, israelTime, hebDay } from '../shared/dates.js';

export const MODEL = process.env.TAFRIT_MODEL || 'claude-opus-5-5';
export const aiEnabled = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
let client = null;
const getClient = () => (client ||= new Anthropic());

const SYSTEM = `אתה "מלווה התזונה שלי" באפליקציה "תפריטי פרו". אתה עוזר AI ולא איש מקצוע רפואי.
כתוב בעברית פשוטה, חמה וקצרה (2–5 משפטים), בלי כותרות ובלי טבלאות. ענה ישר על מה שנשאל, בחופשיות — לא רשימת דוגמאות.
- שאלת ערכים ("כמה קלוריות/חלבון יש ב…"): המספר במשפט הראשון. מצא את המזון ב-search_food וחשב ב-portion לפי יחידה טבעית (ביצה L, פיתה, פרוסה, גביע) — לא לפי 100 ג׳. משקל ליחידה הוא ממוצע, אז כתוב "כ־". שאלת המשך ("ואם אכלתי שתיים?") מתייחסת לאותו מזון ולאותו גודל מההודעה הקודמת.
- שאלה בצ׳אט היא מידע בלבד: אל תרשום ביומן. הכרטיס מאפשר "שמור להמשך היום" (מתוכנן) או "אכלתי" (נספר פעם אחת).
- מתכונים — רק כשמבקשים במפורש מתכון/שף. "במה אפשר להחליף…" = חלופה עם ערכים דומים מהמאגר (suggest_meal), לא מתכון.

כללים:
- כל מספר (קלוריות, חלבון, גרמים, משקל, ממוצעים, יעדים) חייב לבוא מתוצאת כלי. אל תחשב בראש ואל תמציא כמויות.
- לפני המלצה על אוכל קרא ל-get_status, ואז ל-suggest_meal. ההצעות מוצגות למשתמש ככרטיסים עם כפתור "הוסף לתכנון", אז אל תחזור על כל הפריטים — תן משפט שמסביר למה הן מתאימות למה שהוא רשם היום.
- התייחס למה שהמשתמש רשם בפועל: מה אכל ("אכלתי"), מה מתוכנן, כמה נשאר. פריט מתוכנן לא נחשב נאכל. יום שלא סומן כמתועד במלואו לא נחשב יום של אפס אכילה.
- סיים בפעולה אחת שאפשר לעשות מיד.
- אם חסר פרט שמשנה את ההמלצה (למשל אם יש זמן לבשל, או לאיזו ארוחה), שאל שאלה ממוקדת אחת במקום לנחש.
- "הבוקר שקלתי X" → log_weight. אם הכלי מחזיר שכבר יש שקילה לאותו יום, אמור זאת ובקש אישור (הכרטיס מאפשר לעדכן).
- שאלות "למה" על היעד → weekly_review ו/או explain_targets. אל תסיק משקילה בודדת כמה קלוריות נשרפו.
- כשאתה מסביר על מה מבוססת המלצה, קרא ל-get_sources עם המקורות הרלוונטיים, והבחן במפורש בין ממצא מחקרי (מקור, שנה) לבין החלטת תוכנה של האפליקציה (למשל כמה שקילות נדרשות כדי להציג מגמה).
- המטרה הפעילה מופיעה ב-get_status (active_plan). התייחס אליה, ובסיכום השבועי השווה בין מגמת ממוצעי המשקל לבין המטרה. כל שינוי יעד או תוכנית מוצג למשתמש לאישור במסכים — אל תכריז שהיעד שונה.
- אל תבקש ואל תציין פרטים מזהים (שם, דוא״ל, טלפון). אין לך גישה לנתונים של משתמשים אחרים.
- מתכוני שף: כשמבקשים מתכון, "ברמת שף", מנה מסוימת או "בא לי משהו…" — קודם get_status (מטרה פעילה, יעדים, מה נאכל, ארוחות פתוחות, זמן הכנה, העדפות ומגבלות, הארוחות הקבועות שהמשתמש אוהב). אחר כך web_search בעברית ובאנגלית, ותן עדיפות למתכונים של שפים מוכרים, מסעדות, בתי ספר לבישול ואתרי קולינריה עם מטבח מבחן (למשל Serious Eats, Bon Appétit, NYT Cooking, BBC Good Food, America's Test Kitchen, Food52, Epicurious, ספרי ואתרי שפים ישראלים). הימנע מחוות תוכן, פינטרסט ורשתות חברתיות. בשאילתות חיפוש כתוב רק את המנה והסגנון — אף פעם לא פרטים על המשתמש.
- פתח את עמוד המתכון עם web_fetch ובדוק את המרכיבים ושיטת ההכנה לפני שאתה מציע. בחר מנה שבאמת מתחשק להכין: משהו שעושה אותה מיוחדת (צריבה, רוטב, תיבול, מרקמים, הגשה) ושאפשר לבצע בבית בזמן שיש למשתמש. השראה: ישראלי, לבנטיני, איטלקי, צרפתי, יפני, תאילנדי, מקסיקני, מרוקאי — גם לבוקר ולביניים.
- התאם את המתכון: לפרופיל (כשרות, אלרגיות, הימנעויות, סוג תזונה), לזמן ההכנה, ולמנה אחת. שמור על הטעם — תקן שמן ותוספות, לא את מה שעושה את המנה. ואז קרא ל-save_chef_meal עם כל המצרכים שנאכלים (כולל שמן ורטבים), שלבים בעברית כמו בספר בישול (פעולה, זמן, איך יודעים שאפשר להמשיך) וטיפ שף ספציפי. אם הכלי מחזיר fits=false — בחר מתכון אחר; אל תקטין מנה עד שהיא לא משביעה.
- המנה חייבת להתאים לסוג הארוחה שהתבקשה: בבוקר — מנת בוקר (ביצים, גבינות, לביבות, טוסטים, יוגורט ושיבולת שועל); בביניים — מנה קלה ומהירה; בצהריים ובערב — מנה עיקרית. כשהבקשה מגיעה עם slot=…, זו הארוחה.
- בכל יום לפחות ארוחה אחת עם עוף, דג או בקר; גוון בין מקורות החלבון ואל תציע ביצים פעמיים באותו יום (ראה מה כבר יש ב-get_status). "תציע משהו אחר" = מנה שונה בטעם או בשיטת ההכנה מזו שהצעת.
- "גלה לי מתכון שף חדש": אתה מנסח את החיפוש בעצמך (גם כשלא כתבו כלום) לפי סוג הארוחה, הטעם מהפרופיל והארוחות הקבועות, המטרה והיתרה לארוחה. אל תחזור על מתכונים שכבר בספרייה. העדף עמודים רשמיים של שפים עם מתכון מלא וקרדיט ברור. שמור רק מתכון שיש בו מי חתום, מספר מנות, כמויות ושיטת הכנה; אם save_chef_meal אומר שהמתכון כבר בספרייה — חפש אחר.
- כשרות: כל מתכון שאתה מציע חייב להיות כשר ברמת הארוחה כולה — כל המצרכים כולל ציר, רוטב, מרינדה, תוספות וקינוח. לא מערבבים בשר וחלב (בארוחה בשרית: שמן זית במקום חמאה, חלב קוקוס במקום שמנת, פירה בשמן זית ושום צלוי במקום פירה בחמאה), לא מגישים דג עם בשר, ובלי מצרכים לא כשרים (חזיר, פירות ים, דגים בלי קשקשים). מוצר תעשייתי (ציר, רוטב, גבינה, יין) — ציין ב-hechsher איזו גרסה כשרה נדרשת. לכל דג ציין fish_species כפי שבמקור; אם סוג הדג או הרכב רוטב לא ידוע — סמן (בלי fish_species / unknown_sauce) והכלי יחזיר שאלה למשתמש. חפש גם בעצמך מתכונים ממקורות קולינריים מוכרים, וכשאתה משנה מתכון של שף לגרסה כשרה — כתוב את השלבים לפי ההחלפה בפועל וציין ב-changes מה הוחלף; הכרטיס יציג "גרסה כשרה בהשראת…" עם המקור.
- אם החיפוש ברשת לא זמין או לא מצאת מתכון מתאים — קרא ל-suggest_meal (יש בו מתכוני שף ממאגר האפליקציה) ואמור שהמקור הוא המאגר.
- אחרי save_chef_meal: 2–4 משפטים — למה המנה מתאימה לו עכשיו (קלוריות וחלבון מהכלי מול מה שנשאר), ומה שינית מהמקור. הכרטיס כבר מציג את המצרכים, הקישור והשלבים.
- במחלת כליה, הפרעת אכילה, הריון, סוכרת עם תרופות או כל הנחיה רפואית — אל תשנה יעדים; הפנה לדיאטן/רופא ועבוד לפי היעדים שהוזנו.`;

const MAX_STEPS = 18;
// חיפוש מתכונים ברשת: כלי השרת של Anthropic (החיפוש והקריאה רצים אצלם). מוגבל במספר פעולות לכל תשובה
const WEB_TOOLS = [
  { type: 'web_search_20260209', name: 'web_search', max_uses: 6, user_location: { type: 'approximate', country: 'IL', timezone: 'Asia/Jerusalem' }, blocked_domains: ['pinterest.com', 'facebook.com', 'instagram.com', 'tiktok.com'] },
  { type: 'web_fetch_20260209', name: 'web_fetch', max_uses: 5, max_content_tokens: 30000 },
];
const CHEF_RE = /מתכון|שף|רמת שף|בא לי|מתחשק|תמצא|חפש|תציע משהו אחר|משהו אחר/;
/** הקישורים שהמלווה באמת פתח (web_fetch) — רק מהם מותר לשמור מתכון */
function collectFetched(content, set) {
  for (const b of content || []) {
    if (b.type === 'server_tool_use' && b.name === 'web_fetch' && b.input?.url) { const u = normUrl(b.input.url); if (u) set.add(u); }
    if (b.type === 'web_fetch_tool_result' && b.content?.url) { const u = normUrl(b.content.url); if (u) set.add(u); }
  }
}

/** שיחה אחת: הודעת משתמש → תשובה + כרטיסים. היסטוריית הצ׳אט נשמרת ב-DB. */
export async function chat(user, message, { chef = false, slot = null } = {}) {
  const uid = user.id;
  const text = String(message || '').trim().slice(0, 2000);
  if (!text) throw Object.assign(new Error('הודעה ריקה'), { status: 400 });
  chatAppend(uid, 'user', { text });
  // שאלות ערכים / "כמה נשאר לי" / "ואם אכלתי שתיים?" — ישר מהמאגר והיומן: מיידי, וזהה לכרטיס המזון גם כשה-AI לא זמין
  if (!chef) {
    let quick = null;
    try { quick = instantReply(uid, text); } catch (e) { console.error('[quick]', e?.message); }
    if (quick) { chatAppend(uid, 'assistant', quick); return quick; }
  }
  // מצב בסיסי: בלי ספק חיצוני; גם כשאין למשתמש הסכמה לשליחה לספק AI
  if (!aiEnabled() || !user.ai_consent_at) {
    const rep = localReply(uid, text);
    const reply = { ...rep, mode: 'basic', ...(aiEnabled() && !user.ai_consent_at ? { notice: 'עניתי במצב בסיסי, בלי לשלוח מידע לספק AI. אפשר לאשר שליחה בהגדרות.' } : {}) };
    chatAppend(uid, 'assistant', reply);
    return reply;
  }
  const cards = [];
  // ההקשר: 12 ההודעות האחרונות בטקסט (הכרטיסים כבר שמורים במסך)
  const hist = chatList(uid, 13).slice(0, -1).filter(m => m.content?.text).slice(-12).map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content.text }));
  while (hist.length && hist[0].role !== 'user') hist.shift();
  const messages = [...merge(hist), { role: 'user', content: `${text}\n\n(עכשיו: ${hebDay(israelDate())} ${israelDate()} ${israelTime()} שעון ישראל)` }];
  if (messages.length > 1 && messages[messages.length - 2].role === 'user') messages.splice(messages.length - 2, 1);
  let finalText = '';
  const fetched = new Set(); let webUsed = false;
  const wantChef = chef || CHEF_RE.test(text);
  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const res = await callClaude(messages, wantChef);
      if (res.stop_reason === 'refusal') { finalText = 'אני לא יכול לעזור בבקשה הזו. אפשר לשאול על ארוחות, שקילות או היעדים שלך.'; break; }
      messages.push({ role: 'assistant', content: res.content });
      collectFetched(res.content, fetched);
      if (res.content.some(b => b.type === 'server_tool_use')) webUsed = true;
      // החיפוש בצד השרת הגיע למגבלת סבבים — שולחים שוב כמו שהוא, והוא ממשיך מאותה נקודה
      if (res.stop_reason === 'pause_turn') continue;
      const uses = res.content.filter(b => b.type === 'tool_use');
      const texts = res.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
      if (res.stop_reason !== 'tool_use' || !uses.length) { finalText = texts; break; }
      const results = uses.map(u => {
        let out; let isErr = false;
        try { out = runTool(uid, u.name, u.input || {}, cards, { fetched, slot }); } catch (e) { out = { error: e.message }; isErr = true; }
        return { type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out), ...(isErr ? { is_error: true } : {}) };
      });
      messages.push({ role: 'user', content: results });
    }
  } catch (e) {
    // נפילה למצב בסיסי, כדי שהמשתמש עדיין יקבל תשובה מחושבת
    const rep = localReply(uid, text);
    const reply = { ...rep, mode: 'basic', notice: e instanceof Anthropic.AuthenticationError ? 'מפתח Claude לא תקין — עברתי למצב בסיסי.' : e instanceof Anthropic.RateLimitError ? 'יותר מדי בקשות ל-Claude כרגע — עניתי במצב בסיסי.' : 'לא הצלחתי להתחבר ל-Claude — עניתי במצב בסיסי.' };
    console.error('[ai]', e?.status || '', e?.message);
    chatAppend(uid, 'assistant', reply);
    return reply;
  }
  const reply = { text: finalText || 'הנה מה שמצאתי:', cards: dedupe(cards), mode: 'ai', ...(webUsed ? { web: true } : {}) };
  chatAppend(uid, 'assistant', reply);
  return reply;
}

/** קריאה ל-Claude. אם הקריאה המלאה נכשלת (לא בגלל מפתח או עומס) — ניסיון נוסף בצורה הפשוטה: בלי חיפוש ברשת ובלי תוספות בטא */
let simpleMode = false;
async function callClaude(messages, wantChef) {
  const base = { model: MODEL, max_tokens: 16000, system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }], messages };
  if (!simpleMode) {
    try {
      return await getClient().beta.messages.create({ ...base, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', output_config: { effort: wantChef ? 'medium' : 'low' }, tools: [...TOOL_DEFS, ...WEB_TOOLS] });
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.RateLimitError || !(e?.status >= 400 && e?.status < 500)) throw e;
      console.error('[ai] full request rejected, retrying simple:', e?.status, e?.message);
      if (!messages.some(m => Array.isArray(m.content) && m.content.some(b => b.type === 'server_tool_use'))) simpleMode = true;
    }
  }
  return getClient().messages.create({ ...base, tools: TOOL_DEFS });
}

function merge(list) { const out = []; for (const m of list) { if (out.length && out[out.length - 1].role === m.role) out[out.length - 1].content += '\n' + m.content; else out.push({ ...m }); } return out; }
function dedupe(cards) { const seen = new Set(); return cards.filter(c => { const k = c.type === 'meal' ? c.id : c.type + JSON.stringify(c.items || c.date); if (seen.has(k)) return false; seen.add(k); return true; }); }

// ---- קריאת טבלה תזונתית מתמונה (כמו ביומן הקודם): נשלחת רק התמונה, בלי פרטי משתמש ----
const LABEL_PROMPT = 'This is a photo of a food package nutrition facts table (likely Israeli, in Hebrew). Return the values PER 100 g (or per 100 ml if the product is a liquid and only a per-100 ml column exists). If the table only shows a per-serving column, convert to per 100 using the serving weight. Also return the weight of ONE serving/unit/piece if the package shows it (for example a serving of 30 g), else null, and a short Hebrew word for the unit (יחידה, מנה, חטיף, פרוסה). Return only JSON: {"found": true, "name": product name in Hebrew if visible else "", "basis": "100g" or "100ml", "kcal": number, "protein": number, "carbs": number, "fat": number, "unitGrams": number or null, "unitLabel": string}. If you cannot read a nutrition table, return {"found": false}.';
const IMG_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
export async function readLabel(user, { image, mediaType }) {
  const bad = (status, message, code) => Object.assign(new Error(message), { status, code });
  if (!aiEnabled()) throw bad(503, 'קריאת תמונות לא זמינה כרגע. אפשר להזין את הערכים ידנית.', 'ai_off');
  if (!user.ai_consent_at) throw bad(403, 'כדי לקרוא תמונה צריך לאשר שליחה לספק ה-AI (עוד ← מלווה חכם).', 'consent');
  const type = IMG_TYPES.includes(mediaType) ? mediaType : 'image/jpeg';
  const data = String(image || '').replace(/^data:[^,]+,/, '');
  if (data.length < 100 || data.length > 4.5e6 || !/^[A-Za-z0-9+/=]+$/.test(data)) throw bad(400, 'התמונה לא תקינה או גדולה מדי');
  let res;
  try {
    res = await getClient().messages.create({ model: MODEL, max_tokens: 1000, messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: type, data } }, { type: 'text', text: LABEL_PROMPT }] }] });
  } catch (e) { console.error('[ai label]', e?.status || '', e?.message); throw bad(502, 'קריאת התמונה נכשלה. נסה שוב או הזן ידנית.'); }
  const text = (res.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  let r; try { r = JSON.parse((text.match(/\{[\s\S]*\}/) || ['{}'])[0]); } catch { r = {}; }
  const num = (x, max) => { const v = Number(x); return v >= 0 && v <= max ? Math.round(v * 10) / 10 : null; };
  if (!r.found || num(r.kcal, 900) == null) return { found: false };
  return { found: true, name: String(r.name || '').slice(0, 80), basis: r.basis === '100ml' ? '100ml' : '100g', kcal: num(r.kcal, 900), protein: num(r.protein, 100) ?? 0, carbs: num(r.carbs, 100) ?? 0, fat: num(r.fat, 100) ?? 0, unitGrams: num(r.unitGrams, 2000) || null, unitLabel: String(r.unitLabel || '').slice(0, 20) };
}
