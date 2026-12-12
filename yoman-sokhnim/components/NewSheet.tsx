'use client';
import { useState } from 'react';
import type { PartnerLine } from '@/lib/calc';
import { createSheet, rememberAgent, type Sheet } from '@/lib/db';
import { todayLocal } from './App';
import { NumField, TextField } from './Fields';

interface AgentDraft {
  name: string;
  partners: PartnerLine[];
}

const emptyPartner = (): PartnerLine => ({ name: '', pct: 0, backed: false, prevDebtManual: null });

/** פתיחת דף חדש: שם, תאריך התחלה, מגבה, הנחה, ואפשר גם סוכנים עם השותפים והאחוזים שלהם. */
export function NewSheetForm({ onCreated }: { onCreated: (s: Sheet) => void }) {
  const [name, setName] = useState('');
  const [date, setDate] = useState(todayLocal());
  const [backer, setBacker] = useState('');
  const [discount, setDiscount] = useState<number | null>(30);
  const [agents, setAgents] = useState<AgentDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const setAgent = (i: number, patch: Partial<AgentDraft>) => setAgents((xs) => xs.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const setPartner = (i: number, k: number, patch: Partial<PartnerLine>) =>
    setAgents((xs) => xs.map((a, j) => (j === i ? { ...a, partners: a.partners.map((p, m) => (m === k ? { ...p, ...patch } : p)) } : a)));

  function validate(): string | null {
    if (!name.trim()) return 'צריך לתת שם לדף';
    const names = agents.map((a) => a.name.trim()).filter(Boolean);
    if (new Set(names).size !== names.length) return 'אותו סוכן מופיע פעמיים';
    for (const a of agents) {
      const ps = a.partners.filter((p) => p.name.trim());
      if (!a.name.trim() && ps.length) return 'יש שותפים בלי שם סוכן';
      const total = Math.round(ps.reduce((s, p) => s + (Number(p.pct) || 0), 0) * 100) / 100;
      if (ps.length && total !== 100) return `אצל ${a.name || 'סוכן'} סה"כ האחוזים הוא ${total}% ולא 100%`;
    }
    return null;
  }

  async function submit() {
    const v = validate();
    if (v) return setMsg(v);
    setBusy(true);
    setMsg(null);
    try {
      const s = await createSheet(name.trim(), date, { backerName: backer.trim(), defaultDiscountPct: discount ?? 30 });
      for (const a of agents) {
        if (!a.name.trim()) continue;
        const ps = a.partners.filter((p) => p.name.trim());
        await rememberAgent(s.id, a.name, ps);
      }
      onCreated(s);
    } catch (er) {
      setMsg('לא נשמר: ' + (er as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="card stack"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <TextField label="שם הדף" value={name} onChange={setName} placeholder="שותפות דניאל" />
      <div className="grid2">
        <label className="fld">
          <span>תאריך התחלה</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <NumField label="הנחת ברירת מחדל" value={discount} onChange={setDiscount} suffix="%" />
      </div>
      <TextField label="שם המגבה" value={backer} onChange={setBacker} placeholder="דניאל" />

      <h3>סוכנים ושותפים (אפשר גם אחר כך)</h3>
      {agents.map((a, i) => (
        <div className="line" key={i}>
          <TextField label={`סוכן ${i + 1}`} value={a.name} onChange={(v) => setAgent(i, { name: v })} placeholder="רובי" />
          {a.partners.map((p, k) => (
            <div className="newpartner" key={k}>
              <TextField label="שותף" value={p.name} onChange={(v) => setPartner(i, k, { name: v })} />
              <NumField label="אחוז" value={p.pct} onChange={(v) => setPartner(i, k, { pct: v ?? 0 })} suffix="%" />
              <label className="check">
                <input type="checkbox" checked={p.backed} onChange={(e) => setPartner(i, k, { backed: e.target.checked })} />
                מגובה
              </label>
              <button type="button" className="link" onClick={() => setAgent(i, { partners: a.partners.filter((_, m) => m !== k) })}>
                הסר
              </button>
            </div>
          ))}
          <div className="btnrow">
            <button type="button" className="ghost sm" onClick={() => setAgent(i, { partners: [...a.partners, emptyPartner()] })}>
              + שותף
            </button>
            <button type="button" className="link" onClick={() => setAgents((xs) => xs.filter((_, j) => j !== i))}>
              הסר סוכן
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        className="add"
        onClick={() => setAgents((xs) => [...xs, { name: '', partners: backer.trim() ? [emptyPartner(), { ...emptyPartner(), name: backer.trim() }] : [emptyPartner()] }])}
      >
        + סוכן
      </button>

      {msg && <p className="msg">{msg}</p>}
      <button className="primary big" disabled={busy}>
        {busy ? 'פותח…' : 'פתח דף'}
      </button>
    </form>
  );
}
