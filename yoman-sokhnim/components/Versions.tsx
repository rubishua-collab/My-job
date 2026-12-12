'use client';
/** גרסאות קודמות של חשבון ושחזור חשבונות שנמחקו – שחזור רק באישור המנהל הראשי. */
import { useEffect, useMemo, useState } from 'react';
import { calcSheet, formatMoney, type AccountInput } from '@/lib/calc';
import { accountVersions, deletedAccounts, profileNames, restoreAccountVersion, type AccountVersion } from '@/lib/db';
import { formatDate } from '@/lib/report';
import type { Ledger } from './App';
import { ConfirmButton } from './Fields';

const il = (iso: string) => new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' });

/** התוצאה נטו של החשבון אילו הייתה בו הגרסה הזאת – לפי מנגנון החישוב הקיים */
function useNet(L: Ledger) {
  return useMemo(() => {
    const { data, settings } = L;
    return (acc: AccountInput) => {
      const others = data.accounts.filter((a) => a.id !== acc.id);
      const r = calcSheet({ settings, accounts: [...others, acc], subAgents: data.subAgents, owesTo: data.owesTo, splits: data.splits });
      return r.byId[acc.id]?.net ?? 0;
    };
  }, [L]);
}

function VersionLine({ v, net, names, onRestore, busy, label }: { v: AccountVersion; net: number; names: Record<string, string>; onRestore: () => void; busy: boolean; label: string }) {
  const a = v.account;
  return (
    <div className="ver">
      <b>{il(v.changedAt)}</b> · {v.reason ?? (v.op === 'delete' ? 'לפני מחיקה' : 'שמירה')}
      <div className="small">
        {a.agent || 'ללא סוכן'} · {formatDate(a.date)} · {a.status === 'closed' ? 'סגור' : a.status === 'draft' ? 'טיוטה' : 'שמור'} · מפסידים {a.losers.length} · זוכים{' '}
        {a.winners.length} · הוצאות {a.expenses.length} · נטו {formatMoney(net)}
        {v.changedBy && names[v.changedBy] ? ` · שונה על ידי ${names[v.changedBy]}` : ''}
      </div>
      <ConfirmButton className="ghost sm" disabled={busy} confirmText="לחץ שוב לאישור השחזור" onConfirm={onRestore}>
        {label}
      </ConfirmButton>
    </div>
  );
}

export function VersionsDialog({ L, accountId, title, onClose, onRestored, refresh }: { L: Ledger; accountId: string; title: string; onClose: () => void; onRestored: (msg: string) => void; refresh: (id: string) => Promise<void> }) {
  const [list, setList] = useState<AccountVersion[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const net = useNet(L);
  useEffect(() => {
    accountVersions(accountId)
      .then(async (v) => {
        setList(v);
        setNames(await profileNames([...new Set(v.map((x) => x.changedBy).filter(Boolean) as string[])]).catch(() => ({})));
      })
      .catch((e) => setErr('לא הצלחתי לטעון גרסאות: ' + (e as Error).message));
  }, [accountId]);
  const current = L.data.accounts.find((a) => a.id === accountId);

  async function restore(v: AccountVersion) {
    setBusy(true);
    setErr(null);
    try {
      await restoreAccountVersion(v.id);
      await refresh(v.accountId);
      onRestored(`החשבון שוחזר לגרסה מ-${il(v.changedAt)}. המצב שהיה לפני השחזור נשמר כגרסה ואפשר לחזור אליו.`);
    } catch (e) {
      setErr('השחזור נכשל: ' + (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal" role="dialog" aria-modal="true">
      <div className="card versions">
        <div className="qhead">
          <h2>גרסאות קודמות – {title}</h2>
          <button className="ghost sm" onClick={onClose}>
            סגור
          </button>
        </div>
        {current && <p className="small">עכשיו: נטו {formatMoney(net(current))}</p>}
        <p className="hint small">
          עותק נשמר אוטומטית לפני כל שינוי משמעותי (מחיקה, סגירה, שינוי סוכן או תאריך, הכנסה מבדיקת Claude, שחזור, דריסה), ובעבודה רגילה – עותק לכל 10 דקות עבודה.
          שחזור משנה את החשבון הזה בלבד, אבל החוב הקודם של החשבונות שאחריו יחושב מחדש.
        </p>
        {err && <p className="msg">{err}</p>}
        {!list && !err && <p>טוען…</p>}
        {list?.length === 0 && <p className="mut">אין עדיין גרסאות קודמות לחשבון הזה.</p>}
        {list?.map((v) => (
          <VersionLine key={v.id} v={v} net={net(v.account)} names={names} busy={busy} label="שחזר גרסה זו" onRestore={() => void restore(v)} />
        ))}
      </div>
    </div>
  );
}

/** חשבונות שנמחקו (גם במחיקה ידנית וגם באיפוס דף) – אפשר להחזיר */
export function DeletedAccounts({ L, onRestored, refresh }: { L: Ledger; onRestored: (msg: string) => void; refresh: (id: string) => Promise<void> }) {
  const [list, setList] = useState<AccountVersion[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const net = useNet(L);
  const ids = useMemo(() => new Set(L.data.accounts.map((a) => a.id)), [L.data.accounts]);
  useEffect(() => {
    if (!open) return;
    deletedAccounts(L.sheet.id, ids)
      .then(setList)
      .catch((e) => setErr((e as Error).message));
  }, [open, L.sheet.id, ids]);

  async function restore(v: AccountVersion) {
    setBusy(true);
    setErr(null);
    try {
      await restoreAccountVersion(v.id);
      await refresh(v.accountId);
      onRestored(`החשבון של ${v.account.agent || 'ללא סוכן'} (${formatDate(v.account.date)}) שוחזר.`);
    } catch (e) {
      setErr('השחזור נכשל: ' + (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card versions">
      <button className="link" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? '▾' : '▸'} חשבונות שנמחקו (שחזור)
      </button>
      {open && (
        <>
          {err && <p className="msg">{err}</p>}
          {!list && !err && <p>טוען…</p>}
          {list?.length === 0 && <p className="mut">אין חשבונות שנמחקו מאז שהופעלה שמירת הגרסאות.</p>}
          {list?.map((v) => (
            <VersionLine key={v.id} v={v} net={net(v.account)} names={{}} busy={busy} label="שחזר חשבון" onRestore={() => void restore(v)} />
          ))}
        </>
      )}
    </section>
  );
}
