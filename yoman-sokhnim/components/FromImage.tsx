'use client';
import { useEffect, useState } from 'react';
import { sb } from '@/lib/supabase';
import { rowsToLines, toReviewRows, type ReadResult, type ReadRow } from '@/lib/imageRead';
import { uid, type Ledger } from './App';
import { ConfirmButton, NumField, TextField } from './Fields';

const MAX_IMAGES = 20;
const BATCH = 3; // כמה תמונות בכל בקשה לשרת (מגבלת גודל בקשה)
const MAX_SIDE = 1800;

interface Img {
  key: string;
  file: File;
  url: string;
  site: string;
  multiplier: number;
}

/** מקטין את התמונה בדפדפן (כדי שהבקשה לא תהיה גדולה מדי) ומחזיר base64 של JPEG. */
async function shrink(file: File): Promise<{ data: string; mediaType: string }> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const dataUrl = c.toDataURL('image/jpeg', 0.88);
  return { data: dataUrl.split(',')[1], mediaType: 'image/jpeg' };
}

export function FromImage({ L, onInserted }: { L: Ledger; onInserted: () => void }) {
  const { settings, data, account, update } = L;
  const [imgs, setImgs] = useState<Img[]>([]);
  const [rows, setRows] = useState<ReadRow[] | null>(null);
  const [questions, setQuestions] = useState<string[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => () => imgs.forEach((i) => URL.revokeObjectURL(i.url)), [imgs]);

  const defaultSite = settings.sites[0] ?? '';
  function addFiles(list: FileList | null) {
    if (!list) return;
    const room = MAX_IMAGES - imgs.length;
    const files = [...list].filter((f) => f.type.startsWith('image/')).slice(0, room);
    if (list.length > room) setErr(`אפשר עד ${MAX_IMAGES} תמונות בכל פעם`);
    const last = imgs[imgs.length - 1];
    setImgs((cur) => [
      ...cur,
      ...files.map((file) => ({ key: uid(), file, url: URL.createObjectURL(file), site: last?.site ?? defaultSite, multiplier: last?.multiplier ?? settings.defaultMultiplier })),
    ]);
  }
  const setImg = (key: string, patch: Partial<Img>) => setImgs((cur) => cur.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  async function read() {
    setErr(null);
    setRows(null);
    setQuestions([]);
    const token = (await sb().auth.getSession()).data.session?.access_token;
    if (!token) return setErr('צריך להתחבר מחדש');
    const all: ReadRow[] = [];
    const qs: string[] = [];
    try {
      for (let start = 0; start < imgs.length; start += BATCH) {
        const batch = imgs.slice(start, start + BATCH);
        setProgress(`קורא תמונות ${start + 1}–${start + batch.length} מתוך ${imgs.length}…`);
        const payload = await Promise.all(batch.map((i) => shrink(i.file)));
        const res = await fetch('/api/read-images', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ images: payload, firstIndex: start + 1, sheetId: L.sheet.id }),
        });
        const json = (await res.json().catch(() => ({}))) as { result?: ReadResult; error?: string };
        if (!res.ok || !json.result) throw new Error(json.error || `שגיאה ${res.status}`);
        all.push(...toReviewRows(json.result, batch, start, `b${start}`));
        qs.push(...json.result.questions);
      }
      setRows(all);
      setQuestions(qs);
    } catch (e) {
      setErr((e as Error).message + (all.length ? ' – מה שנקרא עד עכשיו מוצג למטה.' : ''));
      if (all.length) {
        setRows(all);
        setQuestions(qs);
      }
    } finally {
      setProgress(null);
    }
  }

  const setRow = (key: string, patch: Partial<ReadRow>) => setRows((cur) => cur && cur.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const savedNames = new Set(data.players.map((p) => p.name.trim().toLowerCase()));

  function insert() {
    if (!rows) return;
    const missing = rows.filter((r) => r.include && (!r.kind || r.points === null || !r.player.trim())).length;
    if (missing) return setErr(`יש ${missing} שורות מסומנות בלי שם, נקודות או "מפסיד/זוכה". תקן או בטל את הסימון שלהן.`);
    const { losers, winners } = rowsToLines(rows, data.players, uid);
    update((cur) => ({ ...cur, losers: [...cur.losers, ...losers], winners: [...cur.winners, ...winners] }));
    setRows(null);
    setQuestions([]);
    setImgs([]);
    onInserted();
  }

  const included = rows?.filter((r) => r.include) ?? [];
  return (
    <div className="stack">
      <section className="card">
        <h2>קריאה מתמונה</h2>
        <p className="hint">
          מעלים עד {MAX_IMAGES} צילומי מסך של טבלת תוצאות. לכל תמונה בוחרים אתר ו&quot;פי כמה&quot;. Claude קורא את השמות והתוצאות, ואתה בודק ומתקן לפני
          ההכנסה לחשבון של <b>{account.agent.trim() || 'החשבון הפתוח'}</b>.
        </p>
        <label className="upload">
          <input type="file" accept="image/*" multiple onChange={(e) => (addFiles(e.target.files), (e.target.value = ''))} disabled={!!progress || imgs.length >= MAX_IMAGES} />
          <span>📷 בחר צילומי מסך ({imgs.length}/{MAX_IMAGES})</span>
        </label>
        {imgs.map((im, i) => (
          <div className="imgrow" key={im.key}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={im.url} alt={`תמונה ${i + 1}`} />
            <div className="imgfields">
              <b>תמונה {i + 1}</b>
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
          <button className="primary big" onClick={() => void read()} disabled={!!progress}>
            {progress ?? `קרא ${imgs.length} תמונות`}
          </button>
        )}
        {err && <p className="msg">{err}</p>}
      </section>

      {rows && (
        <section className="card">
          <h2>בדיקה לפני הכנסה ({included.length} שורות)</h2>
          {questions.length > 0 && (
            <div className="warnbox">
              <b>שאלות מ-Claude:</b>
              {questions.map((q, i) => (
                <p key={i}>❓ {q}</p>
              ))}
            </div>
          )}
          {rows.length === 0 && <p className="mut">לא נמצאו שורות שחקנים בתמונות.</p>}
          {rows.map((r) => (
            <div className={'readrow' + (r.include ? '' : ' off') + (r.sure ? '' : ' unsure')} key={r.key}>
              <label className="check">
                <input type="checkbox" checked={r.include} onChange={(e) => setRow(r.key, { include: e.target.checked })} />
                להכניס
              </label>
              <div className="grid2">
                <TextField label="שחקן" value={r.player} onChange={(v) => setRow(r.key, { player: v })} list="players-list-img" />
                <NumField label="נקודות" value={r.points} onChange={(v) => setRow(r.key, { points: v })} />
              </div>
              <div className="multrow">
                <button className={'sm ' + (r.kind === 'loser' ? 'primary' : 'ghost')} onClick={() => setRow(r.key, { kind: 'loser' })}>
                  מפסיד
                </button>
                <button className={'sm ' + (r.kind === 'winner' ? 'primary' : 'ghost')} onClick={() => setRow(r.key, { kind: 'winner' })}>
                  זוכה
                </button>
                <span className="mut small">
                  {r.site} · ×{r.multiplier}
                  {r.points !== null && r.multiplier ? ` = ${(r.points * r.multiplier).toLocaleString('en-US')} ₪` : ''}
                </span>
              </div>
              {savedNames.has(r.player.trim().toLowerCase()) && <p className="hint">✓ שחקן שמור – הנחה, עמלה וסוכן משנה יתמלאו אוטומטית</p>}
              {!r.kind && <p className="msg small">צריך לבחור מפסיד או זוכה</p>}
              {!r.sure && <p className="msg small">⚠ לא בטוח{r.note ? `: ${r.note}` : ''} – בדוק מול התמונה</p>}
              {r.sure && r.note && <p className="hint">{r.note}</p>}
            </div>
          ))}
          <datalist id="players-list-img">
            {data.players.map((p) => (
              <option key={p.name} value={p.name} />
            ))}
          </datalist>
          {rows.length > 0 && (
            <div className="btnrow">
              <button className="primary" onClick={insert}>
                הכנס {included.length} שורות לחשבון
              </button>
              <ConfirmButton className="ghost" confirmText="לבטל את הקריאה? לחץ שוב" onConfirm={() => (setRows(null), setQuestions([]))}>
                ביטול
              </ConfirmButton>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
