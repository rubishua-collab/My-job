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
import {
  deleteAccount as deleteAccountDb,
  dropUndo,
  lastUndo,
  listSheets,
  loadSheetData,
  pushUndo,
  updateSheet,
  upsertAccount,
  type Sheet,
  type SheetData,
  type UndoEntry,
} from '@/lib/db';
import { nextWeekAccount } from '@/lib/flow';
import { formatDate } from '@/lib/report';
import { Saver, isEmptyAccount, type SaveState } from '@/lib/saver';
import { Login } from './Login';
import { NO_ACCESS_MSG, loadAccess, logSecurity, type Access } from '@/lib/access';
import { getPage, setPage, startPresence } from '@/lib/presence';
import { Entry } from './Entry';
import { Report } from './Report';
import { Settings } from './Settings';
import { Users } from './Users';
import { Notifications, useUnread } from './Notifications';
import { Saves } from './Saves';
import { Backups } from './Backups';
import { FromImage } from './FromImage';
import { ClaudeRules } from './ClaudeRules';
import { Manage, type ManageProps } from './Manage';
import { NewSheetForm } from './NewSheet';
import { ArchiveDialog, ArchiveTab, DeleteChoice } from './Archive';
import { PurgeDialog } from './Purge';
import { ConfirmButton, Money } from './Fields';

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
const LS_STASH = (sheetId: string) => `yoman.stash.${sheetId}`;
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
    const { data } = sb().auth.onAuthStateChange((e, s) => {
      if (e === 'SIGNED_OUT') sessionStorage.removeItem('yoman.loginLogged');
      setSession(s);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return <div className="loading">טוען…</div>;
  if (!session) return <Login />;
  return <Gate key={session.user.id} />;
}

/** בודק בשרת מה מותר למשתמש. מי שלא אושר על ידי המנהל לא רואה שום נתון. */
function Gate() {
  const [access, setAccess] = useState<Access | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    loadAccess()
      .then((a) => {
        setAccess(a);
        const key = 'yoman.loginLogged';
        if (!a.active) void logSecurity('access_denied');
        else if (!sessionStorage.getItem(key)) {
          sessionStorage.setItem(key, '1');
          void logSecurity('login');
        }
      })
      .catch((e) => setErr(String(e.message ?? e)));
  }, []);
  const logout = async () => {
    sessionStorage.removeItem('yoman.loginLogged');
    await logSecurity('logout');
    await sb().auth.signOut();
  };
  if (err)
    return (
      <main className="login">
        <p className="msg">לא הצלחנו לבדוק את ההרשאות. נסה לרענן.</p>
        <button className="ghost" onClick={() => void logout()}>
          יציאה
        </button>
      </main>
    );
  if (!access) return <div className="loading">טוען…</div>;
  if (!access.active)
    return (
      <main className="login">
        <h1>יומן סוכנים</h1>
        <div className="card">
          <p className="msg">{access.sessionOk ? NO_ACCESS_MSG : 'החיבור הזה לא אומת בקוד מהמייל. יש לצאת ולהיכנס מחדש.'}</p>
          <button className="ghost" onClick={() => void logout()}>
            יציאה
          </button>
        </div>
      </main>
    );
  return <Main access={access} onLogout={() => void logout()} />;
}

/** דיווח פעילות וניתוק אחרי חוסר פעילות – פעיל כל עוד משתמש מחובר */
function usePresence(access: Access) {
  useEffect(() => {
    return startPresence({
      idleMinutes: access.idleMinutes,
      enforceIdle: access.otpEnforced,
      getPage,
      onEnded: () => void sb().auth.signOut(),
    });
  }, [access.idleMinutes, access.otpEnforced]);
}

function Main({ access, onLogout }: { access: Access; onLogout: () => void }) {
  usePresence(access);
  const [sheets, setSheets] = useState<Sheet[] | null>(null);
  /** דפים בארכיון (רק המנהל הראשי רואה אותם) */
  const [archived, setArchived] = useState<Sheet[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  /** אחרי איפוס/שחזור – טוענים את הדף מחדש מאפס, עם הודעה */
  const [reload, setReload] = useState<{ n: number; notice: string | null }>({ n: 0, notice: null });
  const [topNotice, setTopNotice] = useState<string | null>(null);

  useEffect(() => {
    listSheets()
      .then((all) => {
        const list = all.filter((s) => !s.archivedAt);
        setSheets(list);
        setArchived(all.filter((s) => s.archivedAt));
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

  const forgetLocal = (id: string) => {
    localStorage.removeItem(LS(id));
    localStorage.removeItem(LS_STASH(id));
  };
  const switchTo = (id: string | null) => {
    setActiveId(id);
    if (id) localStorage.setItem(LS_SHEET, id);
    else localStorage.removeItem(LS_SHEET);
  };
  const manage: ManageCallbacks = {
    onRenamed: (s) => setSheets(sheets.map((x) => (x.id === s.id ? s : x))),
    onRestoredNew: (s) => {
      setSheets([...sheets, s]);
      setReload((r) => ({ n: r.n + 1, notice: `הקובץ שוחזר כדף חדש: "${s.name}".` }));
      switchTo(s.id);
    },
    onContentReplaced: (text) => {
      if (activeId) forgetLocal(activeId);
      setReload((r) => ({ n: r.n + 1, notice: text }));
    },
  };
  const sheetEvents: SheetEvents = {
    onArchived: (id) => {
      const gone = sheets.find((x) => x.id === id);
      const rest = sheets.filter((x) => x.id !== id);
      if (gone) setArchived([...archived, { ...gone, archivedAt: new Date().toISOString() }]);
      setSheets(rest);
      const text = `הדף "${gone?.name ?? ''}" הועבר לארכיון. כל הנתונים נשמרו, ואפשר לשחזר אותו מלשונית "ארכיון שותפים".`;
      setReload((r) => ({ n: r.n + 1, notice: text }));
      setTopNotice(rest.length ? null : text);
      switchTo(rest[0]?.id ?? null);
    },
    onRestored: (s, kept) => {
      setArchived(archived.filter((x) => x.id !== s.id));
      setSheets([...sheets, { ...s, archivedAt: null, archiveReason: null }]);
      setReload((r) => ({ n: r.n + 1, notice: `הדף "${s.name}" שוחזר מהארכיון${kept ? ` (גישה הוחזרה ל-${kept} משתמשים)` : ''}.` }));
      switchTo(s.id);
    },
    onPurged: (ids) => {
      const names = [...sheets, ...archived].filter((x) => ids.includes(x.id)).map((x) => `"${x.name}"`);
      ids.forEach(forgetLocal);
      const rest = sheets.filter((x) => !ids.includes(x.id));
      setSheets(rest);
      setArchived(archived.filter((x) => !ids.includes(x.id)));
      const text = `${names.join(', ')} נמחק${ids.length > 1 ? 'ו' : ''} לצמיתות.`;
      setReload((r) => ({ n: r.n + 1, notice: text }));
      setTopNotice(rest.length ? null : text);
      if (!activeId || ids.includes(activeId)) switchTo(rest[0]?.id ?? null);
    },
  };

  if (sheets.length === 0 || !activeId) {
    return (
      <main className="wrap">
        {topNotice && (
          <div className="notice ok" role="status">
            {topNotice}
          </div>
        )}
        <h1 className="title">ברוך הבא ליומן סוכנים</h1>
        {access.isOwner ? (
          <>
            <p className="mut">כדי להתחיל, פתח דף חשבון ראשון. דף הוא מחברת נפרדת, למשל &quot;שותפות דניאל&quot;.</p>
            <NewSheetForm onCreated={onCreated} />
          </>
        ) : (
          <p className="mut">עדיין לא שויכו אליך דפי חשבון. יש לפנות למנהל המערכת.</p>
        )}
        {access.isOwner && archived.length > 0 && <ArchiveTab archived={archived} onRestored={sheetEvents.onRestored} onPurged={sheetEvents.onPurged} />}
        <button className="ghost" onClick={onLogout}>
          יציאה
        </button>
      </main>
    );
  }
  const sheet = sheets.find((s) => s.id === activeId)!;
  return (
    <>
      <SheetView
        key={`${sheet.id}-${reload.n}`}
        sheet={sheet}
        sheets={sheets}
        archived={archived}
        events={sheetEvents}
        manage={manage}
        initialNotice={reload.notice}
        onSwitch={(id) => {
          setActiveId(id);
          localStorage.setItem(LS_SHEET, id);
        }}
        onNewSheet={() => setShowNew(true)}
        onSheetChange={(s) => setSheets(sheets.map((x) => (x.id === s.id ? s : x)))}
        access={access}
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

type ManageCallbacks = Pick<ManageProps, 'onRenamed' | 'onContentReplaced' | 'onRestoredNew'>;

interface SheetEvents {
  onArchived: (id: string) => void;
  onRestored: (s: Sheet, kept: number) => void;
  onPurged: (ids: string[]) => void;
}

type Tab = 'entry' | 'image' | 'report' | 'saves' | 'backups' | 'settings' | 'users' | 'archive';

export interface Actions {
  /** פותח חשבון שמור לעריכה. מה שהיה בהזנה נשמר בצד וחוזר אחרי השמירה. */
  openForEdit: (id: string) => Promise<void>;
  deleteAccount: (id: string) => Promise<void>;
  closeWeek: () => Promise<void>;
  /** אחרי שחזור גרסה: טוען מחדש, ואם זה החשבון שבהזנה – מציג את הגרסה המשוחזרת */
  afterRestore: (id: string) => Promise<void>;
}

interface Stash {
  /** החשבון שהיה בהזנה לפני שנפתח חשבון שמור לעריכה */
  account: AccountInput;
  /** החשבון שנפתח לעריכה ומצבו לפני העריכה (לביטול) */
  editingId: string;
  before: AccountInput;
}

function SheetView(props: {
  sheet: Sheet;
  sheets: Sheet[];
  archived: Sheet[];
  events: SheetEvents;
  onSwitch: (id: string) => void;
  onNewSheet: () => void;
  onSheetChange: (s: Sheet) => void;
  manage: ManageCallbacks;
  initialNotice: string | null;
  access: Access;
}) {
  const { sheet } = props;
  const [showManage, setShowManage] = useState(false);
  const [showNotes, setShowNotes] = useState(false);
  const [menu, setMenu] = useState(false);
  const [dialog, setDialog] = useState<null | 'archive' | 'delete'>(null);
  const [purge, setPurge] = useState<{ sheets: Sheet[]; all: boolean } | null>(null);
  // סגירת התפריט בלחיצה מחוץ לו
  useEffect(() => {
    if (!menu) return;
    const h = () => setMenu(false);
    const t = setTimeout(() => document.addEventListener('click', h, { once: true }), 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener('click', h);
    };
  }, [menu]);
  const [unread, refreshUnread] = useUnread(props.access.isOwner);
  const [settings, setSettingsState] = useState<SheetSettings>(sheet.settings);
  const [data, setData] = useState<SheetData | null>(null);
  const [account, setAccount] = useState<AccountInput | null>(null);
  const [tab, setTab] = useState<Tab>('entry');
  useEffect(() => {
    const names: Record<Tab, string> = { entry: 'הזנה', image: 'מתמונה', report: 'דוח', saves: 'שמירות', backups: 'גיבויים', settings: 'הגדרות', users: 'משתמשים', archive: 'ארכיון שותפים' };
    setPage(`${sheet.name} · ${names[tab]}`);
  }, [tab, sheet.name]);
  const [, force] = useState(0);
  const [notice, setNotice] = useState<{ text: string; kind: 'ok' | 'err' | 'warn'; retry?: () => void } | null>(
    props.initialNotice ? { text: props.initialNotice, kind: 'ok' } : null,
  );
  const [busy, setBusy] = useState(false);
  const [showWeek, setShowWeek] = useState(false);
  const [undo, setUndo] = useState<UndoEntry | null>(null);
  const [stash, setStashState] = useState<Stash | null>(null);
  const [closeWarn, setCloseWarn] = useState(false);
  const saverRef = useRef<Saver | null>(null);
  if (!saverRef.current) saverRef.current = new Saver(() => force((n) => n + 1));
  const saver = saverRef.current;

  const setStash = useCallback(
    (s: Stash | null) => {
      setStashState(s);
      if (s) localStorage.setItem(LS_STASH(sheet.id), JSON.stringify(s));
      else localStorage.removeItem(LS_STASH(sheet.id));
    },
    [sheet.id],
  );

  const reloadData = useCallback(async () => {
    const d = await loadSheetData(sheet.id);
    setData(d);
    return d;
  }, [sheet.id]);

  useEffect(() => {
    lastUndo(sheet.id)
      .then(setUndo)
      .catch(() => {});
    // שינויים שלא הספיקו להישמר לפני רענון/סגירה – חוזרים לתור ונשלחים לשרת
    const recovered = saver.recover(sheet.id);
    reloadData()
      .then((d) => {
        if (recovered.length) {
          const ids = new Set(recovered.map((a) => a.id));
          setData({ ...d, accounts: [...d.accounts.filter((a) => !ids.has(a.id)), ...recovered] });
          setNotice({ text: `נמצאו ${recovered.length === 1 ? 'שינויים' : `שינויים ב-${recovered.length} חשבונות`} שלא הספיקו להישמר – הם נשלחים עכשיו לשרת.`, kind: 'ok' });
          saver.flush().catch(() => {});
        }
        const openId = localStorage.getItem(LS(sheet.id));
        const found = recovered.find((a) => a.id === openId) ?? d.accounts.find((a) => a.id === openId);
        setAccount(found ?? newAccount(todayLocal()));
        try {
          const st = localStorage.getItem(LS_STASH(sheet.id));
          if (st) setStashState(JSON.parse(st));
        } catch {
          /* אין שמירה בצד */
        }
      })
      .catch((e) => setNotice({ text: 'שגיאה בטעינה: ' + e.message, kind: 'err' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  // ניסיון חוזר אוטומטי אחרי שגיאת שמירה / כשהאינטרנט חוזר
  useEffect(() => {
    if (saver.state !== 'error' && saver.state !== 'offline') return;
    const t = setTimeout(() => saver.flush().catch(() => {}), 8000);
    const on = () => saver.flush().catch(() => {});
    window.addEventListener('online', on);
    return () => (clearTimeout(t), window.removeEventListener('online', on));
  }, [saver, saver.state]);

  /** התנגשות: השינויים שלי או של המשתמש השני */
  async function resolveConflict(choice: 'mine' | 'theirs') {
    const id = [...saver.conflicts.keys()][0];
    if (!id) return;
    try {
      await saver.resolve(id, choice);
      if (choice === 'theirs') {
        const d = await reloadData();
        const fresh = d.accounts.find((a) => a.id === id);
        if (account?.id === id) show(fresh ?? newAccount(account.date));
        setNotice({ text: fresh ? 'נטענה הגרסה העדכנית של החשבון.' : 'החשבון נמחק על ידי משתמש אחר.', kind: 'ok' });
      } else {
        await reloadData();
        setNotice({ text: 'השינויים שלך נשמרו. הגרסה של המשתמש השני נשמרה בהיסטוריית הגרסאות.', kind: 'ok' });
      }
    } catch (e) {
      setNotice({ text: 'השמירה נכשלה: ' + (e as Error).message, kind: 'err' });
    }
  }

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

  /** מחליף את החשבון שבהזנה (בלי לשנות אותו). */
  const show = useCallback(
    (a: AccountInput) => {
      setAccount(a);
      localStorage.setItem(LS(sheet.id), a.id);
    },
    [sheet.id],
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
    return { settings, accounts: [...others, account], subAgents: data.subAgents, owesTo: data.owesTo, splits: data.splits };
  }, [data, account, settings]);

  const sheetResult = useMemo(() => (calcInput ? calcSheet(calcInput) : null), [calcInput]);
  const chain = useMemo(() => (calcInput && account ? chainDebtBefore(calcInput, account) : {}), [calcInput, account]);

  const week = useMemo(() => {
    if (!sheetResult || !account) return null;
    const r = weekRange(account.date, settings.weekStartDay ?? 2);
    const accs = sheetResult.accounts.filter((a) => a.date >= r.from && a.date <= r.to && (a.agent || a.net));
    return { ...r, accs, total: accs.reduce((s, a) => s + a.net, 0) };
  }, [sheetResult, account, settings.weekStartDay]);

  // תקלה בשמירה → התראה למנהל (פעם אחת לכל תקלה)
  const reportedErr = useRef(false);
  useEffect(() => {
    if (saver.state === 'error' && !reportedErr.current) {
      reportedErr.current = true;
      void logSecurity('client.save_failed', sheet.id);
    } else if (saver.state !== 'error') reportedErr.current = false;
  });

  if (!data || !account || !sheetResult) return <div className="loading">טוען את הדף…</div>;
  const result = sheetResult.byId[account.id];
  const who = (a: AccountInput) => a.agent.trim() || 'ללא סוכן';
  /** הגרסה העדכנית של חשבון שנשמר בצד (אם נשמר במסד הנתונים מאז). */
  const fresh = (a: AccountInput) => data!.accounts.find((x) => x.id === a.id) ?? a;

  async function guard<T>(fn: () => Promise<T>, failText: string, retry?: () => void): Promise<T | undefined> {
    setBusy(true);
    try {
      return await fn();
    } catch (e) {
      setNotice({ text: `${failText} (${(e as Error).message})`, kind: 'err', retry });
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  /** "שמירת דף": שומר את החשבון הפתוח (כולל שדה שעדיין מוקלד). חשבון חדש נוצר פעם אחת. */
  async function saveNow(): Promise<boolean> {
    const cur = account!;
    const ok = await guard(
      async () => {
        let toSave = cur;
        if (cur.status === 'draft' && !isEmptyAccount(cur)) {
          toSave = { ...cur, status: 'saved' };
          setAccount(toSave);
          setData((d) => (d ? { ...d, accounts: [...d.accounts.filter((a) => a.id !== toSave.id), toSave] } : d));
        }
        if (!isEmptyAccount(toSave)) saver.queue(toSave, sheet.id);
        await saver.flush();
        // חזרה מעריכת חשבון שמור: מה שהיה בהזנה חוזר
        if (stash && stash.editingId === toSave.id) {
          setUndo(await pushUndo(sheet.id, 'edit', `עריכת החשבון של ${who(toSave)} (${formatDate(toSave.date)})`, {
            accounts: [{ id: toSave.id, before: stash.before }],
            reopenId: toSave.id,
          }));
          show(fresh(stash.account));
          setStash(null);
        }
        setNotice({
          text: isEmptyAccount(toSave) ? 'אין מה לשמור – החשבון ריק' : `החשבון של ${who(toSave)} נשמר · ${hhmm(new Date())}`,
          kind: 'ok',
        });
        await reloadData();
        return true;
      },
      'השמירה נכשלה. הנתונים נשארו על המסך.',
      () => void saveNow(),
    );
    return !!ok;
  }

  /** "ניקוי דף": שומר קודם, ורק אחרי הצלחה פותח חשבון ריק באותו תאריך. */
  async function clearPage() {
    const cur = account!;
    const wasEditing = stash?.editingId === cur.id;
    const ok = await saveNow();
    if (!ok) return;
    if (wasEditing) return; // חזרנו למה שהיה בהזנה
    const fresh = newAccount(cur.date);
    if (!isEmptyAccount(cur)) {
      try {
        setUndo(await pushUndo(sheet.id, 'clear', `ניקוי הדף של ${who(cur)}`, { accounts: [], reopenId: cur.id }));
      } catch {
        /* הניקוי הצליח גם בלי רישום לביטול */
      }
    }
    show(fresh);
    setTab('entry');
  }

  /** "ניקוי ואיפוס לשבוע הבא": סוגר את השבוע ופותח את החשבון הבא עם החובות החדשים. */
  async function closeWeek(force = false) {
    const cur = account!;
    if (!cur.agent.trim()) return setNotice({ text: 'קודם בוחרים סוכן לחשבון', kind: 'warn' });
    if (cur.status === 'closed' && !force) return setCloseWarn(true);
    setCloseWarn(false);
    const closed: AccountInput = { ...cur, status: 'closed', closedAt: cur.closedAt ?? new Date().toISOString() };
    const next = nextWeekAccount(closed, uid(), new Date().toISOString());
    await guard(
      async () => {
        setAccount(closed);
        setData((d) => (d ? { ...d, accounts: [...d.accounts.filter((a) => a.id !== closed.id), closed] } : d));
        saver.queue(closed, sheet.id);
        await saver.flush();
        setUndo(await pushUndo(sheet.id, 'close', `סגירת השבוע של ${who(closed)} (${formatDate(closed.date)})`, {
          accounts: [{ id: closed.id, before: cur }],
          reopenId: closed.id,
          createdId: next.id,
        }));
        if (stash?.editingId === closed.id) {
          show(fresh(stash.account));
          setStash(null);
        } else show(next);
        setNotice({ text: `השבוע של ${who(closed)} נסגר · ${hhmm(new Date())}. נפתח חשבון לשבוע הבא עם החובות החדשים.`, kind: 'ok' });
        setTab('entry');
        await reloadData();
      },
      'סגירת השבוע נכשלה. הנתונים נשארו על המסך.',
      () => void closeWeek(force),
    );
  }

  async function openForEdit(id: string) {
    const target = data!.accounts.find((a) => a.id === id);
    if (!target) return;
    await guard(async () => {
      await saver.flush();
      if (account!.id !== id) {
        // מה שהיה בהזנה נשמר בצד (אם כבר עורכים חשבון אחר – שומרים את מה שהיה במקור)
        const base = stash ? stash.account : account!;
        setStash({ account: base, editingId: id, before: target });
      }
      show(target);
      setTab('entry');
    }, 'לא הצלחתי לפתוח את החשבון');
  }

  async function deleteAccountAction(id: string) {
    const target = data!.accounts.find((a) => a.id === id);
    if (!target) return;
    await guard(async () => {
      await saver.flush().catch(() => {});
      setUndo(await pushUndo(sheet.id, 'delete', `מחיקת החשבון של ${who(target)} (${formatDate(target.date)})`, {
        accounts: [{ id, before: target }],
      }));
      await deleteAccountDb(id);
      saver.drop(id);
      if (account!.id === id) show(stash?.account && stash.editingId === id ? fresh(stash.account) : newAccount(target.date));
      if (stash?.editingId === id) setStash(null);
      setNotice({ text: `החשבון של ${who(target)} נמחק. אפשר לבטל עם "בטל".`, kind: 'ok' });
      await reloadData();
    }, 'המחיקה נכשלה');
  }

  /** "בטל": מבטל את הפעולה האחרונה (מחיקה, סגירת שבוע, עריכה, ניקוי). */
  async function undoLast() {
    if (!undo) return;
    await guard(async () => {
      await saver.flush().catch(() => {});
      for (const { id, before } of undo.before.accounts) {
        if (before) await upsertAccount(before, sheet.id);
        else await deleteAccountDb(id);
      }
      const d = await loadSheetData(sheet.id);
      if (undo.before.createdId) {
        const created = d.accounts.find((a) => a.id === undo.before.createdId);
        if (created && created.losers.length + created.winners.length + created.expenses.length === 0) await deleteAccountDb(created.id);
      }
      await dropUndo(undo.id);
      setUndo(await lastUndo(sheet.id).catch(() => null));
      const fresh = await reloadData();
      const reopen = undo.before.reopenId ? fresh.accounts.find((a) => a.id === undo.before.reopenId) : null;
      if (reopen) show(reopen);
      else if (!fresh.accounts.some((a) => a.id === account!.id) && !isEmptyAccount(account!)) show(newAccount(account!.date));
      setNotice({ text: `בוטל: ${undo.label}`, kind: 'ok' });
    }, 'הביטול נכשל');
  }

  const ledger: Ledger = { sheet: { ...sheet, settings }, settings, data, account, result, sheetResult, chain, update, setSettings, reloadData: async () => void (await reloadData()) };
  async function afterRestore(id: string) {
    await saver.flush().catch(() => {});
    const d = await reloadData();
    const f = d.accounts.find((a) => a.id === id);
    if (f && account?.id === id) show(f);
  }
  const actions: Actions = { openForEdit, deleteAccount: deleteAccountAction, closeWeek: () => closeWeek(), afterRestore };

  const savedAt = saver.lastSavedAt ? saver.lastSavedAt.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' }) : null;
  const saveLabel =
    saver.state === 'saving'
      ? '🔵 שומר נתונים…'
      : saver.state === 'pending'
        ? '🟠 ממתין לסנכרון'
        : saver.state === 'offline'
          ? '🟠 ממתין לסנכרון – אין אינטרנט'
          : saver.state === 'error'
            ? '🔴 השמירה נכשלה'
            : saver.state === 'conflict'
              ? '🔴 לא נשמר – החשבון שונה על ידי משתמש אחר'
              : `🟢 הכל שמור${savedAt ? ` · ${savedAt}` : ''}`;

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
          {props.access.isOwner && (
            <>
              <span className="menuwrap">
                <button className="ghost sm" onClick={() => setMenu((v) => !v)} aria-haspopup="menu" aria-expanded={menu} aria-label="תפריט הדף">
                  ⋮
                </button>
                {menu && (
                  <div className="menu" role="menu" onClick={() => setMenu(false)}>
                    <button role="menuitem" onClick={() => setShowManage(true)}>
                      ✏️ עריכת שם הדף
                    </button>
                    <button role="menuitem" onClick={() => setTab('settings')}>
                      ⚙️ הגדרות הדף
                    </button>
                    <button role="menuitem" onClick={() => setTab('users')}>
                      👥 ניהול הרשאות לדף
                    </button>
                    <button role="menuitem" onClick={() => setDialog('archive')}>
                      📦 העברה לארכיון
                    </button>
                    <button role="menuitem" className="danger" onClick={() => setDialog('delete')}>
                      🗑️ מחיקת דף
                    </button>
                  </div>
                )}
              </span>
              <button className="ghost sm" onClick={props.onNewSheet}>
                + דף חדש
              </button>
              <button className="ghost sm" onClick={() => setShowManage(true)}>
                ניהול
              </button>
              <button className="ghost sm bell" onClick={() => setShowNotes(true)} aria-label={`התראות${unread ? ` (${unread} חדשות)` : ''}`}>
                🔔{unread > 0 && <span className="badge">{unread}</span>}
              </button>
            </>
          )}
        </div>
        <div className="row actions">
          <button className="primary" onClick={() => void saveNow()} disabled={busy}>
            שמירת דף
          </button>
          <button className="secondary" onClick={() => void clearPage()} disabled={busy}>
            ניקוי דף
          </button>
        </div>
        <div className="row status">
          <span className={'save ' + saver.state}>
            {saveLabel}
            {(saver.state === 'error' || saver.state === 'offline') && (
              <button className="link" onClick={() => saver.flush().catch(() => {})}>
                נסה שוב
              </button>
            )}
          </span>
          <span className="toolbtns">
            {undo && (
              <ConfirmButton className="ghost sm" confirmText="לחץ שוב לביטול" disabled={busy} onConfirm={() => void undoLast()}>
                ↶ בטל
              </ConfirmButton>
            )}
            {week && (
              <button className="weekchip" onClick={() => setShowWeek((v) => !v)} aria-expanded={showWeek}>
                השבוע: <Money v={week.total} />
              </button>
            )}
          </span>
        </div>
        {undo && <p className="undohint">הפעולה האחרונה: {undo.label}</p>}
        {saver.state === 'conflict' && (
          <div className="conflict" role="alert">
            <b>🔴 {saver.error}</b>
            <p className="small">
              כדי לא לדרוס את השינויים של המשתמש השני, השמירה נעצרה. השינויים שלך שמורים במכשיר עד שתבחר. בכל בחירה – הגרסה שלא נבחרה נשמרת בהיסטוריית
              הגרסאות של החשבון ואפשר לשחזר אותה.
            </p>
            <div className="btnrow">
              <button className="primary sm" onClick={() => void resolveConflict('theirs')}>
                טען את הגרסה העדכנית
              </button>
              <ConfirmButton className="ghost sm" confirmText="לשמור את שלי מעל השינוי שלו? לחץ שוב" onConfirm={() => void resolveConflict('mine')}>
                שמור את השינויים שלי בכל זאת
              </ConfirmButton>
            </div>
          </div>
        )}
        {notice && (
          <div className={'notice ' + notice.kind} role="status">
            {notice.text}
            {notice.retry && (
              <button className="link" onClick={notice.retry}>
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
              רווח/הפסד השבוע ({formatDate(week.from)} עד {formatDate(week.to)})
            </b>
            {week.accs.length === 0 && <p className="mut">אין חשבונות בשבוע הזה עדיין.</p>}
            {week.accs.map((a) => (
              <div className="kv" key={a.id}>
                <span>{a.agent || 'ללא סוכן'}</span>
                <Money v={a.net} />
              </div>
            ))}
            <div className="kv total">
              <span>סה&quot;כ</span>
              <Money v={week.total} strong />
            </div>
          </div>
        )}
        <nav className="tabs" role="tablist">
          {(
            [
              ['entry', 'הזנה'],
              ['image', 'מתמונה'],
              ['report', 'דוח'],
              ['saves', 'שמירות'],
              ['backups', 'גיבויים'],
              ['settings', 'הגדרות'],
              ...(props.access.isOwner ? [['users', 'משתמשים'], ['archive', 'ארכיון שותפים']] : []),
            ] as [Tab, string][]
          ).map(([k, t]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {t}
            </button>
          ))}
        </nav>
      </header>
      <main className="wrap">
        {stash && stash.editingId === account.id && (
          <div className="editbanner">
            <p>
              ✏️ עורך את החשבון של <b>{who(account)}</b> מ-{formatDate(account.date)}
              {account.status === 'closed' ? ' (שבוע סגור)' : ''}. השינויים נשמרים ברשומה שלו ונספרים פעם אחת. מה שהיה בהזנה (
              {who(stash.account)}) מחכה בצד.
            </p>
            <div className="btnrow">
              <button className="primary sm" onClick={() => void saveNow()} disabled={busy}>
                שמור וחזור להזנה
              </button>
            </div>
          </div>
        )}
        {closeWarn && (
          <div className="notice warn" role="alert">
            ⚠ החשבון הזה כבר נסגר ב-{account.closedAt ? formatDate(account.closedAt.slice(0, 10)) : 'עבר'}. סגירה נוספת לא תספור אותו פעמיים, רק תשמור את השינויים
            ותפתח חשבון לשבוע הבא.
            <button className="link" onClick={() => void closeWeek(true)}>
              סגור בכל זאת
            </button>
            <button className="link" onClick={() => setCloseWarn(false)}>
              ביטול
            </button>
          </div>
        )}
        {tab === 'entry' && <Entry L={ledger} actions={actions} busy={busy} />}
        {tab === 'image' && (
          <FromImage
            key={account.id}
            L={ledger}
            isOwner={props.access.isOwner}
            flush={() => saver.flush()}
            markReason={(r) => saver.markReason(account.id, r)}
            onInserted={() => {
              setTab('entry');
              setNotice({ text: 'הבדיקה אושרה והשורות נכנסו לחשבון. בדוק אותן במסך ההזנה.', kind: 'ok' });
            }}
          />
        )}
        {tab === 'report' && <Report L={ledger} />}
        {tab === 'saves' && <Saves L={ledger} actions={actions} currentId={account.id} isOwner={props.access.isOwner} />}
        {tab === 'backups' && <Backups L={ledger} />}
        {tab === 'settings' && (
          <>
            <Settings L={ledger} />
            {props.access.isOwner && <ClaudeRules sheetId={sheet.id} sheetName={sheet.name} sites={settings.sites} />}
          </>
        )}
        {tab === 'archive' && props.access.isOwner && (
          <ArchiveTab archived={props.archived} onRestored={props.events.onRestored} onPurged={props.events.onPurged} />
        )}
        {tab === 'users' && props.access.isOwner && (
          <Users
            idleMinutes={props.access.idleMinutes}
            sheets={props.sheets}
            agentNames={data.agents.map((a) => a.name)}
            partnerNames={[...new Set(data.agents.flatMap((a) => a.lastPartners.map((p) => p.name)).filter(Boolean))]}
          />
        )}
      </main>
      {dialog === 'archive' && (
        <ArchiveDialog sheet={sheet} flush={() => saver.flush()} onClose={() => setDialog(null)} onDone={() => (setDialog(null), props.events.onArchived(sheet.id))} />
      )}
      {dialog === 'delete' && (
        <DeleteChoice
          sheet={sheet}
          onClose={() => setDialog(null)}
          onArchive={() => setDialog('archive')}
          onPurge={() => (setDialog(null), setPurge({ sheets: [sheet], all: false }))}
        />
      )}
      {purge && (
        <PurgeDialog
          sheets={purge.sheets}
          all={purge.all}
          onClose={() => setPurge(null)}
          onDone={(ids) => (setPurge(null), props.events.onPurged(ids))}
        />
      )}
      {showNotes && (
        <Notifications
          notifyOff={props.access.notifyOff}
          onClose={() => {
            setShowNotes(false);
            refreshUnread();
          }}
          onChanged={refreshUnread}
        />
      )}
      {showManage && (
        <Manage
          L={ledger}
          sheetsCount={props.sheets.length + props.archived.length}
          flush={() => saver.flush()}
          onClose={() => setShowManage(false)}
          {...props.manage}
          onPurgeRequest={(all) => {
            setShowManage(false);
            setPurge(all ? { sheets: [...props.sheets, ...props.archived], all: true } : { sheets: [sheet], all: false });
          }}
          onRenamed={(s) => {
            props.manage.onRenamed(s);
            props.onSheetChange(s);
          }}
        />
      )}
    </div>
  );
}
