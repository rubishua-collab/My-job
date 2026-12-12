'use client';
/**
 * "מתמונה" – בדיקת Claude אינטראקטיבית.
 * כל מצב הבדיקה נשמר בשרת (אפשר לרענן ולהמשיך בלי להעלות שוב).
 * כל שינוי עובר דרך השרת. החישוב הכספי – רק במנגנון החישוב הקיים (calcSheet).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sb } from '@/lib/supabase';
import { calcSheet, formatMoney, type AccountResult, type LoserLine, type WinnerLine } from '@/lib/calc';
import {
  BLOCK_MSG,
  canInsert,
  changed,
  isOpenQ,
  progressOf,
  reviewLines,
  rowState,
  signedGross,
  STATUS_COLOR,
  STATUS_LABEL,
  type OptionAction,
  type Question,
  type Review,
  type ReviewRow,
  type Scope,
} from '@/lib/review';
import { uid, type Ledger } from './App';
import { ConfirmButton, NumField } from './Fields';

const MAX_IMAGES = 24;
const BATCH = 3;
const MAX_SIDE = 1800;

interface Img {
  key: string;
  file: File;
  url: string;
  site: string;
  multiplier: number;
}

class ApiError extends Error {
  constructor(
    msg: string,
    public status: number,
    public changedAcc = false,
  ) {
    super(msg);
  }
}

/** מקטין את התמונה בדפדפן ומחזיר base64 של JPEG */
async function shrink(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.88).split(',')[1];
}

type Out = { review?: Review; urls?: Record<number, string>; n?: number; losers?: LoserLine[]; winners?: WinnerLine[] };

async function api(body: Record<string, unknown>): Promise<Out> {
  const token = (await sb().auth.getSession()).data.session?.access_token;
  if (!token) throw new ApiError('צריך להתחבר מחדש', 401);
  let res: Response;
  try {
    res = await fetch('/api/claude-review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError('אין חיבור לשרת. בדוק את האינטרנט ונסה שוב.', 0);
  }
  const json = (await res.json().catch(() => ({}))) as Out & { error?: string; changed?: boolean };
  if (!res.ok) throw new ApiError(json.error || `שגיאה ${res.status}`, res.status, !!json.changed);
  return json;
}

interface Draft {
  choice: number | null;
  text: string;
  amount: number | null;
  imageN: number | null;
  scope: Scope;
}
const emptyDraft = (): Draft => ({ choice: null, text: '', amount: null, imageN: null, scope: 'image' });
const hasDraft = (d: Draft | undefined) => !!d && (d.choice !== null || d.text.trim() !== '' || d.amount !== null);

/** שורות חשבון שאושרו בבדיקה אבל חסרות בחשבון (למשל אם הרשת נפלה באמצע) */
function missingLines(r: Review, acc: { losers: { id: string }[]; winners: { id: string }[] }, players: Ledger['data']['players']) {
  const have = new Set([...acc.losers, ...acc.winners].map((l) => l.id));
  const done = r.rows.filter((x) => x.inserted && !have.has(x.lineId)).map((x) => ({ ...x, inserted: false }));
  return reviewLines(done, players);
}

function addLines(L: Ledger, losers: LoserLine[], winners: WinnerLine[]) {
  L.update((cur) => {
    const have = new Set([...cur.losers, ...cur.winners].map((l) => l.id));
    return { ...cur, losers: [...cur.losers, ...losers.filter((l) => !have.has(l.id))], winners: [...cur.winners, ...winners.filter((l) => !have.has(l.id))] };
  });
}

export function FromImage({ L, isOwner, flush, onInserted, markReason }: { L: Ledger; isOwner: boolean; flush: () => Promise<void>; onInserted: () => void; markReason?: (reason: string) => void }) {
  const { settings, data, account } = L;
  const [imgs, setImgs] = useState<Img[]>([]);
  const [review, setReview] = useState<Review | null>(null);
  const [urls, setUrls] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<{ text: string; changed?: boolean } | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [view, setView] = useState<'work' | 'summary'>('work');
  const [zoom, setZoom] = useState<number | null>(null);
  const [chat, setChat] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const chatRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => () => imgs.forEach((i) => URL.revokeObjectURL(i.url)), [imgs]);

  const accountLabel = `${account.agent.trim() || 'חשבון'} · ${account.date}`;

  // המשך בדיקה קיימת אחרי רענון
  const resume = useCallback(async () => {
    setLoading(true);
    try {
      const { data: list } = await sb()
        .from('claude_reviews')
        .select('id,status,rows,created_at')
        .eq('sheet_id', L.sheet.id)
        .eq('account_id', account.id)
        .in('status', ['open', 'approved'])
        .order('created_at', { ascending: false })
        .limit(10);
      const all = (list ?? []) as Pick<Review, 'id' | 'status' | 'rows'>[];
      const pick =
        all.find((r) => r.status === 'open') ??
        all.find((r) => missingLines(r as Review, account, data.players).keys.length > 0) ??
        all.find((r) => r.rows.some((x) => x.excluded && !x.inserted));
      if (pick) {
        const out = await api({ action: 'get', reviewId: pick.id });
        setReview(out.review ?? null);
        setUrls(out.urls ?? {});
      }
    } catch (e) {
      setErr({ text: (e as Error).message });
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [L.sheet.id, account.id]);
  useEffect(() => void resume(), [resume]);

  async function run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(label);
    setErr(null);
    setNote(null);
    try {
      return await fn();
    } catch (e) {
      const ae = e as ApiError;
      setErr({ text: ae.message, changed: ae.changedAcc });
      return undefined;
    } finally {
      setBusy(null);
    }
  }
  const apply = (out: Out) => {
    if (out.review) setReview(out.review);
    if (out.urls) setUrls(out.urls);
    return out;
  };
  const act = (label: string, body: Record<string, unknown>) => run(label, async () => apply(await api({ ...body, reviewId: review?.id })));

  // ───── העלאת תמונות ─────
  const defaultSite = settings.sites[0] ?? '';
  function addFiles(list: FileList | null) {
    if (!list) return;
    const room = MAX_IMAGES - imgs.length - (review?.images.length ?? 0);
    const files = [...list].filter((f) => f.type.startsWith('image/')).slice(0, Math.max(0, room));
    if (list.length > room) setErr({ text: `אפשר עד ${MAX_IMAGES} תמונות בבדיקה אחת` });
    const last = imgs[imgs.length - 1];
    setImgs((cur) => [
      ...cur,
      ...files.map((file) => ({ key: uid(), file, url: URL.createObjectURL(file), site: last?.site ?? defaultSite, multiplier: last?.multiplier ?? settings.defaultMultiplier })),
    ]);
  }
  const setImg = (key: string, patch: Partial<Img>) => setImgs((cur) => cur.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  async function readImages() {
    await run('קורא תמונות…', async () => {
      let r = review;
      if (!r || r.status !== 'open') {
        await flush();
        r = apply(await api({ action: 'create', sheetId: L.sheet.id, accountId: account.id, accountLabel })).review!;
      }
      for (let s = 0; s < imgs.length; s += BATCH) {
        const batch = imgs.slice(s, s + BATCH);
        setBusy(`Claude קורא תמונות ${s + 1}–${s + batch.length} מתוך ${imgs.length}…`);
        const images = await Promise.all(batch.map(async (i) => ({ data: await shrink(i.file), site: i.site, multiplier: i.multiplier })));
        r = apply(await api({ action: 'read', reviewId: r.id, images })).review!;
        setImgs((cur) => cur.filter((x) => !batch.some((b) => b.key === x.key)));
      }
    });
  }

  // ───── תשובות ─────
  const setDraft = (qid: string, patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [qid]: { ...(d[qid] ?? emptyDraft()), ...patch } }));

  function answerBody(q: Question, d: Draft) {
    const opt = d.choice !== null ? q.options[d.choice] : null;
    let actn: OptionAction = opt?.action ?? 'none';
    if (actn !== 'set_amount' && !opt && d.amount !== null && q.rowKeys.length === 1 && !d.text.trim()) actn = 'set_amount';
    return { action: 'answer', questionId: q.id, choice: opt?.label ?? null, act: actn, text: d.text, amount: d.amount, imageN: d.imageN, scope: d.scope };
  }

  async function sendAnswer(q: Question) {
    const d = drafts[q.id];
    if (!hasDraft(d)) return setErr({ text: `שאלה ${q.n}: בחר תשובה, כתוב או הזן סכום.` });
    const out = await act(`שולח תשובה לשאלה ${q.n}…`, answerBody(q, d!));
    if (out) setDrafts((x) => ({ ...x, [q.id]: emptyDraft() }));
  }

  /** שולח את כל הטיוטות; מחזיר את הבדיקה המעודכנת */
  async function sendAllDrafts(): Promise<boolean> {
    if (!review) return false;
    const pending = review.questions.filter((q) => hasDraft(drafts[q.id]));
    for (const q of pending) {
      setBusy(`שולח תשובה לשאלה ${q.n}…`);
      apply(await api({ ...answerBody(q, drafts[q.id]!), reviewId: review.id }));
      setDrafts((x) => ({ ...x, [q.id]: emptyDraft() }));
    }
    return true;
  }

  async function recalc() {
    await run('שולח ל-Claude…', async () => {
      await sendAllDrafts();
      setBusy('Claude בודק את התשובות ומחשב מחדש…');
      apply(await api({ action: 'recalc', reviewId: review!.id }));
    });
  }

  async function attach(q: Question, file: File) {
    await run('מצרף תמונה…', async () => {
      const data64 = await shrink(file);
      const site = review!.rows.find((x) => q.rowKeys.includes(x.key))?.site ?? defaultSite;
      const mult = review!.rows.find((x) => q.rowKeys.includes(x.key))?.multiplier ?? settings.defaultMultiplier;
      const out = apply(await api({ action: 'add_image', reviewId: review!.id, images: [{ data: data64, site, multiplier: mult }] }));
      if (out.n) setDraft(q.id, { imageN: out.n });
    });
  }

  async function sendChat(text: string) {
    if (!text.trim()) return;
    const out = await act('Claude עונה…', { action: 'chat', text });
    if (out) setChat('');
  }

  const editRow = (key: string, patch: Record<string, unknown>) => act('שומר…', { action: 'edit_row', key, ...patch });

  // ───── אישור והכנסה ─────
  async function approve() {
    await run('בודק ומכניס לחשבון…', async () => {
      await flush();
      const out = apply(await api({ action: 'approve', reviewId: review!.id }));
      markReason?.('לפני הכנסה מבדיקת Claude');
      addLines(L, out.losers ?? [], out.winners ?? []);
      await flush();
      setView('work');
      onInserted();
    });
  }

  async function completeMissing() {
    if (!review) return;
    await run('משלים את ההכנסה…', async () => {
      const m = missingLines(review, account, data.players);
      markReason?.('לפני השלמת הכנסה מבדיקת Claude');
      addLines(L, m.losers, m.winners);
      await flush();
      setNote(`הושלמה הכנסה של ${m.keys.length} שורות.`);
    });
  }

  // ───── חישובים להצגה ─────
  const prog = review ? progressOf(review.rows, review.questions) : null;
  const gate = review ? canInsert(review.rows, review.questions) : null;
  const missing = review ? missingLines(review, account, data.players) : null;

  if (loading) return <div className="card">טוען בדיקה…</div>;

  const uploader = (
    <section className="card">
      <h2>{review?.status === 'open' ? 'הוספת תמונות לבדיקה' : 'קריאה מתמונה עם בדיקת Claude'}</h2>
      {!review && (
        <p className="hint">
          מעלים צילומי מסך של טבלת תוצאות לחשבון <b>{accountLabel}</b>. לכל תמונה בוחרים אתר ו&quot;פי כמה&quot;. Claude קורא, שואל על כל דבר לא ברור, ורק
          אחרי שכל השאלות נסגרו אפשר להכניס לחשבון. הבדיקה נשמרת – אפשר לרענן ולהמשיך.
        </p>
      )}
      <label className="upload">
        <input type="file" accept="image/*" multiple onChange={(e) => (addFiles(e.target.files), (e.target.value = ''))} disabled={!!busy} />
        <span>📷 בחר צילומי מסך</span>
      </label>
      {imgs.map((im, i) => (
        <div className="imgrow" key={im.key}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={im.url} alt={`תמונה חדשה ${i + 1}`} />
          <div className="imgfields">
            <b>תמונה חדשה {i + 1}</b>
            <label className="fld">
              <span>אתר</span>
              <select value={im.site} onChange={(e) => setImg(im.key, { site: e.target.value })}>
                {settings.sites.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <div className="multrow">
              {[2, 4].map((m) => (
                <button key={m} className={'sm ' + (im.multiplier === m ? 'primary' : 'ghost')} onClick={() => setImg(im.key, { multiplier: m })}>
                  ×{m}
                </button>
              ))}
              <NumField value={im.multiplier} onChange={(v) => setImg(im.key, { multiplier: v ?? 0 })} placeholder="פי" />
            </div>
            <button className="link" onClick={() => setImgs((cur) => cur.filter((x) => x.key !== im.key))}>
              הסר
            </button>
          </div>
        </div>
      ))}
      {imgs.length > 0 && (
        <button className="primary big" onClick={() => void readImages()} disabled={!!busy || imgs.some((i) => !(i.multiplier > 0))}>
          {busy ?? `שלח ${imgs.length} תמונות ל-Claude`}
        </button>
      )}
    </section>
  );

  const errBox = err && (
    <div className="warnbox">
      <p className="msg">{err.text}</p>
      {err.changed && (
        <button className="primary sm" disabled={!!busy} onClick={() => void act('בדיקה חוזרת…', { action: 'rebase' })}>
          בדיקה חוזרת מול החשבון המעודכן
        </button>
      )}
    </div>
  );

  // ───── אין בדיקה פתוחה ─────
  if (!review || review.status === 'cancelled') {
    return (
      <div className="stack">
        {uploader}
        {errBox}
      </div>
    );
  }

  // ───── בדיקה שאושרה (השלמה / ממתינים) ─────
  if (review.status === 'approved') {
    const waiting = review.rows.filter((x) => x.excluded && !x.inserted);
    return (
      <div className="stack">
        {missing && missing.keys.length > 0 && (
          <section className="card warnbox">
            <h2>הכנסה שלא הושלמה</h2>
            <p>
              הבדיקה אושרה, אבל {missing.keys.length} שורות שאושרו לא נמצאות בחשבון (כנראה החיבור נפל באמצע, או שהן נמחקו ידנית). השורות לא ייכנסו פעמיים – רק
              מה שחסר.
            </p>
            <button className="primary" disabled={!!busy} onClick={() => void completeMissing()}>
              השלם הכנסה של {missing.keys.length} שורות
            </button>
          </section>
        )}
        {waiting.length > 0 && (
          <section className="card">
            <h2>ממתינים לבדיקה ({waiting.length})</h2>
            <p className="hint">שורות שהוחרגו בבדיקה הקודמת ולא נכנסו לחשבון.</p>
            {waiting.map((x) => (
              <p key={x.key}>
                ⚪ {x.player} · {x.raw} · {x.site}
              </p>
            ))}
            <button className="ghost" disabled={!!busy} onClick={() => void act('פותח…', { action: 'reopen' })}>
              החזר את הבדיקה לטיפול
            </button>
          </section>
        )}
        {note && <p className="okmsg">{note}</p>}
        {errBox}
        <button className="ghost" onClick={() => setReview(null)}>
          בדיקה חדשה מתמונות
        </button>
      </div>
    );
  }

  const openQs = review.questions.filter(isOpenQ);
  const doneQs = review.questions.filter((q) => !isOpenQ(q));
  const draftsCount = review.questions.filter((q) => hasDraft(drafts[q.id])).length;
  const waiting = review.rows.filter((x) => x.excluded && !x.inserted);

  // ───── מסך סיכום ─────
  if (view === 'summary') {
    return (
      <Summary
        L={L}
        review={review}
        gateOk={!!gate?.ok}
        busy={busy}
        err={errBox}
        onBack={() => setView('work')}
        onAsk={() => (setView('work'), setTimeout(() => chatRef.current?.focus(), 50))}
        onRecheck={() =>
          void run('בדיקה חוזרת…', async () => {
            await flush();
            await L.reloadData();
            apply(await api({ action: 'rebase', reviewId: review.id }));
            setNote('הבדיקה עודכנה מול המצב הנוכחי של החשבון. עבור שוב על הסיכום.');
          })
        }
        onDraft={() => (setView('work'), setNote('הבדיקה שמורה כטיוטה בשרת. אפשר לחזור אליה בכל זמן, גם ממכשיר אחר.'))}
        onApprove={() => void approve()}
      />
    );
  }

  return (
    <div className="stack review">
      {/* מד התקדמות */}
      <section className="card">
        <h2>בדיקת Claude – {review.account_label}</h2>
        {prog && (
          <>
            <div className="progress">
              <div style={{ width: `${prog.pct}%` }} />
            </div>
            <div className="counts">
              <span>שאלות: {prog.questions}</span>
              <span>נענו: {prog.answered}</span>
              <span>🔴 פתוחות: {prog.open}</span>
              <span>שורות: {prog.rows}</span>
              <span>נבדקו: {prog.checked}</span>
              <span>⚪ הוחרגו: {prog.excluded}</span>
              <span>תוקנו: {prog.corrected}</span>
              <span>🟢 מוכנות: {prog.ready}</span>
            </div>
          </>
        )}
        {busy && <p className="busy">⏳ {busy}</p>}
        {note && <p className="okmsg">{note}</p>}
      </section>
      {errBox}

      {/* שאלות פתוחות */}
      {openQs.length > 0 && (
        <section className="card">
          <h2>שאלות שדורשות תשובה ({openQs.length})</h2>
          {openQs.map((q) => (
            <QuestionCard
              key={q.id}
              q={q}
              rows={review.rows}
              draft={drafts[q.id] ?? emptyDraft()}
              setDraft={(p) => setDraft(q.id, p)}
              isOwner={isOwner}
              busy={!!busy}
              urls={urls}
              onSend={() => void sendAnswer(q)}
              onExplain={() => void sendChat(`הסבר לי יותר על שאלה ${q.n}: ${q.text}`)}
              onAttach={(f) => void attach(q, f)}
              onZoom={setZoom}
            />
          ))}
        </section>
      )}

      <section className="card">
        <div className="btnrow">
          <button className="primary" disabled={!!busy} onClick={() => void recalc()}>
            שלח תשובות ל-Claude ובצע חישוב מחדש{draftsCount ? ` (${draftsCount})` : ''}
          </button>
          <button className={gate?.ok ? 'primary' : 'ghost'} disabled={!!busy} onClick={() => setView('summary')}>
            לסיכום ואישור
          </button>
        </div>
        {gate && !gate.ok && <p className="msg small">{gate.reason}</p>}
      </section>

      {/* טבלת השוואה */}
      <Compare review={review} urls={urls} busy={!!busy} players={data.players} onZoom={setZoom} onEdit={(k, p) => void editRow(k, p)} />

      {/* ממתינים לבדיקה */}
      {waiting.length > 0 && (
        <section className="card">
          <h2>⚪ ממתינים לבדיקה ({waiting.length})</h2>
          <p className="hint">השורות האלה לא ייכנסו לחשבון עד שתחזיר אותן.</p>
          {waiting.map((x) => (
            <div className="qrow" key={x.key}>
              <span>
                {x.player} · {x.raw} · {x.site}
                {x.reason ? ` – ${x.reason}` : ''}
              </span>
              <button className="link" disabled={!!busy} onClick={() => void editRow(x.key, { excluded: false })}>
                החזר לבדיקה
              </button>
            </div>
          ))}
        </section>
      )}

      {/* שאלות שנסגרו */}
      {doneQs.length > 0 && (
        <section className="card">
          <h2>שאלות שנסגרו ({doneQs.length})</h2>
          {doneQs.map((q) => (
            <QuestionCard
              key={q.id}
              q={q}
              rows={review.rows}
              draft={drafts[q.id] ?? emptyDraft()}
              setDraft={(p) => setDraft(q.id, p)}
              isOwner={isOwner}
              busy={!!busy}
              urls={urls}
              onSend={() => void sendAnswer(q)}
              onExplain={() => void sendChat(`הסבר לי יותר על שאלה ${q.n}: ${q.text}`)}
              onAttach={(f) => void attach(q, f)}
              onZoom={setZoom}
            />
          ))}
        </section>
      )}

      {/* שיחה */}
      <section className="card">
        <h2>שאל את Claude על החשבון</h2>
        <div className="chat">
          {review.messages.map((m, i) => (
            <p key={i} className={m.role === 'user' ? 'me' : 'ai'}>
              <b>{m.role === 'user' ? 'אתה' : 'Claude'}:</b> {m.text}
            </p>
          ))}
        </div>
        <textarea ref={chatRef} rows={2} value={chat} placeholder="למשל: למה השורה של RB48 לא ודאית?" onChange={(e) => setChat(e.target.value)} />
        <button className="ghost" disabled={!!busy || !chat.trim()} onClick={() => void sendChat(chat)}>
          שאל
        </button>
        <p className="hint small">Claude עונה רק לפי הנתונים של הבדיקה והחשבון הזה. כל שאלה משתמשת בקרדיט של Claude.</p>
      </section>

      {uploader}

      <ConfirmButton className="link danger" confirmText="לבטל את כל הבדיקה? לחץ שוב" disabled={!!busy} onConfirm={() => void act('מבטל…', { action: 'cancel' })}>
        ביטול הבדיקה
      </ConfirmButton>

      {zoom !== null && urls[zoom] && (
        <div className="zoom" onClick={() => setZoom(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={urls[zoom]} alt={`תמונה ${zoom}`} />
          <p>תמונה {zoom} – לחץ לסגירה</p>
        </div>
      )}
    </div>
  );
}

// ───────────────────────── כרטיס שאלה ─────────────────────────

function QuestionCard(p: {
  q: Question;
  rows: ReviewRow[];
  draft: Draft;
  setDraft: (d: Partial<Draft>) => void;
  isOwner: boolean;
  busy: boolean;
  urls: Record<number, string>;
  onSend: () => void;
  onExplain: () => void;
  onAttach: (f: File) => void;
  onZoom: (n: number) => void;
}) {
  const { q, draft: d } = p;
  const [editing, setEditing] = useState(false);
  const open = isOpenQ(q) && (!q.answer || q.status === 'clarify');
  const showForm = open || editing;
  const related = p.rows.filter((r) => q.rowKeys.includes(r.key));
  const imgs = [...new Set(related.map((r) => r.image))];
  return (
    <div className={`qcard st-${q.status}`}>
      <div className="qhead">
        <b>
          {STATUS_COLOR[q.status]} שאלה {q.n}
        </b>
        <span className="mut small">{STATUS_LABEL[q.status]}</span>
      </div>
      <p className="small">
        <b>נתון:</b> {q.field}
      </p>
      <p className="small mut">
        <b>למה:</b> {q.reason}
      </p>
      <p>{q.text}</p>
      {related.length > 0 && (
        <p className="small mut">
          שורות: {related.map((r) => `${r.player || '?'} (${r.raw})`).join(' · ')}
          {imgs.map((n) => (
            <button key={n} className="link" onClick={() => p.onZoom(n)}>
              {' '}
              תמונה {n}
            </button>
          ))}
        </p>
      )}
      {q.note && <p className="hint">Claude: {q.note}</p>}
      {q.answer && (
        <p className="answer">
          ✍ התשובה שלך: {[q.answer.choice, q.answer.text, q.answer.amount !== null ? `סכום ${q.answer.amount}` : '', q.answer.imageN ? `תמונה ${q.answer.imageN}` : '']
            .filter(Boolean)
            .join(' – ')}
          {q.history.length > 1 && <span className="mut small"> (תוקנה {q.history.length - 1} פעמים)</span>}
        </p>
      )}
      {showForm && (
        <div className="qform">
          <div className="opts">
            {q.options.map((o, i) => (
              <button key={i} className={'opt ' + (d.choice === i ? 'sel' : '')} onClick={() => p.setDraft({ choice: d.choice === i ? null : i })} disabled={p.busy}>
                <b>{o.label}</b>
                <span>{o.meaning}</span>
              </button>
            ))}
          </div>
          <textarea rows={2} placeholder="תשובה חופשית (לא חובה)" value={d.text} onChange={(e) => p.setDraft({ text: e.target.value })} />
          <div className="multrow">
            <NumField label="סכום נקודות (אם צריך)" value={d.amount} onChange={(v) => p.setDraft({ amount: v })} />
            <label className="upload sm">
              <input type="file" accept="image/*" onChange={(e) => (e.target.files?.[0] && p.onAttach(e.target.files[0]), (e.target.value = ''))} disabled={p.busy} />
              <span>📎 {d.imageN ? `צורפה תמונה ${d.imageN}` : 'צרף תמונה'}</span>
            </label>
          </div>
          {p.isOwner && (
            <label className="fld">
              <span>להחיל את התשובה על</span>
              <select value={d.scope} onChange={(e) => p.setDraft({ scope: e.target.value as Scope })}>
                <option value="image">התמונה הנוכחית בלבד</option>
                <option value="sheet">דף השותפים (הנחיה קבועה)</option>
                <option value="source">מקור הנתונים – האתר (הנחיה קבועה)</option>
                <option value="global">כל המערכת (הנחיה קבועה)</option>
              </select>
            </label>
          )}
          <div className="btnrow">
            <button className="primary sm" disabled={p.busy || !hasDraft(d)} onClick={() => (p.onSend(), setEditing(false))}>
              שליחת תשובה
            </button>
            {editing && (
              <button className="ghost sm" onClick={() => setEditing(false)}>
                ביטול
              </button>
            )}
          </div>
        </div>
      )}
      <div className="btnrow">
        {!showForm && q.status !== 'excluded' && (
          <button className="link" onClick={() => setEditing(true)} disabled={p.busy}>
            ערוך תשובה
          </button>
        )}
        <button className="link" onClick={p.onExplain} disabled={p.busy}>
          בקש הסבר נוסף
        </button>
      </div>
    </div>
  );
}

// ───────────────────────── טבלת השוואה ─────────────────────────

function Compare(p: { review: Review; urls: Record<number, string>; busy: boolean; players: Ledger['data']['players']; onZoom: (n: number) => void; onEdit: (key: string, patch: Record<string, unknown>) => void }) {
  const { review } = p;
  const [edit, setEdit] = useState<{ key: string; player: string; points: number | null; kind: 'loser' | 'winner' | '' } | null>(null);
  const rows = review.rows.filter((r) => !r.excluded);
  const before = rows.reduce((s, r) => s + signedGross(r.first, r.multiplier), 0);
  const after = rows.reduce((s, r) => s + signedGross(r, r.multiplier), 0);
  const saved = new Set(p.players.map((x) => x.name.trim().toLowerCase()));
  return (
    <section className="card">
      <h2>השוואה: זיהוי ראשון מול אחרי התיקונים</h2>
      <div className="thumbs">
        {review.images.map((im) =>
          p.urls[im.n] ? (
            <button key={im.n} className="thumb" onClick={() => p.onZoom(im.n)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.urls[im.n]} alt={`תמונה ${im.n}`} />
              <span>
                {im.n}
                {im.purpose === 'answer' ? ' 📎' : ''}
              </span>
            </button>
          ) : null,
        )}
      </div>
      <div className="tablewrap">
        <table className="cmp">
          <thead>
            <tr>
              <th></th>
              <th>שחקן</th>
              <th>בתמונה</th>
              <th>לפני</th>
              <th>אחרי</th>
              <th>₪ אחרי</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {review.rows.map((r) => {
              const st = rowState(r, review.questions);
              const icon = st === 'inserted' ? '✅' : st === 'excluded' ? '⚪' : st === 'question' ? '🔴' : '🟢';
              const k = (x: string) => (x === 'loser' ? 'מפסיד' : x === 'winner' ? 'זוכה' : '?');
              return (
                <tr key={r.key} className={(changed(r) ? 'chg ' : '') + (r.excluded ? 'off' : '')}>
                  <td>
                    {icon}
                    <button className="link" onClick={() => p.onZoom(r.image)}>
                      {r.image}
                    </button>
                  </td>
                  <td>
                    {r.player}
                    {saved.has(r.player.trim().toLowerCase()) ? ' ✓' : ''}
                  </td>
                  <td dir="ltr">{r.raw}</td>
                  <td>
                    {r.first.points ?? '?'} {k(r.first.kind)}
                  </td>
                  <td>
                    {r.points ?? '?'} {k(r.kind)}
                    {r.reason && <div className="mut small">{r.reason}</div>}
                  </td>
                  <td dir="ltr">{formatMoney(signedGross(r, r.multiplier))}</td>
                  <td>
                    {!r.inserted && review.status === 'open' && (
                      <>
                        <button className="link" disabled={p.busy} onClick={() => setEdit({ key: r.key, player: r.player, points: r.points, kind: r.kind })}>
                          תקן
                        </button>
                        {!r.excluded && (
                          <button className="link" disabled={p.busy} onClick={() => p.onEdit(r.key, { excluded: true })}>
                            החרג
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={3}>סה&quot;כ ברוטו (בלי שורות שהוחרגו)</td>
              <td dir="ltr">{formatMoney(before)}</td>
              <td dir="ltr" colSpan={2} className={before !== after ? 'chg' : ''}>
                {formatMoney(after)}
              </td>
              <td></td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="hint small">ברוטו = נקודות × פי כמה (מפסיד בפלוס, זוכה במינוס). הנחות, עמלות ויתרות מחושבים במסך הסיכום לפי מנגנון החישוב הקיים.</p>
      {edit && (
        <div className="editrow">
          <b>תיקון ידני</b>
          <input value={edit.player} onChange={(e) => setEdit({ ...edit, player: e.target.value })} placeholder="שם שחקן" />
          <NumField label="נקודות" value={edit.points} onChange={(v) => setEdit({ ...edit, points: v })} />
          <div className="multrow">
            {(['loser', 'winner'] as const).map((x) => (
              <button key={x} className={'sm ' + (edit.kind === x ? 'primary' : 'ghost')} onClick={() => setEdit({ ...edit, kind: x })}>
                {x === 'loser' ? 'מפסיד' : 'זוכה'}
              </button>
            ))}
          </div>
          <div className="btnrow">
            <button
              className="primary sm"
              disabled={p.busy}
              onClick={() => (p.onEdit(edit.key, { player: edit.player, points: edit.points, ...(edit.kind ? { kind: edit.kind } : {}) }), setEdit(null))}
            >
              שמור תיקון
            </button>
            <button className="ghost sm" onClick={() => setEdit(null)}>
              ביטול
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

// ───────────────────────── מסך סיכום ─────────────────────────

function Summary(p: {
  L: Ledger;
  review: Review;
  gateOk: boolean;
  busy: string | null;
  err: React.ReactNode;
  onBack: () => void;
  onAsk: () => void;
  onRecheck: () => void;
  onDraft: () => void;
  onApprove: () => void;
}) {
  const { L, review } = p;
  const { data, account, settings } = L;
  const lines = useMemo(() => reviewLines(review.rows, data.players), [review.rows, data.players]);
  const after = useMemo(() => {
    const acc = { ...account, losers: [...account.losers, ...lines.losers], winners: [...account.winners, ...lines.winners] };
    const others = data.accounts.filter((a) => a.id !== account.id);
    return calcSheet({ settings, accounts: [...others, acc], subAgents: data.subAgents, owesTo: data.owesTo, splits: data.splits });
  }, [account, lines, data, settings]);
  const b: AccountResult = L.result;
  const a: AccountResult | undefined = after.byId[account.id];
  const linked = L.sheetResult.accounts.filter((x) => {
    if (x.id === account.id) return false;
    const y = after.byId[x.id];
    return y && (y.net !== x.net || y.partners.some((pp, i) => pp.newDebt !== x.partners[i]?.newDebt || pp.prevDebt !== x.partners[i]?.prevDebt));
  });
  const prog = progressOf(review.rows, review.questions);
  const open = review.questions.filter(isOpenQ);
  const sources = [...new Set(review.images.map((i) => `${i.site} ×${i.multiplier}`))].join(', ');
  const row = (label: string, x: number, y: number | undefined) => (
    <tr key={label} className={y !== undefined && x !== y ? 'chg' : ''}>
      <td>{label}</td>
      <td dir="ltr">{formatMoney(x)}</td>
      <td dir="ltr">{y === undefined ? '-' : formatMoney(y)}</td>
    </tr>
  );
  return (
    <div className="stack review">
      <section className="card">
        <h2>סיכום לפני הכנסה לחשבון</h2>
        <p>
          <b>דף:</b> {L.sheet.name} · <b>חשבון:</b> {review.account_label}
        </p>
        <p>
          <b>מקור:</b> {sources || '-'} · {review.images.length} תמונות
        </p>
        <p>
          שורות שזוהו: {review.rows.length} · יאושרו עכשיו: {lines.keys.length} · הוחרגו: {prog.excluded} · כבר הוכנסו קודם: {prog.inserted} · תוקנו: {prog.corrected}
        </p>
        {review.rules_applied.length > 0 && (
          <p className="small mut">
            הנחיות קבועות שהופעלו: {review.rules_applied.map((r) => r.text.split('\n')[0]).join(' | ')}
          </p>
        )}
      </section>

      <section className="card">
        <h2>החישוב (מנגנון החישוב הקיים)</h2>
        <div className="tablewrap">
          <table className="cmp">
            <thead>
              <tr>
                <th></th>
                <th>לפני</th>
                <th>אחרי</th>
              </tr>
            </thead>
            <tbody>
              {row('ברוטו מפסידים', b.totalLosersGross, a?.totalLosersGross)}
              {row('הנחות', b.totalDiscount, a?.totalDiscount)}
              {row('עמלות סוכן', b.totalAgentCommission, a?.totalAgentCommission)}
              {row('נטו מפסידים', b.totalLosersNet, a?.totalLosersNet)}
              {row('זוכים', b.totalWinners, a?.totalWinners)}
              {row('הוצאות', b.totalExpenses, a?.totalExpenses)}
              {row('עמלה חודשית', b.monthlyCommission, a?.monthlyCommission)}
              {row('תוצאה נטו', b.net, a?.net)}
            </tbody>
          </table>
        </div>
        {b.partners.length > 0 && (
          <>
            <h3>יתרות שותפים</h3>
            <div className="tablewrap">
              <table className="cmp">
                <thead>
                  <tr>
                    <th>שותף</th>
                    <th>חלק לפני</th>
                    <th>חלק אחרי</th>
                    <th>חוב לפני</th>
                    <th>חוב אחרי</th>
                  </tr>
                </thead>
                <tbody>
                  {b.partners.map((pp, i) => {
                    const q = a?.partners[i];
                    return (
                      <tr key={pp.name} className={q && (q.share !== pp.share || q.newDebt !== pp.newDebt) ? 'chg' : ''}>
                        <td>
                          {pp.name} ({pp.pct}%)
                        </td>
                        <td dir="ltr">{formatMoney(pp.share)}</td>
                        <td dir="ltr">{q ? formatMoney(q.share) : '-'}</td>
                        <td dir="ltr">{pp.hasDebt ? formatMoney(pp.newDebt) : '-'}</td>
                        <td dir="ltr">{q?.hasDebt ? formatMoney(q.newDebt) : '-'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
        {lines.losers.length > 0 && (
          <p className="small mut">
            הנחה ועמלה לכל מפסיד נלקחות מהשחקן השמור (✓) או מברירת המחדל בהגדרות ({settings.defaultDiscountPct}% הנחה).
          </p>
        )}
        {linked.length > 0 && (
          <p className="warnbox small">
            ⚠ השפעה על חשבונות אחרים בדף: {linked.length} חשבונות מאוחרים יותר ישתנו (חוב קודם עובר בשרשרת): {linked.map((x) => `${x.agent} ${x.date}`).join(', ')}
          </p>
        )}
      </section>

      <section className="card">
        <h2>התראות</h2>
        {open.length > 0 ? (
          <p className="msg">
            {BLOCK_MSG} ({open.length} שאלות פתוחות)
          </p>
        ) : !p.gateOk ? (
          <p className="msg">{canInsert(review.rows, review.questions).reason}</p>
        ) : (
          <p className="okmsg">✓ כל השאלות נסגרו. אפשר להכניס.</p>
        )}
        {(a?.warnings ?? []).map((w) => (
          <p key={w} className="msg small">
            ⚠ {w}
          </p>
        ))}
        {prog.excluded > 0 && <p className="small">⚪ {prog.excluded} שורות הוחרגו ולא ייכנסו (נשארות ב&quot;ממתינים לבדיקה&quot;).</p>}
      </section>
      {p.err}
      {p.busy && <p className="busy">⏳ {p.busy}</p>}
      <div className="btnrow wrap">
        <button className="ghost" onClick={p.onBack} disabled={!!p.busy}>
          חזרה לעריכה
        </button>
        <button className="ghost" onClick={p.onAsk} disabled={!!p.busy}>
          שאל שאלה נוספת
        </button>
        <button className="ghost" onClick={p.onRecheck} disabled={!!p.busy}>
          בדיקה חוזרת
        </button>
        <button className="ghost" onClick={p.onDraft} disabled={!!p.busy}>
          שמירה כטיוטה
        </button>
        <button className="primary" onClick={p.onApprove} disabled={!!p.busy || !p.gateOk}>
          אישור והכנסה לחשבון
        </button>
      </div>
    </div>
  );
}
