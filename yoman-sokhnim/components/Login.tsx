'use client';
import { useState } from 'react';
import { sb } from '@/lib/supabase';

export function Login() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const auth = sb().auth;
    const res = mode === 'in' ? await auth.signInWithPassword({ email, password }) : await auth.signUp({ email, password });
    setBusy(false);
    if (res.error) {
      const m = res.error.message;
      setMsg(
        /invalid login/i.test(m)
          ? 'האימייל או הסיסמה לא נכונים'
          : /signups? not allowed|signup.*disabled/i.test(m)
            ? 'ההרשמה לאתר סגורה. רק משתמשים קיימים יכולים להיכנס.'
            : /already registered/i.test(m)
            ? 'האימייל הזה כבר רשום. עבור ל"כניסה".'
            : /password/i.test(m)
              ? 'הסיסמה חייבת להיות באורך 6 תווים לפחות'
              : 'שגיאה: ' + m,
      );
    } else if (mode === 'up' && !res.data.session) {
      setMsg('נרשמת. בדוק את האימייל לאישור ואז היכנס.');
    }
  }

  return (
    <main className="login">
      <h1>יומן סוכנים</h1>
      <p className="mut">חשבונות שבועיים של סוכנים, שותפים וגיבויים</p>
      <form onSubmit={submit} className="card">
        <div className="seg" role="tablist">
          <button type="button" className={mode === 'in' ? 'on' : ''} onClick={() => setMode('in')}>
            כניסה
          </button>
          <button type="button" className={mode === 'up' ? 'on' : ''} onClick={() => setMode('up')}>
            הרשמה
          </button>
        </div>
        <label className="fld">
          <span>אימייל</span>
          <input type="email" dir="ltr" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </label>
        <label className="fld">
          <span>סיסמה</span>
          <input
            type="password"
            dir="ltr"
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
          />
        </label>
        {msg && <p className="msg">{msg}</p>}
        <button className="primary big" disabled={busy}>
          {busy ? 'רגע…' : mode === 'in' ? 'כניסה' : 'הרשמה'}
        </button>
      </form>
    </main>
  );
}
