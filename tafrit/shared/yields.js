// כמה לשקול לפני הבישול כדי לקבל את המנה המתוכננת (להכנה בלבד — הערכים התזונתיים נשארים לפי המשקל המוכן).
// משקל להכנה = המשקל המוכן ÷ (משקל אחרי הכנה ÷ משקל לפני). כך זה עובד גם לבשר שמאבד משקל וגם לאורז שסופג מים.
//
// מקורות:
//  • בשר ועוף: USDA Table of Cooking Yields for Meat and Poultry, Release 2 (2014) — ממוצע ± סטיית תקן כשיש, אחרת מינימום–מקסימום מעוגל.
//  • דגים, דגנים, קטניות וירקות: זוגות נא/מבושל מאותו מקור (USDA SR Legacy) — יחס החלבון (דגים, עוף) או הפחמימות (צמחי),
//    שנשמרים כמעט במלואם בבישול. מוצג כטווח כשיש שתי מדידות (למשל סלמון בר ומגודל).
//  • פתיתים: זוג יבש/מבושל של אותו יצרן במאגר משרד הבריאות.
// מזון מבושל בלי נתון מתאים → "אין הערכה זמינה". מזון שמוצג כבר במשקל נא/יבש → ציון שזה המשקל לפני בישול. מוכן לאכילה → כלום.

const R = (lo, hi = lo) => [lo, hi];
// הסדר חשוב: הספציפי לפני הכללי. words נבדקות בשם המזון (עברית/אנגלית) ובשם הרכיב באפליקציה
export const YIELD_RULES = [
  // ביצים נמדדות ביחידות — לא מציגים משקל להכנה
  { id: 'egg', words: ['ביצה', 'ביצים', 'חביתה', 'egg'], not: ['אטריות ביצים', 'egg noodles'], skip: true },
  // ---- דגים (USDA SR, יחס חלבון) ----
  { id: 'salmon', words: ['סלמון', 'salmon'], y: R(0.78, 0.92), noun: 'פילה סלמון נא', src: 'USDA SR: Atlantic salmon wild 0.78, farmed 0.92 (cooked, dry heat)' },
  { id: 'trout', words: ['פורל', 'trout'], y: R(0.84, 0.90), noun: 'פורל נא (בשר)', src: 'USDA SR: rainbow trout farmed 0.84, wild 0.90' },
  { id: 'tunaFresh', words: ['טונה טרייה', 'tuna, fresh', 'yellowfin'], y: R(0.84), noun: 'טונה טרייה נאה', src: 'USDA SR: yellowfin tuna raw/cooked 0.84' },
  { id: 'cod', words: ['בקלה', 'מרלוזה', ' cod', 'cod,'], y: R(0.78), noun: 'פילה בקלה נא', src: 'USDA SR: Atlantic cod raw/cooked dry heat 0.78' },
  { id: 'seabass', words: ['לברק', 'sea bass', 'seabass'], y: R(0.78), noun: 'פילה לברק נא', src: 'USDA SR: sea bass raw/cooked dry heat 0.78' },
  { id: 'tilapia', words: ['אמנון', 'מושט', 'tilapia'], y: R(0.77), noun: 'פילה אמנון נא', src: 'USDA SR: tilapia raw/cooked dry heat 0.77' },
  { id: 'whiteFish', words: ['דניס', 'bream', 'בורי', 'פילה דג', ' דג ', 'דג לבן'], not: ['טונה במים', 'משומר', 'רוטב דגים'], y: R(0.77, 0.84), noun: 'פילה דג נא', src: 'דג לבן: טווח מדגים דומים ב-USDA SR (0.77–0.84)' },
  // ---- בקר (USDA 2014) ----
  { id: 'skirt', words: ['skirt', 'סקירט'], y: R(0.68, 0.77), noun: 'סטייק נא', src: 'USDA 2014: inside skirt, grilled — 72.9% ± 4.5' },
  { id: 'flank', words: ['flank', 'פלנק'], y: R(0.77, 0.85), noun: 'סטייק נא', src: 'USDA 2014: flank, broiled/grilled — 81% ± 4.1' },
  { id: 'ribeye', words: ['rib eye', 'ribeye', 'אנטריקוט'], y: R(0.78, 0.86), noun: 'סטייק נא', src: 'USDA 2014: rib eye steak, grilled — 82.2% ± 4' },
  { id: 'groundPatty', words: ['קציצות בקר', 'ground, 95% lean meat / 5% fat, patty', 'patty, cooked', 'קציצה'], not: ['הודו', 'turkey', 'עוף'], y: R(0.73, 0.75), noun: 'בשר טחון נא', src: 'USDA 2014: ground beef low fat, patty, broiled — 73% (72.8–74.7)' },
  { id: 'ground', words: ['בקר טחון', 'ground beef', 'beef, ground', 'crumbles', 'בשר טחון'], not: ['הודו', 'turkey', 'עוף'], y: R(0.67, 0.70), noun: 'בשר טחון נא', src: 'USDA 2014: ground beef low fat, crumbles, pan-fried — 69% (67.1–69.5)' },
  { id: 'steak', words: ['סטייק', 'סינטה', 'sirloin', 'steak', 'אומצה'], y: R(0.75, 0.85), noun: 'בשר נא', src: 'USDA 2014: top sirloin steak, broiled/grilled — 80% ± 4.9' },
  // ---- עוף והודו ----
  { id: 'turkeyGround', words: ['הודו טחון', 'turkey, ground', 'קציצות הודו', 'turkey patt'], y: R(0.69), noun: 'הודו טחון נא', src: 'USDA SR: ground turkey 93% raw/pan-broiled (חלבון 18.7→27.1)' },
  { id: 'chickenGround', words: ['עוף טחון', 'עוף, טחון', 'chicken, ground'], y: null, src: 'עוף טחון — אין נתון תפוקה אמין' },
  { id: 'wholeChicken', words: ['עוף שלם', 'chicken, whole', 'whole chicken'], y: null, src: 'עוף שלם עם עצמות — המשקל הנא כולל עצמות; אין הערכה אמינה למנה' },
  { id: 'schnitzel', words: ['שניצל', 'schnitzel', 'breaded', 'מצופה'], y: null, src: 'מצופה — הציפוי משנה את המשקל; אין נתון אמין' },
  { id: 'breast', words: ['חזה', 'breast'], y: R(0.68, 0.76), noun: 'חזה עוף נא', src: 'USDA 2014: chicken breast, roasted — 72% (61–82); USDA SR breast meat only raw/roasted 0.73' },
  { id: 'thigh', words: ['ירך', 'ירכיים', 'פרגית', 'thigh', 'שוקיים', 'drumstick'], y: R(0.69, 0.79), noun: 'פרגית נאה ללא עצם', src: 'USDA 2014: chicken thigh, roasted — 69% (58–79); USDA SR thigh meat only raw/roasted 0.79' },
  // ---- דגנים וקטניות (USDA SR, יחס פחמימות) ----
  { id: 'riceNoodles', words: ['אטריות אורז', 'rice noodles'], y: R(3.34), noun: 'אטריות אורז יבשות', verb: 'ההשריה', src: 'USDA SR: rice noodles dry/cooked 3.34' },
  { id: 'brownRice', words: ['אורז מלא', 'brown rice', 'rice, brown'], y: R(2.98), noun: 'אורז מלא יבש', src: 'USDA SR: brown rice raw/cooked 2.98' },
  { id: 'majadra', words: ['מג׳דרה', "מג'דרה", 'majadra'], y: null, src: 'תערובת אורז ועדשים בשמן — אין נתון אמין' },
  { id: 'rice', words: ['אורז', 'rice'], y: R(2.84), noun: 'אורז יבש', src: 'USDA SR: white rice raw/cooked 2.84' },
  { id: 'ptitim', words: ['פתיתים'], y: R(2.34), noun: 'פתיתים יבשים', src: 'משרד הבריאות: פתיתים יבש/מבושל (אסם) 2.34' },
  { id: 'pasta', words: ['פסטה', 'אטריות', 'pasta', 'אורקייטה', 'ספגטי', 'macaroni'], y: R(2.42), noun: 'פסטה יבשה', src: 'USDA SR: pasta dry/cooked 2.42' },
  { id: 'bulgur', words: ['בורגול', 'bulgur'], y: R(4.08), noun: 'בורגול יבש', src: 'USDA SR: bulgur dry/cooked 4.08' },
  { id: 'couscous', words: ['קוסקוס', 'couscous'], y: R(3.34), noun: 'קוסקוס יבש', verb: 'ההכנה', src: 'USDA SR: couscous dry/cooked 3.34' },
  { id: 'quinoa', words: ['קינואה', 'quinoa'], y: R(3.01), noun: 'קינואה יבשה', src: 'USDA SR: quinoa uncooked/cooked 3.01' },
  { id: 'lentils', words: ['עדשים', 'lentil'], y: R(3.15), noun: 'עדשים יבשות', src: 'USDA SR: lentils raw/boiled 3.15' },
  { id: 'chickpeas', words: ['גרגרי חומוס', 'חומוס, גרגירים', 'chickpea', 'garbanzo'], y: R(2.30), noun: 'גרגרי חומוס יבשים', src: 'USDA SR: chickpeas raw/boiled 2.30' },
  // ---- ירקות (USDA SR, יחס פחמימות) ----
  { id: 'sweetPotato', words: ['בטטה', 'sweet potato'], y: R(0.97), noun: 'בטטה טרייה', src: 'USDA SR: sweet potato raw/baked 0.97' },
  { id: 'potato', words: ['תפוחי אדמה', 'תפוח אדמה', 'potato'], not: ['פירה'], y: R(0.83), noun: 'תפוחי אדמה טריים', src: 'USDA SR: potato raw/baked with skin 0.83' },
  { id: 'mushrooms', words: ['פטריות', 'mushroom'], y: R(0.62), noun: 'פטריות טריות', src: 'USDA SR: white mushrooms raw/boiled 0.62' },
  { id: 'broccoli', words: ['ברוקולי', 'broccoli'], y: R(0.92), noun: 'ברוקולי טרי', src: 'USDA SR: broccoli raw/boiled 0.92' },
  { id: 'greenBeans', words: ['שעועית ירוקה', 'green beans', 'beans, snap'], y: R(0.89), noun: 'שעועית ירוקה טרייה', src: 'USDA SR: green beans raw/boiled 0.89' },
  { id: 'pepper', words: ['פלפל אדום', 'פלפלים', 'peppers, sweet'], y: R(0.91), noun: 'פלפל טרי', src: 'USDA SR: red pepper raw/sautéed 0.91' },
  // מאפים מוכנים (לחם קלוי, פיתה, טורטייה) — מוצגים רק בכמות להגשה
  { id: 'bread', words: ['לחם', 'טוסט', 'פיתה', 'טורטי', 'חלה', 'bread', 'toast', 'tortilla', 'pita', 'בגט', 'לאפה'], skip: true },
];

const COOKED_WORDS = ['מבושל', 'צלוי', 'אפוי', 'מטוגן', 'מוקפץ', 'בגריל', 'בתנור', 'מאודה', 'cooked', 'roasted', 'baked', 'grilled', 'broiled', 'fried', 'boiled', 'steamed', 'pan-', 'crumbles', 'patty'];
const verbOf = s => /צלוי|גריל|grill|broil|roast|על האש/.test(s) ? 'הצלייה' : /אפוי|בתנור|baked/.test(s) ? 'האפייה' : /מוקפץ|stir|sauté|saute/.test(s) ? 'ההקפצה' : 'הבישול';
const round5 = g => g >= 100 ? Math.round(g / 5) * 5 : Math.max(1, Math.round(g / 5) * 5 || Math.round(g));
const lc = s => String(s || '').toLowerCase();

/** הכלל שמתאים למזון (או null). name — שם נוסף (בכרטיס/מתכון), comp — רכיב האפליקציה */
export function yieldRule(food, name = '') {
  const s = ` ${lc(`${food?.n || ''} ${name}`)} `;
  return YIELD_RULES.find(r => r.words.some(w => s.includes(lc(w))) && !(r.not || []).some(w => s.includes(lc(w)))) || null;
}

/**
 * מידע להכנה למנה במשקל grams (כפי שמוצג/נאכל).
 * מחזיר null (מוכן לאכילה), { kind: 'raw', text } (המשקל הוא כבר לפני בישול),
 * { kind: 'none', text } (מבושל בלי נתון), או { kind: 'cook', lo, hi, amount, noun, verb, text, src }
 */
export function prepInfo(food, grams, name = '', { state } = {}) {
  if (!food || !(grams > 0)) return null;
  const st = state || food.st;
  const s = lc(`${food.n || ''} ${name}`);
  const r = yieldRule(food, name);
  if (r?.skip) return null;
  if (st === 'raw' || st === 'dry') {
    // רק למה שבאמת מבשלים (בשר, דגים, דגנים…) — לא למלפפון חי
    if (!r) return null;
    return { kind: 'raw', text: st === 'dry' ? 'המשקל כאן הוא של המוצר היבש — שוקלים לפני הבישול' : 'המשקל כאן הוא לפני הבישול (נא)' };
  }
  const cooked = st === 'cooked' || COOKED_WORDS.some(w => s.includes(lc(w)));
  if (!cooked || (st !== 'cooked' && !r)) return null; // מוכן לאכילה (טורטייה, לחם, גבינה, סלט, טונה משומרת…)
  if (!r || !r.y) return { kind: 'none', text: 'להכנה — אין הערכה זמינה', src: r?.src || null };
  const lo = round5(grams / r.y[1]), hi = round5(grams / r.y[0]);
  const amount = lo === hi ? `${lo}` : `${lo}–${hi}`;
  const verb = r.verb || verbOf(s);
  const mid = grams / ((r.y[0] + r.y[1]) / 2);
  return { kind: 'cook', lo, hi, mid, amount, noun: r.noun, verb, text: `להכנה — שקול כ־${amount} גרם ${r.noun} לפני ${verb}`, src: r.src, rule: r.id };
}
/** טקסט קצר לשלבי ההכנה: "כ־195–220 ג׳ סטייק נא" (או null) */
export function prepShort(food, grams, name = '', opt = {}) {
  const p = prepInfo(food, grams, name, opt);
  return p?.kind === 'cook' ? `כ־${p.amount} ג׳ ${p.noun}` : null;
}
