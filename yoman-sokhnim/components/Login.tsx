'use client';
import { useState } from 'react';
import { sb } from '@/lib/supabase';
import { NO_ACCESS_MSG } from '@/lib/access';

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const auth = sb().auth;
    const res = await auth.signInWithPassword({ email, password });
    setBusy(false);
    if (res.error) {
      const m = res.error.message;
      setMsg(
        /invalid login/i.test(m)
          ? 'האימייל או הסיסמה לא נכונים'
          : /signups? not allowed|signup.*disabled/i.test(m)
            ? NO_ACCESS_MSG
            : /password/i.test(m)
              ? 'הסיסמה חייבת להיות באורך 6 תווים לפחות'
              : 'שגיאה: ' + m,
      );
    }
  }

  return (
    <main className="login">
      <h1>יומן סוכנים</h1>
            <form onSubmit={submit} className="card">
        <p className="mut sm">הכניסה למשתמשים מורשים בלבד, בהזמנה מהמנהל.</p>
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
            autoComplete="current-password"
          />
        </label>
        {msg && <p className="msg">{msg}</p>}
        <button className="primary big" disabled={busy}>
          {busy ? 'רגע…' : 'כניסה'}
        </button>
      </form>
    </main>
  );
}
