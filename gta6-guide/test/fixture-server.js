// אתרי מקור מדומים לבדיקות בלבד (תוכן בדוי, לא מידע על המשחק).
// אותו שרת נגיש בשני שמות מארח שונים (127.0.0.1 ו־localhost) כדי לדמות שני אתרים בלתי תלויים.
import http from 'node:http';

export function makeState() {
  return {
    stashReward: 5000,
    withCode: false,
    bDown: false,
  };
}

const article = (host, title, body, date) => `<item><title>${title}</title><link>http://${host}/article/${encodeURIComponent(title)}</link><pubDate>${date}</pubDate><description>${body}</description></item>`;

function feedA(st, host) {
  const items = [
    { type: 'mission', key: 'fixture-heist', name_en: 'Fixture Heist', name_he: 'שוד הבדיקה', aliases: ['השוד הראשון'], order: 1, chapter: 'פרק 1',
      start_place: 'fixture-diner', reward_he: 'פותח את משימת המרדף', reward_money: 2000, est_minutes: 15,
      steps: [
        { key: 'drive', title_he: 'נוסעים לדיינר', title_en: 'Go to the diner', tags: ['trigger', 'find'], place: 'fixture-diner', buttons: ['cross'], buttons_verified: true,
          hints: ['עצור את הרכב לגמרי בתוך העיגול הצהוב — המשימה ממשיכה רק כשהרכב עומד', 'אם עדיין לא קורה כלום, צא מהרכב וחזור אליו'],
          solution: ['סע לדיינר שבווייס סיטי', 'היכנס לעיגול הצהוב', 'עצור לגמרי ולחץ ✕ כשמופיעה ההנחיה'] },
        { key: 'escape', title_he: 'בורחים מהמשטרה', tags: ['chase'], hints: ['היכנס לחניון מקורה כדי לשבור קשר עין'], solution: ['פנה לחניון', 'חכה שהכוכבים ייעלמו'] },
      ] },
    { type: 'mission', key: 'fixture-chase', name_en: 'Fixture Chase', name_he: 'מרדף הבדיקה', order: 2, prerequisites: ['fixture-heist'], est_minutes: 25,
      steps: [{ key: 'follow', title_he: 'עוקבים אחרי הרכב', hints: ['שמור מרחק'], solution: ['שמור מרחק בינוני'] }] },
    { type: 'place', key: 'fixture-diner', name_en: 'Fixture Diner', name_he: 'דיינר הבדיקה', region: 'Vice City', kind: 'mission', x: 700, y: 560,
      what_he: 'נקודת ההתחלה של משימת השוד', how_to_get_he: 'בצד המזרחי של העיר, מול החוף', identify_he: 'שלט ניאון ורוד', mission: 'fixture-heist', time_he: 'פתוח 08:00–22:00 במשחק' },
    { type: 'place', key: 'fixture-cash-stash', name_en: 'Fixture Cash Stash', name_he: 'מחבוא המזומנים', region: 'Vice City', kind: 'money', x: 735, y: 610,
      what_he: 'תיק מזומנים מתחת לגשר', money: 'fixture-stash', floor_he: 'קומת הקרקע, מתחת לגשר', repeatable: false,
      items: [{ key: 'bag', title_he: 'תיק מזומנים', title_en: 'Cash Bag', collectible: true, money: 'fixture-stash' }] },
    { type: 'place', key: 'fixture-lookout', name_en: 'Fixture Lookout', name_he: 'תצפית הבדיקה', region: 'Grassrivers', kind: 'special', what_he: 'נקודת תצפית על הביצות' },
    { type: 'money', key: 'fixture-stash', name_en: 'Fixture Cash Stash', name_he: 'מחבוא המזומנים', place: 'fixture-cash-stash', one_time: true,
      reward_min: st.stashReward, reward_max: st.stashReward, minutes: 5, start_he: 'מתחת לגשר במזרח העיר', how_he: 'אסוף את התיק', requires_missions: ['fixture-heist'] },
    { type: 'money', key: 'fixture-taxi', name_en: 'Fixture Taxi Shifts', name_he: 'משמרות מונית', region: 'Grassrivers', one_time: false,
      reward_min: 800, reward_max: 1200, cost: 100, minutes: 12, how_he: 'הסע נוסעים', conditions_he: 'טיפ גבוה יותר על נסיעה מהירה' },
    { type: 'code_method', method: 'buttons', title_he: 'רצף כפתורים בזמן משחק', steps_he: ['ודא שאתה במצב סיפור ולא בתפריט', 'הקש את הרצף בזמן שהדמות שולטת'] },
  ];
  if (st.withCode) items.push({ type: 'code', name_en: 'Fixture Infinite Ammo', name_he: 'תחמושת אינסופית', effect_he: 'תחמושת בלתי מוגבלת לכל הנשקים', category_he: 'נשק',
    keywords_he: ['כדורים', 'תחמושת'], platforms: ['PS5', 'Xbox Series X|S'], method: 'buttons', inputs: ['R1', 'R2', 'L1', 'cross', 'left', 'down', 'right', 'up'],
    where: 'anywhere', confirm_he: 'מופיעה הודעה ״Cheat Activated״', duration_he: 'עד שמכבים', cancel_he: 'הזן את הרצף שוב', effects_he: 'מבטל גביעים עד לטעינת שמירה' });
  return { format: 'gta6guide/v1', game: 'GTA VI', platforms: ['PS5'], map: { system: 'leonida-1000', allow_in_apps: true }, items, feeds: [`http://${host}/a/rss.xml`] };
}
function feedB(st, host) {
  const items = [
    { type: 'money', key: 'fixture-stash', name_en: 'Fixture Cash Stash', name_he: 'מחבוא המזומנים', one_time: true, reward_min: 5000, reward_max: 5000 },
    { type: 'code_method', method: 'buttons', title_he: 'רצף כפתורים', steps_he: ['הקש את הרצף בזמן משחק'] },
    { type: 'place', key: 'other-game-spot', name_en: 'Vinewood Sign', game: 'GTA V', kind: 'special' },
  ];
  if (st.withCode) items.push({ type: 'code', name_en: 'Unlimited Ammo', platforms: ['PS5'], method: 'buttons', inputs: ['R1', 'R2', 'L1', 'cross', 'left', 'down', 'right', 'up'], effect_he: 'תחמושת' });
  return { format: 'gta6guide/v1', game: 'GTA VI', items, feeds: [`http://${host}/b/rss.xml`] };
}
function rss(st, host, who) {
  const items = [
    article(host, `GTA 6 guide roundup ${who}`, 'General GTA 6 tips', 'Mon, 07 Dec 2026 10:00:00 GMT'),
    article(host, 'Rumor: GTA 6 DLC leaked by insider', 'GTA 6 rumor', 'Tue, 08 Dec 2026 10:00:00 GMT'),
    article(host, 'GTA V Los Santos money guide', 'Los Santos GTA Online', 'Tue, 08 Dec 2026 10:00:00 GMT'),
  ];
  if (st.withCode) items.push(article(host, `GTA 6 cheat confirmed: Fixture Infinite Ammo works on PS5 (${who})`, 'The Fixture Infinite Ammo cheat for GTA 6', new Date().toUTCString()));
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>${who}</title>${items.join('')}</channel></rss>`;
}

export function startFixture(st = makeState()) {
  const srv = http.createServer((req, res) => {
    const host = req.headers.host;
    const u = new URL(req.url, `http://${host}`);
    const json = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/robots.txt') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('User-agent: *\nDisallow: /private/\n'); }
    if (u.pathname === '/a/feed.json') return json(feedA(st, host));
    if (u.pathname === '/b/feed.json') { if (st.bDown) { res.writeHead(503); return res.end('down'); } return json(feedB(st, host)); }
    if (u.pathname === '/a/rss.xml') { res.writeHead(200, { 'content-type': 'application/rss+xml' }); return res.end(rss(st, host, 'Site A')); }
    if (u.pathname === '/b/rss.xml') { res.writeHead(200, { 'content-type': 'application/rss+xml' }); return res.end(rss(st, host, 'Site B')); }
    if (u.pathname === '/private/feed.json') return json(feedA(st, host));
    res.writeHead(404); res.end();
  });
  return new Promise((resolve) => srv.listen(0, () => resolve({ port: srv.address().port, st, close: () => srv.close() })));
}
