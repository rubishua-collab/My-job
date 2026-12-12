'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Online } from './Online';
import { sb } from '@/lib/supabase';
import { api } from '@/lib/api';
import { PERMS, type Perm } from '@/lib/access';
import type { Sheet } from '@/lib/db';
import { ConfirmButton } from './Fields';

/** ניהול משתמשים והרשאות – למנהל הראשי בלבד (גם השרת וגם מסד הנתונים בודקים זאת) */

type PermMap = Partial<Record<Perm, boolean>>;
type SheetPerms = Record<string, PermMap>;

interface InviteRow {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  username: string | null;
  role: string;
  agent_name: string | null;
  partner_name: string | null;
  sheet_perms: SheetPerms;
  note: string | null;
  status: 'pending' | 'used' | 'cancelled';
  expires_at: string;
  sent_at: string | null;
  activated_at: string | null;
  created_at: string;
}

interface ProfileRow {
  user_id: string;
  full_name: string;
  username: string | null;
  email: string | null;
  phone: string | null;
  role: string;
  status: 'active' | 'pending' | 'blocked' | 'frozen';
  agent_name: string | null;
  partner_name: string | null;
  last_login_at: string | null;
}

export const ROLE_LABEL: Record<string, string> = {
  owner: 'מנהל ראשי',
  admin: 'מנהל משני',
  agent: 'סוכן',
  partner: 'שותף',
  viewer: 'צופה',
};
export const STATUS_LABEL: Record<string, string> = {
  active: 'פעיל',
  pending: 'ממתין לאישור',
  blocked: '🔴 חסום',
  frozen: '⚫ מוקפא',
};

/** תאריך ושעה לפי שעון ישראל (כולל מעבר קיץ/חורף אוטומטי) */
export const ilTime = (iso: string | null | undefined) =>
  iso ? new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso)) : '—';

const INVITE_COLS = 'id,email,full_name,phone,username,role,agent_name,partner_name,sheet_perms,note,status,expires_at,sent_at,activated_at,created_at';

function inviteStatus(i: InviteRow): string {
  if (i.status === 'used') return '🟢 הופעל';
  if (i.status === 'cancelled') return '⚪ בוטל';
  if (new Date(i.expires_at).getTime() < Date.now()) return '⏱ פג תוקף';
  return '🟠 ממתין להפעלה';
}

/** מספר ישראלי 05x → 9725x לוואטסאפ */
function waPhone(p: string | null): string {
  const d = (p ?? '').replace(/\D/g, '');
  if (d.startsWith('0')) return '972' + d.slice(1);
  return d;
}

function PermToggles({ value, onChange }: { value: PermMap; onChange: (v: PermMap) => void }) {
  const all = PERMS.every(([k]) => value[k]);
  return (
    <div className="perms">
      <label className="permall">
        <input
          type="checkbox"
          checked={all}
          onChange={(e) => onChange(Object.fromEntries(PERMS.map(([k]) => [k, e.target.checked])) as PermMap)}
        />
        <span>הכול</span>
      </label>
      {PERMS.map(([k, label]) => (
        <label key={k} className={'toggle' + (value[k] ? ' on' : '')}>
          <input type="checkbox" checked={!!value[k]} onChange={(e) => onChange({ ...value, [k]: e.target.checked })} />
          <span>{label}</span>
        </label>
      ))}
    </div>
  );
}

function SheetPermsEditor({ sheets, value, onChange }: { sheets: Sheet[]; value: SheetPerms; onChange: (v: SheetPerms) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="sheetperms">
      {sheets.map((s) => {
        const on = s.id in value;
        const count = Object.values(value[s.id] ?? {}).filter(Boolean).length;
        return (
          <div key={s.id} className="sheetperm">
            <div className="row">
              <label className="grow">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={(e) => {
                    const next = { ...value };
                    if (e.target.checked) next[s.id] = { view: true };
                    else delete next[s.id];
                    onChange(next);
                    if (e.target.checked) setOpen(s.id);
                  }}
                />{' '}
                {s.name}
              </label>
              {on && (
                <button type="button" className="ghost sm" onClick={() => setOpen(open === s.id ? null : s.id)} aria-expanded={open === s.id}>
                  הרשאות ({count}/18) {open === s.id ? '▲' : '▼'}
                </button>
              )}
            </div>
            {on && open === s.id && <PermToggles value={value[s.id] ?? {}} onChange={(p) => onChange({ ...value, [s.id]: p })} />}
          </div>
        );
      })}
    </div>
  );
}

interface FormState {
  full_name: string;
  phone: string;
  email: string;
  username: string;
  role: string;
  agent_name: string;
  partner_name: string;
  sheet_perms: SheetPerms;
  hours: number;
  note: string;
  sendEmail: boolean;
}

const emptyForm = (): FormState => ({
  full_name: '',
  phone: '',
  email: '',
  username: '',
  role: 'agent',
  agent_name: '',
  partner_name: '',
  sheet_perms: {},
  hours: 24,
  note: '',
  sendEmail: false,
});

interface Sent {
  name: string;
  phone: string | null;
  link: string;
  expires_at: string;
  emailed: { ok: boolean; error?: string } | null;
}

function SentPanel({ s, onClose }: { s: Sent; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = `שלום ${s.name}, הוזמנת להצטרף למערכת יומן סוכנים.\nלפתיחת ההזמנה: ${s.link}\nההזמנה אישית ותקפה עד ${ilTime(s.expires_at)}. קוד האימות יישלח למייל שלך.`;
  return (
    <div className="card sentpanel">
      <h3>ההזמנה ל{s.name} מוכנה</h3>
      {s.emailed && (s.emailed.ok ? <p className="okmsg">✓ נשלחה גם במייל.</p> : <p className="msg">המייל לא נשלח: {s.emailed.error}</p>)}
      <p className="mut sm">הקישור מוצג עכשיו בלבד ולא נשמר במערכת. שליחה מחדש יוצרת קישור חדש ומבטלת את הקודם.</p>
      <input className="linkbox" dir="ltr" readOnly value={s.link} onFocus={(e) => e.target.select()} />
      <div className="btnrow">
        <a className="btnlink primary" href={`https://wa.me/${waPhone(s.phone)}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
          שליחה בוואטסאפ
        </a>
        <button
          type="button"
          className="secondary"
          onClick={async () => {
            await navigator.clipboard.writeText(s.link);
            setCopied(true);
          }}
        >
          {copied ? '✓ הועתק' : 'העתקת קישור'}
        </button>
        <button type="button" className="ghost" onClick={onClose}>
          סגירה
        </button>
      </div>
    </div>
  );
}

function InviteForm({
  sheets,
  initial,
  editId,
  mailOn,
  agentNames,
  partnerNames,
  onDone,
  onCancel,
}: {
  sheets: Sheet[];
  initial: FormState;
  editId: string | null;
  mailOn: boolean;
  agentNames: string[];
  partnerNames: string[];
  onDone: (sent: Sent | null, note?: string) => void;
  onCancel: () => void;
}) {
  const [f, setF] = useState<FormState>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF({ ...f, [k]: v });

  return (
    <form
      className="card inviteform"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setErr(null);
        try {
          if (editId) {
            const r = await api<{ needsResend?: boolean }>('/api/admin/invites', { action: 'update', id: editId, ...f }, true);
            onDone(null, r.needsResend ? 'המייל שונה: הקישור הקודם בוטל. יש ללחוץ "שליחה מחדש".' : 'ההזמנה עודכנה.');
          } else {
            const r = await api<{ link: string; expires_at: string; emailed: Sent['emailed'] }>('/api/admin/invites', { action: 'create', ...f }, true);
            onDone({ name: f.full_name, phone: f.phone || null, link: r.link, expires_at: r.expires_at, emailed: r.emailed });
          }
        } catch (e2) {
          setErr((e2 as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3>{editId ? 'עריכת הזמנה' : 'הזמנת משתמש חדש'}</h3>
      <div className="grid2">
        <label className="fld">
          <span>שם מלא *</span>
          <input required value={f.full_name} onChange={(e) => set('full_name', e.target.value)} />
        </label>
        <label className="fld">
          <span>טלפון</span>
          <input dir="ltr" inputMode="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} />
        </label>
        <label className="fld">
          <span>מייל * (לשם יישלח קוד האימות)</span>
          <input dir="ltr" type="email" required value={f.email} onChange={(e) => set('email', e.target.value)} />
        </label>
        <label className="fld">
          <span>שם משתמש (באנגלית)</span>
          <input dir="ltr" autoCapitalize="none" value={f.username} onChange={(e) => set('username', e.target.value.toLowerCase())} />
        </label>
        <label className="fld">
          <span>תפקיד</span>
          <select value={f.role} onChange={(e) => set('role', e.target.value)}>
            {['agent', 'partner', 'viewer', 'admin'].map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        <label className="fld">
          <span>תוקף ההזמנה</span>
          <select value={f.hours} onChange={(e) => set('hours', Number(e.target.value))}>
            {[
              [1, 'שעה'],
              [6, '6 שעות'],
              [24, '24 שעות'],
              [48, 'יומיים'],
              [72, '3 ימים'],
              [168, 'שבוע'],
            ].map(([h, t]) => (
              <option key={h} value={h}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className="fld">
          <span>שיוך לסוכן</span>
          <input list="u-agents" value={f.agent_name} onChange={(e) => set('agent_name', e.target.value)} />
        </label>
        <label className="fld">
          <span>שיוך לשותף</span>
          <input list="u-partners" value={f.partner_name} onChange={(e) => set('partner_name', e.target.value)} />
        </label>
      </div>
      <datalist id="u-agents">
        {agentNames.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <datalist id="u-partners">
        {partnerNames.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <p className="lbl">דפי חשבון והרשאות (ברירת מחדל: הכול חסום)</p>
      <SheetPermsEditor sheets={sheets} value={f.sheet_perms} onChange={(v) => set('sheet_perms', v)} />
      <label className="fld">
        <span>הערה פנימית (רק אתה רואה)</span>
        <input value={f.note} onChange={(e) => set('note', e.target.value)} />
      </label>
      {!editId && (
        <label className="chk">
          <input type="checkbox" checked={f.sendEmail} disabled={!mailOn} onChange={(e) => set('sendEmail', e.target.checked)} /> לשלוח את ההזמנה גם במייל
          {!mailOn && <span className="mut sm"> (שירות המייל עוד לא הוגדר)</span>}
        </label>
      )}
      {err && <p className="msg">{err}</p>}
      <div className="btnrow">
        <button className="primary" disabled={busy}>
          {busy ? 'שומר…' : editId ? 'שמירת שינויים' : 'יצירת הזמנה'}
        </button>
        <button type="button" className="ghost" onClick={onCancel}>
          ביטול
        </button>
      </div>
    </form>
  );
}

function UserCard({ p, sheets, isOwnerRow, onChanged, focus }: { p: ProfileRow; sheets: Sheet[]; isOwnerRow: boolean; onChanged: (msg: string) => void; focus: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus && !isOwnerRow) {
      ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (!open) void openPerms();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);
  const [perms, setPerms] = useState<SheetPerms | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function act(fn: () => Promise<void>, ok: string) {
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      await fn();
      onChanged(ok);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const setStatus = (status: ProfileRow['status']) =>
    act(async () => {
      const { error } = await sb().from('profiles').update({ status }).eq('user_id', p.user_id);
      if (error) throw new Error(error.message);
    }, `הסטטוס של ${p.full_name} עודכן ל"${STATUS_LABEL[status]}".`);

  const openPerms = async () => {
    if (open) return setOpen(false);
    const { data, error } = await sb().from('sheet_members').select('sheet_id,perms').eq('user_id', p.user_id);
    if (error) return setErr(error.message);
    setPerms(Object.fromEntries((data ?? []).map((r: { sheet_id: string; perms: PermMap }) => [r.sheet_id, r.perms])));
    setOpen(true);
  };

  const savePerms = () =>
    act(async () => {
      if (!perms) return;
      const { data: cur } = await sb().from('sheet_members').select('sheet_id').eq('user_id', p.user_id);
      const removed = (cur ?? []).map((r: { sheet_id: string }) => r.sheet_id).filter((id) => !(id in perms));
      if (removed.length) {
        const { error } = await sb().from('sheet_members').delete().eq('user_id', p.user_id).in('sheet_id', removed);
        if (error) throw new Error(error.message);
      }
      const rows = Object.entries(perms).map(([sheet_id, pm]) => ({ sheet_id, user_id: p.user_id, perms: pm, updated_at: new Date().toISOString() }));
      if (rows.length) {
        const { error } = await sb().from('sheet_members').upsert(rows, { onConflict: 'sheet_id,user_id' });
        if (error) throw new Error(error.message);
      }
      setOpen(false);
    }, `ההרשאות של ${p.full_name} נשמרו ונכנסו לתוקף מיד.`);

  return (
    <div className="card usercard" ref={ref}>
      <div className="row">
        <div className="grow">
          <b>{p.full_name || p.email}</b> {p.username && <span className="mut" dir="ltr">@{p.username}</span>}
          <div className="mut sm">
            {ROLE_LABEL[p.role] ?? p.role} · {STATUS_LABEL[p.status] ?? p.status} · כניסה אחרונה: {ilTime(p.last_login_at)}
          </div>
          <div className="mut sm" dir="ltr">
            {p.email} {p.phone ? `· ${p.phone}` : ''}
          </div>
        </div>
      </div>
      {!isOwnerRow && (
        <div className="btnrow">
          <button className="ghost sm" onClick={() => void openPerms()} aria-expanded={open}>
            עריכת הרשאות
          </button>
          {p.status === 'active' ? (
            <>
              <ConfirmButton className="ghost sm" confirmText="לחץ שוב לחסימה" disabled={busy} onConfirm={() => void setStatus('blocked')}>
                חסימה
              </ConfirmButton>
              <ConfirmButton className="ghost sm" confirmText="לחץ שוב להקפאה" disabled={busy} onConfirm={() => void setStatus('frozen')}>
                הקפאה
              </ConfirmButton>
              <ConfirmButton
                className="ghost sm"
                confirmText="לחץ שוב לניתוק"
                disabled={busy}
                onConfirm={() =>
                  void act(async () => {
                    const { error } = await sb().rpc('disconnect_user', { p_user: p.user_id });
                    if (error) throw new Error(error.message);
                  }, `${p.full_name} נותק מכל המכשירים.`)
                }
              >
                ניתוק מיידי
              </ConfirmButton>
            </>
          ) : (
            <ConfirmButton className="ghost sm" confirmText={p.status === 'pending' ? 'לחץ שוב לאישור' : 'לחץ שוב להפעלה'} disabled={busy} onConfirm={() => void setStatus('active')}>
              {p.status === 'pending' ? 'אישור גישה' : 'הפעלה מחדש'}
            </ConfirmButton>
          )}
        </div>
      )}
      {isOwnerRow && <p className="mut sm">המנהל הראשי – גישה מלאה. לא ניתן לחסום, להקפיא או לשנות.</p>}
      {err && <p className="msg">{err}</p>}
      {open && perms && (
        <div>
          <SheetPermsEditor sheets={sheets} value={perms} onChange={setPerms} />
          <div className="btnrow">
            <button className="primary sm" disabled={busy} onClick={() => void savePerms()}>
              שמירת הרשאות
            </button>
            <button className="ghost sm" onClick={() => setOpen(false)}>
              ביטול
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function IdleSetting({ initial }: { initial: number }) {
  const [v, setV] = useState(initial);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  return (
    <div className="row idlesetting">
      <label className="fld grow">
        <span>ניתוק אוטומטי אחרי חוסר פעילות</span>
        <select
          value={v}
          onChange={async (e) => {
            const m = Number(e.target.value);
            const { error } = await sb().rpc('set_idle_minutes', { p_minutes: m });
            if (error) return setMsg({ text: error.message, ok: false });
            setV(m);
            setMsg({ text: 'נשמר. ייכנס לתוקף בכניסה הבאה של כל משתמש.', ok: true });
          }}
        >
          {[15, 30, 60, 120, 240, 480, 720].map((m) => (
            <option key={m} value={m}>
              {m < 60 ? `${m} דקות` : m === 60 ? 'שעה' : `${m / 60} שעות`}
            </option>
          ))}
        </select>
      </label>
      {msg && <span className={msg.ok ? 'okmsg' : 'msg'}>{msg.text}</span>}
    </div>
  );
}

export function Users({ sheets, agentNames, partnerNames, idleMinutes }: { sheets: Sheet[]; agentNames: string[]; partnerNames: string[]; idleMinutes: number }) {
  const [invites, setInvites] = useState<InviteRow[] | null>(null);
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [mailOn, setMailOn] = useState(false);
  const [form, setForm] = useState<{ initial: FormState; editId: string | null } | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [focusUser, setFocusUser] = useState<{ id: string; n: number } | null>(null);

  const load = useCallback(async () => {
    const [inv, prof] = await Promise.all([
      sb().from('invites').select(INVITE_COLS).order('created_at', { ascending: false }),
      sb().from('profiles').select('user_id,full_name,username,email,phone,role,status,agent_name,partner_name,last_login_at').order('created_at'),
    ]);
    if (inv.error || prof.error) {
      setNotice({ text: 'טעינת המשתמשים נכשלה: ' + (inv.error ?? prof.error)!.message, ok: false });
      setInvites([]);
      return;
    }
    setInvites(inv.data as InviteRow[]);
    setProfiles(prof.data as ProfileRow[]);
  }, []);

  useEffect(() => {
    void load();
    api<{ mail: boolean }>('/api/admin/invites', { action: 'status' }, true)
      .then((r) => setMailOn(r.mail))
      .catch(() => setMailOn(false));
  }, [load]);

  async function inviteAction(i: InviteRow, action: 'resend' | 'cancel') {
    if (busyId) return;
    setBusyId(i.id);
    setNotice(null);
    try {
      const r = await api<{ link?: string; expires_at?: string; emailed?: Sent['emailed'] }>(
        '/api/admin/invites',
        { action, id: i.id, hours: 24, sendEmail: action === 'resend' && mailOn },
        true,
      );
      if (action === 'resend' && r.link) setSent({ name: i.full_name, phone: i.phone, link: r.link, expires_at: r.expires_at!, emailed: r.emailed ?? null });
      else setNotice({ text: `ההזמנה של ${i.full_name} בוטלה. הקישור כבר לא עובד.`, ok: true });
      await load();
    } catch (e) {
      setNotice({ text: (e as Error).message, ok: false });
    } finally {
      setBusyId(null);
    }
  }

  const sheetName = (id: string) => sheets.find((s) => s.id === id)?.name ?? 'דף שנמחק';

  return (
    <div className="users">
      <div className="row">
        <h2 className="grow">ניהול משתמשים והרשאות</h2>
        {!form && (
          <button
            className="primary"
            onClick={() => {
              setSent(null);
              setForm({ initial: emptyForm(), editId: null });
            }}
          >
            + הזמנת משתמש חדש
          </button>
        )}
      </div>
      <Online onEditPerms={(id) => setFocusUser((f) => ({ id, n: (f?.n ?? 0) + 1 }))} onChanged={(text) => { setNotice({ text, ok: true }); void load(); }} />
      <IdleSetting initial={idleMinutes} />
      {!mailOn && (
        <p className="notice warn">
          שירות המייל עוד לא הוגדר בשרת: אפשר ליצור הזמנות ולשלוח בוואטסאפ, אבל המוזמן יוכל להפעיל את החשבון רק אחרי שהמייל יוגדר (קוד האימות נשלח
          במייל).
        </p>
      )}
      {notice && <p className={'notice ' + (notice.ok ? 'ok' : 'err')}>{notice.text}</p>}
      {sent && <SentPanel s={sent} onClose={() => setSent(null)} />}
      {form && (
        <InviteForm
          sheets={sheets}
          initial={form.initial}
          editId={form.editId}
          mailOn={mailOn}
          agentNames={agentNames}
          partnerNames={partnerNames}
          onCancel={() => setForm(null)}
          onDone={(s, note) => {
            setForm(null);
            if (s) setSent(s);
            if (note) setNotice({ text: note, ok: true });
            void load();
          }}
        />
      )}

      <h3>הזמנות</h3>
      {!invites && <p className="mut">טוען…</p>}
      {invites && invites.length === 0 && <p className="mut">עדיין לא נשלחו הזמנות.</p>}
      {invites && invites.length > 0 && (
        <div className="tablewrap">
          <table className="tbl invites">
            <thead>
              <tr>
                <th>שם</th>
                <th>מייל / טלפון</th>
                <th>נשלח</th>
                <th>תוקף</th>
                <th>סטטוס</th>
                <th>הופעל</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {invites.map((i) => {
                const open = i.status === 'pending';
                return (
                  <tr key={i.id}>
                    <td>
                      {i.full_name}
                      <div className="mut sm">
                        {ROLE_LABEL[i.role]}
                        {Object.keys(i.sheet_perms ?? {}).length ? ' · ' + Object.keys(i.sheet_perms).map(sheetName).join(', ') : ''}
                      </div>
                      {i.note && <div className="mut sm">📝 {i.note}</div>}
                    </td>
                    <td dir="ltr">
                      {i.email}
                      {i.phone && <div className="mut sm">{i.phone}</div>}
                    </td>
                    <td>{ilTime(i.sent_at)}</td>
                    <td>{ilTime(i.expires_at)}</td>
                    <td>{inviteStatus(i)}</td>
                    <td>{ilTime(i.activated_at)}</td>
                    <td className="acts">
                      {open && (
                        <>
                          <button className="ghost sm" disabled={busyId === i.id} onClick={() => void inviteAction(i, 'resend')}>
                            שליחה מחדש
                          </button>
                          <button
                            className="ghost sm"
                            onClick={() => {
                              setSent(null);
                              setForm({
                                editId: i.id,
                                initial: {
                                  full_name: i.full_name,
                                  phone: i.phone ?? '',
                                  email: i.email,
                                  username: i.username ?? '',
                                  role: i.role,
                                  agent_name: i.agent_name ?? '',
                                  partner_name: i.partner_name ?? '',
                                  sheet_perms: i.sheet_perms ?? {},
                                  hours: 24,
                                  note: i.note ?? '',
                                  sendEmail: false,
                                },
                              });
                            }}
                          >
                            עריכה
                          </button>
                          <ConfirmButton className="ghost sm" confirmText="לחץ שוב לביטול" disabled={busyId === i.id} onConfirm={() => void inviteAction(i, 'cancel')}>
                            ביטול
                          </ConfirmButton>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <h3>משתמשים</h3>
      {profiles.map((p) => (
        <UserCard
          key={p.user_id}
          p={p}
          sheets={sheets}
          isOwnerRow={p.role === 'owner'}
          focus={focusUser?.id === p.user_id}
          onChanged={(text) => {
            setNotice({ text, ok: true });
            void load();
          }}
        />
      ))}
    </div>
  );
}
