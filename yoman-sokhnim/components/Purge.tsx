'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { loadSheetData, sheetMembers, type Sheet, type SheetData, type SheetMemberInfo } from '@/lib/db';
import { downloadText, printText, safeFileName } from '@/lib/download';
import { formatDate } from '@/lib/report';
import { buildSheetFile, DELETE_ALL_PHRASE, fileName } from '@/lib/sheetFile';
import { sheetCsv, sheetFullText, sheetSummary, type SheetSummary } from '@/lib/sheetSummary';
import { CodeInput } from './CodeInput';
import { todayLocal } from './App';
import { Money } from './Fields';

export interface Loaded {
  sheet: Sheet;
  data: SheetData;
  sum: SheetSummary;
  members: SheetMemberInfo[];
}

export async function loadFull(sheet: Sheet): Promise<Loaded> {
  const [data, members] = await Promise.all([loadSheetData(sheet.id), sheetMembers(sheet.id)]);
  return { sheet, data, sum: sheetSummary(data, sheet.settings), members };
}

/** הורדת גיבוי של דף: PDF (הדפסה), Excel (CSV), או קובץ גיבוי מלא שאפשר לשחזר ממנו. */
export function BackupButtons({ l }: { l: Loaded }) {
  const { sheet, data } = l;
  const base = `${safeFileName(sheet.name)}-${todayLocal()}`;
  return (
    <div className="btnrow">
      <button className="ghost sm" type="button" onClick={() => printText(sheetFullText(sheet.name, data, sheet.settings))}>
        📄 PDF
      </button>
      <button className="ghost sm" type="button" onClick={() => downloadText(`${base}.csv`, sheetCsv(sheet.name, data, sheet.settings), 'text/csv;charset=utf-8')}>
        📊 Excel
      </button>
      <button
        className="ghost sm"
        type="button"
        onClick={() =>
          downloadText(
            fileName(sheet.name, todayLocal(), sheet.id),
            JSON.stringify(
              buildSheetFile({
                sheet: { name: sheet.name, startDate: sheet.startDate, settings: sheet.settings },
                accounts: data.accounts,
                agents: data.agents,
                players: data.players,
                subAgents: data.subAgents,
                splits: data.splits,
                owesTo: data.owesTo,
                pulls: data.pulls,
              }),
              null,
              1,
            ),
            'application/json',
          )
        }
      >
        ⬇ קובץ גיבוי מלא
      </button>
    </div>
  );
}

/** סיכום דף: מה יש בו (מהחישוב הקיים). */
export function SummaryView({ l }: { l: Loaded }) {
  const s = l.sum;
  return (
    <div className="preview">
      <div className="kv">
        <span>שם הדף</span>
        <b>{l.sheet.name}</b>
      </div>
      <div className="kv">
        <span>שותפים</span>
        <span>{s.partners.join(', ') || '—'}</span>
      </div>
      <div className="kv">
        <span>תאריך הקמה</span>
        <span>{formatDate(l.sheet.createdAt.slice(0, 10))}</span>
      </div>
      <div className="kv">
        <span>רשומות</span>
        <span>
          {s.records} (מתוכן {s.accounts} חשבונות, {s.closed} סגורים)
        </span>
      </div>
      <div className="kv">
        <span>שמירות (חשבונות שמורים)</span>
        <span>{s.accounts}</span>
      </div>
      <div className="kv">
        <span>סה&quot;כ מפסידים נטו</span>
        <Money v={s.losersNet} />
      </div>
      <div className="kv">
        <span>סה&quot;כ זוכים</span>
        <Money v={s.winners} />
      </div>
      <div className="kv">
        <span>סה&quot;כ הוצאות</span>
        <Money v={s.expenses} />
      </div>
      <div className="kv">
        <span>רווח/הפסד מצטבר</span>
        <Money v={s.net} />
      </div>
      <div className="kv">
        <span>חובות פתוחים</span>
        <span>
          {Object.keys(s.openDebts).length === 0
            ? 'אין'
            : Object.entries(s.openDebts).map(([n, v]) => (
                <span key={n} className="debtline">
                  {n}: <Money v={v} />{' '}
                </span>
              ))}
        </span>
      </div>
      <div className="kv">
        <span>מסמכים ותמונות</span>
        <span>0 (התוכנה לא שומרת קבצים או תמונות – רק את הנתונים שהוזנו)</span>
      </div>
      <div className="kv">
        <span>משתמשים עם גישה לדף</span>
        <span>{l.members.length ? l.members.map((m) => m.name).join(', ') : 'אין'}</span>
      </div>
    </div>
  );
}

const WARN = 'אזהרה! אתה עומד למחוק את דף השותפים וכל ההיסטוריה המשויכת אליו לצמיתות. לאחר השלמת המחיקה לא תהיה אפשרות לשחזר את הדף מתוך המערכת.';

/** חלון אדום למחיקה לצמיתות: 5 שלבים, והשרת בודק את כולם. */
export function PurgeDialog(p: { sheets: Sheet[]; all?: boolean; onDone: (ids: string[]) => void; onClose: () => void }) {
  const [loaded, setLoaded] = useState<Loaded[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [ack, setAck] = useState(false);
  const [debtsAck, setDebtsAck] = useState(false);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    Promise.all(p.sheets.map(loadFull))
      .then(setLoaded)
      .catch((e) => setLoadErr((e as Error).message));
  }, [p.sheets]);

  const expected = p.all ? DELETE_ALL_PHRASE : (p.sheets[0]?.name ?? '').trim();
  const hasDebts = (loaded ?? []).some((l) => Object.keys(l.sum.openDebts).length > 0);
  const ready = typed.trim() === expected && ack && (!hasDebts || debtsAck);
  const payload = { sheetIds: p.sheets.map((s) => s.id), all: !!p.all, typed: typed.trim(), ack };

  async function sendCode() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ sentTo: string }>('/api/sheets/purge', { action: 'start', ...payload, password }, true);
      setSentTo(r.sentTo);
      setPassword('');
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ deleted: { id: string }[] }>('/api/sheets/purge', { action: 'finish', ...payload, code }, true);
      p.onDone((r.deleted ?? []).map((d) => d.id));
    } catch (e) {
      setMsg((e as Error).message);
      setCode('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="מחיקה לצמיתות">
      <div className="card stack purge">
        <div className="savedhead">
          <h2>🗑️ מחיקה לצמיתות</h2>
          <span className="grow" />
          <button className="ghost sm" onClick={p.onClose} disabled={busy}>
            ביטול
          </button>
        </div>
        <p className="purgewarn" role="alert">
          {WARN}
        </p>

        {loadErr && <div className="notice err">לא הצלחתי לטעון את הסיכום: {loadErr}</div>}
        {!loaded && !loadErr && <p className="mut">בודק את כל הנתונים של הדף…</p>}
        {loaded?.map((l) => (
          <div key={l.sheet.id} className="stack">
            <SummaryView l={l} />
            <p className="hint">
              <b>השפעה על חשבונות אחרים:</b> כל הנתונים האלה שייכים לדף הזה בלבד, ולכן דפים אחרים לא ישתנו. המשתמשים עצמם לא יימחקו – רק הגישה שלהם לדף.
            </p>
            <div>
              <b>גיבוי לפני מחיקה (לבחירתך):</b>
              <BackupButtons l={l} />
            </div>
          </div>
        ))}

        {hasDebts && (
          <div className="notice warn" role="alert">
            ⚠ בדף יש חובות פתוחים (מופיעים למעלה). צריך להסדיר אותם לפני המחיקה, כי אחריה לא יהיה להם תיעוד במערכת.
            <label className="chk">
              <input type="checkbox" checked={debtsAck} onChange={(e) => setDebtsAck(e.target.checked)} disabled={!!sentTo} />
              <span>החובות הפתוחים הוסדרו (או שהורדתי גיבוי שלהם)</span>
            </label>
          </div>
        )}

        <p className="hint">
          <b>מה נשאר בגיבויים:</b> אחרי המחיקה הדף לא נשאר במערכת, וגם לא בעותק הגיבוי הידני שנשמר לפני השדרוג. עותק נשאר רק בגיבויים האוטומטיים של שרת
          הנתונים (Supabase), שנמחקים מעצמם אחרי עד 7 ימים. מי שאינו מנהל המערכת לא יכול לגשת אליהם.
        </p>

        <label className="fld">
          <span>1. {p.all ? 'הקלד את המשפט:' : 'הקלד את שם הדף:'} <b>{expected}</b></span>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} disabled={!!sentTo} autoComplete="off" />
        </label>
        <label className="chk">
          <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} disabled={!!sentTo} />
          <span>2. קראתי והבנתי שהמחיקה סופית ואי אפשר לשחזר את הדף מתוך המערכת</span>
        </label>

        {!sentTo ? (
          <>
            <label className="fld">
              <span>3. הסיסמה שלך</span>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </label>
            <button className="secondary" disabled={busy || !ready || !password || !loaded} onClick={() => void sendCode()}>
              {busy ? 'בודק…' : '4. שלח לי קוד אימות למייל'}
            </button>
          </>
        ) : (
          <>
            <p className="okmsg">נשלח קוד ל-{sentTo}. הקוד תקף ל-5 דקות.</p>
            <CodeInput value={code} onChange={setCode} />
            <button className="dangerbtn" disabled={busy || code.length !== 6} onClick={() => void confirm()}>
              {busy ? 'מוחק…' : 'אישור מחיקה לצמיתות'}
            </button>
            <button className="link" disabled={busy} onClick={() => (setSentTo(null), setCode(''))}>
              לא קיבלתי קוד – לשלוח שוב
            </button>
          </>
        )}
        {msg && (
          <div className="notice err" role="alert">
            {msg}
          </div>
        )}
      </div>
    </div>
  );
}
