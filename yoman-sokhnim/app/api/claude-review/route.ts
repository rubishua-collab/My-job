/**
 * בדיקת Claude לתמונות – כל הפעולות עוברות כאן, בשרת.
 * כל בקשה בודקת הרשאות במסד הנתונים בשם המשתמש, ורק אז השרת כותב.
 * הדפדפן לא יכול לסמן שאלה כ"נענתה" או לעקוף את חסימת ההכנסה.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { bearer, fail, serviceDb, str, userDb } from '@/lib/server/db';
import { askClaude, ClaudeFail, type ImgBlock } from '@/lib/server/claude';
import {
  applyAction,
  canInsert,
  ChatSchema,
  fingerprint,
  kindOf,
  normalizeQuestions,
  ReadSchema,
  RecalcSchema,
  reviewLines,
  type Answer,
  type ChatMsg,
  type OptionAction,
  type QOption,
  type Question,
  type Review,
  type ReviewImage,
  type ReviewRow,
  type Scope,
} from '@/lib/review';

export const runtime = 'nodejs';
export const maxDuration = 300;

const BUCKET = 'review-images';
const MAX_IMAGES = 24;
const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v);
const ACTIONS: OptionAction[] = ['confirm_row', 'exclude_row', 'set_amount', 'flip_kind', 'none'];
const SCOPES: Scope[] = ['image', 'sheet', 'source', 'global'];
const now = () => new Date().toISOString();

type Ctx = { svc: SupabaseClient; db: SupabaseClient; userId: string; token: string };

async function perm(db: SupabaseClient, sheet: string, p: string): Promise<boolean> {
  const { data } = await db.rpc('has_perm', { p_sheet: sheet, p_perm: p });
  return data === true;
}

async function deny(db: SupabaseClient, what: string) {
  await db.rpc('log_security', { p_action: 'unauthorized_api', p_target: 'claude-review', p_details: { what } });
  return fail(403, 'אין לך הרשאה לפעולה הזאת בדף הזה.');
}

async function loadReview(c: Ctx, id: unknown): Promise<Review | null> {
  if (!isId(id)) return null;
  // קריאה בשם המשתמש: אם אין לו הרשאה לדף – לא יקבל כלום
  const { data } = await c.db.from('claude_reviews').select('*').eq('id', id).maybeSingle();
  return (data as Review) ?? null;
}

/** שמירה עם בדיקת גרסה – אם מישהו אחר עדכן באמצע, לא דורסים */
async function save(c: Ctx, r: Review, patch: Partial<Review>): Promise<Review | Response> {
  const rows = patch.rows ?? r.rows;
  const questions = normalizeQuestions(rows, patch.questions ?? r.questions);
  const next = { ...patch, rows, questions, version: r.version + 1, updated_at: now() };
  const { data, error } = await c.svc.from('claude_reviews').update(next).eq('id', r.id).eq('version', r.version).select('*');
  if (error) {
    if (/ארכיון/.test(error.message)) return fail(409, 'הדף בארכיון ולכן לקריאה בלבד.');
    return fail(500, 'השמירה נכשלה. נסה שוב.');
  }
  if (!data?.length) return fail(409, 'הבדיקה עודכנה בינתיים ממקום אחר. רענן את המסך ונסה שוב.');
  return data[0] as Review;
}

async function accountData(c: Ctx, accountId: string) {
  const { data } = await c.db.from('accounts').select('id,agent,date,data,status,updated_at').eq('id', accountId).maybeSingle();
  return data as { id: string; agent: string; date: string; status: string; data: { losers?: Line[]; winners?: Line[] } } | null;
}
type Line = { id: string; player: string; points?: number | null; amount?: number | null; multiplier?: number | null };

async function imagesOf(c: Ctx, r: Review): Promise<ImgBlock[]> {
  const out: ImgBlock[] = [];
  for (const im of r.images) {
    const { data, error } = await c.svc.storage.from(BUCKET).download(im.path);
    if (error || !data) throw new ClaudeFail(500, 'לא הצלחתי לטעון את התמונה המקורית מהשמירה.');
    out.push({
      data: Buffer.from(await data.arrayBuffer()).toString('base64'),
      mediaType: 'image/jpeg',
      label: `תמונה ${im.n}${im.purpose === 'answer' ? ' (צורפה לתשובה)' : ''} – אתר ${im.site}, פי ${im.multiplier}:`,
    });
  }
  return out;
}

async function rulesFor(c: Ctx, r: Review) {
  const sites = [...new Set(r.images.map((i) => i.site))];
  const { data } = await c.svc.from('claude_rules').select('id,scope,sheet_id,source,text').eq('active', true);
  return ((data ?? []) as { id: string; scope: string; sheet_id: string | null; source: string | null; text: string }[]).filter(
    (x) => x.scope === 'global' || (x.scope === 'sheet' && x.sheet_id === r.sheet_id) || (x.scope === 'source' && x.source && sites.includes(x.source)),
  );
}

/** המצב הנוכחי כטקסט ל-Claude – רק נתוני הבדיקה והחשבון הזה */
async function stateText(c: Ctx, r: Review, rules: { id: string; text: string; scope: string; source: string | null }[]) {
  const acc = await accountData(c, r.account_id);
  const existing = acc ? [...(acc.data.losers ?? []).map((l) => ({ ...l, k: 'מפסיד' })), ...(acc.data.winners ?? []).map((l) => ({ ...l, k: 'זוכה' }))] : [];
  return JSON.stringify(
    {
      חשבון_יעד: { תווית: r.account_label, שורות_קיימות: existing.map((l) => ({ שחקן: l.player, נקודות: l.points ?? null, סוג: l.k })) },
      הנחיות_קבועות: rules.map((x) => ({ id: x.id, היקף: x.scope === 'global' ? 'כל המערכת' : x.scope === 'sheet' ? 'הדף הזה' : `מקור ${x.source}`, הנחיה: x.text })),
      שורות: r.rows.map((x) => ({
        key: x.key,
        תמונה: x.image,
        שחקן: x.player,
        כפי_שכתוב: x.raw,
        נקודות: x.points,
        סוג: x.kind === 'loser' ? 'מפסיד' : x.kind === 'winner' ? 'זוכה' : 'לא ידוע',
        ודאי: x.sure,
        הוחרגה: x.excluded,
        הוכנסה: x.inserted,
        זיהוי_ראשון: x.first,
        הערה: x.note,
      })),
      שאלות: r.questions.map((q) => ({
        id: q.id,
        מספר: q.n,
        שורות: q.rowKeys,
        נתון: q.field,
        שאלה: q.text,
        מצב: q.status,
        תשובה: q.answer ? { בחירה: q.answer.choice, טקסט: q.answer.text, סכום: q.answer.amount, תמונה: q.answer.imageN } : null,
      })),
      שיחה_אחרונה: r.messages.slice(-12).map((m) => `${m.role === 'user' ? 'מנהל' : 'Claude'}: ${m.text}`),
    },
    null,
    1,
  );
}

function newQuestion(r: { questions: Question[] }, q: { rowKeys: string[]; field: string; reason: string; text: string; options: QOption[] }, source: Question['source'] = 'claude'): Question {
  const n = r.questions.reduce((m, x) => Math.max(m, x.n), 0) + 1;
  const opts = q.options.filter((o) => o.label.trim()).slice(0, 6);
  return { id: randomUUID(), n, rowKeys: q.rowKeys, field: q.field, reason: q.reason, text: q.text, options: opts, status: 'open', answer: null, history: [], note: null, source };
}

const STD_OPTIONS: QOption[] = [
  { label: 'הנתון נכון כפי שזוהה', meaning: 'השורה תיכנס כמו שהיא', action: 'confirm_row' },
  { label: 'להזין סכום ידני', meaning: 'מקלידים את הנקודות הנכונות', action: 'set_amount' },
  { label: 'להפוך מפסיד/זוכה', meaning: 'הכיוון יתהפך – משנה את התוצאה בחשבון', action: 'flip_kind' },
  { label: 'לא להכניס את השורה כרגע', meaning: 'השורה עוברת ל"ממתינים לבדיקה" ולא נספרת', action: 'exclude_row' },
];

/** בדיקות קבועות בקוד (בנוסף ל-Claude): תמונה שכבר הוכנסה, שמות כפולים, שורות שכבר בחשבון, שורות לא ודאיות */
async function systemChecks(c: Ctx, r: Review, newKeys: string[], newHashes: string[]): Promise<Question[]> {
  const qs = [...r.questions];
  const add = (q: Parameters<typeof newQuestion>[1]) => qs.push(newQuestion({ questions: qs }, q, 'system'));
  if (newHashes.length) {
    const { data } = await c.svc.from('claude_reviews').select('id,account_label,approved_at,images').eq('sheet_id', r.sheet_id).eq('status', 'approved').neq('id', r.id);
    for (const old of (data ?? []) as { account_label: string; approved_at: string; images: ReviewImage[] }[]) {
      const hit = old.images.find((i) => newHashes.includes(i.hash));
      if (hit)
        add({
          rowKeys: r.rows.filter((x) => newKeys.includes(x.key) && r.images.find((i) => i.n === x.image)?.hash === hit.hash).map((x) => x.key),
          field: 'התמונה כולה',
          reason: `תמונה זהה כבר הוכנסה בעבר (${old.account_label}).`,
          text: 'נראה שהתמונה הזאת כבר הוכנסה לחשבון. להכניס אותה שוב?',
          options: [
            { label: 'לא להכניס שוב', meaning: 'כל השורות מהתמונה לא ייכנסו', action: 'exclude_row' },
            { label: 'זה דוח אחר – להמשיך', meaning: 'השורות ייבדקו כרגיל', action: 'confirm_row' },
          ],
        });
    }
  }
  const acc = await accountData(c, r.account_id);
  const existing = new Set([...(acc?.data.losers ?? []), ...(acc?.data.winners ?? [])].map((l) => l.player.trim().toLowerCase()));
  const fresh = r.rows.filter((x) => newKeys.includes(x.key));
  for (const x of fresh) {
    const name = x.player.trim().toLowerCase();
    const twins = r.rows.filter((y) => y.player.trim().toLowerCase() === name && !y.excluded);
    if (twins.length > 1 && twins[0].key === x.key)
      add({
        rowKeys: twins.map((y) => y.key),
        field: x.player,
        reason: `השחקן מופיע ${twins.length} פעמים בתמונות.`,
        text: `השחקן ${x.player} מופיע יותר מפעם אחת. מה לעשות?`,
        options: [
          { label: 'כל השורות נכונות (אתרים/דוחות שונים)', meaning: 'כל השורות ייכנסו', action: 'confirm_row' },
          { label: 'זו כפילות – לא להכניס', meaning: 'השורות לא ייכנסו עד שתבדוק', action: 'exclude_row' },
          { label: 'תשובה אחרת', meaning: 'הסבר במילים ו-Claude יעדכן', action: 'none' },
        ],
      });
    if (existing.has(name))
      add({
        rowKeys: [x.key],
        field: x.player,
        reason: 'לשחקן הזה כבר יש שורה בחשבון היעד.',
        text: `${x.player} כבר קיים בחשבון הזה. להוסיף שורה נוספת?`,
        options: [
          { label: 'להוסיף – זו תוצאה נוספת', meaning: 'תיווסף שורה חדשה לחשבון', action: 'confirm_row' },
          { label: 'לא – זו אותה תוצאה', meaning: 'השורה לא תיכנס (מונע כפילות)', action: 'exclude_row' },
        ],
      });
    const covered = qs.some((q) => q.source === 'claude' && q.rowKeys.includes(x.key));
    if (!covered && (!x.sure || !x.kind || x.points === null))
      add({
        rowKeys: [x.key],
        field: `${x.player || 'שורה'} – ${x.raw}`,
        reason: x.note || (!x.kind ? 'לא ברור אם השחקן זכה או הפסיד.' : 'הנתון לא ודאי.'),
        text: `לגבי ${x.player || 'השורה'} (${x.raw}): איך להתייחס?`,
        options: STD_OPTIONS,
      });
  }
  return qs;
}

export async function POST(req: Request) {
  const token = bearer(req);
  if (!token) return fail(401, 'צריך להתחבר מחדש.');
  const svc = serviceDb();
  if (!svc) return fail(503, 'הבדיקה עוד לא הוגדרה בשרת.');
  const db = userDb(token);
  const { data: u } = await db.auth.getUser(token);
  if (!u.user) return fail(401, 'צריך להתחבר מחדש.');
  const c: Ctx = { svc, db, userId: u.user.id, token };
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = str(body.action, 20);

  try {
    // ───── יצירת בדיקה חדשה ─────
    if (action === 'create') {
      const sheetId = body.sheetId;
      const accountId = str(body.accountId, 60);
      if (!isId(sheetId) || !accountId) return fail(400, 'הבקשה לא תקינה.');
      if (!(await perm(db, sheetId, 'use_claude')) || !(await perm(db, sheetId, 'upload_images'))) return deny(db, 'create');
      const acc = await accountData(c, accountId);
      const { data, error } = await svc
        .from('claude_reviews')
        .insert({ sheet_id: sheetId, account_id: accountId, account_label: str(body.accountLabel, 120), created_by: c.userId, base_fingerprint: fingerprint(acc?.data ?? null) })
        .select('*')
        .single();
      if (error) return fail(/ארכיון/.test(error.message) ? 409 : 500, /ארכיון/.test(error.message) ? 'הדף בארכיון.' : 'לא הצלחתי לפתוח בדיקה.');
      return Response.json({ review: data });
    }

    // ───── היסטוריית בדיקות של חשבון (לכפתור "צפייה בבדיקת Claude") ─────
    if (action === 'history') {
      const sheetId = body.sheetId;
      const accountId = str(body.accountId, 60);
      if (!isId(sheetId) || !accountId) return fail(400, 'הבקשה לא תקינה.');
      const { data } = await db.from('claude_reviews').select('*').eq('sheet_id', sheetId).eq('account_id', accountId).neq('status', 'cancelled').order('created_at');
      const list = (data ?? []) as Review[];
      const ids = [...new Set(list.flatMap((r) => [r.created_by, r.approved_by].filter(Boolean) as string[]))];
      const { data: ps } = ids.length ? await svc.from('profiles').select('user_id,full_name,email').in('user_id', ids) : { data: [] };
      const names = Object.fromEntries(((ps ?? []) as { user_id: string; full_name: string; email: string }[]).map((p) => [p.user_id, p.full_name || p.email]));
      const withUrls = await Promise.all(list.map(async (r) => ({ ...r, urls: await signed(svc, r.images) })));
      return Response.json({ reviews: withUrls, names });
    }

    const r = await loadReview(c, body.reviewId);
    if (!r) return fail(404, 'הבדיקה לא נמצאה או שאין לך הרשאה אליה.');
    if (!(await perm(db, r.sheet_id, 'use_claude'))) return deny(db, action);

    if (action === 'get') return Response.json({ review: r, urls: await signed(svc, r.images) });

    if (r.status === 'cancelled') return fail(409, 'הבדיקה בוטלה.');
    const openOnly = () => (r.status !== 'open' ? fail(409, 'הבדיקה כבר אושרה. כדי לשנות – "החזר לבדיקה".') : null);

    // ───── קריאת תמונות (או צירוף תמונה לתשובה) ─────
    if (action === 'read' || action === 'add_image') {
      const blocked = openOnly();
      if (blocked) return blocked;
      if (!(await perm(db, r.sheet_id, 'upload_images'))) return deny(db, action);
      const imgs = (Array.isArray(body.images) ? body.images : []) as { data?: unknown; site?: unknown; multiplier?: unknown }[];
      if (!imgs.length || imgs.length > 4) return fail(400, 'שולחים בין 1 ל-4 תמונות בכל פעם.');
      if (r.images.length + imgs.length > MAX_IMAGES) return fail(400, `אפשר עד ${MAX_IMAGES} תמונות בבדיקה אחת.`);
      const added: ReviewImage[] = [];
      let n = r.images.reduce((m, i) => Math.max(m, i.n), 0);
      for (const im of imgs) {
        if (typeof im.data !== 'string' || im.data.length > 6_000_000) return fail(400, 'תמונה לא תקינה או גדולה מדי.');
        const buf = Buffer.from(im.data, 'base64');
        if (buf[0] !== 0xff || buf[1] !== 0xd8) return fail(400, 'תמונה לא תקינה.');
        const hash = createHash('sha256').update(buf).digest('hex');
        n++;
        const path = `${r.sheet_id}/${r.id}/${n}-${hash.slice(0, 12)}.jpg`;
        const up = await svc.storage.from(BUCKET).upload(path, buf, { contentType: 'image/jpeg', upsert: true });
        if (up.error) return fail(500, 'שמירת התמונה נכשלה. נסה שוב.');
        const mult = Number(im.multiplier);
        added.push({ n, path, site: str(im.site, 80), multiplier: Number.isFinite(mult) && mult > 0 ? mult : 4, hash, purpose: action === 'read' ? 'read' : 'answer' });
      }
      if (action === 'add_image') {
        const saved = await save(c, r, { images: [...r.images, ...added] });
        if (saved instanceof Response) return saved;
        return Response.json({ review: saved, n: added[0].n, urls: await signed(svc, saved.images) });
      }
      // Claude קורא רק את התמונות החדשות
      const blocks = (await imagesOf(c, { ...r, images: added })) as ImgBlock[];
      const out = await askClaude(ReadSchema, blocks, 'קרא את כל שורות השחקנים מהתמונות האלה. דלג על שורות סיכום וכותרות ועל שחקנים עם 0. שאל על כל דבר לא ודאי.');
      const byNo = new Map<number, string>();
      const rows: ReviewRow[] = out.rows.map((x) => {
        const img = added.find((i) => i.n === x.image) ?? added[0];
        const key = randomUUID();
        byNo.set(x.row_no, key);
        const kind = kindOf(x.outcome);
        const points = Number.isFinite(x.value) ? Math.abs(x.value) : null;
        return {
          key,
          lineId: randomUUID(),
          image: img.n,
          player: x.player.trim(),
          points,
          kind,
          site: img.site,
          multiplier: img.multiplier,
          sure: x.sure && kind !== '',
          note: x.note,
          raw: x.raw,
          first: { player: x.player.trim(), points, kind },
          excluded: false,
          inserted: false,
          reason: null,
          answer: null,
        };
      });
      let questions = [...r.questions];
      for (const q of out.questions)
        questions.push(
          newQuestion(
            { questions },
            { rowKeys: q.rows.map((no) => byNo.get(no)).filter(Boolean) as string[], field: q.field, reason: q.reason, text: q.text, options: q.options },
          ),
        );
      const merged = { ...r, images: [...r.images, ...added], rows: [...r.rows, ...rows], questions };
      questions = await systemChecks(c, merged, rows.map((x) => x.key), added.map((a) => a.hash));
      const saved = await save(c, r, { images: merged.images, rows: merged.rows, questions });
      if (saved instanceof Response) return saved;
      return Response.json({ review: saved, urls: await signed(svc, saved.images) });
    }

    // ───── תשובה לשאלה ─────
    if (action === 'answer') {
      const blocked = openOnly();
      if (blocked) return blocked;
      if (!(await perm(db, r.sheet_id, 'answer_claude'))) return deny(db, 'answer');
      const q = r.questions.find((x) => x.id === body.questionId);
      if (!q) return fail(404, 'השאלה לא נמצאה.');
      const act = ACTIONS.includes(body.act as OptionAction) ? (body.act as OptionAction) : 'none';
      const amountRaw = body.amount === null || body.amount === undefined || body.amount === '' ? null : Number(body.amount);
      const scope = SCOPES.includes(body.scope as Scope) ? (body.scope as Scope) : 'image';
      const a: Answer = {
        choice: str(body.choice, 200) || null,
        action: act,
        text: str(body.text, 2000),
        amount: amountRaw !== null && Number.isFinite(amountRaw) ? amountRaw : null,
        imageN: Number.isInteger(body.imageN) ? (body.imageN as number) : null,
        scope,
        at: now(),
        by: c.userId,
      };
      if (!a.choice && !a.text && a.amount === null) return fail(400, 'יש לבחור תשובה, לכתוב או להזין סכום.');
      if (a.action === 'set_amount' && !(a.amount !== null && a.amount > 0)) return fail(400, 'יש להזין סכום נקודות חיובי.');
      // הנחיה קבועה – רק המנהל הראשי
      if (scope !== 'image') {
        const { data: own } = await db.rpc('is_owner');
        if (own !== true) return fail(403, 'רק המנהל הראשי יכול לשמור הנחיות קבועות.');
        const site = r.rows.find((x) => q.rowKeys.includes(x.key))?.site ?? r.images[0]?.site ?? null;
        const text = `${q.text}\nתשובה: ${[a.choice, a.text, a.amount !== null ? `סכום ${a.amount}` : ''].filter(Boolean).join(' – ')}`;
        const rule = { scope: scope as 'sheet' | 'source' | 'global', sheet_id: scope === 'sheet' ? r.sheet_id : null, source: scope === 'source' ? site : null, text: text.slice(0, 2000) };
        if (rule.scope === 'source' && !rule.source) return fail(400, 'לא ידוע מקור הנתונים (אתר) לשאלה הזאת.');
        const { error } = await db.from('claude_rules').insert(rule);
        if (error) return fail(500, 'שמירת ההנחיה נכשלה.');
      }
      const applied = applyAction(r.rows, q, a);
      const questions = r.questions.map((x) => (x.id === q.id ? { ...x, answer: a, history: [...x.history, a], status: applied.status, note: null } : x));
      const saved = await save(c, r, { rows: applied.rows, questions });
      if (saved instanceof Response) return saved;
      return Response.json({ review: saved });
    }

    // ───── תיקון ידני של שורה / החרגה / החזרה ─────
    if (action === 'edit_row') {
      const blocked = openOnly();
      if (blocked) return blocked;
      if (!(await perm(db, r.sheet_id, 'edit')) && !(await perm(db, r.sheet_id, 'add'))) return deny(db, 'edit_row');
      const row = r.rows.find((x) => x.key === body.key);
      if (!row || row.inserted) return fail(404, 'השורה לא נמצאה או שכבר הוכנסה.');
      const p: Partial<ReviewRow> = {};
      if (typeof body.player === 'string') p.player = str(body.player, 80);
      if (body.points !== undefined) p.points = body.points === null ? null : Math.abs(Number(body.points)) || null;
      if (body.kind === 'loser' || body.kind === 'winner') p.kind = body.kind;
      if (typeof body.excluded === 'boolean') p.excluded = body.excluded;
      const valueEdit = p.player !== undefined || p.points !== undefined || p.kind !== undefined;
      const rows = r.rows.map((x) =>
        x.key === row.key
          ? { ...x, ...p, ...(valueEdit ? { sure: true, reason: 'תיקון ידני של המשתמש' } : {}), ...(p.excluded === true ? { reason: 'הוחרג – ממתין לבדיקה' } : {}) }
          : x,
      );
      const saved = await save(c, r, { rows });
      if (saved instanceof Response) return saved;
      return Response.json({ review: saved });
    }

    // ───── שליחת התשובות ל-Claude וחישוב מחדש ─────
    if (action === 'recalc') {
      const blocked = openOnly();
      if (blocked) return blocked;
      const rules = await rulesFor(c, r);
      const blocks = await imagesOf(c, r);
      const out = await askClaude(
        RecalcSchema,
        blocks,
        `${await stateText(c, r, rules)}\n\nעבור על התשובות של המנהל (שאלות במצב processing או clarify עם תשובה), ועל כל הנתונים מול התמונות.
- עדכן שורות רק לפי תשובה ברורה של המנהל או קריאה ודאית מהתמונה. כל שינוי עם סיבה.
- לכל שאלה שנענתה: resolved אם הכול ברור, אחרת clarify עם הסבר.
- בדוק התאמה לשורת הסיכום בתמונה, כפילויות, חריגים ונתונים חסרים. שאל שאלות חדשות אם צריך.
- אל תשנה שורות שהוכנסו או הוחרגו.`,
      );
      let rows = r.rows;
      for (const up of out.row_updates) {
        rows = rows.map((x) => {
          if (x.key !== up.key || x.inserted || x.excluded) return x;
          const kind = up.outcome ? kindOf(up.outcome) : x.kind;
          return {
            ...x,
            player: up.player?.trim() || x.player,
            points: up.value !== null && Number.isFinite(up.value) ? Math.abs(up.value) : x.points,
            kind,
            sure: up.sure && kind !== '',
            reason: up.reason || x.reason,
            answer: r.questions.find((q) => q.rowKeys.includes(x.key) && q.answer)?.answer?.text || r.questions.find((q) => q.rowKeys.includes(x.key) && q.answer)?.answer?.choice || x.answer,
          };
        });
      }
      let questions = r.questions.map((q) => {
        const up = out.question_updates.find((u) => u.id === q.id);
        if (!up || !q.answer || q.status === 'excluded') return q;
        return { ...q, status: up.status, note: up.note };
      });
      const keys = new Set(rows.map((x) => x.key));
      for (const nq of out.new_questions)
        questions.push(newQuestion({ questions }, { rowKeys: nq.rows.filter((k) => keys.has(k)), field: nq.field, reason: nq.reason, text: nq.text, options: nq.options }));
      const msg: ChatMsg = { role: 'claude', text: out.summary, at: now() };
      const saved = await save(c, r, { rows, questions, messages: [...r.messages, msg], rules_applied: rules.map((x) => ({ id: x.id, text: x.text })) });
      if (saved instanceof Response) return saved;
      return Response.json({ review: saved });
    }

    // ───── שאלה חופשית ל-Claude ─────
    if (action === 'chat') {
      const text = str(body.text, 2000);
      if (!text) return fail(400, 'כתוב שאלה.');
      const rules = await rulesFor(c, r);
      const blocks = await imagesOf(c, r);
      const out = await askClaude(ChatSchema, blocks, `${await stateText(c, r, rules)}\n\nשאלת המנהל: ${text}\n\nענה על השאלה. אם מתגלה נתון שדורש הבהרה – הוסף שאלה ב-new_questions. אל תשנה נתונים בתשובה הזאת.`);
      let questions = r.questions;
      if (r.status === 'open') {
        const keys = new Set(r.rows.map((x) => x.key));
        for (const nq of out.new_questions) questions = [...questions, newQuestion({ questions }, { rowKeys: nq.rows.filter((k) => keys.has(k)), field: nq.field, reason: nq.reason, text: nq.text, options: nq.options })];
      }
      const msgs: ChatMsg[] = [...r.messages, { role: 'user', text, at: now(), by: c.userId }, { role: 'claude', text: out.answer, at: now() }];
      const saved = await save(c, r, { messages: msgs, questions });
      if (saved instanceof Response) return saved;
      return Response.json({ review: saved });
    }

    // ───── אישור והכנסה ─────
    if (action === 'approve') {
      const blocked = openOnly();
      if (blocked) return blocked;
      if (!(await perm(db, r.sheet_id, 'approve_insert'))) return deny(db, 'approve');
      if (!(await perm(db, r.sheet_id, 'add'))) return deny(db, 'approve');
      const gate = canInsert(r.rows, r.questions);
      if (!gate.ok) return fail(400, gate.reason!);
      const acc = await accountData(c, r.account_id);
      if (fingerprint(acc?.data ?? null) !== r.base_fingerprint) return fail(409, 'החשבון השתנה מאז תחילת הבדיקה. יש לבצע "בדיקה חוזרת" לפני האישור.', { changed: true });
      if (acc && acc.status === 'closed') return fail(409, 'החשבון הזה כבר נסגר. כדי להוסיף אליו שורות פתח אותו לעריכה בהזנה.');
      const { data: pl } = await db.from('players').select('name,discount_pct,commission_pct,sub_agent').eq('sheet_id', r.sheet_id);
      const players = ((pl ?? []) as { name: string; discount_pct: unknown; commission_pct: unknown; sub_agent: string | null }[]).map((p) => ({
        name: p.name,
        discountPct: p.discount_pct === null ? null : Number(p.discount_pct),
        commissionPct: p.commission_pct === null ? null : Number(p.commission_pct),
        subAgent: p.sub_agent,
      }));
      const lines = reviewLines(r.rows, players);
      const rows = r.rows.map((x) => (lines.keys.includes(x.key) ? { ...x, inserted: true } : x));
      const saved = await save(c, r, { rows, status: 'approved', approved_by: c.userId, approved_at: now() });
      if (saved instanceof Response) return saved;
      return Response.json({ review: saved, losers: lines.losers, winners: lines.winners });
    }

    // ───── בדיקה חוזרת אחרי שהחשבון השתנה ─────
    if (action === 'rebase') {
      const acc = await accountData(c, r.account_id);
      const saved = await save(c, r, { base_fingerprint: fingerprint(acc?.data ?? null) });
      if (saved instanceof Response) return saved;
      return Response.json({ review: saved });
    }

    // ───── החזרה לבדיקה (שורות ממתינות) / ביטול ─────
    if (action === 'reopen') {
      if (r.status !== 'approved') return fail(409, 'הבדיקה כבר פתוחה.');
      const acc = await accountData(c, r.account_id);
      const saved = await save(c, r, { status: 'open', base_fingerprint: fingerprint(acc?.data ?? null) });
      if (saved instanceof Response) return saved;
      return Response.json({ review: saved });
    }
    if (action === 'cancel') {
      if (r.rows.some((x) => x.inserted)) return fail(409, 'חלק מהשורות כבר הוכנסו לחשבון, לכן אי אפשר לבטל את הבדיקה.');
      const saved = await save(c, r, { status: 'cancelled' });
      if (saved instanceof Response) return saved;
      return Response.json({ review: saved });
    }

    return fail(400, 'פעולה לא מוכרת.');
  } catch (e) {
    if (e instanceof ClaudeFail) return fail(e.status, e.message);
    console.error('claude-review', e);
    return fail(500, 'שגיאה בשרת. נסה שוב.');
  }
}

async function signed(svc: SupabaseClient, images: ReviewImage[]): Promise<Record<number, string>> {
  if (!images.length) return {};
  const { data } = await svc.storage.from(BUCKET).createSignedUrls(
    images.map((i) => i.path),
    3600,
  );
  const out: Record<number, string> = {};
  (data ?? []).forEach((d, i) => {
    if (d.signedUrl) out[images[i].n] = d.signedUrl;
  });
  return out;
}
