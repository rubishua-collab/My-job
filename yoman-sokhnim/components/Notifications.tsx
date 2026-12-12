'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { sb } from '@/lib/supabase';
import { ilTime } from './Users';

/** מרכז התראות – למנהל הראשי בלבד. מחיקה מהתצוגה לא מוחקת את יומן האבטחה. */

export const NOTIFY_KINDS: [string, string][] = [
  ['account_activated', 'הפעלת חשבון חדש'],
  ['new_device', 'כניסה ממכשיר חדש'],
  ['unusual_login', 'ניסיון התחברות חריג'],
  ['failed_logins', 'ניסיונות כושלים חוזרים'],
  ['unauthorized', 'ניסיון גישה ללא הרשאה'],
  ['password_change', 'שינוי סיסמה'],
  ['user_change', 'שינוי פרטי משתמש'],
  ['perms_change', 'שינוי הרשאות'],
  ['data_add', 'הוספת נתונים לחשבון'],
  ['data_edit', 'עריכת נתונים כספיים'],
  ['data_delete', 'מחיקת רשומות'],
  ['account_close', 'סגירת חשבון'],
  ['archive', 'העברת דף לארכיון'],
  ['restore', 'שחזור דף'],
  ['permanent_delete', 'מחיקה לצמיתות'],
  ['save_failed', 'תקלה בשמירת נתונים'],
  ['backup_failed', 'כישלון בגיבוי'],
  ['mismatch', 'חוסר התאמה בחשבון'],
];
const KIND_LABEL = Object.fromEntries(NOTIFY_KINDS);

interface Note {
  id: number;
  at: string;
  kind: string;
  actor_name: string | null;
  text: string;
  read_at: string | null;
}

/** מספר ההתראות שלא נקראו – מתעדכן כל דקה */
export function useUnread(enabled: boolean): [number, () => void] {
  const [n, setN] = useState(0);
  const load = useCallback(async () => {
    if (!enabled) return;
    const { count } = await sb().from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null).is('hidden_at', null);
    setN(count ?? 0);
  }, [enabled]);
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [load]);
  return [n, () => void load()];
}

export function Notifications({ onClose, notifyOff, onChanged }: { onClose: () => void; notifyOff: string[]; onChanged: () => void }) {
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [kind, setKind] = useState('');
  const [who, setWho] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [off, setOff] = useState<string[]>(notifyOff);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    let q = sb().from('notifications').select('id,at,kind,actor_name,text,read_at').is('hidden_at', null).order('at', { ascending: false }).limit(300);
    if (kind) q = q.eq('kind', kind);
    if (from) q = q.gte('at', new Date(from + 'T00:00:00').toISOString());
    if (to) q = q.lte('at', new Date(to + 'T23:59:59').toISOString());
    const { data, error } = await q;
    if (error) return setErr('טעינת ההתראות נכשלה.');
    setNotes(data as Note[]);
  }, [kind, from, to]);
  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => (notes ?? []).filter((n) => !who || n.actor_name === who), [notes, who]);
  const people = useMemo(() => [...new Set((notes ?? []).map((n) => n.actor_name).filter(Boolean))] as string[], [notes]);

  async function update(ids: number[], patch: { read_at?: string; hidden_at?: string }) {
    if (!ids.length) return;
    const { error } = await sb().from('notifications').update(patch).in('id', ids);
    if (error) return setErr(error.message);
    await load();
    onChanged();
  }
  const now = () => new Date().toISOString();

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="התראות">
      <div className="card notes">
        <div className="row">
          <h2 className="grow">התראות</h2>
          <button className="ghost sm" onClick={() => setShowSettings((v) => !v)} aria-expanded={showSettings}>
            ⚙️ סוגי התראות
          </button>
          <button className="ghost sm" onClick={onClose}>
            סגירה
          </button>
        </div>
        {showSettings && (
          <div className="perms">
            {NOTIFY_KINDS.map(([k, label]) => (
              <label key={k} className={'toggle' + (off.includes(k) ? '' : ' on')}>
                <input
                  type="checkbox"
                  checked={!off.includes(k)}
                  onChange={async (e) => {
                    const next = e.target.checked ? off.filter((x) => x !== k) : [...off, k];
                    const { error } = await sb().rpc('set_notify_off', { p_kinds: next });
                    if (error) return setErr(error.message);
                    setOff(next);
                  }}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        )}
        <div className="filters">
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="סוג פעולה">
            <option value="">כל הסוגים</option>
            {NOTIFY_KINDS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
          <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="משתמש">
            <option value="">כל המשתמשים</option>
            {people.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <label>
            מתאריך <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            עד <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        <div className="btnrow">
          <button className="ghost sm" onClick={() => void update(shown.filter((n) => !n.read_at).map((n) => n.id), { read_at: now() })}>
            סימון הכול כנקרא
          </button>
          <button className="ghost sm" onClick={() => void update(shown.map((n) => n.id), { hidden_at: now() })}>
            ניקוי התצוגה
          </button>
        </div>
        <p className="mut sm">ניקוי ומחיקה מסירים מהתצוגה בלבד. יומן האבטחה נשמר במלואו.</p>
        {err && <p className="msg">{err}</p>}
        {!notes && <p className="mut">טוען…</p>}
        {notes && shown.length === 0 && <p className="mut">אין התראות.</p>}
        <ul className="notelist">
          {shown.map((n) => (
            <li key={n.id} className={n.read_at ? 'read' : 'unread'}>
              <div className="grow">
                <div>{n.text}</div>
                <div className="mut sm">
                  {KIND_LABEL[n.kind] ?? n.kind} · {ilTime(n.at)}
                </div>
              </div>
              {!n.read_at && (
                <button className="ghost sm" onClick={() => void update([n.id], { read_at: now() })}>
                  נקרא
                </button>
              )}
              <button className="ghost sm" aria-label="הסרה מהתצוגה" onClick={() => void update([n.id], { hidden_at: now() })}>
                ✕
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
