'use client';
import { useMemo, useState } from 'react';
import { resolveManualDebt, type ExpenseLine, type LoserLine, type PartnerLine, type WinnerLine } from '@/lib/calc';
import type { Actions, Ledger } from './App';
import { uid } from './App';
import { ConfirmButton, Money, NumField, TextField } from './Fields';

export function Entry({ L, actions, busy }: { L: Ledger; actions: Actions; busy: boolean }) {
  const { account: a, result: r, settings: S, data, update, chain } = L;
  const backer = S.backerName.trim();

  const agentNames = data.agents.map((x) => x.name);
  const existingAgent = data.agents.find((x) => x.name === a.agent.trim());
  const partnerNames = useMemo(() => {
    const set = new Set<string>();
    if (backer) set.add(backer);
    for (const ag of data.agents) for (const p of ag.lastPartners) set.add(p.name);
    for (const acc of data.accounts) for (const p of acc.partners) if (p.name.trim()) set.add(p.name.trim());
    return [...set].sort();
  }, [data, backer]);
  const playerMap = useMemo(() => new Map(data.players.map((p) => [p.name, p])), [data.players]);

  // ───── סוכן ─────
  function setAgent(name: string) {
    update((cur) => {
      const ag = data.agents.find((x) => x.name === name.trim());
      // בחירת סוכן טוענת רק את השותפים שלו (כשעוד לא הוזנו שותפים)
      const partners = cur.partners.length === 0 && ag ? ag.lastPartners.map((p) => ({ ...p, prevDebtManual: null })) : cur.partners;
      return { ...cur, agent: name, partners };
    });
  }

  // ───── שורות ─────
  function setLoser(i: number, patch: Partial<LoserLine>) {
    update((cur) => ({ ...cur, losers: cur.losers.map((l, j) => (j === i ? withPlayer(l, patch, true) : l)) }));
  }
  function setWinner(i: number, patch: Partial<WinnerLine>) {
    update((cur) => ({ ...cur, winners: cur.winners.map((l, j) => (j === i ? withPlayer(l, patch, false) : l)) }));
  }
  /** כשמקלידים שם של שחקן שמור – ממלאים הנחה, עמלה וסוכן משנה (רק שדות ריקים). */
  function withPlayer<T extends LoserLine>(l: T, patch: Partial<T>, loser: boolean): T {
    const next = { ...l, ...patch };
    if (patch.player !== undefined) {
      const p = playerMap.get(patch.player.trim());
      if (p) {
        if (loser && next.discountPct == null && p.discountPct != null) next.discountPct = p.discountPct;
        if (loser && next.commissionPct == null && p.commissionPct != null) next.commissionPct = p.commissionPct;
        if (!next.subAgent && p.subAgent) next.subAgent = p.subAgent;
      }
    }
    return next;
  }
  const addLoser = () =>
    update((cur) => ({ ...cur, losers: [...cur.losers, { id: uid(), player: '', site: S.sites[0] ?? '', points: null, multiplier: S.defaultMultiplier, amount: null }] }));
  const addWinner = () =>
    update((cur) => ({ ...cur, winners: [...cur.winners, { id: uid(), player: '', site: S.sites[0] ?? '', points: null, multiplier: S.defaultMultiplier, amount: null }] }));
  const addExpense = () => update((cur) => ({ ...cur, expenses: [...cur.expenses, { id: uid(), name: '', amount: 0 }] }));
  const setExpense = (i: number, patch: Partial<ExpenseLine>) =>
    update((cur) => ({ ...cur, expenses: cur.expenses.map((e, j) => (j === i ? { ...e, ...patch } : e)) }));

  // ───── שותפים ─────
  const setPartner = (i: number, patch: Partial<PartnerLine>) =>
    update((cur) => ({ ...cur, partners: cur.partners.map((p, j) => (j === i ? { ...p, ...patch } : p)) }));
  const addPartner = () => update((cur) => ({ ...cur, partners: [...cur.partners, { name: '', pct: 0, backed: false, prevDebtManual: null }] }));

  const title = a.agent.trim() ? `החשבון של ${a.agent.trim()}` : 'חשבון חדש – בחר סוכן';
  const backedPartners = r.partners.filter((p) => p.hasDebt);

  return (
    <div className="entry">
      <h1 className="title">{title}</h1>
      {a.status !== 'draft' && <p className="badge">{a.status === 'closed' ? 'שבוע סגור' : 'חשבון שמור'} – שינויים מתעדכנים ברשומה שלו</p>}

      <section className="card">
        <div className="grid2">
          <label className="fld">
            <span>תאריך</span>
            <input type="date" value={a.date} onChange={(e) => e.target.value && update((cur) => ({ ...cur, date: e.target.value }))} />
          </label>
          <TextField label="של איזה סוכן החשבון?" value={a.agent} onChange={setAgent} list="agents-list" placeholder="שם הסוכן" id="agent" />
        </div>
        <datalist id="agents-list">
          {agentNames.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        {a.agent.trim() && (
          <p className="hint" role="status">
            {existingAgent ? (
              <>
                ✓ סוכן קיים · {existingAgent.lastPartners.length} שותפים
                {backedPartners.map((p) => (
                  <span key={p.name}>
                    {' '}
                    · חוב {p.name}: <Money v={p.prevDebt} />
                  </span>
                ))}
              </>
            ) : (
              <>סוכן חדש – יישמר עם החשבון</>
            )}
          </p>
        )}
      </section>

      {/* מפסידים */}
      <section className="card">
        <h2>
          מפסידים <small>סה&quot;כ נטו: <Money v={r.totalLosersNet} /></small>
        </h2>
        {a.losers.map((l, i) => {
          const x = r.losers[i];
          const p = playerMap.get(l.player.trim());
          return (
            <div className="line" key={l.id}>
              <div className="grid2">
                <TextField label="שחקן" value={l.player} onChange={(v) => setLoser(i, { player: v })} list="players-list" />
                <SiteSelect sites={S.sites} value={l.site ?? ''} onChange={(v) => setLoser(i, { site: v })} />
              </div>
              {p?.realName && <p className="hint">שם אמיתי: {p.realName}</p>}
              <div className="grid3">
                <NumField label="נקודות" value={l.points} onChange={(v) => setLoser(i, { points: v })} />
                <MultField value={l.multiplier ?? S.defaultMultiplier} onChange={(v) => setLoser(i, { multiplier: v })} />
                <NumField label="או סכום" value={l.amount} onChange={(v) => setLoser(i, { amount: v })} suffix="₪" />
              </div>
              <div className="grid3">
                <NumField label="הנחה" value={l.discountPct} placeholder={String(S.defaultDiscountPct)} onChange={(v) => setLoser(i, { discountPct: v })} suffix="%" />
                <NumField label="עמלת סוכן" value={l.commissionPct} placeholder="0" onChange={(v) => setLoser(i, { commissionPct: v })} suffix="%" />
                <TextField label="סוכן משנה" value={l.subAgent ?? ''} onChange={(v) => setLoser(i, { subAgent: v || null })} list="subagents-list" />
              </div>
              <div className="calcrow">
                <span>
                  <Money v={x.gross} /> ← אחרי הנחה <Money v={x.afterDiscount} />
                  {x.commission ? (
                    <>
                      {' '}
                      − עמלה <Money v={x.commission} />
                    </>
                  ) : null}
                </span>
                <b>
                  נטו <Money v={x.net} strong />
                </b>
              </div>
              <ConfirmButton className="del" confirmText="למחוק? לחץ שוב" onConfirm={() => update((cur) => ({ ...cur, losers: cur.losers.filter((_, j) => j !== i) }))}>
                מחק שורה
              </ConfirmButton>
            </div>
          );
        })}
        <button className="add" onClick={addLoser}>
          + מפסיד
        </button>
      </section>

      {/* זוכים */}
      <section className="card">
        <h2>
          זוכים <small>סה&quot;כ: <Money v={-r.totalWinners} /></small>
        </h2>
        {a.winners.map((w, i) => (
          <div className="line" key={w.id}>
            <div className="grid2">
              <TextField label="שחקן" value={w.player} onChange={(v) => setWinner(i, { player: v })} list="players-list" />
              <SiteSelect sites={S.sites} value={w.site ?? ''} onChange={(v) => setWinner(i, { site: v })} />
            </div>
            <div className="grid3">
              <NumField label="נקודות" value={w.points} onChange={(v) => setWinner(i, { points: v })} />
              <MultField value={w.multiplier ?? S.defaultMultiplier} onChange={(v) => setWinner(i, { multiplier: v })} />
              <NumField label="או סכום" value={w.amount} onChange={(v) => setWinner(i, { amount: v })} suffix="₪" />
            </div>
            <TextField label="סוכן משנה" value={w.subAgent ?? ''} onChange={(v) => setWinner(i, { subAgent: v || null })} list="subagents-list" />
            <ConfirmButton className="del" confirmText="למחוק? לחץ שוב" onConfirm={() => update((cur) => ({ ...cur, winners: cur.winners.filter((_, j) => j !== i) }))}>
              מחק שורה
            </ConfirmButton>
          </div>
        ))}
        <button className="add" onClick={addWinner}>
          + זוכה
        </button>
      </section>

      {/* הוצאות */}
      <section className="card">
        <h2>
          הוצאות <small>סה&quot;כ: <Money v={-r.totalExpenses} /></small>
        </h2>
        {a.expenses.map((e, i) => (
          <div className="grid-exp" key={e.id}>
            <TextField label="שם" value={e.name} onChange={(v) => setExpense(i, { name: v })} />
            <NumField label="סכום" value={e.amount} onChange={(v) => setExpense(i, { amount: v ?? 0 })} suffix="₪" />
            <ConfirmButton className="del sm" confirmText="בטוח?" onConfirm={() => update((cur) => ({ ...cur, expenses: cur.expenses.filter((_, j) => j !== i) }))}>
              ✕
            </ConfirmButton>
          </div>
        ))}
        <button className="add" onClick={addExpense}>
          + הוצאה
        </button>
      </section>

      {/* עמלה חודשית */}
      {(r.subAgents.length > 0 || data.subAgents.length > 0) && (
        <section className="card">
          <h2>עמלה חודשית לסוכני משנה</h2>
          {r.subAgents.length === 0 && <p className="mut">אין עדיין שחקנים של סוכני משנה בחשבונות של {a.agent || 'הסוכן'}.</p>}
          <div className="subcards">
            {r.subAgents.map((c) => (
              <div className="subcard" key={c.name}>
                <b>
                  {c.name} <small>({c.pct}%)</small>
                </b>
                <div className="kv">
                  <span>{c.week >= 0 ? 'רווח' : 'הפסד'} הבית השבוע אצל {c.name}</span>
                  <Money v={c.week} />
                </div>
                <div className="kv">
                  <span>{c.monthToDate >= 0 ? 'רווח' : 'הפסד'} הבית המצטבר החודש אצל {c.name}</span>
                  <Money v={c.monthToDate} />
                </div>
                <div className="kv">
                  <span>עמלה משוערת אם סוגרים היום</span>
                  <Money v={c.estimatedCommission} />
                </div>
                {!data.subAgents.some((s) => s.name === c.name) && <p className="hint">⚠ לא הוגדר אחוז לסוכן המשנה הזה (בהגדרות)</p>}
              </div>
            ))}
          </div>
          <label className="check">
            <input type="checkbox" checked={a.closesMonth} onChange={(e) => update((cur) => ({ ...cur, closesMonth: e.target.checked }))} />
            סגור חודש בחשבון הזה {a.closesMonth && r.monthlyCommission > 0 && <>(יורד: <Money v={r.monthlyCommission} />)</>}
          </label>
        </section>
      )}

      {/* שותפים */}
      <section className="card">
        <h2>
          שותפים <small className={r.pctTotal === 100 || a.partners.length === 0 ? '' : 'warn'}>סה&quot;כ {r.pctTotal}%</small>
        </h2>
        <datalist id="partners-list">
          {partnerNames.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        {a.partners.map((p, i) => {
          const x = r.partners[i];
          const isBacker = p.name.trim() === backer && !!backer;
          const chainVal = chain[p.name.trim()] ?? 0;
          return (
            <div className="line" key={i}>
              <div className="grid-partner">
                <TextField label="שם" value={p.name} onChange={(v) => setPartner(i, { name: v })} list="partners-list" />
                <NumField label="אחוז" value={p.pct} onChange={(v) => setPartner(i, { pct: v ?? 0 })} suffix="%" />
              </div>
              <label className="check">
                <input type="checkbox" checked={p.backed} onChange={(e) => setPartner(i, { backed: e.target.checked })} />
                מגובה {isBacker && <small className="mut">(זה המגבה – אין לו חוב)</small>}
              </label>
              {x?.hasDebt && (
                <div className="debt">
                  <NumField
                    label="חוב קודם"
                    value={x.prevDebt}
                    onChange={(v) => setPartner(i, { prevDebtManual: resolveManualDebt(v, chainVal) })}
                    suffix="₪"
                  />
                  {(() => {
                    const sp = data.splits.find((s) => s.partner === p.name.trim());
                    if (!sp) return null;
                    const last = sp.lines[sp.lines.length - 1].manager;
                    return (
                      <label className="fld paidto">
                        <span>שינוי החוב בחשבון הזה שולם ל</span>
                        <select value={p.paidTo ?? ''} onChange={(e) => setPartner(i, { paidTo: e.target.value || null })}>
                          <option value="">{last} (ברירת מחדל – השורה האחרונה בפיצול)</option>
                          {sp.lines.slice(0, -1).map((l) => (
                            <option key={l.manager} value={l.manager}>
                              {l.manager}
                            </option>
                          ))}
                        </select>
                      </label>
                    );
                  })()}
                  {x.prevDebtIsManual ? (
                    <p className="hint">
                      הוקלד ידנית (מהחשבונות הקודמים: <Money v={chainVal} />){' '}
                      <button className="link" onClick={() => setPartner(i, { prevDebtManual: null })}>
                        החזר לחשבונות
                      </button>
                    </p>
                  ) : (
                    <p className="hint">מהחשבונות הקודמים</p>
                  )}
                </div>
              )}
              {x && (
                <div className="calcrow">
                  <span>
                    חלק: <Money v={x.share} />
                    {x.hasDebt && x.offset > 0 && (
                      <>
                        {' '}
                        · קיזוז <Money v={x.offset} />
                      </>
                    )}
                    {x.hasDebt && x.debtIncrease > 0 && (
                      <>
                        {' '}
                        · החוב גדל ב-<Money v={x.debtIncrease} />
                      </>
                    )}
                  </span>
                  <b>
                    {x.hasDebt ? (
                      <>
                        ביד <Money v={x.cash} /> · חוב חדש <Money v={x.newDebt} strong />
                      </>
                    ) : (
                      <>
                        ביד <Money v={x.cash} strong />
                      </>
                    )}
                  </b>
                </div>
              )}
              <ConfirmButton className="del" confirmText="להסיר? לחץ שוב" onConfirm={() => update((cur) => ({ ...cur, partners: cur.partners.filter((_, j) => j !== i) }))}>
                הסר שותף
              </ConfirmButton>
            </div>
          );
        })}
        <button className="add" onClick={addPartner}>
          + שותף
        </button>
        {r.managers.length > 0 && (
          <div className="mgrs">
            <h3>סיכום למנהלים</h3>
            {r.managers.map((m) => (
              <div className="kv" key={m.manager}>
                <span>{m.manager}</span>
                <span>
                  מקבל <Money v={m.receives} /> · מביא <Money v={m.brings} />
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {r.warnings.length > 0 && (
        <div className="warnbox" role="alert">
          {r.warnings.map((w) => (
            <p key={w}>⚠ {w}</p>
          ))}
        </div>
      )}

      <datalist id="players-list">
        {data.players.map((p) => (
          <option key={p.name} value={p.name} />
        ))}
      </datalist>
      <datalist id="subagents-list">
        {data.subAgents.map((s) => (
          <option key={s.name} value={s.name} />
        ))}
      </datalist>

      <section className="card closeweek">
        <h2>סגירת שבוע</h2>
        <p className="hint">
          החשבון נשמר בהיסטוריה, החובות מתעדכנים והעמלה החודשית נצברת. נפתח חשבון של {a.agent.trim() || 'הסוכן'} לשבוע הבא עם החובות החדשים.
        </p>
        <ConfirmButton className="secondary big" confirmText="לחץ שוב לסגירת השבוע" onConfirm={() => void actions.closeWeek()}>
          {busy ? 'רגע…' : 'ניקוי ואיפוס לשבוע הבא'}
        </ConfirmButton>
      </section>

      <div className="netbar" aria-live="polite">
        <span>תוצאה נטו</span>
        <Money v={r.net} strong />
        <small>{r.net > 0 ? 'רווח לבית' : r.net < 0 ? 'הפסד לבית' : ''}</small>
      </div>
    </div>
  );
}

function SiteSelect({ sites, value, onChange }: { sites: string[]; value: string; onChange: (v: string) => void }) {
  const all = value && !sites.includes(value) ? [...sites, value] : sites;
  return (
    <label className="fld">
      <span>אתר</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">—</option>
        {all.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
    </label>
  );
}

function MultField({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [custom, setCustom] = useState(!(value === 2 || value === 4));
  const preset = !custom;
  return (
    <label className="fld">
      <span>פי כמה</span>
      <span className="multwrap">
        <select value={preset ? String(value) : 'other'} onChange={(e) => {
            if (e.target.value === 'other') return setCustom(true);
            setCustom(false);
            onChange(Number(e.target.value));
          }} aria-label="פי כמה">
          <option value="2">×2</option>
          <option value="4">×4</option>
          <option value="other">אחר</option>
        </select>
        {!preset && <NumField value={value} onChange={(v) => onChange(v ?? 1)} />}
      </span>
    </label>
  );
}
