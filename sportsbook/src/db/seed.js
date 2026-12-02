// אתחול: ענפים, ליגות, הגדרות ברירת מחדל, פריטי ציות ומשתמש אדמין ראשי
import { pool, tx } from './pool.js';
import { migrate } from './migrate.js';
import { SPORTS, LEAGUES } from './seed-data.js';
import { hashPassword } from '../lib/crypto.js';
import { ensureComplianceItems } from '../domain/compliance.js';
import { config } from '../lib/config.js';
import { defaultPerms } from '../domain/users.js';

const DEFAULT_SETTINGS = {
  betting: { min_stake: 100, max_stake: 1000000, max_payout: 50000000, max_selections: 20 },
  rg: { increase_delay_hours: 24, market_note_he: 'מועדי כניסה לתוקף נקבעים לפי שוק הפעילות. החמרה — מיידית; הקלה — אחרי 24 שעות.' },
  support: { phone: '*0000', email: 'support@example.com', hours: 'א׳–ה׳ 09:00–21:00', whatsapp: '' },
  brand: { name_he: 'אורבט', name_en: 'ORBET' },
};

export async function seed({ quiet = false } = {}) {
  await migrate();
  await ensureComplianceItems();
  await tx(async (c) => {
    for (const s of SPORTS) {
      await c.query(
        `INSERT INTO sports(key, name_he, name_en, icon, enabled, sort, sr_sport_id) VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (key) DO UPDATE SET name_he=$2, name_en=$3, icon=$4, sort=$6, sr_sport_id=$7`,
        [s.key, s.he, s.en, s.icon, s.enabled, s.sort, s.sr]);
    }
    const ids = Object.fromEntries((await c.query('SELECT id, key FROM sports')).rows.map((r) => [r.key, r.id]));
    let sort = 0;
    for (const l of LEAGUES) {
      sort++;
      await c.query(
        `INSERT INTO leagues(sport_id, country_code, country_he, country_en, name_he, name_en, enabled, featured, sort, sr_tournament_id,
           cov_live_score, cov_events, cov_prematch_odds, cov_live_odds)
         VALUES ($1,$2,$3,$4,$5,$6,true,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (sr_tournament_id) DO UPDATE SET country_code=$2, country_he=$3, country_en=$4, name_he=$5, name_en=$6, featured=$7, sort=$8,
           cov_live_score=$10, cov_events=$11, cov_prematch_odds=$12, cov_live_odds=$13`,
        [ids[l.sport], l.country[0], l.country[1], l.country[2], l.he, l.en, l.featured, sort, l.sr,
         l.cov.includes('L'), l.cov.includes('E'), l.cov.includes('P'), l.cov.includes('V')]);
    }
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
      await c.query(`INSERT INTO settings(key, value) VALUES ($1,$2) ON CONFLICT (key) DO NOTHING`, [k, JSON.stringify(v)]);
    }
    // תקנון גרסה 1 — כולל את כלל 25 השניות. כל טופס שומר את הגרסה שחלה עליו.
    await c.query(`INSERT INTO terms_versions(version, effective_from, window_ms, summary_he, body_he) VALUES ('v1', '2026-01-01', 25000, $1, $2) ON CONFLICT (version) DO NOTHING`,
      ['כלל 25 השניות: הימור לייב שנקלט בשרת פחות מ־25 שניות לפני אירוע מהותי שהשפיע על הבחירה (שער, פנדל, כרטיס אדום, סל, נקודה) — ניתן לשקול את פסילת הבחירה.',
       'חלון הזמן נמדד בין הרגע שבו בקשת ההימור נקלטה לראשונה בשרת האתר לבין זמן ההתרחשות המאומת של האירוע במגרש לפי המקור המוסמך לתחרות. ' +
       'נקלט פחות מ־25.000 שניות לפני האירוע (כולל באותו רגע) — ניתן לשקול פסילה אחרי בדיקת ראיות ונימוק. נקלט 25.000 שניות או יותר לפני — אין פסילה מכוח כלל זה. ' +
       'נקלט אחרי האירוע — נבדק אם הוצע יחס ישן או אם השוק היה מושהה; הימור תקין בשוק שנפתח מחדש עם יחס עדכני נשאר בתוקף. ' +
       'כשזמן האירוע חסר, סותר בין ספקים או לא מדויק מספיק — אין פסילה מכוח כלל הזמן עד לראיה מספקת. ' +
       'הכלל חל רק על בחירה שהאירוע השפיע עליה, באופן זהה לזוכים ולמפסידים. שעון הטלפון, שידור הטלוויזיה וזמן קבלת התראה אינם ראיה לזמן האירוע. ' +
       'בפסילה של הימור יחיד — החזר הסכום. בטופס משולב — הבחירה שנפסלה נחשבת ביחס 1.00 והטופס מחושב מחדש.']);
    await c.query(`INSERT INTO region_authority(id, active_region, changed_by, note) VALUES (1,$1,'seed','אזור ראשי') ON CONFLICT (id) DO NOTHING`, [config.region]);
    await c.query(`INSERT INTO competition_sources(league_id, candidates, notes)
      SELECT l.id, CASE l.sr_tournament_id WHEN 'sr:tournament:8' THEN ARRAY['sportradar_ld','stats_perform'] WHEN 'sr:tournament:17' THEN ARRAY['sportradar_ld','genius_sports'] ELSE ARRAY['sportradar_ld'] END,
        CASE l.sr_tournament_id WHEN 'sr:tournament:8' THEN 'לבדוק כיסוי רשמי של Stats Perform (LaLiga)' WHEN 'sr:tournament:17' THEN 'לבדוק כיסוי רשמי של Genius Sports (Premier League)' END
      FROM leagues l WHERE l.tf_league_id IS NULL ON CONFLICT (league_id) DO NOTHING`);
    // ליגות של TifoSports: הספק הוא המקור; אין לו זמן אירוע במגרש (רק שעת שליחת ההודעה)
    await c.query(`INSERT INTO competition_sources(league_id, odds_provider, event_provider, time_field, expected_precision, candidates, notes)
      SELECT id, 'tifosports', 'tifosports', 'at — שעת שליחת ההודעה (לא זמן במגרש)', 'none', ARRAY['tifosports'], 'TifoSports אינו מוסר זמן אירוע במגרש — בדיקת זמנים דורשת בדיקה ידנית'
      FROM leagues WHERE tf_league_id IS NOT NULL ON CONFLICT (league_id) DO UPDATE SET odds_provider='tifosports', event_provider='tifosports',
        time_field=EXCLUDED.time_field, expected_precision='none', candidates=EXCLUDED.candidates, notes=EXCLUDED.notes
      WHERE competition_sources.updated_by IS NULL AND competition_sources.event_provider <> 'tifosports'`);
    for (const f of ['live_data', 'odds']) {
      await c.query(`INSERT INTO feed_status(feed, provider, state) VALUES ($1,$2,'down') ON CONFLICT (feed) DO UPDATE SET provider=$2`,
        [f, f === 'odds' ? config.providers.odds : config.providers.liveData]);
    }
    const owner = (await c.query(`SELECT id FROM users WHERE role='owner'`)).rows[0];
    if (!owner) {
      const u = process.env.OWNER_USERNAME || 'owner';
      // סיסמת ההדגמה הקבועה מותרת רק בהרצה מקומית. בשרת ציבורי (HTTPS / Render) — חובה OWNER_PASSWORD.
      const isPublic = config.cookieSecure || !!process.env.RENDER;
      const p = process.env.OWNER_PASSWORD || (config.mode === 'demo' && !isPublic ? 'Owner!2345' : null);
      if (!p) throw new Error('חובה להגדיר OWNER_PASSWORD (סיסמת האדמין הראשי) — לפחות 12 תווים');
      if (isPublic && p.length < 12) throw new Error('OWNER_PASSWORD קצרה מדי — לפחות 12 תווים');
      const o = (await c.query(`INSERT INTO users(role, username, display_name, pass_hash, is_test) VALUES ('owner',$1,'אדמין ראשי',$2,$3) RETURNING id`,
        [u, hashPassword(p), config.mode === 'demo'])).rows[0];
      if (!quiet) console.log(`נוצר אדמין ראשי: ${u}`);
      // משתמשי הדגמה — רק בסביבת הדגמה
      if (config.mode === 'demo' && process.env.SEED_DEMO_USERS !== '0') {
        const a = (await c.query(`INSERT INTO users(role,parent_id,username,display_name,pass_hash,perms,created_by) VALUES ('admin',$1,'admin1','אדמין משני — צפון',$2,$3,$1) RETURNING id`,
          [o.id, hashPassword('Admin!2345'), { ...defaultPerms('admin'), create_players: true }])).rows[0];
        const g = (await c.query(`INSERT INTO users(role,parent_id,username,display_name,pass_hash,perms,created_by) VALUES ('agent',$1,'agent1','סוכן — חיפה',$2,$3,$1) RETURNING id`,
          [a.id, hashPassword('Agent!2345'), { ...defaultPerms('agent'), create_players: true, adjust_balance: true }])).rows[0];
        const pl = (await c.query(`INSERT INTO users(role,parent_id,username,display_name,pass_hash,balance,created_by) VALUES ('player',$1,'player1','שחקן הדגמה',$2,100000,$1) RETURNING id`,
          [g.id, hashPassword('Player!2345')])).rows[0];
        await c.query(`INSERT INTO player_profiles(user_id, full_name, kyc_status, age_verified, geo_status) VALUES ($1,'שחקן הדגמה','demo',true,'allowed')`, [pl.id]);
        await c.query(`INSERT INTO transactions(user_id,type,amount,balance_after,actor_id,note) VALUES ($1,'deposit',100000,100000,$2,'יתרת בדיקה פתיחה')`, [pl.id, g.id]);
        if (!quiet) console.log('נוצרו משתמשי הדגמה: admin1 / agent1 / player1');
      }
    }
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  seed().then(() => { console.log('האתחול הושלם'); return pool.end(); }).catch((e) => { console.error(e); process.exit(1); });
}
