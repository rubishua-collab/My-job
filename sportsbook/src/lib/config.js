// הגדרות מרוכזות. מפתחות ספקים נקראים רק מצד השרת (משתני סביבה / AWS Secrets Manager).
const env = process.env;
const num = (v, d) => (v === undefined || v === '' ? d : Number(v));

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
  feedStaleMs: num(env.FEED_STALE_MS, 4000),               // מעבר לזה — ״העדכון מתעכב״ והשהיית שווקים
  feedDownMs: num(env.FEED_DOWN_MS, 15000),
  liveBetDelayMs: num(env.LIVE_BET_DELAY_MS, 0),           // השהיית קבלת הימור בלייב (לפי מדיניות הסיכון)
  matchAutoThreshold: num(env.MATCH_AUTO_THRESHOLD, 0.92), // ציון התאמה אוטומטית בין שני החיבורים
  providers: {
    liveData: env.LIVE_DATA_PROVIDER || 'demo',            // demo | sportradar
    odds: env.ODDS_PROVIDER || 'demo',                     // demo | sportradar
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
