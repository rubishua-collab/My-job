'use client';
import { useEffect, useMemo, useState } from 'react';
import { groupSaved, type SavedItem } from '@/lib/flow';
import { buildReport, formatDate } from '@/lib/report';
import type { Actions, Ledger } from './App';
import { ConfirmButton, Money } from './Fields';
import { ClaudeHistory, useReviewedAccounts } from './ClaudeHistory';
import { DeletedAccounts, VersionsDialog } from './Versions';

export function Saves({ L, actions, currentId, isOwner }: { L: Ledger; actions: Actions; currentId: string; isOwner: boolean }) {
  const { data, sheetResult, settings } = L;
  const [filter, setFilter] = useState('');
  const [printText, setPrintText] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const reviewed = useReviewedAccounts(L.sheet.id);
  const [hist, setHist] = useState<SavedItem | null>(null);
  const [vers, setVers] = useState<SavedItem | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const groups = useMemo(() => groupSaved(data.accounts, sheetResult, settings.weekStartDay ?? 2, filter), [data.accounts, sheetResult, settings.weekStartDay, filter]);

  useEffect(() => {
    if (printText === null) return;
    const t = setTimeout(() => {
      window.print();
      setPrintText(null);
    }, 50);
    return () => clearTimeout(t);
  }, [printText]);

  const text = (it: SavedItem) => buildReport(it.acc, it.res, settings);
  async function copy(it: SavedItem) {
    try {
      await navigator.clipboard.writeText(text(it));
      setCopiedId(it.acc.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      alert('לא הצלחתי להעתיק');
    }
  }

  const Row = ({ it }: { it: SavedItem }) => (
    <div className={'saved' + (it.acc.id === currentId ? ' current' : '')}>
      <div className="savedhead">
        <b>{it.acc.agent.trim() || 'ללא סוכן'}</b>
        <span className="mut">{formatDate(it.acc.date)}</span>
        {it.acc.status === 'draft' && <span className="tag">טיוטה</span>}
        {it.acc.status === 'closed' && <span className="tag closed">סגור</span>}
        {it.acc.id === currentId && <span className="tag now">פתוח עכשיו</span>}
        <span className="grow" />
        <Money v={it.res.net} strong />
      </div>
      <div className="btnrow">
        {it.acc.id !== currentId && (
          <button className="primary sm" onClick={() => void actions.openForEdit(it.acc.id)}>
            פתח לעריכה
          </button>
        )}
        <button className="ghost sm" onClick={() => void copy(it)}>
          {copiedId === it.acc.id ? 'הועתק ✓' : 'העתקה'}
        </button>
        <button className="ghost sm" onClick={() => setPrintText(text(it))}>
          PDF
        </button>
        {isOwner && (
          <button className="ghost sm" onClick={() => setVers(it)}>
            גרסאות קודמות
          </button>
        )}
        {reviewed.has(it.acc.id) && (
          <button className="ghost sm" onClick={() => setHist(it)}>
            צפייה בבדיקת Claude
          </button>
        )}
        <ConfirmButton className="del sm" confirmText="למחוק? לחץ שוב" onConfirm={() => void actions.deleteAccount(it.acc.id)}>
          מחיקה
        </ConfirmButton>
      </div>
    </div>
  );

  return (
    <div className="saves">
      <div className="noprint">
        <h1 className="title">חשבונות שמורים</h1>
        {msg && <p className="okmsg">{msg}</p>}
        <input className="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="חיפוש לפי שם סוכן" aria-label="חיפוש לפי שם סוכן" />
        {groups.byAgent.length === 0 && <p className="mut">אין חשבונות פתוחים{filter ? ' לחיפוש הזה' : ''}.</p>}
        {groups.byAgent.map((g) => (
          <section className="card" key={g.agent}>
            <h2>
              {g.agent} <small>{g.items.length} חשבונות</small>
            </h2>
            {g.items.map((it) => (
              <Row key={it.acc.id} it={it} />
            ))}
          </section>
        ))}

        <h2 className="sectitle">היסטוריית השבועות הסגורים</h2>
        {groups.closedWeeks.length === 0 && <p className="mut">עוד לא נסגר אף שבוע. סוגרים שבוע בכפתור &quot;ניקוי ואיפוס לשבוע הבא&quot; במסך ההזנה.</p>}
        {groups.closedWeeks.map((w) => (
          <section className="card" key={w.from}>
            <h2>
              {formatDate(w.from)} עד {formatDate(w.to)}{' '}
              <small>
                סה&quot;כ <Money v={w.total} />
              </small>
            </h2>
            {w.items.map((it) => (
              <Row key={it.acc.id} it={it} />
            ))}
          </section>
        ))}
      </div>
      {isOwner && (
        <div className="noprint">
          <DeletedAccounts L={L} refresh={actions.afterRestore} onRestored={setMsg} />
        </div>
      )}
      {vers && (
        <VersionsDialog
          L={L}
          accountId={vers.acc.id}
          title={`${vers.acc.agent || 'ללא סוכן'} ${formatDate(vers.acc.date)}`}
          refresh={actions.afterRestore}
          onClose={() => setVers(null)}
          onRestored={(m) => (setMsg(m), setVers(null))}
        />
      )}
      {hist && <ClaudeHistory sheetId={L.sheet.id} accountId={hist.acc.id} title={`${hist.acc.agent} ${formatDate(hist.acc.date)}`} onClose={() => setHist(null)} />}
      {printText !== null && (
        <pre className="reporttext print-only" dir="rtl">
          {printText}
        </pre>
      )}
    </div>
  );
}
