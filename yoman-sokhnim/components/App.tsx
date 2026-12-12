'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { sb } from '@/lib/supabase';
import {
  calcSheet,
  chainDebtBefore,
  weekRange,
  type AccountInput,
  type AccountResult,
  type SheetResult,
  type SheetSettings,
} from '@/lib/calc';
import { createSheet, listSheets, loadSheetData, updateSheet, type Sheet, type SheetData } from '@/lib/db';
import { Saver, isEmptyAccount, type SaveState } from '@/lib/saver';
import { Login } from './Login';
import { Entry } from './Entry';
import { Report } from './Report';
import { Settings } from './Settings';
import { Money } from './Fields';

export function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function uid(): string {
  return crypto.randomUUID();
}

export function newAccount(date: string): AccountInput {
  return {
    id: uid(),
    agent: '',
    date,
    createdAt: new Date().toISOString(),
    status: 'draft',
    closesMonth: false,
    losers: [],
    winners: [],
    expenses: [],
    partners: [],
  };
}

const LS = (sheetId: string) => `yoman.openAccount.${sheetId}`;
const LS_SHEET = 'yoman.activeSheet';
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

export interface Ledger {
  sheet: Sheet;
  settings: SheetSettings;
  data: SheetData;
  account: AccountInput;
  result: AccountResult;
  sheetResult: SheetResult;
  chain: Record<string, number>;
  update: (fn: (a: AccountInput) => AccountInput) => void;
  setSettings: (s: SheetSettings) => void;
  reloadData: () => Promise<void>;
}

export default function AppRoot() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    sb()
      .auth.getSession()
      .then(({ data }) => setSession(data.session));
    const { data } = sb().auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return <div className="loading">טוען…</div>;
  if (!session) return <Login />;
  return <Main key={session.user.id} />;
}

function Main() {
  const [sheets, setSheets] = useState<Sheet[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);

  useEffect(() => {
    listSheets()
      .then((list) => {
        setSheets(list);
        const saved = localStorage.getItem(LS_SHEET);
        setActiveId(list.find((s) => s.id === saved)?.id ?? list[0]?.id ?? null);
      })
      .catch((e) => setErr(String(e.message ?? e)));
  }, []);

  if (err) return <div className="loading">שגיאה בטעינה: {err}</div>;
  if (!sheets) return <div className="loading">טוען…</div>;

  const onCreated = (s: Sheet) => {
    setSheets([...sheets, s]);
    setActiveId(s.id);
    localStorage.setItem(LS_SHEET, s.id);
    setShowNew(false);
  };

  if (sheets.length === 0 || !activeId) {
    return (
      <main className="wrap">
        <h1 className="title">ברוך הבא ליומן סוכנים</h1>
        <p className="mut">כדי להתחיל, פתח דף חשבון ראשון. דף הוא מחברת נפרדת, למשל &quot;שותפות דניאל&quot;.</p>
        <NewSheetForm onCreated={onCreated} />
      </main>
    );
  }
  const sheet = sheets.find((s) => s.id === activeId)!;
  return (
    <>
      <SheetView
        key={sheet.id}
        sheet={sheet}
        sheets={sheets}
        onSwitch={(id) => {
          setActiveId(id);
          localStorage.setItem(LS_SHEET, id);
        }}
        onNewSheet={() => setShowNew(true)}
        onSheetChange={(s) => setSheets(sheets.map((x) => (x.id === s.id ? s : x)))}
      />
      {showNew && (
        <div className="modal" role="dialog" aria-modal="true" aria-label="פתיחת דף חדש">
          <div className="card">
            <h2>פתיחת דף חדש</h2>
            <NewSheetForm onCreated={onCreated} />
            <button className="ghost" onClick={() => setShowNew(false)}>
              סגור
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function NewSheetForm({ onCreated }: { onCreated: (s: Sheet) => void }) {
  const [name, setName] = useState('');
  const [date, setDate] = useState(todayLocal());
  const [backer, setBacker] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form
      className="card stack"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return setMsg('צריך לתת שם לדף');
        setBusy(true);
        try {
          onCreated(await createSheet(name.trim(), date, { backerName: backer.trim() }));
        } catch (er) {
          setMsg('לא נשמר: ' + (er as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="fld">
        <span>שם הדף</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="שותפות דניאל" />
      </label>
      <label className="fld">
        <span>תאריך התחלה</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <label className="fld">
        <span>שם המגבה</span>
        <input value={backer} onChange={(e) => setBacker(e.target.value)} placeholder="דניאל" />
      </label>
      {msg && <p className="msg">{msg}</p>}
      <button className="primary big" disabled={busy}>
        {busy ? 'פותח…' : 'פתח דף'}
      </button>
    </form>
  );
}

type Tab = 'entry' | 'report' | 'settings';

function SheetView(props: {
  sheet: Sheet;
  sheets: Sheet[];
  onSwitch: (id: string) => void;
  onNewSheet: () => void;
  onSheetChange: (s: Sheet) => void;
}) {
  const { sheet } = props;
  const [settings, setSettingsState] = useState<SheetSettings>(sheet.settings);
  const [data, setData] = useState<SheetData | null>(null);
  const [account, setAccount] = useState<AccountInput | null>(null);
  const [tab, setTab] = useState<Tab>('entry');
  const [, force] = useState(0);
  const [notice, setNotice] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showWeek, setShowWeek] = useState(false);
  const saverRef = useRef<Saver | null>(null);
  if (!saverRef.current) saverRef.current = new Saver(() => force((n) => n + 1));
  const saver = saverRef.current;

  const reloadData = useCallback(async () => {
    const d = await loadSheetData(sheet.id);
    setData(d);
    return d;
  }, [sheet.id]);

  useEffect(() => {
    reloadData()
      .then((d) => {
        const openId = localStorage.getItem(LS(sheet.id));
        const found = d.accounts.find((a) => a.id === openId);
        setAccount(found ?? newAccount(todayLocal()));
      })
      .catch((e) => setNotice({ text: 'שגיאה בטעינה: ' + e.message, kind: 'err' }));
  }, [reloadData, sheet.id]);

  // שמירה לפני יציאה מהדף
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (saver.hasPending()) {
        saver.flush().catch(() => {});
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [saver]);

  // ניסיון חוזר אוטומטי אחרי שגיאת שמירה
  useEffect(() => {
    if (saver.state !== 'error') return;
    const t = setTimeout(() => saver.flush().catch(() => {}), 8000);
    return () => clearTimeout(t);
  }, [saver, saver.state]);

  const update = useCallback(
    (fn: (a: AccountInput) => AccountInput) => {
      setAccount((cur) => {
        if (!cur) return cur;
        const next = fn(cur);
        setData((d) => {
          if (!d) return d;
          const others = d.accounts.filter((a) => a.id !== next.id);
          return { ...d, accounts: isEmptyAccount(next) ? others : [...others, next] };
        });
        saver.queue(next, sheet.id);
        localStorage.setItem(LS(sheet.id), next.id);
        return next;
      });
    },
    [saver, sheet.id],
  );

  const settingsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setSettings = useCallback(
    (s: SheetSettings) => {
      setSettingsState(s);
      props.onSheetChange({ ...sheet, settings: s });
      if (settingsTimer.current) clearTimeout(settingsTimer.current);
      settingsTimer.current = setTimeout(() => {
        updateSheet(sheet.id, { settings: s }).catch((e) => setNotice({ text: 'ההגדרות לא נשמרו: ' + e.message, kind: 'err' }));
      }, 600);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sheet],
  );

  const calcInput = useMemo(() => {
    if (!data || !account) return null;
    const others = data.accounts.filter((a) => a.id !== account.id);
    return { settings, accounts: [...others, account], subAgents: data.subAgents };
  }, [data, account, settings]);

  const sheetResult = useMemo(() => (calcInput ? calcSheet(calcInput) : null), [calcInput]);
  const chain = useMemo(() => (calcInput && account ? chainDebtBefore(calcInput, account) : {}), [calcInput, account]);

  const week = useMemo(() => {
    if (!sheetResult || !account) return null;
    const r = weekRange(account.date, settings.weekStartDay ?? 2);
    const accs = sheetResult.accounts.filter((a) => a.date >= r.from && a.date <= r.to && (a.agent || a.net));
    return { ...r, accs, total: accs.reduce((s, a) => s + a.net, 0) };
  }, [sheetResult, account, settings.weekStartDay]);

  if (!data || !account || !sheetResult) return <div className="loading">טוען את הדף…</div>;
  const result = sheetResult.byId[account.id];

  const ledger: Ledger = { sheet: { ...sheet, settings }, settings, data, account, result, sheetResult, chain, update, setSettings, reloadData: async () => void (await reloadData()) };

  async function saveNow(): Promise<boolean> {
    if (!account) return false;
    setBusy(true);
    try {
      if (account.status === 'draft' && !isEmptyAccount(account)) {
        const next = { ...account, status: 'saved' as const };
        // שומרים את הגרסה הנוכחית במלואה, כולל שדה שעדיין מוקלד
        setAccount(next);
        setData((d) => (d ? { ...d, accounts: [...d.accounts.filter((a) => a.id !== next.id), next] } : d));
        saver.queue(next, sheet.id);
      } else if (!isEmptyAccount(account)) {
        saver.queue(account, sheet.id);
      }
      await saver.flush();
      if (!isEmptyAccount(account)) {
        const who = account.agent.trim() || 'ללא סוכן';
        setNotice({ text: `החשבון של ${who} נשמר · ${hhmm(new Date())}`, kind: 'ok' });
      } else setNotice({ text: 'אין מה לשמור – החשבון ריק', kind: 'ok' });
      void reloadData();
      return true;
    } catch (e) {
      setNotice({ text: 'השמירה נכשלה. הנתונים נשארו על המסך.', kind: 'err' });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function clearPage() {
    const ok = await saveNow();
    if (!ok || !account) return;
    const fresh = newAccount(account.date);
    setAccount(fresh);
    localStorage.setItem(LS(sheet.id), fresh.id);
    setTab('entry');
  }

  const saveLabel =
    saver.state === 'saving' ? 'שומר…' : saver.state === 'pending' ? 'יש שינויים – נשמר אוטומטית' : saver.state === 'error' ? 'השמירה נכשלה' : 'הכול שמור';

  return (
    <div className="app">
      <header className="top">
        <div className="row">
          <label className="sheetpick">
            <span className="sr">דף חשבון פעיל</span>
            <select
              value={sheet.id}
              onChange={async (e) => {
                const id = e.target.value;
                try {
                  await saver.flush();
                } catch {
                  /* נשאר בתור; גם אחרי המעבר יישמר לחשבון הנכון */
                }
                props.onSwitch(id);
              }}
              aria-label="דף חשבון פעיל"
            >
              {props.sheets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <button className="ghost sm" onClick={props.onNewSheet}>
            + דף חדש
          </button>
        </div>
        <div className="row actions">
          <button className="primary" onClick={saveNow} disabled={busy}>
            שמירת דף
          </button>
          <button className="secondary" onClick={clearPage} disabled={busy}>
            ניקוי דף
          </button>
        </div>
        <div className="row status">
          <span className={'save ' + saver.state}>
            {saveLabel}
            {saver.state === 'error' && (
              <button className="link" onClick={() => saver.flush().catch(() => {})}>
                נסה שוב
              </button>
            )}
          </span>
          {week && (
            <button className="weekchip" onClick={() => setShowWeek((v) => !v)} aria-expanded={showWeek}>
              השבוע: <Money v={week.total} />
            </button>
          )}
        </div>
        {notice && (
          <div className={'notice ' + notice.kind} role="status">
            {notice.text}
            {notice.kind === 'err' && (
              <button className="link" onClick={saveNow}>
                נסה שוב
              </button>
            )}
            <button className="x" aria-label="סגור" onClick={() => setNotice(null)}>
              ×
            </button>
          </div>
        )}
        {showWeek && week && (
          <div className="weekbox">
            <b>
              רווח/הפסד השבוע ({week.from.split('-').reverse().join('.')}–{week.to.split('-').reverse().join('.')})
            </b>
            {week.accs.length === 0 && <p className="mut">אין חשבונות בשבוע הזה עדיין.</p>}
            {week.accs.map((a) => (
              <div className="kv" key={a.id}>
                <span>{a.agent || 'ללא סוכן'}</span>
                <Money v={a.net} />
              </div>
            ))}
          </div>
        )}
        <nav className="tabs" role="tablist">
          {(
            [
              ['entry', 'הזנה'],
              ['report', 'דוח'],
              ['settings', 'הגדרות'],
            ] as [Tab, string][]
          ).map(([k, t]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {t}
            </button>
          ))}
        </nav>
      </header>
      <main className="wrap">
        {tab === 'entry' && <Entry L={ledger} />}
        {tab === 'report' && <Report L={ledger} />}
        {tab === 'settings' && <Settings L={ledger} />}
      </main>
    </div>
  );
}
