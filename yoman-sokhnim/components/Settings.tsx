'use client';
import { useState } from 'react';
import { sb } from '@/lib/supabase';
import { deletePlayer, deleteSubAgent, upsertPlayer, upsertSubAgent, type Player } from '@/lib/db';
import type { Ledger } from './App';
import { ConfirmButton, NumField, TextField } from './Fields';

const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

export function Settings({ L }: { L: Ledger }) {
  const { settings: S, setSettings, sheet, data } = L;
  const [newSite, setNewSite] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
      await L.reloadData();
      setMsg(null);
    } catch (e) {
      setMsg('לא נשמר: ' + (e as Error).message);
    }
  };

  return (
    <div className="settings">
      <h1 className="title">הגדרות – {sheet.name}</h1>
      {msg && <p className="msg">{msg}</p>}

      <section className="card stack">
        <h2>כללי</h2>
        <TextField label="שם המגבה" value={S.backerName} onChange={(v) => setSettings({ ...S, backerName: v })} placeholder="דניאל" />
        <div className="grid2">
          <NumField label="הנחת ברירת מחדל" value={S.defaultDiscountPct} onChange={(v) => setSettings({ ...S, defaultDiscountPct: v ?? 0 })} suffix="%" />
          <label className="fld">
            <span>&quot;פי כמה&quot; ברירת מחדל</span>
            <select value={S.defaultMultiplier} onChange={(e) => setSettings({ ...S, defaultMultiplier: Number(e.target.value) })}>
              <option value={2}>×2</option>
              <option value={4}>×4</option>
            </select>
          </label>
        </div>
        <label className="fld">
          <span>עמלת סוכן שבועית מחושבת</span>
          <select value={S.commissionBase} onChange={(e) => setSettings({ ...S, commissionBase: e.target.value as 'afterDiscount' | 'beforeDiscount' })}>
            <option value="afterDiscount">על הסכום אחרי ההנחה</option>
            <option value="beforeDiscount">על הסכום לפני ההנחה</option>
          </select>
        </label>
        <label className="fld">
          <span>שבוע הגיבויים מתחיל ביום</span>
          <select value={S.weekStartDay ?? 2} onChange={(e) => setSettings({ ...S, weekStartDay: Number(e.target.value) })}>
            {DAYS.map((d, i) => (
              <option key={d} value={i}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <p className="hint">ההגדרות נשמרות אוטומטית.</p>
      </section>

      <section className="card stack">
        <h2>אתרים</h2>
        <ul className="chips">
          {S.sites.map((s) => (
            <li key={s}>
              <bdi>{s}</bdi>
              <button aria-label={`הסר ${s}`} onClick={() => setSettings({ ...S, sites: S.sites.filter((x) => x !== s) })}>
                ×
              </button>
            </li>
          ))}
        </ul>
        <form
          className="inline"
          onSubmit={(e) => {
            e.preventDefault();
            const v = newSite.trim();
            if (v && !S.sites.includes(v)) setSettings({ ...S, sites: [...S.sites, v] });
            setNewSite('');
          }}
        >
          <input dir="ltr" value={newSite} onChange={(e) => setNewSite(e.target.value)} placeholder="example.com" aria-label="אתר חדש" />
          <button className="secondary">הוסף אתר</button>
        </form>
      </section>

      <section className="card stack">
        <h2>סוכני משנה</h2>
        {data.subAgents.map((s) => (
          <SubAgentRow key={s.name} name={s.name} pct={s.pct} onSave={(pct) => run(() => upsertSubAgent(sheet.id, { name: s.name, pct }))} onDelete={() => run(() => deleteSubAgent(sheet.id, s.name))} />
        ))}
        <NewSubAgent onAdd={(name, pct) => run(() => upsertSubAgent(sheet.id, { name, pct }))} />
      </section>

      <section className="card stack">
        <h2>שחקנים שמורים</h2>
        <p className="hint">שחקן שמור ממלא אוטומטית הנחה, עמלה וסוכן משנה כשמקלידים את השם שלו בחשבון.</p>
        {data.players.map((p) => (
          <PlayerRow key={p.name} p={p} onSave={(np) => run(() => upsertPlayer(sheet.id, np))} onDelete={() => run(() => deletePlayer(sheet.id, p.name))} />
        ))}
        <datalist id="subagents-list-s">
          {data.subAgents.map((x) => (
            <option key={x.name} value={x.name} />
          ))}
        </datalist>
        <PlayerRow
          p={{ name: '', realName: null, discountPct: null, commissionPct: null, subAgent: null }}
          isNew
          onSave={(np) => run(() => upsertPlayer(sheet.id, np))}
        />
      </section>

      <section className="card">
        <button className="ghost" onClick={() => sb().auth.signOut()}>
          התנתקות
        </button>
      </section>
    </div>
  );
}

function SubAgentRow(props: { name: string; pct: number; onSave: (pct: number) => void; onDelete: () => void }) {
  const [pct, setPct] = useState<number | null>(props.pct);
  return (
    <div className="grid-exp">
      <b className="lbl">{props.name}</b>
      <NumField label="אחוז" value={pct} onChange={setPct} suffix="%" />
      <div className="btncol">
        {pct !== props.pct && (
          <button className="secondary sm" onClick={() => props.onSave(pct ?? 0)}>
            שמור
          </button>
        )}
        <ConfirmButton className="del sm" confirmText="בטוח?" onConfirm={props.onDelete}>
          ✕
        </ConfirmButton>
      </div>
    </div>
  );
}

function NewSubAgent({ onAdd }: { onAdd: (name: string, pct: number) => void }) {
  const [name, setName] = useState('');
  const [pct, setPct] = useState<number | null>(10);
  return (
    <div className="grid-exp">
      <TextField label="סוכן משנה חדש" value={name} onChange={setName} />
      <NumField label="אחוז" value={pct} onChange={setPct} suffix="%" />
      <button
        className="secondary sm"
        onClick={() => {
          if (!name.trim()) return;
          onAdd(name.trim(), pct ?? 0);
          setName('');
        }}
      >
        הוסף
      </button>
    </div>
  );
}

function PlayerRow(props: { p: Player; isNew?: boolean; onSave: (p: Player) => void; onDelete?: () => void }) {
  const [p, setP] = useState<Player>(props.p);
  const dirty = JSON.stringify(p) !== JSON.stringify(props.p);
  return (
    <div className="line">
      <div className="grid2">
        {props.isNew ? <TextField label="שחקן חדש (שם באתר)" value={p.name} onChange={(v) => setP({ ...p, name: v })} /> : <b className="lbl">{p.name}</b>}
        <TextField label="שם אמיתי" value={p.realName ?? ''} onChange={(v) => setP({ ...p, realName: v || null })} />
      </div>
      <div className="grid3">
        <NumField label="הנחה" value={p.discountPct} onChange={(v) => setP({ ...p, discountPct: v })} suffix="%" />
        <NumField label="עמלה" value={p.commissionPct} onChange={(v) => setP({ ...p, commissionPct: v })} suffix="%" />
        <TextField label="סוכן משנה" value={p.subAgent ?? ''} onChange={(v) => setP({ ...p, subAgent: v || null })} list="subagents-list-s" />
      </div>
      <div className="btnrow">
        {dirty && p.name.trim() && (
          <button
            className="secondary sm"
            onClick={() => {
              props.onSave({ ...p, name: p.name.trim() });
              if (props.isNew) setP(props.p);
            }}
          >
            {props.isNew ? 'הוסף שחקן' : 'שמור'}
          </button>
        )}
        {props.onDelete && (
          <ConfirmButton className="del sm" confirmText="למחוק? לחץ שוב" onConfirm={props.onDelete}>
            מחק
          </ConfirmButton>
        )}
      </div>
    </div>
  );
}
