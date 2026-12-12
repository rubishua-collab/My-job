'use client';
import { useMemo, useState } from 'react';
import { clearBackups, deleteAllSheets, deleteSheet, loadSheetData, resetSheet, restoreAsNewSheet, restoreIntoSheet, updateSheet, type Sheet } from '@/lib/db';
import { formatDate } from '@/lib/report';
import { buildSheetFile, DELETE_ALL_PHRASE, fileName, parseSheetFile, previewSheetFile, resetPreview, withNewIds, type FilePreview, type SheetFile } from '@/lib/sheetFile';
import { todayLocal, uid, type Ledger } from './App';
import { ConfirmButton, Money } from './Fields';

export interface ManageProps {
  L: Ledger;
  /** שומר את מה שעדיין לא נשמר, לפני פעולה על כל הדף. */
  flush: () => Promise<void>;
  onClose: () => void;
  onRenamed: (s: Sheet) => void;
  /** התוכן של הדף הנוכחי השתנה מבחוץ (איפוס/שחזור) – טוענים אותו מחדש. */
  onContentReplaced: (text: string) => void;
  onRestoredNew: (s: Sheet) => void;
  onSheetDeleted: (id: string) => void;
  onAllDeleted: () => void;
  sheetsCount: number;
}

type Msg = { text: string; kind: 'ok' | 'err' } | null;

export function Manage(p: ManageProps) {
  const { L } = p;
  const { sheet, data } = L;
  const [name, setName] = useState(sheet.name);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [restore, setRestore] = useState<{ file: SheetFile; preview: FilePreview; newName: string } | null>(null);
  const [typedName, setTypedName] = useState('');
  const [typedAll, setTypedAll] = useState('');

  const savedAccounts = data.accounts;
  const rp = useMemo(() => resetPreview(savedAccounts, data.pulls.length), [savedAccounts, data.pulls.length]);
  const backupSettings = data.pulls.length + data.splits.length + Object.keys(data.owesTo).length;

  async function run(label: string, fn: () => Promise<void>, ok?: string) {
    setBusy(label);
    setMsg(null);
    try {
      await p.flush();
      await fn();
      if (ok) setMsg({ text: ok, kind: 'ok' });
    } catch (e) {
      setMsg({ text: 'הפעולה לא הושלמה: ' + (e as Error).message + '. שום דבר לא סומן כהצלחה – אפשר לנסות שוב.', kind: 'err' });
    } finally {
      setBusy(null);
    }
  }

  async function exportFile() {
    await run(
      'export',
      async () => {
        const d = await loadSheetData(sheet.id); // הגרסה השמורה העדכנית
        const f = buildSheetFile({
          sheet: { name: sheet.name, startDate: sheet.startDate, settings: L.settings },
          accounts: d.accounts,
          agents: d.agents,
          players: d.players,
          subAgents: d.subAgents,
          splits: d.splits,
          owesTo: d.owesTo,
          pulls: d.pulls,
        });
        const blob = new Blob([JSON.stringify(f, null, 1)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = fileName(sheet.name, todayLocal(), sheet.id);
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      },
      'קובץ הגיבוי ירד למכשיר. שמור אותו במקום בטוח (למשל בדרייב או במייל לעצמך).',
    );
  }

  async function pickFile(file: File | undefined) {
    setRestore(null);
    setMsg(null);
    if (!file) return;
    const r = parseSheetFile(await file.text());
    if (!r.ok) return setMsg({ text: r.error, kind: 'err' });
    setRestore({ file: r.file, preview: previewSheetFile(r.file, { ...L.settings, ...r.file.sheet.settings }), newName: `${r.file.sheet.name} (שחזור)` });
  }

  const busyAny = busy !== null;
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="ניהול">
      <div className="card stack manage">
        <div className="savedhead">
          <h2>ניהול – {sheet.name}</h2>
          <span className="grow" />
          <button className="ghost sm" onClick={p.onClose} disabled={busyAny}>
            סגור
          </button>
        </div>
        {msg && (
          <div className={'notice ' + msg.kind} role="status">
            {msg.text}
          </div>
        )}

        <section className="msec">
          <h3>שם הדף</h3>
          <div className="row">
            <input value={name} onChange={(e) => setName(e.target.value)} aria-label="שם הדף" />
            <button
              className="ghost sm"
              disabled={busyAny || !name.trim() || name.trim() === sheet.name}
              onClick={() =>
                void run(
                  'rename',
                  async () => {
                    await updateSheet(sheet.id, { name: name.trim() });
                    p.onRenamed({ ...sheet, name: name.trim() });
                  },
                  'השם נשמר.',
                )
              }
            >
              שמור שם
            </button>
          </div>
        </section>

        <section className="msec">
          <h3>גיבוי לקובץ</h3>
          <p className="hint">שומר את כל הדף (חשבונות, סוכנים, שחקנים, הגדרות וגיבויים) בקובץ אחד במכשיר.</p>
          <button className="primary" onClick={() => void exportFile()} disabled={busyAny}>
            {busy === 'export' ? 'מכין…' : '⬇ ייצוא הדף לקובץ'}
          </button>
        </section>

        <section className="msec">
          <h3>שחזור מקובץ</h3>
          <label className="upload small">
            <input type="file" accept="application/json,.json" onChange={(e) => (void pickFile(e.target.files?.[0]), (e.target.value = ''))} disabled={busyAny} />
            <span>📂 בחר קובץ גיבוי</span>
          </label>
          {restore && (
            <div className="preview">
              <b>מה יש בקובץ:</b>
              <div className="kv">
                <span>דף</span>
                <span>{restore.preview.name}</span>
              </div>
              <div className="kv">
                <span>נוצר ב</span>
                <span>{formatDate(restore.preview.exportedAt.slice(0, 10))}</span>
              </div>
              <div className="kv">
                <span>חשבונות</span>
                <span>
                  {restore.preview.accounts} ({restore.preview.closed} סגורים)
                  {restore.preview.from && ` · ${formatDate(restore.preview.from)} עד ${formatDate(restore.preview.to!)}`}
                </span>
              </div>
              <div className="kv">
                <span>סוכנים</span>
                <span>{restore.preview.agents.join(', ') || '—'}</span>
              </div>
              <div className="kv">
                <span>שחקנים שמורים / סוכני משנה</span>
                <span>
                  {restore.preview.players} / {restore.preview.subAgents}
                </span>
              </div>
              {Object.entries(restore.preview.debts).map(([n, v]) => (
                <div className="kv" key={n}>
                  <span>חוב גיבוי של {n}</span>
                  <Money v={v} />
                </div>
              ))}
              <label className="fld">
                <span>שם לדף החדש</span>
                <input value={restore.newName} onChange={(e) => setRestore({ ...restore, newName: e.target.value })} />
              </label>
              <div className="btnrow">
                <button
                  className="primary sm"
                  disabled={busyAny || !restore.newName.trim()}
                  onClick={() =>
                    void run('restore-new', async () => {
                      const s = await restoreAsNewSheet(restore.file, withNewIds(restore.file.accounts, uid), restore.newName.trim());
                      p.onRestoredNew(s);
                    })
                  }
                >
                  {busy === 'restore-new' ? 'משחזר…' : 'שחזר כדף חדש'}
                </button>
                <ConfirmButton
                  className="del sm"
                  disabled={busyAny}
                  confirmText={`להחליף את כל התוכן של "${sheet.name}"? לחץ שוב`}
                  onConfirm={() =>
                    void run('restore-into', async () => {
                      await restoreIntoSheet(sheet.id, restore.file, withNewIds(restore.file.accounts, uid));
                      p.onContentReplaced(`הדף "${sheet.name}" שוחזר מהקובץ (${restore.preview.accounts} חשבונות).`);
                    })
                  }
                >
                  החלף את התוכן של הדף הזה
                </ConfirmButton>
              </div>
              <p className="hint">&quot;שחזר כדף חדש&quot; לא נוגע בשום דף קיים – הדרך הבטוחה.</p>
            </div>
          )}
        </section>

        <section className="msec">
          <h3>ניקוי גיבויים</h3>
          <p className="hint">
            מוחק את היסטוריית משיכות הגיבוי ({data.pulls.length}) ואת הגדרות &quot;חייב ל&quot; ופיצולי החוב ({data.splits.length + Object.keys(data.owesTo).length}). החשבונות
            והחובות עצמם לא משתנים.
          </p>
          <ConfirmButton
            className="ghost sm"
            disabled={busyAny || backupSettings === 0}
            confirmText="לנקות את הגיבויים? לחץ שוב"
            onConfirm={() =>
              void run(
                'clear-backups',
                async () => {
                  await clearBackups(sheet.id);
                  await L.reloadData();
                },
                'הגיבויים נוקו.',
              )
            }
          >
            {backupSettings === 0 ? 'אין מה לנקות' : 'ניקוי גיבויים'}
          </ConfirmButton>
        </section>

        <section className="msec">
          <h3>איפוס הדף</h3>
          <div className="preview">
            <b>מה יימחק:</b>
            <p>
              {rp.accounts === 1 ? 'חשבון אחד' : `${rp.accounts} חשבונות`} ({rp.closed} שבועות סגורים)
              {rp.from && ` מ-${formatDate(rp.from)} עד ${formatDate(rp.to!)}`}, {rp.pulls} משיכות גיבוי, וכל החובות שמחושבים מהם.
            </p>
            <b>מה נשאר:</b>
            <p>ההגדרות, הסוכנים והשותפים שלהם, השחקנים השמורים, סוכני המשנה, ו&quot;חייב ל&quot;/פיצולים.</p>
          </div>
          <p className="hint">מומלץ לייצא קובץ גיבוי לפני האיפוס.</p>
          <ConfirmButton
            className="del sm"
            disabled={busyAny || rp.accounts === 0}
            confirmText={`למחוק ${rp.accounts} חשבונות? לחץ שוב`}
            onConfirm={() =>
              void run('reset', async () => {
                await resetSheet(sheet.id);
                p.onContentReplaced(`הדף "${sheet.name}" אופס. ${rp.accounts === 1 ? 'החשבון היחיד נמחק' : `כל ${rp.accounts} החשבונות נמחקו`}.`);
              })
            }
          >
            {rp.accounts === 0 ? 'אין חשבונות לאפס' : 'איפוס הדף'}
          </ConfirmButton>
        </section>

        <section className="msec danger">
          <h3>מחיקת הדף</h3>
          <p className="hint">
            מוחק את הדף &quot;{sheet.name}&quot; וכל מה שבו, לתמיד. כדי לאשר, הקלד את שם הדף:
          </p>
          <input value={typedName} onChange={(e) => setTypedName(e.target.value)} placeholder={sheet.name} aria-label="הקלד את שם הדף" />
          <button
            className="dangerbtn"
            disabled={busyAny || typedName.trim() !== sheet.name.trim()}
            onClick={() =>
              void run('delete', async () => {
                await deleteSheet(sheet.id);
                p.onSheetDeleted(sheet.id);
              })
            }
          >
            {busy === 'delete' ? 'מוחק…' : 'מחק את הדף'}
          </button>
        </section>

        <section className="msec danger">
          <h3>מחיקת כל הדפים</h3>
          <p className="hint">
            מוחק את כל {p.sheetsCount} הדפים שלך, כולל הדף הזה, לתמיד. כדי לאשר, הקלד: <b>{DELETE_ALL_PHRASE}</b>
          </p>
          <input value={typedAll} onChange={(e) => setTypedAll(e.target.value)} aria-label="הקלד את משפט האישור" />
          <button
            className="dangerbtn"
            disabled={busyAny || typedAll.trim() !== DELETE_ALL_PHRASE}
            onClick={() =>
              void run('delete-all', async () => {
                await deleteAllSheets();
                p.onAllDeleted();
              })
            }
          >
            {busy === 'delete-all' ? 'מוחק…' : 'מחק את כל הדפים'}
          </button>
        </section>
      </div>
    </div>
  );
}
