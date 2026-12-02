// הגדרות מרוכזות. מפתחות ספקים נקראים רק מצד השרת (משתני סביבה / AWS Secrets Manager).
const env = process.env;
const num = (v, d) => (v === undefined || v === '' ? d : Number(v));
// TifoSports שולח אות חיים כל 10 שניות — ״העדכון מתעכב״ נקבע לפי אות החיים ולא לפי שקט בין הודעות
// בחירה אוטומטית: אם לא נקבע ספק במפורש ויש מפתח TifoSports בשרת — עובדים מול TifoSports
const unset = (v) => !v || v === 'auto';
const AUTO = unset(env.ODDS_PROVIDER) && unset(env.LIVE_DATA_PROVIDER) ? (env.TIFOSPORTS_API_KEY ? 'tifo' : 'demo') : null;
const TIFO = AUTO === 'tifo' || env.ODDS_PROVIDER === 'tifo' || env.LIVE_DATA_PROVIDER === 'tifo';

export const config = {
  mode: env.APP_MODE === 'real' ? 'real' : 'demo',
  region: env.REGION || env.AWS_REGION || 'local',          // אזור השרת — רק האזור הפעיל מאשר טפסים          // הפרדה בין הדגמה לכסף אמיתי
  // בענן: PGHOST/PGUSER/PGPASSWORD מ-Secrets Manager; מקומית: DATABASE_URL
  databaseUrl: env.DATABASE_URL || (env.PGHOST ? undefined : 'postgres://orbet:orbet@localhost:5432/orbet'),
  port: num(env.PORT, 8080),
  playerHost: (env.PLAYER_HOST || 'localhost').toLowerCase(),
  adminHost: (env.ADMIN_HOST || 'admin.localhost').toLowerCase(),
  cookieSecure: env.COOKIE_SECURE === '1',
  sessionHours: num(env.SESSION_HOURS, 12),
  adminSessionHours: num(env.ADMIN_SESSION_HOURS, 8),
  // שירות הקליטה
  feedStaleMs: num(env.FEED_STALE_MS, TIFO ? 31000 : 4000),               // מעבר לזה — ״העדכון מתעכב״ והשהיית שווקים
  feedDownMs: num(env.FEED_DOWN_MS, TIFO ? 31000 : 15000),
  liveBetDelayMs: num(env.LIVE_BET_DELAY_MS, 0),           // השהיית קבלת הימור בלייב (לפי מדיניות הסיכון)
  matchAutoThreshold: num(env.MATCH_AUTO_THRESHOLD, 0.92), // ציון התאמה אוטומטית בין שני החיבורים
  providers: {
    liveData: (unset(env.LIVE_DATA_PROVIDER) ? AUTO : env.LIVE_DATA_PROVIDER) || 'demo', // demo | sportradar | tifo | auto
    odds: (unset(env.ODDS_PROVIDER) ? AUTO : env.ODDS_PROVIDER) || 'demo',             // demo | sportradar | tifo | auto
  },
  // TifoSports: REST + WebSocket (פרוטוקול Pusher). המפתח נקרא רק כאן, בשרת — לא נשלח לדפדפן ולא נרשם בלוגים.
  tifo: {
    apiKey: env.TIFOSPORTS_API_KEY || '',
    apiBase: (env.TIFO_API_BASE || 'https://api.tifosports.com/v1').replace(/\/$/, ''),
    wsUrl: env.TIFO_WS_URL || 'wss://ws.tifosports.com:443/app/284f4b1f03a30d287df0?protocol=7&client=orbet&version=1.0',
    channel: 'private-feed.pro',
    // שער יציאה עם כתובת IP קבועה (CONNECT proxy). ריק = יציאה ישירה מהשרת.
    proxyUrl: env.TIFO_PROXY_URL || '',
    sports: (env.TIFO_SPORTS || 'soccer,basketball,tennis,ice_hockey').split(',').map((x) => x.trim()).filter(Boolean),
    upcomingDays: num(env.TIFO_UPCOMING_DAYS, 3),
    // קבוצות שווקים שנשמרות (all = הכול). כל שוק נשמר עם מזהה הספק.
    marketGroups: (env.TIFO_MARKET_GROUPS || 'result,totals,handicap,periods').split(',').map((x) => x.trim()),
    checkTimeoutMs: num(env.TIFO_CHECK_TIMEOUT_MS, 2000),
    restPerMinute: num(env.TIFO_REST_PER_MIN, 100),        // מגבלת הספק: 120 בדקה — משאירים מרווח
    checksPerMinute: num(env.TIFO_CHECKS_PER_MIN, 550),    // בדיקות טופס: 600 בדקה
    scoreRefreshMs: num(env.TIFO_SCORE_REFRESH_MS, 10000), // אחרי שינוי תוצאה: אם לא הגיע עדכון שווקים — טוענים את המשחק מחדש
  },
  sportradar: {
    uofToken: env.SR_UOF_TOKEN || '',
    uofBookmakerId: env.SR_UOF_BOOKMAKER_ID || '',
    uofHost: env.SR_UOF_HOST || 'mq.betradar.com',         // סביבת אינטגרציה: stgmq.betradar.com
    uofApiHost: env.SR_UOF_API_HOST || 'api.betradar.com', // סביבת אינטגרציה: stgapi.betradar.com
    uofNodeId: num(env.SR_UOF_NODE_ID, 1),
    ldHost: env.SR_LD_HOST || '',
    ldPort: num(env.SR_LD_PORT, 2017),
    ldUser: env.SR_LD_USER || '',
    ldPass: env.SR_LD_PASS || '',
  },
};

// הגדרות חיבור למסד — TLS עם אימות תעודת RDS כשנדרש (NODE_EXTRA_CA_CERTS מצביע על חבילת ה-CA של RDS)
export function pgOptions(extra = {}) {
  // keepAlive: חיבורים ארוכים (נעילת מנהיג, LISTEN) לא נסגרים כשהם שקטים
  const o = { keepAlive: true, keepAliveInitialDelayMillis: 10000, ...extra };
  if (config.databaseUrl) o.connectionString = config.databaseUrl;
  if (env.PGSSLMODE === 'require' || env.PGSSLMODE === 'verify-full') o.ssl = { rejectUnauthorized: true };
  return o;
}
