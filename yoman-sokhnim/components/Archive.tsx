'use client';
import { useEffect, useMemo, useState } from 'react';
import { archiveSheet, restoreSheet, sheetMembers, type Sheet, type SheetMemberInfo } from '@/lib/db';
import { formatDate, buildReport } from '@/lib/report';
import { calcOf, matchesAccount } from '@/lib/sheetSummary';
import { BackupButtons, loadFull, PurgeDialog, SummaryView, type Loaded } from './Purge';
import { Money } from './Fields';

const ARCHIVE_Q =
  'האם אתה בטוח שברצונך להסיר את דף השותפים מרשימת החשבונות הפעילים? כל ההיסטוריה והנתונים יישמרו בארכיון וניתן יהיה לשחזר אותם בעתיד.';

/** אישור העברה לארכיון */
export function ArchiveDialog(p: { sheet: Sheet; flush: () => Promise<void>; onDone: () => void; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setMsg(null);
    try {
      await p.flush();
      await archiveSheet(p.sheet.id, reason);
      p.onDone();
    } catch (e) {
      setMsg('ההעברה לארכיון לא בוצעה: ' + (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="העברה לארכיון">
      <div className="card stack">
        <h2>📦 העברה לארכיון – {p.sheet.name}</h2>
        <p>{ARCHIVE_Q}</p>
        <p className="hint">בזמן שהדף בארכיון: הוא לקריאה בלבד, והשותפים לא יכולים להיכנס אליו. החובות והיתרות לא משתנים.</p>
        <label className="fld">
          <span>סיבה (לא חובה)</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="למשל: השותפות הסתיימה" />
        </label>
        {msg && <div className="notice err">{msg}</div>}
        <div className="btnrow">
          <button className="ghost" onClick={p.onClose} disabled={busy}>
            ביטול
          </button>
          <button className="primary" onClick={() => void go()} disabled={busy}>
            {busy ? 'מעביר…' : 'העברה לארכיון'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** "מחיקת דף": בחירה בין שמירת ההיסטוריה (ארכיון) לבין מחיקה לצמיתות */
export function DeleteChoice(p: { sheet: Sheet; onArchive: () => void; onPurge: () => void; onClose: () => void }) {
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="מחיקת דף">
      <div className="card stack">
        <h2>🗑️ מחיקת הדף &quot;{p.sheet.name}&quot;</h2>
        <button className="choice" onClick={p.onArchive}>
          <b>📦 מחיקת הדף תוך שמירת ההיסטוריה</b>
          <span>הדף יוצא מהרשימה ועובר לארכיון. כל הנתונים נשמרים ואפשר לשחזר.</span>
        </button>
        <button className="choice danger" onClick={p.onPurge}>
          <b>🗑️ מחיקת הדף לצמיתות כולל ההיסטוריה</b>
          <span>הכול נמחק סופית. דורש סיסמה וקוד מהמייל.</span>
        </button>
        <p className="hint">&quot;ניקוי דף&quot; הוא כפתור אחר: הוא רק פותח חשבון ריק להזנה, ולא מוחק את הדף.</p>
        <button className="ghost" onClick={p.onClose}>
          ביטול
        </button>
      </div>
    </div>
  );
}

/** שחזור: מציג את המשתמשים שהייתה להם גישה, ורק מי שמסומן מקבל אותה בחזרה */
function RestoreDialog(p: { sheet: Sheet; onDone: (kept: number) => void; onClose: () => void }) {
  const [members, setMembers] = useState<SheetMemberInfo[] | null>(null);
  const [keep, setKeep] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    sheetMembers(p.sheet.id)
      .then((m) => {
        setMembers(m);
        setKeep(new Set(m.map((x) => x.userId)));
      })
      .catch((e) => setMsg((e as Error).message));
  }, [p.sheet.id]);
  async function go() {
    setBusy(true);
    setMsg(null);
    try {
      p.onDone(await restoreSheet(p.sheet.id, [...keep]));
    } catch (e) {
      setMsg('השחזור לא בוצע: ' + (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="שחזור דף">
      <div className="card stack">
        <h2>♻️ שחזור &quot;{p.sheet.name}&quot;</h2>
        <p>הדף יחזור לרשימת הדפים הפעילים עם כל הנתונים, היתרות וההגדרות, בדיוק כפי שהיו. שום דבר לא מחושב מחדש פעמיים ולא נוצרות כפילויות.</p>
        <b>למי להחזיר גישה לדף?</b>
        {!members && !msg && <p className="mut">טוען…</p>}
        {members?.length === 0 && <p className="mut">לא היו משתמשים עם גישה לדף.</p>}
        {members?.map((m) => (
          <label key={m.userId} className="chk">
            <input
              type="checkbox"
              checked={keep.has(m.userId)}
              onChange={(e) => {
                const n = new Set(keep);
                if (e.target.checked) n.add(m.userId);
                else n.delete(m.userId);
                setKeep(n);
              }}
            />
            <span>
              {m.name}
              {m.status !== 'active' ? ' (לא פעיל)' : ''}
            </span>
          </label>
        ))}
        <p className="hint">מי שלא מסומן לא יקבל גישה לדף (המשתמש עצמו לא נמחק, ואפשר לתת לו גישה שוב בלשונית משתמשים).</p>
        {msg && <div className="notice err">{msg}</div>}
        <div className="btnrow">
          <button className="ghost" onClick={p.onClose} disabled={busy}>
            ביטול
          </button>
          <button className="primary" onClick={() => void go()} disabled={busy || !members}>
            {busy ? 'משחזר…' : 'שחזר את הדף'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** צפייה בהיסטוריה המלאה של דף בארכיון, עם חיפוש (לקריאה בלבד) */
function HistoryView({ l, onClose }: { l: Loaded; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const res = useMemo(() => calcOf(l.data, l.sheet.settings), [l]);
  const items = res.accounts
    .map((r) => ({ r, acc: l.data.accounts.find((a) => a.id === r.id)! }))
    .filter(({ acc }) => matchesAccount(acc, q))
    .reverse();
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="היסטוריה">
      <div className="card stack history">
        <div className="savedhead">
          <h2>👁️ {l.sheet.name} – היסטוריה מלאה</h2>
          <span className="grow" />
          <button className="ghost sm" onClick={onClose}>
            סגור
          </button>
        </div>
        <p className="hint">הדף בארכיון ולכן לקריאה בלבד.</p>
        <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 חיפוש: סוכן, שותף, שחקן, הוצאה או תאריך" aria-label="חיפוש בתוך החשבון" />
        <p className="mut small">
          {items.length} מתוך {res.accounts.length} חשבונות
        </p>
        {items.map(({ r, acc }) => (
          <div key={r.id} className="saved">
            <button className="savedhead link" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
              <b>{r.agent || 'ללא סוכן'}</b>
              <span className="mut">{formatDate(r.date)}</span>
              {acc.status === 'closed' && <span className="tag">סגור</span>}
              <span className="grow" />
              <Money v={r.net} />
            </button>
            {open === r.id && (
              <pre className="reporttext" dir="rtl">
                {buildReport(acc, r, l.sheet.settings)}
              </pre>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

type Sort = 'archived' | 'name' | 'debt' | 'net';

/** לשונית "ארכיון שותפים" – למנהל הראשי בלבד */
export function ArchiveTab(p: { archived: Sheet[]; onRestored: (s: Sheet, kept: number) => void; onPurged: (ids: string[]) => void }) {
  const [loaded, setLoaded] = useState<Record<string, Loaded | string>>({});
  const [q, setQ] = useState('');
  const [onlyDebt, setOnlyDebt] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<Sort>('archived');
  const [history, setHistory] = useState<Loaded | null>(null);
  const [restore, setRestore] = useState<Sheet | null>(null);
  const [purge, setPurge] = useState<Sheet[] | null>(null);

  useEffect(() => {
    for (const s of p.archived)
      if (!loaded[s.id])
        loadFull(s)
          .then((l) => setLoaded((x) => ({ ...x, [s.id]: l })))
          .catch((e) => setLoaded((x) => ({ ...x, [s.id]: (e as Error).message })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.archived]);

  const rows = p.archived
    .map((s) => ({ s, l: typeof loaded[s.id] === 'object' ? (loaded[s.id] as Loaded) : null, err: typeof loaded[s.id] === 'string' ? (loaded[s.id] as string) : null }))
    .filter(({ s, l }) => {
      const t = q.trim();
      if (t && !(s.name.includes(t) || l?.sum.partners.some((x) => x.includes(t)) || l?.sum.agents.some((x) => x.includes(t)))) return false;
      if (onlyDebt && !(l && Object.keys(l.sum.openDebts).length)) return false;
      const d = (s.archivedAt ?? '').slice(0, 10);
      if (from && d < from) return false;
      if (to && d > to) return false;
      return true;
    })
    .sort((a, b) => {
      if (sort === 'name') return a.s.name.localeCompare(b.s.name, 'he');
      if (sort === 'debt') return Math.abs(b.l?.sum.totalOpenDebt ?? 0) - Math.abs(a.l?.sum.totalOpenDebt ?? 0);
      if (sort === 'net') return (b.l?.sum.net ?? 0) - (a.l?.sum.net ?? 0);
      return (b.s.archivedAt ?? '').localeCompare(a.s.archivedAt ?? '');
    });

  return (
    <div className="stack archive">
      <h2>ארכיון שותפים</h2>
      {p.archived.length === 0 ? (
        <p className="mut">אין דפים בארכיון. כדי להעביר דף לארכיון: תפריט ⋮ ליד שם הדף ← 📦 העברה לארכיון.</p>
      ) : (
        <>
          <div className="filters card">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 שם דף, שותף או סוכן" aria-label="חיפוש בארכיון" />
            <label>
              הועבר מ־
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              עד
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
            <label className="chk">
              <input type="checkbox" checked={onlyDebt} onChange={(e) => setOnlyDebt(e.target.checked)} />
              <span>רק עם חובות פתוחים</span>
            </label>
            <label>
              מיון
              <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                <option value="archived">תאריך העברה</option>
                <option value="name">שם</option>
                <option value="debt">חובות פתוחים</option>
                <option value="net">רווח מצטבר</option>
              </select>
            </label>
          </div>
          {rows.map(({ s, l, err }) => (
            <div key={s.id} className="card stack">
              <div className="savedhead">
                <h3>📦 {s.name}</h3>
                <span className="grow" />
                <span className="mut small">הועבר לארכיון: {s.archivedAt ? formatDate(s.archivedAt.slice(0, 10)) : '—'}</span>
              </div>
              {s.archiveReason && <p className="small">סיבה: {s.archiveReason}</p>}
              {err && <div className="notice err">לא נטען: {err}</div>}
              {!l && !err && <p className="mut">טוען…</p>}
              {l && (
                <>
                  <SummaryView l={l} />
                  <p className="small mut">פעולה אחרונה: {l.sum.lastActivity ? formatDate(l.sum.lastActivity.slice(0, 10)) : '—'}</p>
                  <div className="btnrow">
                    <button className="ghost sm" onClick={() => setHistory(l)}>
                      👁️ היסטוריה מלאה וחיפוש
                    </button>
                    <button className="primary sm" onClick={() => setRestore(s)}>
                      ♻️ שחזור
                    </button>
                    <button className="del sm" onClick={() => setPurge([s])}>
                      🗑️ מחיקה לצמיתות
                    </button>
                  </div>
                  <BackupButtons l={l} />
                </>
              )}
            </div>
          ))}
          {rows.length === 0 && <p className="mut">אין דפים שמתאימים לחיפוש.</p>}
        </>
      )}
      {history && <HistoryView l={history} onClose={() => setHistory(null)} />}
      {restore && (
        <RestoreDialog
          sheet={restore}
          onClose={() => setRestore(null)}
          onDone={(kept) => {
            const s = restore;
            setRestore(null);
            p.onRestored(s, kept);
          }}
        />
      )}
      {purge && (
        <PurgeDialog
          sheets={purge}
          onClose={() => setPurge(null)}
          onDone={(ids) => {
            setPurge(null);
            p.onPurged(ids);
          }}
        />
      )}
    </div>
  );
}
