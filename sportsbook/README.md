# אורבט — אתר הימורי ספורט בעברית, ליין רץ ומערכת ניהול היררכית

אתר שחקנים בעברית מלאה (מימין לשמאל) עם הימורים לפני משחק ובלייב. פאנל ניהול נפרד בדומיין `admin.<הדומיין>`. שירות קליטה קבוע ונפרד לשני חיבורי הנתונים (נתוני משחק + יחסים).

> **סביבת הדגמה בלבד עד שיוגדרו רישוי ואימות.** המערכת עולה במצב `demo` עם יתרות בדיקה וסימון קבוע במסך. במצב `real` השרת לא יקבל אף טופס עד שכל פריטי ״רישוי וציות״ יסומנו כמאומתים, עם אסמכתה. בישראל הימורי ספורט פרטיים בלי רישיון אסורים בחוק; ההפעלה המסחרית תלויה ברישיון בשוק שבו המערכת תפעל.

## מבנה

| רכיב | קובץ / תיקייה | תפקיד |
|---|---|---|
| שרת API + WebSocket | `src/api/` | אתר השחקנים (Host ראשי) ופאנל הניהול (`admin.*`) — אותו קוד, הפרדה מלאה לפי דומיין, עוגיות נפרדות ו־API נפרד |
| שירות קליטה | `src/ingest/` | תהליך קבוע. שני חיבורים נפרדים: `live_data` ו-`odds`. זיהוי ניתוק/עיכוב, השלמת אירועים, סינון כפילויות, נעילת ״מופע פעיל אחד״ |
| מתאמי ספק | `src/ingest/providers/` | `demo.js` (ספק הדגמה עם כפתורים), `sportradar-uof.js` (Unified Odds Feed), `sportradar-ld.js` (Live Data) |
| ליבה עסקית | `src/domain/` | עיבוד פיד, השהיית/פתיחת שווקים, קבלת טופס וחיוב בפעולה אחת, הכרעה ותיקון, הרשאות, משחק אחראי, דוחות, ציות, יומן ביקורת |
| מסד נתונים | `src/db/schema.sql` | PostgreSQL. סכומים באגורות. מצב שוק מחושב בטריגר מתוך סיבות ההשהיה |
| ממשק שחקנים | `public/player/` | מותאם לאייפון ביד אחת (ניווט תחתון, טופס כגיליון תחתון), שלוש עמודות במחשב |
| ממשק ניהול | `public/admin/` | היררכיה, דוחות עם פירוט, חיבורים, התאמות, כיסוי, ציות, ביקורת, ספק הדגמה |
| בדיקת זמנים | `src/domain/timing.js`, `src/domain/reviews.js` | כלל 25 השניות, ציר ראיות, פניות, ערעורים, הכרעה כספית אחת |
| תשתית | `infra/aws/` | Terraform: אזור ראשי ב־3 אזורי זמינות + אזור גיבוי, Aurora Global, CloudFront, WAF, Shield, KMS, גיבויים חוצי אזור |

## הפעלה מקומית

```bash
# דרישות: Node.js 22, PostgreSQL 14+
createdb orbet            # או: DATABASE_URL=postgres://user:pass@host/db
npm install
npm run seed              # סכמה, ענפים, ליגות, אדמין ראשי ומשתמשי הדגמה
npm run dev               # שירות קליטה + API כשני תהליכים
```

- אתר השחקנים: http://localhost:8080 — `player1` / `Player!2345`
- פאנל הניהול: http://admin.localhost:8080 — `owner` / `Owner!2345`. בכניסה הראשונה מוצג קוד QR לאפליקציית אימות (חובה).
- משתמשי הדגמה נוספים: `admin1` / `Admin!2345`, `agent1` / `Agent!2345`.
- ספק ההדגמה: בפאנל → ״ספק הדגמה ⚡״ — שער לברצלונה, פסילת שער, עצירת שוק, ניתוק ספק, חיבור מחדש, כפילות, סיום והכרעה, תיקון הכרעה.

## בדיקות

```bash
npm test               # בדיקות יחידה
npm run acceptance:impersonate  # כניסה לחשבון משתמש מתוך הניהול (חץ ליד ״פרטים״) — הרשאות, אכיפה בשרת, אייפון
npm run acceptance:tifo     # חיבור TifoSports בהדמיה מלאה (שרת מדומה) — 12 תרחישים
npm run acceptance:timing   # בדיקת זמנים — מקרים 1–10 (24.999/25.000, VAR, ערעור, שני אדמינים, ניתוק, נפילת אזור)
npm run acceptance     # בדיקות הקבלה 1–6 מול שירותים אמיתיים, דפדפן אייפון ודפדפן מחשב (מאפס את orbet_test)
node scripts/acceptance-report.js   # טבלת המסירה → docs/ACCEPTANCE.md
```

## מסמכים
- [docs/TIFOSPORTS.md](docs/TIFOSPORTS.md) — **ספק הנתונים TifoSports**: הרשמה, שער IP קבוע, שמירת המפתח, הפעלה, ומה נבדק
- [docs/TIMING.md](docs/TIMING.md) — **בדיקת זמנים (כלל 25 השניות)**: איפה לוחצים כדי להגיש ולבדוק בקשה, הכלל, ראיות וכסף
- [docs/MARKETS.md](docs/MARKETS.md) — שוקי יעד: קפריסין ויוון — רישוי, עלויות, דרישות למערכת ושאלות לעורך הדין
- [docs/PROVIDERS.md](docs/PROVIDERS.md) — ספקי נתונים: מי מוסמך למה בכל תחרות, השוואה ובחירה

- [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md) — תוצאות בדיקות הקבלה שנמדדו, ומה עדיין תלוי בחיבור המסחרי
- [docs/DEPLOY_AWS.md](docs/DEPLOY_AWS.md) — פריסה, חיבור דומיין, HTTPS, גיבוי ושחזור, ניטור והתראות
- [docs/COSTS.md](docs/COSTS.md) — אומדן חודשי לשני מצבים, והפרדה בין עלות השרתים לעלות ספק הספורט
- [docs/SPORTRADAR.md](docs/SPORTRADAR.md) — מה לבקש מ-Sportradar, אילו ליגות לאמת, זמני עדכון וזכויות
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — איך עובד גול של ברצלונה מקצה לקצה

## משתני סביבה עיקריים

| משתנה | ברירת מחדל | תפקיד |
|---|---|---|
| `APP_MODE` | `demo` | `demo` = יתרות בדיקה; `real` = כסף אמיתי (חסום עד אימות ציות) |
| `DATABASE_URL` או `PGHOST/PGUSER/PGPASSWORD` | מקומי | חיבור למסד |
| `PLAYER_HOST` / `ADMIN_HOST` | `localhost` / `admin.localhost` | הדומיינים |
| `LIVE_DATA_PROVIDER` / `ODDS_PROVIDER` | `demo` | `demo`, `sportradar`, `tifo`, או `auto` (TifoSports כשיש `TIFOSPORTS_API_KEY`) |
| `TIFOSPORTS_API_KEY`, `TIFO_PROXY_URL` | — | מפתח TifoSports ושער ה-IP הקבוע — בשרת בלבד (ראו docs/TIFOSPORTS.md) |
| `SR_UOF_TOKEN`, `SR_UOF_BOOKMAKER_ID`, `SR_LD_HOST`, `SR_LD_USER`, `SR_LD_PASS` | — | מפתחות הספק — בשרת בלבד (Secrets Manager), לעולם לא בדפדפן |
| `FEED_STALE_MS` | `4000` | אחרי כמה זמן בלי הודעות מוצג ״העדכון מתעכב״ והלייב מושהה |
| `LIVE_BET_DELAY_MS` | `0` | השהיית קבלה בלייב לפי מדיניות הסיכון |
| `COOKIE_SECURE` | — | `1` בייצור (HTTPS) |
