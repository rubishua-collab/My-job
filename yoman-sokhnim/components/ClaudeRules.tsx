'use client';
/** הנחיות קבועות ל-Claude – רק המנהל הראשי (מוגן גם בכללי ההרשאות במסד הנתונים). */
import { useCallback, useEffect, useState } from 'react';
import { sb } from '@/lib/supabase';
import { ConfirmButton } from './Fields';

interface Rule {
  id: string;
  scope: 'sheet' | 'source' | 'global';
  sheet_id: string | null;
  source: string | null;
  text: string;
  active: boolean;
  created_at: string;
  updated_at: string;
}
interface Version {
  id: string;
  rule_id: string;
  op: string;
  text: string;
  active: boolean;
  scope: string;
  source: string | null;
  changed_at: string;
}

const il = (iso: string) => new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' });
const OP: Record<string, string> = { INSERT: 'נוצרה', UPDATE: 'עודכנה', DELETE: 'נמחקה' };

export function ClaudeRules({ sheetId, sheetName, sites }: { sheetId: string; sheetName: string; sites: string[] }) {
  const [rules, setRules] = useState<Rule[]>([]);
  const [versions, setVersions] = useState<Version[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState<{ id: string | null; scope: Rule['scope']; source: string; text: string } | null>(null);
  const [showV, setShowV] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [r, v] = await Promise.all([
      sb().from('claude_rules').select('*').order('created_at'),
      sb().from('claude_rule_versions').select('id,rule_id,op,text,active,scope,source,changed_at').order('changed_at', { ascending: false }).limit(300),
    ]);
    if (r.error) return setErr('לא הצלחתי לטעון את ההנחיות.');
    setRules(((r.data ?? []) as Rule[]).filter((x) => x.scope !== 'sheet' || x.sheet_id === sheetId));
    setVersions((v.data ?? []) as Version[]);
  }, [sheetId]);
  useEffect(() => void load(), [load]);

  async function save() {
    if (!form || !form.text.trim()) return;
    setErr(null);
    const row = {
      scope: form.scope,
      sheet_id: form.scope === 'sheet' ? sheetId : null,
      source: form.scope === 'source' ? form.source : null,
      text: form.text.trim().slice(0, 2000),
    };
    if (form.scope === 'source' && !form.source) return setErr('בחר אתר.');
    const res = form.id ? await sb().from('claude_rules').update(row).eq('id', form.id) : await sb().from('claude_rules').insert(row);
    if (res.error) return setErr('השמירה נכשלה: ' + res.error.message);
    setForm(null);
    await load();
  }
  async function toggle(r: Rule) {
    const res = await sb().from('claude_rules').update({ active: !r.active }).eq('id', r.id);
    if (res.error) setErr('השינוי נכשל.');
    await load();
  }
  async function remove(r: Rule) {
    const res = await sb().from('claude_rules').delete().eq('id', r.id);
    if (res.error) setErr('המחיקה נכשלה.');
    await load();
  }
  const scopeText = (r: { scope: string; source: string | null }) =>
    r.scope === 'global' ? 'כל המערכת' : r.scope === 'sheet' ? `דף השותפים: ${sheetName}` : `מקור הנתונים: ${r.source}`;

  return (
    <section className="card rules">
      <h2>הנחיות קבועות ל-Claude</h2>
      <p className="hint">
        הנחיות ש-Claude מקבל בכל בדיקת תמונה. אם התמונה סותרת הנחיה – Claude ישאל לפני שיחיל אותה. שינוי הנחיה לא משנה חשבונות שכבר נסגרו או הוכנסו.
      </p>
      {rules.length === 0 && <p className="mut">אין הנחיות עדיין.</p>}
      {rules.map((r) => (
        <div key={r.id} className={'rule' + (r.active ? '' : ' off')}>
          <b>{r.active ? '🟢 פעילה' : '⏸ מושבתת'}</b> · <span className="small">חלה על: {scopeText(r)}</span>
          <pre>{r.text}</pre>
          <p className="small mut">
            נוצרה: {il(r.created_at)} · עודכנה: {il(r.updated_at)}
          </p>
          <div className="btnrow">
            <button className="link" onClick={() => setForm({ id: r.id, scope: r.scope, source: r.source ?? '', text: r.text })}>
              ערוך
            </button>
            <button className="link" onClick={() => void toggle(r)}>
              {r.active ? 'השבת' : 'הפעל'}
            </button>
            <button className="link" onClick={() => setShowV(showV === r.id ? null : r.id)}>
              גרסאות ({versions.filter((v) => v.rule_id === r.id).length})
            </button>
            <ConfirmButton className="link danger" confirmText="למחוק את ההנחיה? לחץ שוב" onConfirm={() => void remove(r)}>
              מחק
            </ConfirmButton>
          </div>
          {showV === r.id && (
            <div className="history">
              {versions
                .filter((v) => v.rule_id === r.id)
                .map((v) => (
                  <div key={v.id} className="small">
                    <b>
                      {il(v.changed_at)} – {OP[v.op] ?? v.op}
                      {v.active ? '' : ' (מושבתת)'}
                    </b>
                    <pre>{v.text}</pre>
                  </div>
                ))}
            </div>
          )}
        </div>
      ))}
      {form ? (
        <div className="editrow">
          <label className="fld">
            <span>חלה על</span>
            <select value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value as Rule['scope'] })}>
              <option value="sheet">דף השותפים הזה</option>
              <option value="source">מקור נתונים (אתר)</option>
              <option value="global">כל המערכת</option>
            </select>
          </label>
          {form.scope === 'source' && (
            <select value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })}>
              <option value="">בחר אתר…</option>
              {sites.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          )}
          <textarea rows={3} value={form.text} placeholder="למשל: באתר הזה העמודה 'סיכון' היא הימורים פתוחים – לא להכניס אותה" onChange={(e) => setForm({ ...form, text: e.target.value })} />
          <div className="btnrow">
            <button className="primary sm" onClick={() => void save()} disabled={!form.text.trim()}>
              שמור הנחיה
            </button>
            <button className="ghost sm" onClick={() => setForm(null)}>
              ביטול
            </button>
          </div>
        </div>
      ) : (
        <button className="ghost" onClick={() => setForm({ id: null, scope: 'sheet', source: sites[0] ?? '', text: '' })}>
          + הנחיה חדשה
        </button>
      )}
      {err && <p className="msg">{err}</p>}
    </section>
  );
}
