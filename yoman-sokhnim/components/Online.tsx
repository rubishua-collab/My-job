'use client';
import { useCallback, useEffect, useState } from 'react';
import { sb } from '@/lib/supabase';
import { parseUA } from '@/lib/ua';
import { ConfirmButton } from './Fields';
import { ROLE_LABEL, ilTime } from './Users';

interface PresenceRow {
  user_id: string | null;
  full_name: string;
  username: string | null;
  email: string | null;
  role: string;
  status: string;
  last_login_at: string | null;
  last_seen: string | null;
  verified_at: string | null;
  active_sessions: number;
  user_agent: string | null;
  page: string | null;
  sheets: string[];
  pending_invite: boolean;
}

const ONLINE_MS = 2 * 60_000;

export function presenceStatus(r: PresenceRow, now = Date.now()): { icon: string; label: string; online: boolean } {
  if (r.pending_invite) return { icon: '🟠', label: 'ממתין להפעלת הזמנה', online: false };
  if (r.status === 'blocked') return { icon: '🔴', label: 'חסום', online: false };
  if (r.status === 'frozen') return { icon: '⚫', label: 'חשבון מוקפא', online: false };
  if (r.status === 'pending') return { icon: '🟠', label: 'ממתין לאישור', online: false };
  if (r.active_sessions > 0 && r.last_seen && now - new Date(r.last_seen).getTime() < ONLINE_MS) return { icon: '🟢', label: 'מחובר כעת', online: true };
  if (r.active_sessions > 0) return { icon: '🟡', label: 'לא פעיל כרגע', online: false };
  return { icon: '⚪', label: 'לא מחובר', online: false };
}

function duration(fromIso: string | null, now: number): string {
  if (!fromIso) return '—';
  const m = Math.max(0, Math.round((now - new Date(fromIso).getTime()) / 60_000));
  if (m < 60) return `${m} דק'`;
  return `${Math.floor(m / 60)} שע' ${m % 60} דק'`;
}

export function Online({ onEditPerms, onChanged }: { onEditPerms: (userId: string) => void; onChanged: (msg: string) => void }) {
  const [rows, setRows] = useState<PresenceRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await sb().rpc('presence');
    if (error) return setErr('טעינת המשתמשים המחוברים נכשלה.');
    setErr(null);
    setRows(data as PresenceRow[]);
    setNow(Date.now());
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 30_000); // מתעדכן כל חצי דקה
    return () => clearInterval(t);
  }, [load]);

  async function act(fn: () => PromiseLike<{ error: { message: string } | null }>, msg: string) {
    if (busy) return;
    setBusy(true);
    const { error } = await fn();
    setBusy(false);
    if (error) return setErr(error.message);
    onChanged(msg);
    void load();
  }

  const online = (rows ?? []).filter((r) => presenceStatus(r, now).online).length;

  return (
    <section className="online">
      <div className="row">
        <h3 className="grow">משתמשים מחוברים</h3>
        <span className="onlinecount">🟢 {online} מחוברים כעת</span>
        <button className="ghost sm" onClick={() => void load()}>
          רענון
        </button>
      </div>
      <p className="mut sm">מתעדכן כל 30 שניות. השעות לפי שעון ישראל. זיהוי המכשיר משוער.</p>
      {err && <p className="msg">{err}</p>}
      {!rows && <p className="mut">טוען…</p>}
      <div className="tablewrap">
        <table className="tbl presence">
          <thead>
            <tr>
              <th>משתמש</th>
              <th>סטטוס</th>
              <th>כניסה אחרונה</th>
              <th>פעילות אחרונה</th>
              <th>משך חיבור</th>
              <th>מכשיר</th>
              <th>עמוד</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {(rows ?? []).map((r, i) => {
              const st = presenceStatus(r, now);
              const ua = parseUA(r.user_agent);
              const isOwner = r.role === 'owner';
              return (
                <tr key={r.user_id ?? `inv-${i}`}>
                  <td>
                    <b>{r.full_name || r.email}</b>
                    {r.username && (
                      <div className="mut sm" dir="ltr">
                        @{r.username}
                      </div>
                    )}
                    <div className="mut sm">
                      {ROLE_LABEL[r.role] ?? r.role} · {r.sheets.length ? r.sheets.join(', ') : 'אין דפים'}
                    </div>
                  </td>
                  <td>
                    {st.icon} {st.label}
                    {r.active_sessions > 1 && <div className="mut sm">{r.active_sessions} חיבורים פעילים</div>}
                  </td>
                  <td>{ilTime(r.last_login_at)}</td>
                  <td>{ilTime(r.last_seen)}</td>
                  <td>{st.online ? duration(r.verified_at, now) : '—'}</td>
                  <td>
                    {ua.device}
                    <div className="mut sm">
                      {ua.os} · {ua.browser}
                    </div>
                  </td>
                  <td>{st.online ? r.page ?? '—' : '—'}</td>
                  <td className="acts">
                    {r.user_id && !isOwner && (
                      <>
                        {r.active_sessions > 0 && (
                          <ConfirmButton
                            className="ghost sm"
                            confirmText="לחץ שוב לניתוק"
                            disabled={busy}
                            onConfirm={() => void act(() => sb().rpc('disconnect_user', { p_user: r.user_id }), `${r.full_name} נותק מכל המכשירים.`)}
                          >
                            ניתוק
                          </ConfirmButton>
                        )}
                        {r.status === 'active' && (
                          <ConfirmButton
                            className="ghost sm"
                            confirmText="לחץ שוב לחסימה"
                            disabled={busy}
                            onConfirm={() => void act(() => sb().from('profiles').update({ status: 'blocked' }).eq('user_id', r.user_id!), `${r.full_name} נחסם ונותק.`)}
                          >
                            חסימה
                          </ConfirmButton>
                        )}
                        <button className="ghost sm" onClick={() => onEditPerms(r.user_id!)}>
                          הרשאות
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
