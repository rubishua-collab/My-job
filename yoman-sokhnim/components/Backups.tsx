'use client';
import { useMemo, useState } from 'react';
import { allocateDebt, backupReport, sum, weekRange, type BackupPartnerReport, type BackupReport } from '@/lib/calc';
import { fullBackupText, managerBackupText, partnerBackupText } from '@/lib/backupText';
import { recordPull, saveDebtSplit } from '@/lib/db';
import { addDays } from '@/lib/flow';
import { formatDate, whatsappLink } from '@/lib/report';

const rangeText = (f: string, t: string) => `${formatDate(f)} עד ${formatDate(t)}`;
import { todayLocal, type Ledger } from './App';
import { ConfirmButton, Money, NumField, TextField } from './Fields';

/** כפתורי העתקה ווואטסאפ לטקסט אחד. */
function ShareRow({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="btnrow">
      <button
        className="ghost sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            alert('לא הצלחתי להעתיק');
          }
        }}
      >
        {copied ? 'הועתק ✓' : `העתקה ל${label}`}
      </button>
      <a className="ghost sm btnlink" href={whatsappLink(text)} target="_blank" rel="noreferrer">
        וואטסאפ
      </a>
    </div>
  );
}

export function Backups({ L }: { L: Ledger }) {
  const { sheet, settings, data, sheetResult, account } = L;
  const startDay = settings.weekStartDay ?? 2;
  const thisWeek = weekRange(account.date || todayLocal(), startDay);
  const [from, setFrom] = useState(thisWeek.from);
  const [to, setTo] = useState(thisWeek.to);
  const [pulled, setPulled] = useState<{ from: string; to: string } | null>(null);
  const [msg, setMsg] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);
  const [busy, setBusy] = useState(false);

  const report: BackupReport | null = useMemo(
    () => (pulled ? backupReport(sheetResult, pulled.from, pulled.to, { splits: data.splits, backerName: settings.backerName, owesTo: data.owesTo }) : null),
    [pulled, sheetResult, data.splits, data.owesTo, settings.backerName],
  );

  /** שמות מוכרים לבחירת מנהל: המגבה, השותפים, ומי שכבר מופיע בפיצולים. */
  const managerNames = useMemo(() => {
    const s = new Set<string>();
    if (settings.backerName.trim()) s.add(settings.backerName.trim());
    for (const a of data.accounts) for (const p of a.partners) if (p.name.trim()) s.add(p.name.trim());
    for (const v of Object.values(data.owesTo)) s.add(v);
    for (const sp of data.splits) for (const l of sp.lines) if (l.manager) s.add(l.manager);
    return [...s].sort();
  }, [data, settings.backerName]);

  async function pull(f: string, t: string) {
    if (!f || !t || f > t) return setMsg({ text: 'צריך לבחור טווח תקין: "מתאריך" לפני "עד תאריך"', kind: 'err' });
    setFrom(f);
    setTo(t);
    setBusy(true);
    setMsg(null);
    try {
      await recordPull(sheet.id, f, t);
      await L.reloadData();
      setPulled({ from: f, to: t });
    } catch (e) {
      // גם אם הרישום בהיסטוריה נכשל – הגיבויים מחושבים מהחשבונות ומוצגים
      setPulled({ from: f, to: t });
      setMsg({ text: 'הגיבויים מוצגים, אבל המשיכה לא נרשמה בהיסטוריה: ' + (e as Error).message, kind: 'err' });
    } finally {
      setBusy(false);
    }
  }

  const prevWeek = { from: addDays(thisWeek.from, -7), to: addDays(thisWeek.to, -7) };

  return (
    <div className="stack">
      <section className="card">
        <h2>משיכת גיבויים</h2>
        <p className="hint">הגיבויים מחושבים מחדש מהחשבונות בכל משיכה – תיקון בחשבון מתעדכן כאן לבד, ומשיכה חוזרת לא מכפילה כלום.</p>
        <div className="btnrow">
          <button className="ghost sm" onClick={() => void pull(thisWeek.from, thisWeek.to)} disabled={busy}>
            השבוע ({rangeText(thisWeek.from, thisWeek.to)})
          </button>
          <button className="ghost sm" onClick={() => void pull(prevWeek.from, prevWeek.to)} disabled={busy}>
            שבוע שעבר
          </button>
        </div>
        <div className="grid2">
          <label className="fld">
            <span>מתאריך</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="fld">
            <span>עד תאריך</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        <button className="primary big" onClick={() => void pull(from, to)} disabled={busy}>
          {busy ? 'מושך…' : 'משוך גיבויים מחשבון סוכנים'}
        </button>
        {msg && <p className={msg.kind === 'err' ? 'msg' : 'okmsg'}>{msg.text}</p>}
        {data.pulls.length > 0 && (
          <div className="pulls">
            <span className="mut">משיכות קודמות:</span>
            {data.pulls.slice(0, 8).map((p) => (
              <button key={p.id} className="chip" onClick={() => void pull(p.from, p.to)} disabled={busy}>
                {rangeText(p.from, p.to)}
              </button>
            ))}
          </div>
        )}
      </section>

      {report && (
        <>
          <h2 className="sectitle">
            גיבויים {rangeText(report.from, report.to)}
          </h2>
          {report.partners.length === 0 && <p className="card mut">אין שותפים מגובים עם תנועות או חוב בטווח הזה.</p>}
          {report.partners.map((rep) => (
            <PartnerCard key={rep.partner} L={L} rep={rep} report={report} managerNames={managerNames} />
          ))}

          {report.managers.length > 0 && (
            <section className="card">
              <h2>סה&quot;כ לכל מנהל</h2>
              {report.managers.map((m) => {
                const net = sum([m.receives, -m.brings]);
                return (
                  <div className="mgrbox" key={m.manager}>
                    <b>{m.manager}</b>
                    <div className="kv">
                      <span>מקבל (קיזוזי חוב)</span>
                      <Money v={m.receives} />
                    </div>
                    <div className="kv">
                      <span>מביא (הפסדים של מגובים)</span>
                      <Money v={m.brings} />
                    </div>
                    <div className="kv">
                      <span>נטו לטווח</span>
                      <Money v={net} strong />
                    </div>
                    <div className="kv">
                      <span>חייבים לו בסוף הטווח</span>
                      <Money v={m.debtHeld} strong />
                    </div>
                    <ShareRow text={managerBackupText(m.manager, report)} label={m.manager} />
                  </div>
                );
              })}
            </section>
          )}
          {report.partners.length > 0 && (
            <section className="card">
              <h2>הכול יחד</h2>
              <ShareRow text={fullBackupText(report)} label="כולם" />
            </section>
          )}
        </>
      )}
    </div>
  );
}

function PartnerCard({ L, rep, report, managerNames }: { L: Ledger; rep: BackupPartnerReport; report: BackupReport; managerNames: string[] }) {
  const { sheet, settings, data } = L;
  const [editing, setEditing] = useState(false);
  const split = data.splits.find((s) => s.partner === rep.partner);
  const owesTo = data.owesTo[rep.partner] || '';

  return (
    <section className="card">
      <div className="savedhead">
        <h2>{rep.partner}</h2>
        <span className="grow" />
        <span className="mut">חוב בסוף</span>
        <Money v={rep.debtAtEnd} strong />
      </div>
      <div className="kv">
        <span>חוב בתחילת הטווח</span>
        <Money v={rep.debtAtStart} />
      </div>
      {rep.movements.length === 0 ? (
        <p className="hint">אין תנועות בטווח – החוב נשאר כמו שהוא.</p>
      ) : (
        <div className="moves">
          {rep.movements.map((mv) => (
            <div className="move" key={mv.accountId}>
              <div>
                <b>{mv.agent || 'ללא סוכן'}</b> <span className="mut">{formatDate(mv.date)}</span>
              </div>
              <div className="mut small">
                {mv.debtIncrease > 0 ? (
                  <>
                    הפסד <Money v={mv.share} /> · החוב גדל ב-<Money v={mv.debtIncrease} />
                  </>
                ) : mv.offset > 0 ? (
                  <>
                    רווח <Money v={mv.share} /> · קוזז <Money v={mv.offset} />
                  </>
                ) : (
                  <>
                    חלק <Money v={mv.share} />
                  </>
                )}
                {mv.manager && <> · אצל {mv.manager}</>}
              </div>
              <div className="kv">
                <span>
                  <Money v={mv.debtBefore} /> ←
                </span>
                <Money v={mv.debtAfter} strong />
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="kv total">
        <span>חוב בסוף הטווח</span>
        <Money v={rep.debtAtEnd} strong />
      </div>

      <div className="owes">
        {rep.split.allocations.map((a) => (
          <div className="kv" key={a.manager}>
            <span>חייב ל{a.manager}</span>
            <Money v={a.amount} />
          </div>
        ))}
        {rep.split.shortfall > 0 && (
          <p className="notice warn">
            ⚠ הסכומים הקבועים בפיצול גדולים מהחוב ב-<Money v={rep.split.shortfall} />. צריך להחליט ממי להוריד.
          </p>
        )}
        {!editing && (
          <div className="btnrow">
            <button className="ghost sm" onClick={() => setEditing(true)}>
              {split ? 'עריכת פיצול החוב' : 'חייב ל / פצל חוב'}
            </button>
          </div>
        )}
      </div>

      {editing && (
        <SplitEditor
          partner={rep.partner}
          debt={rep.debtAtEnd}
          backer={settings.backerName}
          initialOwesTo={owesTo}
          initialLines={split?.lines ?? []}
          managerNames={managerNames}
          onCancel={() => setEditing(false)}
          onSave={async (o, lines) => {
            await saveDebtSplit(sheet.id, rep.partner, o, lines);
            await L.reloadData();
            setEditing(false);
          }}
        />
      )}

      <ShareRow text={partnerBackupText(rep, report)} label={rep.partner} />
    </section>
  );
}

function SplitEditor(props: {
  partner: string;
  debt: number;
  backer: string;
  initialOwesTo: string;
  initialLines: { manager: string; fixed: number }[];
  managerNames: string[];
  onCancel: () => void;
  onSave: (owesTo: string | null, lines: { manager: string; fixed: number }[]) => Promise<void>;
}) {
  const [owesTo, setOwesTo] = useState(props.initialOwesTo);
  const [lines, setLines] = useState(props.initialLines);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const listId = `mgr-${props.partner}`;
  const fallback = owesTo.trim() || props.backer || 'המגבה';
  const preview = allocateDebt(props.debt, lines.length ? { partner: props.partner, lines } : undefined, fallback);
  const setLine = (i: number, patch: Partial<{ manager: string; fixed: number }>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function save() {
    const clean = lines.map((l) => ({ manager: l.manager.trim(), fixed: Number(l.fixed) || 0 }));
    if (clean.some((l) => !l.manager)) return setErr('לכל שורה בפיצול צריך שם של מנהל');
    if (new Set(clean.map((l) => l.manager)).size !== clean.length) return setErr('אותו מנהל מופיע פעמיים בפיצול');
    setSaving(true);
    setErr(null);
    try {
      await props.onSave(owesTo.trim() || null, clean);
    } catch (e) {
      setErr('לא נשמר: ' + (e as Error).message);
      setSaving(false);
    }
  }

  return (
    <div className="spliteditor">
      <datalist id={listId}>
        {props.managerNames.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      {lines.length === 0 ? (
        <>
          <TextField label={`${props.partner} חייב ל`} value={owesTo} onChange={setOwesTo} list={listId} placeholder={props.backer || 'שם המנהל'} />
          <p className="hint">ריק = המגבה ({props.backer || 'לא הוגדר בהגדרות'}).</p>
        </>
      ) : (
        <>
          <p className="hint">לפי סדר עדיפות. לכל שורה סכום קבוע, והשורה האחרונה לוקחת את השאר. שינוי בחוב הולך קודם לשורה האחרונה (אלא אם בחשבון נבחר &quot;שולם ל&quot;).</p>
          {lines.map((l, i) => {
            const last = i === lines.length - 1;
            return (
              <div className="splitline" key={i}>
                <TextField label={`מנהל ${i + 1}`} value={l.manager} onChange={(v) => setLine(i, { manager: v })} list={listId} />
                {last ? (
                  <div className="fld">
                    <span>סכום</span>
                    <span className="rest">השאר</span>
                  </div>
                ) : (
                  <NumField label="סכום קבוע" value={l.fixed} onChange={(v) => setLine(i, { fixed: v ?? 0 })} suffix="₪" />
                )}
                <ConfirmButton className="del sm" confirmText="להסיר?" onConfirm={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                  ✕
                </ConfirmButton>
              </div>
            );
          })}
        </>
      )}
      <button
        className="add"
        onClick={() =>
          setLines((ls) =>
            ls.length === 0
              ? [
                  { manager: owesTo.trim() || props.backer, fixed: 0 },
                  { manager: '', fixed: 0 },
                ]
              : [...ls, { manager: '', fixed: 0 }],
          )
        }
      >
        {lines.length === 0 ? '+ פצל חוב בין מנהלים' : '+ שורה'}
      </button>

      <div className="preview">
        <span className="mut">תצוגה לפי החוב בסוף הטווח (<Money v={props.debt} />):</span>
        {preview.allocations.map((a, i) => (
          <div className="kv" key={i}>
            <span>חייב ל{a.manager || '…'}</span>
            <Money v={a.amount} />
          </div>
        ))}
        {preview.shortfall > 0 && (
          <p className="msg">
            הסכומים הקבועים גדולים מהחוב ב-<Money v={preview.shortfall} />
          </p>
        )}
      </div>
      {err && <p className="msg">{err}</p>}
      <div className="btnrow">
        <button className="primary sm" onClick={() => void save()} disabled={saving}>
          {saving ? 'שומר…' : 'שמור'}
        </button>
        <button className="ghost sm" onClick={props.onCancel} disabled={saving}>
          ביטול
        </button>
      </div>
    </div>
  );
}
