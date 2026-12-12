'use client';
/** "צפייה בבדיקת Claude" – כל מה שקרה בבדיקות של חשבון אחד. קריאה בלבד. */
import { useEffect, useState } from 'react';
import { sb } from '@/lib/supabase';
import { formatMoney } from '@/lib/calc';
import { signedGross, STATUS_COLOR, STATUS_LABEL, type Review } from '@/lib/review';

const il = (iso: string | null) => (iso ? new Date(iso).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short' }) : '-');
const kindHe = (k: string) => (k === 'loser' ? 'מפסיד' : k === 'winner' ? 'זוכה' : '?');

/** אילו חשבונות בדף יש להם בדיקת Claude (לפי הרשאות המשתמש) */
export function useReviewedAccounts(sheetId: string): Set<string> {
  const [ids, setIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    let live = true;
    sb()
      .from('claude_reviews')
      .select('account_id')
      .eq('sheet_id', sheetId)
      .neq('status', 'cancelled')
      .then(({ data }) => live && setIds(new Set(((data ?? []) as { account_id: string }[]).map((x) => x.account_id))));
    return () => {
      live = false;
    };
  }, [sheetId]);
  return ids;
}

export function ClaudeHistory({ sheetId, accountId, title, onClose }: { sheetId: string; accountId: string; title: string; onClose: () => void }) {
  const [list, setList] = useState<(Review & { urls: Record<number, string> })[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const token = (await sb().auth.getSession()).data.session?.access_token;
      const res = await fetch('/api/claude-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'history', sheetId, accountId }),
      }).catch(() => null);
      const json = res ? ((await res.json().catch(() => ({}))) as { reviews?: (Review & { urls: Record<number, string> })[]; names?: Record<string, string>; error?: string }) : {};
      if (!res?.ok) return setErr(json.error || 'לא הצלחתי לטעון את ההיסטוריה.');
      setList(json.reviews ?? []);
      setNames(json.names ?? {});
    })();
  }, [sheetId, accountId]);

  return (
    <div className="modal" role="dialog" aria-modal="true">
      <div className="card history">
        <div className="qhead">
          <h2>בדיקת Claude – {title}</h2>
          <button className="ghost sm" onClick={onClose}>
            סגור
          </button>
        </div>
        {err && <p className="msg">{err}</p>}
        {!list && !err && <p>טוען…</p>}
        {list?.length === 0 && <p className="mut">אין בדיקות Claude לחשבון הזה.</p>}
        {list?.map((r) => (
          <section key={r.id} className="card">
            <h3>
              {r.status === 'approved' ? '✅ אושרה' : '📝 פתוחה (טיוטה)'} · {il(r.created_at)}
            </h3>
            <p className="small">
              ביצע: {names[r.created_by] ?? '-'} · אישר: {r.approved_by ? names[r.approved_by] ?? '-' : '-'} · זמן אישור: {il(r.approved_at)} (שעון ישראל)
            </p>
            <div className="thumbs">
              {r.images.map((im) =>
                r.urls[im.n] ? (
                  <button key={im.n} className="thumb" onClick={() => setZoom(r.urls[im.n])}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={r.urls[im.n]} alt={`תמונה ${im.n}`} />
                    <span>
                      {im.n} · {im.site} ×{im.multiplier}
                    </span>
                  </button>
                ) : null,
              )}
            </div>
            <div className="tablewrap">
              <table className="cmp">
                <thead>
                  <tr>
                    <th>תמונה</th>
                    <th>שחקן</th>
                    <th>בתמונה</th>
                    <th>זיהוי ראשון</th>
                    <th>סופי</th>
                    <th>₪</th>
                    <th>מצב</th>
                  </tr>
                </thead>
                <tbody>
                  {r.rows.map((x) => (
                    <tr key={x.key} className={x.excluded ? 'off' : ''}>
                      <td>{x.image}</td>
                      <td>{x.player}</td>
                      <td dir="ltr">{x.raw}</td>
                      <td>
                        {x.first.player !== x.player ? `${x.first.player} ` : ''}
                        {x.first.points ?? '?'} {kindHe(x.first.kind)}
                      </td>
                      <td>
                        {x.points ?? '?'} {kindHe(x.kind)}
                        {x.reason && <div className="mut small">{x.reason}</div>}
                      </td>
                      <td dir="ltr">{formatMoney(signedGross(x, x.multiplier))}</td>
                      <td>{x.inserted ? '✅ הוכנסה' : x.excluded ? '⚪ הוחרגה' : 'לא הוכנסה'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {r.questions.length > 0 && <h3>שאלות ותשובות</h3>}
            {r.questions.map((q) => (
              <div key={q.id} className="small qrow" style={{ display: 'block' }}>
                <b>
                  {STATUS_COLOR[q.status]} {q.n}. {q.text}
                </b>{' '}
                <span className="mut">({STATUS_LABEL[q.status]})</span>
                {q.history.map((a, i) => (
                  <div key={i}>
                    ✍ {[a.choice, a.text, a.amount !== null ? `סכום ${a.amount}` : '', a.imageN ? `תמונה ${a.imageN}` : ''].filter(Boolean).join(' – ')} · {names[a.by] ?? ''} ·{' '}
                    {il(a.at)}
                    {a.scope !== 'image' ? ' · נשמרה כהנחיה קבועה' : ''}
                  </div>
                ))}
                {q.note && <div className="mut">Claude: {q.note}</div>}
              </div>
            ))}
            {r.rules_applied.length > 0 && (
              <>
                <h3>הנחיות קבועות שהופעלו</h3>
                {r.rules_applied.map((x) => (
                  <pre key={x.id} className="small">
                    {x.text}
                  </pre>
                ))}
              </>
            )}
            {r.messages.length > 0 && (
              <>
                <h3>שיחה</h3>
                <div className="chat">
                  {r.messages.map((m, i) => (
                    <p key={i} className={m.role === 'user' ? 'me' : 'ai'}>
                      <b>{m.role === 'user' ? names[m.by ?? ''] ?? 'משתמש' : 'Claude'}:</b> {m.text}
                    </p>
                  ))}
                </div>
              </>
            )}
          </section>
        ))}
      </div>
      {zoom && (
        <div className="zoom" onClick={() => setZoom(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom} alt="תמונה מקורית" />
          <p>לחץ לסגירה</p>
        </div>
      )}
    </div>
  );
}
