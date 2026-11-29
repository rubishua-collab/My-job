// ספריית התרגילים. תוכן ההדרכה מקורי. סטטוס בדיקה מקצועית: ״טרם נבדק״ — ראו README.
// roles: אילו ״משבצות״ בתוכנית התרגיל יכול למלא. equip: כל הציוד הנדרש (כולו).
// load: barbell | perHand | singleDB | machine | cable | bodyweight | assisted | timed | band

export const MUSCLES = {
  chest: 'חזה', back: 'גב', shoulders: 'כתפיים', biceps: 'יד קדמית', triceps: 'יד אחורית',
  quads: 'ירך קדמית', hamstrings: 'ירך אחורית', glutes: 'ישבן', calves: 'תאומים', core: 'ליבה',
};
export const MUSCLE_GROUPS = { // לסינון בספרייה
  chest: ['chest'], back: ['back'], shoulders: ['shoulders'], arms: ['biceps', 'triceps'],
  thighs: ['quads', 'hamstrings'], glutes: ['glutes'], calves: ['calves'], core: ['core'],
};
export const GROUP_LABELS = { chest: 'חזה', back: 'גב', shoulders: 'כתפיים', arms: 'ידיים', thighs: 'ירכיים', glutes: 'ישבן', calves: 'תאומים', core: 'ליבה' };

export const EQUIPMENT = {
  dumbbells: 'משקולות יד', bench: 'ספסל', barbell: 'מוט ומשקולות', rack: 'מתקן סקוואט',
  kettlebell: 'קטלבל', bands: 'גומיות התנגדות', pullupBar: 'מוט מתח', mat: 'מזרן',
  step: 'מדרגה / משטח מוגבה', dipBars: 'מקבילים',
  cable: 'מכונת כבלים', legPress: 'מכונת לחיצת רגליים', chestPressM: 'מכונת לחיצת חזה',
  shoulderPressM: 'מכונת לחיצת כתפיים', latPulldown: 'מכונת פולי עליון', legExt: 'מכונת פשיטת ברכיים',
  legCurl: 'מכונת כפיפת ברכיים', pecDeck: 'מכונת פרפר', assistedPullup: 'מכונת מתח בסיוע',
  cardioMachine: 'מכשירי אירובי',
};
export const HOME_EQUIPMENT = ['dumbbells', 'bench', 'barbell', 'rack', 'kettlebell', 'bands', 'pullupBar', 'mat', 'step', 'dipBars'];
export const GYM_ONLY = ['cable', 'legPress', 'chestPressM', 'shoulderPressM', 'latPulldown', 'legExt', 'legCurl', 'pecDeck', 'assistedPullup', 'cardioMachine'];
export const ALL_EQUIPMENT = Object.keys(EQUIPMENT);
export const MACHINE_EQ = ['cable', 'legPress', 'chestPressM', 'shoulderPressM', 'latPulldown', 'legExt', 'legCurl', 'pecDeck', 'assistedPullup'];

export const LIMITS = {
  overhead: 'כאב או הגבלה בהרמת הידיים מעל הראש',
  kneeDeep: 'כאב בכיפוף ברך עמוק',
  lowBack: 'רגישות בגב התחתון תחת עומס',
  wrist: 'כאב בשורש כף היד בהישענות על הידיים',
  floor: 'קושי לרדת לרצפה ולקום ממנה',
};

export const LOAD_LABEL = {
  barbell: 'משקל כולל על המוט', perHand: 'משקל לכל יד', singleDB: 'משקל המשקולת',
  machine: 'משקל במכונה', cable: 'משקל בכבל', bodyweight: 'משקל גוף', assisted: 'כמות סיוע',
  timed: 'זמן', band: 'גומייה',
};

const L = [];
function E(id, he, en, primary, secondary, roles, equip, o) {
  L.push({ id, he, en, primary, secondary, roles, equip, kind: o.kind || 'isolation', level: o.level || 1, load: o.load, anim: o.anim,
    setup: o.setup, cues: o.cues, mistake: o.mistake, fix: o.fix, contra: o.contra || [], tags: o.tags || [], review: 'טרם נבדק מקצועית' });
}

// ---------- חזה ----------
E('bb_bench', 'לחיצת חזה במוט', 'Barbell Bench Press', 'chest', ['triceps', 'shoulders'], ['hpush'], ['barbell', 'bench', 'rack'], { kind: 'compound', level: 2, load: 'barbell', anim: 'bench', tags: ['strengthMain'],
  setup: 'שכיבה על הספסל, עיניים מתחת למוט, כפות רגליים יציבות על הרצפה ושכמות צמודות לאחור.',
  cues: ['להוריד את המוט בשליטה לגובה פטמות בערך', 'מרפקים בזווית של כ־45° מהגוף, לא פתוחים לצדדים', 'לדחוף את המוט למעלה ומעט לאחור, מעל הכתפיים'],
  mistake: 'הקפצת המוט מהחזה ואיבוד מתח בגב העליון.', fix: 'עצירה קלה במגע עם החזה ושמירה על שכמות צמודות לאורך כל הסט.' });
E('db_bench', 'לחיצת חזה במשקולות יד', 'Dumbbell Bench Press', 'chest', ['triceps', 'shoulders'], ['hpush'], ['dumbbells', 'bench'], { kind: 'compound', level: 1, load: 'perHand', anim: 'bench',
  setup: 'שכיבה על ספסל עם משקולת בכל יד מעל החזה, כפות הידיים פונות לכיוון הרגליים.',
  cues: ['להוריד את המשקולות לצדי החזה עד מתיחה נוחה', 'אמות אנכיות לרצפה בתחתית', 'לדחוף למעלה עד שהידיים כמעט ישרות'],
  mistake: 'הורדה מהירה וחוסר שליטה בתחתית.', fix: 'הורדה במשך כ־2 שניות ועצירה קצרה לפני הדחיפה.' });
E('db_floor_press', 'לחיצת חזה על הרצפה', 'Dumbbell Floor Press', 'chest', ['triceps'], ['hpush'], ['dumbbells'], { kind: 'compound', level: 1, load: 'perHand', anim: 'bench', contra: ['floor'],
  setup: 'שכיבה על הגב, ברכיים כפופות, משקולת בכל יד והמרפקים על הרצפה.',
  cues: ['לדחוף את המשקולות מעל החזה', 'להוריד עד שהמרפקים נוגעים ברצפה בעדינות', 'מרפקים בזווית של כ־45° מהגוף'],
  mistake: 'נחיתת מרפקים חזקה על הרצפה.', fix: 'להאט בסוף התנועה ולגעת ברצפה בלי לשחרר את המתח.' });
E('db_incline', 'לחיצת חזה בשיפוע חיובי', 'Incline Dumbbell Press', 'chest', ['shoulders', 'triceps'], ['incline', 'hpush'], ['dumbbells', 'bench'], { kind: 'compound', level: 1, load: 'perHand', anim: 'incline',
  setup: 'ספסל בשיפוע של 30° בערך, גב צמוד למשענת ומשקולת בכל יד בגובה הכתפיים.',
  cues: ['לדחוף מעלה מעל החזה העליון', 'לשמור על חזה פתוח וכתפיים לאחור', 'להוריד לאט עד מתיחה נוחה'],
  mistake: 'שיפוע תלול מדי שהופך את התרגיל ללחיצת כתפיים.', fix: 'להוריד את המשענת לשיפוע של 15°–30°.' });
E('m_chest_press', 'לחיצת חזה במכונה', 'Machine Chest Press', 'chest', ['triceps', 'shoulders'], ['hpush'], ['chestPressM'], { kind: 'compound', level: 1, load: 'machine', anim: 'seatedPress',
  setup: 'כוונון המושב כך שהידיות בגובה אמצע החזה, גב צמוד למשענת.',
  cues: ['לדחוף קדימה בלי לנעול מרפקים בחוזקה', 'לחזור לאט עד מתיחה בחזה', 'כתפיים למטה ולאחור'],
  mistake: 'מושב נמוך או גבוה מדי שמעמיס על הכתפיים.', fix: 'לכוונן את גובה המושב לפני הסט הראשון ולרשום את המספר.' });
E('pushup', 'שכיבות סמיכה', 'Push-up', 'chest', ['triceps', 'shoulders', 'core'], ['hpush'], [], { kind: 'compound', level: 1, load: 'bodyweight', anim: 'pushup', contra: ['wrist', 'floor'],
  setup: 'כפות ידיים מעט רחבות מהכתפיים, גוף בקו ישר מהראש ועד העקבים.',
  cues: ['לרדת עד שהחזה קרוב לרצפה', 'מרפקים בזווית של כ־45°', 'בטן וישבן מכווצים לאורך כל התנועה'],
  mistake: 'אגן שוקע והגב התחתון מתקמר.', fix: 'לכווץ ישבן ובטן, ואם צריך לעבור לשכיבות סמיכה בשיפוע.' });
E('incline_pushup', 'שכיבות סמיכה בשיפוע', 'Incline Push-up', 'chest', ['triceps', 'shoulders'], ['hpush'], ['step'], { kind: 'compound', level: 1, load: 'bodyweight', anim: 'pushup', tags: ['easy'], contra: ['wrist'],
  setup: 'ידיים על משטח יציב בגובה הירכיים (ספסל, שולחן או מדרגה), גוף ישר.',
  cues: ['לרדת עם החזה לכיוון קצה המשטח', 'גוף בקו אחד', 'ככל שהמשטח נמוך יותר — התרגיל קשה יותר'],
  mistake: 'ראש נשלח קדימה לפני הגוף.', fix: 'מבט מעט קדימה לרצפה והחזה מוביל את התנועה.' });
E('cable_fly', 'פרפר בכבלים', 'Cable Fly', 'chest', ['shoulders'], ['chestIso'], ['cable'], { load: 'cable', anim: 'fly', level: 2,
  setup: 'עמידה במרכז בין שני כבלים בגובה הכתפיים, צעד קדימה ומרפקים כפופים מעט.',
  cues: ['לחבק קשת רחבה עד שהידיים נפגשות מול החזה', 'מרפקים נשארים באותה זווית', 'לחזור לאט עד מתיחה בחזה'],
  mistake: 'כיפוף ויישור מרפקים שהופך את התרגיל ללחיצה.', fix: 'לנעול זווית קלה במרפק ולהקטין משקל.' });
E('db_fly', 'פרפר במשקולות יד', 'Dumbbell Fly', 'chest', ['shoulders'], ['chestIso'], ['dumbbells', 'bench'], { load: 'perHand', anim: 'fly', level: 2, contra: ['overhead'],
  setup: 'שכיבה על ספסל, משקולות מעל החזה, מרפקים כפופים מעט.',
  cues: ['לפתוח את הידיים לצדדים בקשת', 'לעצור במתיחה נוחה בגובה החזה', 'לסגור בחזרה בתנועה של חיבוק'],
  mistake: 'ירידה עמוקה מדי עם משקל כבד שמעמיסה על הכתף.', fix: 'לעצור בגובה הגוף ולבחור משקל קל יותר.' });
E('pec_deck', 'מכונת פרפר', 'Pec Deck', 'chest', ['shoulders'], ['chestIso'], ['pecDeck'], { load: 'machine', anim: 'fly', level: 1,
  setup: 'מושב בגובה שבו הידיות בגובה החזה, גב צמוד.',
  cues: ['לסגור את הידיות מול החזה', 'לעצור לשנייה בכיווץ', 'לפתוח לאט עד מתיחה'],
  mistake: 'כתפיים עולות לכיוון האוזניים.', fix: 'להוריד כתפיים ולהצמיד את הגב למשענת לפני כל חזרה.' });
E('dips', 'מקבילים', 'Dips', 'chest', ['triceps', 'shoulders'], ['hpush', 'triceps'], ['dipBars'], { kind: 'compound', level: 3, load: 'bodyweight', anim: 'dip', contra: ['overhead', 'wrist'],
  setup: 'אחיזה במקבילים, ידיים ישרות, גוף נוטה מעט קדימה.',
  cues: ['לרדת עד שהכתף מעט מתחת למרפק או עד טווח נוח', 'מרפקים לאחור, לא לצדדים', 'לדחוף למעלה עד יישור'],
  mistake: 'ירידה עמוקה מעבר לטווח הנוח לכתף.', fix: 'לקצר טווח ולהתקדם בהדרגה, או להשתמש בגומייה לסיוע.' });

// ---------- גב ----------
E('lat_pulldown', 'פולי עליון', 'Lat Pulldown', 'back', ['biceps'], ['vpull'], ['latPulldown'], { kind: 'compound', level: 1, load: 'machine', anim: 'pulldown',
  setup: 'ישיבה עם ברכיים מתחת לרפידה, אחיזה מעט רחבה מהכתפיים.',
  cues: ['למשוך את המוט לחזה העליון', 'להוביל עם המרפקים כלפי מטה', 'לחזור לאט עד יישור הידיים'],
  mistake: 'נטייה חזקה לאחור ומשיכה בתנופה.', fix: 'גו נוטה מעט בלבד, והקטנת משקל עד שהתנועה נקייה.' });
E('pullup', 'מתח', 'Pull-up', 'back', ['biceps', 'core'], ['vpull'], ['pullupBar'], { kind: 'compound', level: 3, load: 'bodyweight', anim: 'pullup', contra: ['overhead'],
  setup: 'תלייה על המוט באחיזה מעט רחבה מהכתפיים, כפות ידיים פונות קדימה.',
  cues: ['להתחיל בהורדת כתפיים מהאוזניים', 'למשוך עד שהסנטר מעל המוט', 'לרדת בשליטה עד יישור'],
  mistake: 'חצאי חזרות ובעיטות רגליים.', fix: 'לספור רק חזרות מלאות; אם צריך — מתח בסיוע או ירידות איטיות.' });
E('assisted_pullup', 'מתח בסיוע מכונה', 'Assisted Pull-up (Machine)', 'back', ['biceps'], ['vpull'], ['assistedPullup'], { kind: 'compound', level: 1, load: 'assisted', anim: 'pullup', contra: ['overhead'],
  setup: 'בחירת משקל סיוע, עמידה או כריעה על הרפידה ואחיזה בידיות.',
  cues: ['למשוך עד שהסנטר מעל הידיות', 'לחזור לאט עד יישור', 'ככל שהסיוע קטן — התרגיל קשה יותר'],
  mistake: 'סיוע גבוה מדי שמוריד את האתגר.', fix: 'לבחור סיוע שמשאיר 1–3 חזרות ברזרבה בסוף הסט.' });
E('db_row', 'חתירה ביד אחת במשקולת', 'One-arm Dumbbell Row', 'back', ['biceps', 'shoulders'], ['hpull'], ['dumbbells', 'bench'], { kind: 'compound', level: 1, load: 'perHand', anim: 'row',
  setup: 'יד וברך אחת על הספסל, גב ישר ומשקולת ביד השנייה.',
  cues: ['למשוך את המשקולת לכיוון הירך', 'מרפק צמוד לגוף', 'להוריד לאט עד יישור היד'],
  mistake: 'סיבוב הגו כדי להרים משקל.', fix: 'לשמור על כתפיים מקבילות לרצפה ולהקטין משקל.' });
E('cable_row', 'חתירה בכבל בישיבה', 'Seated Cable Row', 'back', ['biceps'], ['hpull'], ['cable'], { kind: 'compound', level: 1, load: 'cable', anim: 'seatedRow',
  setup: 'ישיבה עם רגליים על המשטח, ברכיים כפופות מעט, גב זקוף.',
  cues: ['למשוך את הידית לבטן', 'לקרב שכמות בסוף התנועה', 'לחזור עד יישור ידיים בלי לקרוס עם הגב'],
  mistake: 'נדנוד הגו קדימה ואחורה.', fix: 'גו כמעט סטטי, והמשיכה מגיעה מהידיים והשכמות.' });
E('bb_row', 'חתירה במוט', 'Barbell Row', 'back', ['biceps', 'hamstrings'], ['hpull'], ['barbell'], { kind: 'compound', level: 3, load: 'barbell', anim: 'row', contra: ['lowBack'],
  setup: 'עמידה ברוחב אגן, כיפוף מהירכיים עד שהגו כמעט אופקי, גב ניטרלי.',
  cues: ['למשוך את המוט לבטן התחתונה', 'גב ישר לאורך כל הסט', 'להוריד לאט עד יישור'],
  mistake: 'הגו מזדקף יותר ויותר בכל חזרה.', fix: 'משקל קל יותר ושמירה על אותה זווית גו לאורך הסט.' });
E('db_bent_row', 'חתירה בכפיפה במשקולות', 'Bent-over Dumbbell Row', 'back', ['biceps', 'hamstrings'], ['hpull'], ['dumbbells'], { kind: 'compound', level: 1, load: 'perHand', anim: 'row', contra: ['lowBack'],
  setup: 'עמידה ברוחב אגן, כיפוף מהירכיים עד שהגו נוטה כ־45°, משקולת בכל יד וגב ישר.',
  cues: ['למשוך את המשקולות לצדי הבטן', 'מרפקים קרובים לגוף', 'להוריד לאט בלי לשנות את זווית הגו'],
  mistake: 'הגו מזדקף עם כל חזרה.', fix: 'משקל קל יותר, ואפשר להישען עם הראש על משטח נמוך לתמיכה.' });
E('chest_sup_row', 'חתירה בתמיכת חזה', 'Chest-supported Dumbbell Row', 'back', ['biceps', 'shoulders'], ['hpull'], ['dumbbells', 'bench'], { kind: 'compound', level: 1, load: 'perHand', anim: 'row', tags: ['easy'],
  setup: 'שכיבה על הבטן על ספסל בשיפוע, משקולת בכל יד, ידיים תלויות.',
  cues: ['למשוך את המשקולות לצדי הגוף', 'לקרב שכמות', 'להוריד לאט'],
  mistake: 'הרמת החזה מהספסל.', fix: 'להצמיד את החזה לספסל לכל אורך הסט.' });
E('band_row', 'חתירה בגומייה', 'Band Row', 'back', ['biceps'], ['hpull'], ['bands'], { kind: 'compound', level: 1, load: 'band', anim: 'seatedRow', tags: ['easy'],
  setup: 'גומייה מעוגנת בגובה החזה או סביב כפות הרגליים בישיבה.',
  cues: ['למשוך את הידיים לבטן', 'לקרב שכמות', 'לחזור לאט נגד המתח'],
  mistake: 'שחרור מהיר של הגומייה.', fix: 'לספור 2 שניות בחזרה.' });
E('straight_arm_pd', 'משיכה בידיים ישרות', 'Straight-arm Pulldown', 'back', ['core'], ['vpull'], ['cable'], { load: 'cable', anim: 'pulldown', level: 2,
  setup: 'עמידה מול כבל עליון, ידיים ישרות על המוט, כיפוף קל מהירכיים.',
  cues: ['להוריד את המוט לירכיים בקשת', 'ידיים נשארות כמעט ישרות', 'לחזור לאט עד גובה העיניים'],
  mistake: 'כיפוף מרפקים שהופך את התרגיל ללחיצה למטה.', fix: 'לנעול מרפקים בכיפוף קל ולהקטין משקל.' });
E('face_pull', 'משיכת פנים', 'Face Pull', 'shoulders', ['back'], ['rear'], ['cable'], { load: 'cable', anim: 'facePull', level: 1,
  setup: 'כבל בגובה הפנים עם חבל, אחיזה עם אגודלים לאחור.',
  cues: ['למשוך לכיוון המצח ולפתוח את הידיים לצדדים', 'מרפקים גבוהים', 'לחזור לאט'],
  mistake: 'משיכה לצוואר עם משקל כבד מדי.', fix: 'משקל קל, עצירה של שנייה בסוף התנועה.' });
E('band_pull_apart', 'פתיחת גומייה', 'Band Pull-apart', 'shoulders', ['back'], ['rear'], ['bands'], { load: 'band', anim: 'lateralFront', level: 1, tags: ['easy'],
  setup: 'אחיזת גומייה מול החזה בידיים ישרות ברוחב כתפיים.',
  cues: ['לפתוח את הידיים לצדדים עד שהגומייה נוגעת בחזה', 'לקרב שכמות', 'לחזור לאט'],
  mistake: 'הרמת כתפיים.', fix: 'כתפיים למטה, ולבחור גומייה קלה יותר.' });

// ---------- כתפיים ----------
E('db_ohp', 'לחיצת כתפיים במשקולות יד', 'Dumbbell Shoulder Press', 'shoulders', ['triceps'], ['vpush'], ['dumbbells'], { kind: 'compound', level: 1, load: 'perHand', anim: 'ohp', contra: ['overhead'],
  setup: 'ישיבה או עמידה, משקולות בגובה הכתפיים, כפות ידיים קדימה.',
  cues: ['לדחוף מעל הראש עד כמעט יישור', 'צלעות למטה, בלי לקמר את הגב', 'להוריד לגובה הסנטר-כתף'],
  mistake: 'קימור חזק בגב התחתון.', fix: 'לכווץ בטן וישבן, או לבצע בישיבה עם משענת.' });
E('bb_ohp', 'לחיצת כתפיים במוט', 'Barbell Overhead Press', 'shoulders', ['triceps', 'core'], ['vpush'], ['barbell', 'rack'], { kind: 'compound', level: 3, load: 'barbell', anim: 'ohp', contra: ['overhead', 'lowBack'], tags: ['strengthMain'],
  setup: 'עמידה, מוט על הכתפיים הקדמיות, אחיזה מעט רחבה מהכתפיים.',
  cues: ['להזיז את הראש מעט לאחור ולדחוף את המוט בקו ישר', 'להכניס את הראש מתחת למוט בסוף', 'ישבן ובטן מכווצים'],
  mistake: 'הישענות לאחור והפיכת התרגיל ללחיצת חזה עליונה.', fix: 'להקטין משקל ולשמור את הצלעות למטה.' });
E('m_shoulder_press', 'לחיצת כתפיים במכונה', 'Machine Shoulder Press', 'shoulders', ['triceps'], ['vpush'], ['shoulderPressM'], { kind: 'compound', level: 1, load: 'machine', anim: 'ohp', contra: ['overhead'],
  setup: 'מושב בגובה שבו הידיות בגובה הכתפיים.',
  cues: ['לדחוף למעלה עד כמעט יישור', 'גב צמוד למשענת', 'להוריד לאט'],
  mistake: 'מושב נמוך מדי.', fix: 'לכוונן כך שהידיות מתחילות בגובה הכתף.' });
E('db_lateral', 'הרחקת כתפיים במשקולות', 'Dumbbell Lateral Raise', 'shoulders', [], ['lateral'], ['dumbbells'], { load: 'perHand', anim: 'lateralFront', level: 1,
  setup: 'עמידה, משקולות לצד הגוף, מרפקים כפופים מעט.',
  cues: ['להרים לצדדים עד גובה הכתפיים', 'להוביל עם המרפקים', 'להוריד לאט'],
  mistake: 'תנופה עם הגוף ומשקל כבד מדי.', fix: 'משקל קל יותר וספירה של 2 שניות בירידה.' });
E('cable_lateral', 'הרחקת כתף בכבל', 'Cable Lateral Raise', 'shoulders', [], ['lateral'], ['cable'], { load: 'cable', anim: 'lateralFront', level: 2,
  setup: 'עמידה לצד כבל נמוך, אחיזה ביד הרחוקה.',
  cues: ['להרים לצד עד גובה הכתף', 'גוף יציב', 'להוריד לאט נגד המתח'],
  mistake: 'משיכה עם הטרפז.', fix: 'כתפיים למטה ומשקל קל.' });
E('rear_delt_fly', 'פרפר הפוך בכפיפה', 'Bent-over Rear Delt Fly', 'shoulders', ['back'], ['rear'], ['dumbbells'], { load: 'perHand', anim: 'rearFly', level: 1, contra: ['lowBack'],
  setup: 'כיפוף מהירכיים עם גב ישר, משקולות תלויות מתחת לכתפיים.',
  cues: ['לפתוח את הידיים לצדדים', 'מרפקים כפופים מעט', 'לעצור רגע למעלה'],
  mistake: 'קירוב שכמות חזק שמעביר את העבודה לגב.', fix: 'לחשוב על ״להרחיק את הידיים״ ולא על קירוב שכמות.' });
E('pike_pushup', 'שכיבות סמיכה בפייק', 'Pike Push-up', 'shoulders', ['triceps'], ['vpush'], [], { kind: 'compound', level: 2, load: 'bodyweight', anim: 'ohp', contra: ['overhead', 'wrist', 'floor'],
  setup: 'ידיים ורגליים על הרצפה, אגן גבוה, גוף בצורת V הפוכה.',
  cues: ['להוריד את הראש לכיוון הרצפה בין הידיים', 'מרפקים לאחור באלכסון', 'לדחוף חזרה'],
  mistake: 'אגן יורד ותרגיל הופך לשכיבת סמיכה רגילה.', fix: 'לקרב את הרגליים לידיים כדי להרים את האגן.' });

// ---------- ידיים ----------
E('db_curl', 'כפיפת מרפקים במשקולות', 'Dumbbell Curl', 'biceps', [], ['biceps'], ['dumbbells'], { load: 'perHand', anim: 'curl', level: 1,
  setup: 'עמידה, משקולת בכל יד, כפות ידיים קדימה.',
  cues: ['לכופף את המרפקים עד שהמשקולות ליד הכתפיים', 'מרפקים צמודים לגוף', 'להוריד עד יישור'],
  mistake: 'תנופה עם הגב.', fix: 'עמידה עם הגב לקיר או משקל קל יותר.' });
E('hammer_curl', 'כפיפת פטיש', 'Hammer Curl', 'biceps', [], ['biceps'], ['dumbbells'], { load: 'perHand', anim: 'curl', level: 1,
  setup: 'עמידה, משקולות בצדי הגוף, כפות ידיים פונות זו לזו.',
  cues: ['לכופף מרפקים ולשמור על אחיזה ניטרלית', 'מרפקים צמודים', 'ירידה איטית'],
  mistake: 'מרפקים זזים קדימה.', fix: 'לקבע מרפקים לצד הגוף.' });
E('bb_curl', 'כפיפת מרפקים במוט', 'Barbell Curl', 'biceps', [], ['biceps'], ['barbell'], { load: 'barbell', anim: 'curl', level: 1, contra: ['wrist'],
  setup: 'עמידה, אחיזת מוט ברוחב כתפיים, כפות ידיים קדימה.',
  cues: ['לכופף עד גובה הכתפיים', 'גוף יציב', 'להוריד עד יישור מלא'],
  mistake: 'קימור גב בסוף הסט.', fix: 'לעצור את הסט כשצריך תנופה.' });
E('cable_curl', 'כפיפת מרפקים בכבל', 'Cable Curl', 'biceps', [], ['biceps'], ['cable'], { load: 'cable', anim: 'curl', level: 1,
  setup: 'עמידה מול כבל נמוך עם מוט קצר.',
  cues: ['לכופף מרפקים', 'מרפקים צמודים', 'לחזור לאט'],
  mistake: 'הישענות לאחור.', fix: 'צעד קטן לאחור ועמידה זקופה.' });
E('band_curl', 'כפיפת מרפקים בגומייה', 'Band Curl', 'biceps', [], ['biceps'], ['bands'], { load: 'band', anim: 'curl', level: 1, tags: ['easy'],
  setup: 'עמידה על הגומייה ואחיזה בקצוות.',
  cues: ['לכופף מרפקים', 'מרפקים צמודים', 'ירידה איטית'], mistake: 'שחרור מהיר.', fix: 'לספור 2 שניות בירידה.' });
E('pushdown', 'פשיטת מרפקים בכבל', 'Triceps Pushdown', 'triceps', [], ['triceps'], ['cable'], { load: 'cable', anim: 'pushdown', level: 1,
  setup: 'עמידה מול כבל עליון, מרפקים צמודים לגוף.',
  cues: ['לדחוף למטה עד יישור', 'מרפקים לא זזים', 'לחזור עד זווית של 90° בערך'],
  mistake: 'הגוף נשען על המוט.', fix: 'גו זקוף ומשקל שמאפשר יישור מלא.' });
E('oh_db_ext', 'פשיטת מרפקים מעל הראש', 'Overhead Dumbbell Extension', 'triceps', [], ['triceps'], ['dumbbells'], { load: 'singleDB', anim: 'overheadExt', level: 1, contra: ['overhead'],
  setup: 'ישיבה או עמידה, משקולת אחת בשתי ידיים מעל הראש.',
  cues: ['להוריד את המשקולת מאחורי הראש', 'מרפקים מצביעים קדימה-למעלה', 'ליישר בחזרה'],
  mistake: 'מרפקים נפתחים לצדדים.', fix: 'משקל קל יותר וקירוב מרפקים.' });
E('skull_crusher', 'פשיטת מרפקים בשכיבה', 'Dumbbell Skull Crusher', 'triceps', [], ['triceps'], ['dumbbells', 'bench'], { load: 'perHand', anim: 'skull', level: 2,
  setup: 'שכיבה על ספסל, משקולות מעל החזה בידיים ישרות.',
  cues: ['לכופף מרפקים ולהוריד ליד הרקות', 'זרועות כמעט קבועות', 'ליישר בחזרה'],
  mistake: 'הזרועות זזות והתרגיל הופך ללחיצה.', fix: 'לקבע את הזרוע העליונה ולנוע רק במרפק.' });
E('bench_dip', 'מקבילים על ספסל', 'Bench Dip', 'triceps', ['chest'], ['triceps'], ['bench'], { load: 'bodyweight', anim: 'dip', level: 1, contra: ['overhead', 'wrist'],
  setup: 'ידיים על קצה ספסל מאחור, רגליים קדימה.',
  cues: ['לרדת עד זווית 90° במרפק', 'גב קרוב לספסל', 'לדחוף למעלה'],
  mistake: 'ירידה עמוקה מדי.', fix: 'לעצור ב־90°.' });
E('band_pushdown', 'פשיטת מרפקים בגומייה', 'Band Pushdown', 'triceps', [], ['triceps'], ['bands'], { load: 'band', anim: 'pushdown', level: 1, tags: ['easy'],
  setup: 'גומייה מעוגנת גבוה (משקוף/דלת).',
  cues: ['לדחוף למטה עד יישור', 'מרפקים צמודים', 'חזרה איטית'], mistake: 'מרפקים זזים קדימה.', fix: 'לקבע מרפקים לצד הגוף.' });

// ---------- ירכיים וישבן ----------
E('bb_squat', 'סקוואט במוט', 'Barbell Back Squat', 'quads', ['glutes', 'hamstrings', 'core'], ['squat'], ['barbell', 'rack'], { kind: 'compound', level: 2, load: 'barbell', anim: 'squat', contra: ['kneeDeep', 'lowBack'], tags: ['strengthMain'],
  setup: 'מוט על הגב העליון, רגליים ברוחב כתפיים בערך, קצות אצבעות פונות מעט החוצה.',
  cues: ['לשבת למטה ובין הרגליים', 'ברכיים בכיוון קצות האצבעות', 'לקום בדחיפה מכל כף הרגל'],
  mistake: 'עקבים מתרוממים או ברכיים קורסות פנימה.', fix: 'עומק קטן יותר, משקל קל יותר ודחיפת הברכיים החוצה.' });
E('goblet_squat', 'סקוואט גביע', 'Goblet Squat', 'quads', ['glutes', 'core'], ['squat'], ['dumbbells'], { kind: 'compound', level: 1, load: 'singleDB', anim: 'squat', contra: ['kneeDeep'], tags: ['easy'],
  setup: 'משקולת אחת אנכית מול החזה, רגליים מעט רחבות מהכתפיים.',
  cues: ['לרדת בין הרגליים עם חזה זקוף', 'מרפקים בין הברכיים בתחתית', 'לקום בדחיפה מהעקבים ומכל כף הרגל'],
  mistake: 'החזה נופל קדימה.', fix: 'להחזיק את המשקולת צמוד לחזה ולהאט את הירידה.' });
E('kb_goblet', 'סקוואט גביע בקטלבל', 'Kettlebell Goblet Squat', 'quads', ['glutes', 'core'], ['squat'], ['kettlebell'], { kind: 'compound', level: 1, load: 'singleDB', anim: 'squat', contra: ['kneeDeep'], tags: ['easy'],
  setup: 'אחיזת הקטלבל בידיות מול החזה.',
  cues: ['לרדת עם חזה זקוף', 'ברכיים בכיוון האצבעות', 'לקום בדחיפה מכל כף הרגל'],
  mistake: 'עקבים מתרוממים.', fix: 'עמידה מעט רחבה יותר ועומק נוח.' });
E('leg_press', 'לחיצת רגליים', 'Leg Press', 'quads', ['glutes', 'hamstrings'], ['squat'], ['legPress'], { kind: 'compound', level: 1, load: 'machine', anim: 'legPress', contra: ['kneeDeep'],
  setup: 'גב וישבן צמודים למושב, כפות רגליים באמצע המשטח ברוחב אגן.',
  cues: ['להוריד את המשטח עד זווית נוחה בברך', 'ישבן לא מתרומם מהמושב', 'לדחוף בלי לנעול ברכיים'],
  mistake: 'ירידה עמוקה שמרימה את האגן מהמושב.', fix: 'לקצר טווח עד הנקודה שבה האגן עוד צמוד.' });
E('split_squat', 'סקוואט מפוצל', 'Dumbbell Split Squat', 'quads', ['glutes'], ['lunge'], ['dumbbells'], { kind: 'compound', level: 1, load: 'perHand', anim: 'lunge',
  setup: 'עמידה בצעד ארוך, משקולת בכל יד, עקב אחורי מורם.',
  cues: ['לרדת ישר למטה עד שהברך האחורית קרובה לרצפה', 'משקל על הרגל הקדמית', 'לבצע את כל החזרות ואז להחליף רגל'],
  mistake: 'צעד קצר מדי שמעמיס על הברך.', fix: 'להאריך את הצעד ולשמור על שוק קדמית כמעט אנכית.' });
E('bulgarian', 'סקוואט בולגרי', 'Bulgarian Split Squat', 'quads', ['glutes'], ['lunge'], ['dumbbells', 'bench'], { kind: 'compound', level: 2, load: 'perHand', anim: 'lunge', contra: ['kneeDeep'],
  setup: 'כף רגל אחורית על ספסל, רגל קדמית כצעד קדימה, משקולות בידיים.',
  cues: ['לרדת עד שהירך הקדמית כמעט מקבילה', 'גו נוטה מעט קדימה', 'לדחוף מכל כף הרגל הקדמית'],
  mistake: 'חוסר יציבות ונפילה לצד.', fix: 'להתחיל בלי משקל וליד קיר לתמיכה.' });
E('rev_lunge', 'מכרע לאחור', 'Reverse Lunge', 'quads', ['glutes'], ['lunge'], ['dumbbells'], { kind: 'compound', level: 1, load: 'perHand', anim: 'lunge',
  setup: 'עמידה, משקולות בצדי הגוף.',
  cues: ['לצעוד אחורה ולרדת עד שהברך קרובה לרצפה', 'גו זקוף', 'לחזור בדחיפה מהרגל הקדמית'],
  mistake: 'ברך קדמית קורסת פנימה.', fix: 'לכוון את הברך לאצבע השנייה ולהאט.' });
E('leg_ext', 'פשיטת ברכיים במכונה', 'Leg Extension', 'quads', [], ['quadIso'], ['legExt'], { load: 'machine', anim: 'legExt', level: 1,
  setup: 'ישיבה עם הברך בקו ציר המכונה, רפידה מעל הקרסול.',
  cues: ['ליישר את הברכיים עד כמעט יישור', 'לעצור שנייה למעלה', 'להוריד לאט'],
  mistake: 'בעיטה מהירה.', fix: 'קצב מבוקר וספירה בירידה.' });
E('step_up', 'עלייה על ספסל', 'Dumbbell Step-up', 'quads', ['glutes'], ['lunge'], ['dumbbells', 'step'], { kind: 'compound', level: 1, load: 'perHand', anim: 'lunge', tags: ['easy'],
  setup: 'עמידה מול משטח יציב בגובה הברך או נמוך יותר.',
  cues: ['רגל אחת על המשטח ולעלות בדחיפה ממנה', 'לא לדחוף מהרגל התחתונה', 'לרדת לאט'],
  mistake: 'קפיצה מהרגל התחתונה.', fix: 'משטח נמוך יותר והתמקדות ברגל העליונה.' });
E('bw_squat', 'סקוואט במשקל גוף', 'Bodyweight Squat', 'quads', ['glutes'], ['squat'], [], { kind: 'compound', level: 1, load: 'bodyweight', anim: 'squat', tags: ['easy'], contra: ['kneeDeep'],
  setup: 'עמידה ברוחב כתפיים, ידיים קדימה לאיזון.',
  cues: ['לשבת לאחור ולמטה', 'חזה זקוף', 'לקום בדחיפה מכל כף הרגל'],
  mistake: 'עקבים מתרוממים.', fix: 'לרדת לכיסא נמוך בהתחלה.' });
E('bb_rdl', 'דדליפט רומני במוט', 'Barbell Romanian Deadlift', 'hamstrings', ['glutes', 'back'], ['hinge'], ['barbell'], { kind: 'compound', level: 2, load: 'barbell', anim: 'hinge', contra: ['lowBack'],
  setup: 'עמידה ברוחב אגן, מוט מול הירכיים, ברכיים כפופות מעט.',
  cues: ['לדחוף את האגן לאחור והמוט מחליק לאורך הרגליים', 'גב ניטרלי', 'לעצור במתיחה בירך האחורית ולחזור'],
  mistake: 'עיגול הגב כדי להגיע נמוך יותר.', fix: 'לעצור כשהאגן מפסיק לנוע לאחור.' });
E('db_rdl', 'דדליפט רומני במשקולות', 'Dumbbell Romanian Deadlift', 'hamstrings', ['glutes', 'back'], ['hinge'], ['dumbbells'], { kind: 'compound', level: 1, load: 'perHand', anim: 'hinge', contra: ['lowBack'],
  setup: 'עמידה ברוחב אגן, משקולות מול הירכיים.',
  cues: ['אגן לאחור, משקולות קרובות לרגליים', 'גב ישר', 'לחזור בכיווץ ישבן'],
  mistake: 'כיפוף ברכיים עמוק שהופך לסקוואט.', fix: 'ברכיים כפופות מעט וקבועות.' });
E('deadlift', 'דדליפט', 'Conventional Deadlift', 'hamstrings', ['glutes', 'back', 'quads'], ['hinge'], ['barbell'], { kind: 'compound', level: 3, load: 'barbell', anim: 'deadlift', contra: ['lowBack'], tags: ['strengthMain'],
  setup: 'מוט מעל אמצע כף הרגל, אחיזה מחוץ לברכיים, גב ניטרלי.',
  cues: ['למתוח את הגב לפני שהמוט זז', 'לדחוף את הרצפה ברגליים', 'לסיים בעמידה זקופה בלי להישען לאחור'],
  mistake: 'המוט מתרחק מהגוף.', fix: 'להתחיל עם המוט צמוד לשוקיים ולשמור עליו קרוב.' });
E('leg_curl', 'כפיפת ברכיים במכונה', 'Leg Curl', 'hamstrings', [], ['hamIso'], ['legCurl'], { load: 'machine', anim: 'legCurl', level: 1,
  setup: 'כוונון כך שהברך בקו ציר המכונה, רפידה מעל העקב.',
  cues: ['לכופף ברכיים עד הסוף', 'אגן צמוד', 'לחזור לאט'],
  mistake: 'אגן מתרומם.', fix: 'משקל קל יותר וכיווץ בטן.' });
E('bb_hip_thrust', 'דחיקת אגן במוט', 'Barbell Hip Thrust', 'glutes', ['hamstrings'], ['glute'], ['barbell', 'bench'], { kind: 'compound', level: 2, load: 'barbell', anim: 'hipThrust',
  setup: 'גב עליון על קצה ספסל, מוט מרופד על האגן, כפות רגליים ברוחב אגן.',
  cues: ['לדחוף את האגן למעלה עד קו ישר מהברכיים לכתפיים', 'סנטר מעט פנימה', 'לעצור שנייה בכיווץ ישבן'],
  mistake: 'קימור הגב התחתון במקום הרמת אגן.', fix: 'צלעות למטה וסיום התנועה כשהאגן בקו הגוף.' });
E('db_hip_thrust', 'דחיקת אגן במשקולת', 'Dumbbell Hip Thrust', 'glutes', ['hamstrings'], ['glute'], ['dumbbells', 'bench'], { kind: 'compound', level: 1, load: 'singleDB', anim: 'hipThrust',
  setup: 'גב עליון על ספסל, משקולת אחת על האגן.',
  cues: ['להרים אגן עד קו ישר', 'לעצור שנייה למעלה', 'לרדת לאט'], mistake: 'רגליים קרובות מדי לגוף.', fix: 'שוקיים כמעט אנכיות בנקודה העליונה.' });
E('glute_bridge', 'גשר ישבן', 'Glute Bridge', 'glutes', ['hamstrings'], ['glute'], [], { load: 'bodyweight', anim: 'bridge', level: 1, tags: ['easy'], contra: ['floor'],
  setup: 'שכיבה על הגב, ברכיים כפופות וכפות רגליים על הרצפה.',
  cues: ['להרים אגן עד קו ישר', 'לכווץ ישבן למעלה', 'לרדת לאט'],
  mistake: 'דחיפה מהגב התחתון.', fix: 'לכווץ בטן לפני ההרמה.' });
E('kb_swing', 'הנפת קטלבל', 'Kettlebell Swing', 'glutes', ['hamstrings', 'core'], ['hinge'], ['kettlebell'], { kind: 'compound', level: 3, load: 'singleDB', anim: 'hinge', contra: ['lowBack'],
  setup: 'עמידה מעט רחבה, קטלבל לפני הרגליים.',
  cues: ['להניף בין הרגליים בכיפוף ירכיים', 'דחיפת אגן חדה קדימה', 'הידיים רק מלוות את הקטלבל'],
  mistake: 'הרמה עם הידיים במקום מהאגן.', fix: 'לתרגל קודם דדליפט רומני וכיפוף ירכיים.' });

// ---------- תאומים ----------
E('calf_raise', 'הרמת עקבים בעמידה', 'Standing Calf Raise', 'calves', [], ['calf'], [], { load: 'bodyweight', anim: 'calf', level: 1, tags: ['easy'],
  setup: 'עמידה על קצה מדרגה או על הרצפה, יד על קיר לאיזון. אפשר להחזיק משקולת.',
  cues: ['לעלות גבוה על קצות האצבעות', 'לעצור שנייה למעלה', 'לרדת לאט עד מתיחה'],
  mistake: 'קפיצות קצרות בלי טווח.', fix: 'עצירה למעלה ולמטה בכל חזרה.' });
E('leg_press_calf', 'הרמת עקבים במכונת רגליים', 'Leg Press Calf Raise', 'calves', [], ['calf'], ['legPress'], { load: 'machine', anim: 'calf', level: 1,
  setup: 'כריות כפות הרגליים על תחתית המשטח, ברכיים כמעט ישרות.',
  cues: ['לדחוף עם קצות האצבעות', 'עצירה בכיווץ', 'חזרה איטית עד מתיחה'],
  mistake: 'כיפוף ברכיים.', fix: 'ברכיים קבועות, משקל קל יותר.' });

// ---------- ליבה ----------
E('plank', 'פלאנק', 'Plank', 'core', ['shoulders'], ['core'], [], { load: 'timed', anim: 'plank', level: 1, tags: ['easy'], contra: ['floor'],
  setup: 'אמות על הרצפה מתחת לכתפיים, גוף בקו ישר.',
  cues: ['לכווץ בטן וישבן', 'לנשום באופן רגיל', 'לעצור כשהאגן מתחיל לשקוע'],
  mistake: 'אגן גבוה או שוקע.', fix: 'מראה או צילום קצר לבדיקת הקו.' });
E('side_plank', 'פלאנק צד', 'Side Plank', 'core', [], ['core'], [], { load: 'timed', anim: 'plank', level: 1, contra: ['floor'],
  setup: 'שכיבה על הצד, אמה מתחת לכתף, אגן מורם.',
  cues: ['גוף בקו ישר', 'אגן גבוה', 'להחליף צד'], mistake: 'אגן צונח.', fix: 'להתחיל עם ברכיים כפופות על הרצפה.' });
E('dead_bug', 'דד באג', 'Dead Bug', 'core', [], ['core'], [], { load: 'bodyweight', anim: 'deadBug', level: 1, tags: ['easy'], contra: ['floor'],
  setup: 'שכיבה על הגב, ידיים למעלה וברכיים ב־90°.',
  cues: ['להרחיק יד ורגל נגדיות לאט', 'גב תחתון צמוד לרצפה', 'לחזור ולהחליף צד'],
  mistake: 'הגב מתקמר מהרצפה.', fix: 'לקצר את טווח הרגל.' });
E('cable_crunch', 'כפיפות בטן בכבל', 'Cable Crunch', 'core', [], ['core'], ['cable'], { load: 'cable', anim: 'crunch', level: 2,
  setup: 'כריעה מול כבל עליון עם חבל ליד הראש.',
  cues: ['לגלגל את הגו למטה מהבטן', 'אגן קבוע', 'לחזור לאט'], mistake: 'משיכה עם הידיים.', fix: 'ידיים צמודות לראש לאורך כל התנועה.' });
E('hanging_knee', 'הרמת ברכיים בתלייה', 'Hanging Knee Raise', 'core', [], ['core'], ['pullupBar'], { load: 'bodyweight', anim: 'kneeRaise', level: 2, contra: ['overhead'],
  setup: 'תלייה על מוט, כתפיים פעילות.',
  cues: ['להרים ברכיים לחזה', 'לגלגל את האגן מעט', 'לרדת בשליטה בלי נדנוד'], mistake: 'נדנוד.', fix: 'עצירה קצרה בתחתית כל חזרה.' });
E('pallof', 'פאלוף פרס', 'Pallof Press', 'core', [], ['core'], ['bands'], { load: 'band', anim: 'pallof', level: 1, tags: ['easy'],
  setup: 'עמידה לצד גומייה או כבל מעוגנים בגובה החזה.',
  cues: ['לדחוף את הידיים קדימה מול החזה', 'לא לתת לגוף להסתובב', 'לחזור לחזה'], mistake: 'סיבוב הגו.', fix: 'עמידה רחבה יותר וגומייה קלה יותר.' });
E('cable_pallof', 'פאלוף פרס בכבל', 'Cable Pallof Press', 'core', [], ['core'], ['cable'], { load: 'cable', anim: 'pallof', level: 1,
  setup: 'עמידה לצד כבל בגובה החזה.', cues: ['לדחוף קדימה', 'גוף לא מסתובב', 'חזרה איטית'], mistake: 'סיבוב הגו.', fix: 'משקל קל יותר.' });

export const EXERCISES = L;
export const EX = Object.fromEntries(L.map((e) => [e.id, e]));

export function exAvailable(ex, eqSet) { return ex.equip.every((q) => eqSet.has(q)); }
export function exLocation(ex) { return ex.equip.some((q) => GYM_ONLY.includes(q)) ? 'gym' : 'home'; }
export function exMuscleLabel(ex) { return MUSCLES[ex.primary]; }
// חיפוש בעברית ובאנגלית
export function searchExercises(q, f = {}) {
  const s = (q || '').trim().toLowerCase();
  return L.filter((e) => {
    if (s && !(e.he.includes(s) || e.en.toLowerCase().includes(s) || MUSCLES[e.primary].includes(s))) return false;
    if (f.group && !MUSCLE_GROUPS[f.group].includes(e.primary)) return false;
    if (f.equip && !(f.equip === 'none' ? e.equip.length === 0 : e.equip.includes(f.equip))) return false;
    if (f.level && e.level !== Number(f.level)) return false;
    if (f.loc && exLocation(e) !== f.loc && !(f.loc === 'gym')) return false; // כל תרגיל ביתי אפשרי גם בחדר כושר
    return true;
  });
}
