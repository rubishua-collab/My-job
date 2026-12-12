'use client';
import { useEffect, useState } from 'react';
import { api, adoptSession } from '@/lib/api';
import { sb } from '@/lib/supabase';
import { CodeInput } from './CodeInput';
import { LOGOUT_NOTICE } from '@/lib/presence';

type Step = 'cred' | 'code' | 'reset1' | 'reset2' | 'resetDone';

/** כניסה: שם משתמש (או מייל) + סיסמה, ואז קוד אימות שנשלח למייל */
export function Login() {
  const [step, setStep] = useState<Step>('cred');
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [newPass, setNewPass] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok?: boolean } | null>(null);
  const [cooldown, setCooldown] = useState(0);

  // הודעה אחרי ניתוק אוטומטי (חוסר פעילות / חסימה)
  useEffect(() => {
    const n = sessionStorage.getItem(LOGOUT_NOTICE);
    if (n) {
      sessionStorage.removeItem(LOGOUT_NOTICE);
      setMsg({ text: n });
    }
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg({ text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const sendLoginCode = () =>
    run(async () => {
      const r = await api<{ email: string; direct?: boolean }>('/api/auth/login', { action: 'start', login, password });
      if (r.direct) {
        const { error } = await sb().auth.signInWithPassword({ email: r.email, password });
        if (error) throw new Error('שם המשתמש או הסיסמה לא נכונים');
        return;
      }
      setSentTo(r.email);
      setCode('');
      setStep('code');
      setCooldown(40);
      setMsg({ text: `נשלח קוד למייל ${r.email}`, ok: true });
    });

  const verify = () =>
    run(async () => {
      const r = await api<{ access_token: string; refresh_token: string }>('/api/auth/login', { action: 'verify', login, password, code });
      await adoptSession(r);
      // טעינה נקייה של האתר עם החיבור המאומת
      window.location.replace('/');
    });

  return (
    <main className="login">
      <h1>יומן סוכנים</h1>
      {step === 'cred' && (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            void sendLoginCode();
          }}
        >
          <p className="mut sm">הכניסה למשתמשים מורשים בלבד, בהזמנה מהמנהל.</p>
          <label className="fld">
            <span>שם משתמש או מייל</span>
            <input dir="ltr" required value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" autoCapitalize="none" />
          </label>
          <label className="fld">
            <span>סיסמה</span>
            <input type="password" dir="ltr" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          </label>
          {msg && <p className={msg.ok ? 'okmsg' : 'msg'}>{msg.text}</p>}
          <button className="primary big" disabled={busy}>
            {busy ? 'רגע…' : 'המשך'}
          </button>
          <button
            type="button"
            className="link"
            onClick={() => {
              setMsg(null);
              setCode('');
              setStep('reset1');
            }}
          >
            שכחתי סיסמה
          </button>
        </form>
      )}

      {step === 'code' && (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            void verify();
          }}
        >
          <p>שלחנו קוד בן 6 ספרות למייל {sentTo}. הקוד תקף ל-5 דקות.</p>
          <CodeInput value={code} onChange={setCode} />
          {msg && <p className={msg.ok ? 'okmsg' : 'msg'}>{msg.text}</p>}
          <button className="primary big" disabled={busy || code.length !== 6}>
            {busy ? 'בודק…' : 'כניסה'}
          </button>
          <div className="row">
            <button type="button" className="ghost sm" disabled={busy || cooldown > 0} onClick={() => void sendLoginCode()}>
              {cooldown > 0 ? `שליחת קוד חדש (${cooldown})` : 'שליחת קוד חדש'}
            </button>
            <button type="button" className="ghost sm" onClick={() => setStep('cred')}>
              חזרה
            </button>
          </div>
        </form>
      )}

      {step === 'reset1' && (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const r = await api<{ message: string }>('/api/auth/reset', { action: 'start', login });
              setStep('reset2');
              setCooldown(40);
              setMsg({ text: r.message, ok: true });
            });
          }}
        >
          <h2>שחזור סיסמה</h2>
          <p className="mut sm">הקוד יישלח רק למייל המאומת של החשבון.</p>
          <label className="fld">
            <span>שם משתמש או מייל</span>
            <input dir="ltr" required value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" autoCapitalize="none" />
          </label>
          {msg && <p className={msg.ok ? 'okmsg' : 'msg'}>{msg.text}</p>}
          <button className="primary big" disabled={busy}>
            {busy ? 'רגע…' : 'שליחת קוד'}
          </button>
          <button type="button" className="ghost sm" onClick={() => setStep('cred')}>
            חזרה לכניסה
          </button>
        </form>
      )}

      {step === 'reset2' && (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api('/api/auth/reset', { action: 'finish', login, code, password: newPass });
              setPassword('');
              setNewPass('');
              setCode('');
              setStep('cred');
              setMsg({ text: 'הסיסמה עודכנה. אפשר להיכנס עם הסיסמה החדשה.', ok: true });
            });
          }}
        >
          <h2>סיסמה חדשה</h2>
          <CodeInput value={code} onChange={setCode} />
          <label className="fld">
            <span>סיסמה חדשה (8 תווים לפחות)</span>
            <input type="password" dir="ltr" required minLength={8} value={newPass} onChange={(e) => setNewPass(e.target.value)} autoComplete="new-password" />
          </label>
          {msg && <p className={msg.ok ? 'okmsg' : 'msg'}>{msg.text}</p>}
          <button className="primary big" disabled={busy || code.length !== 6}>
            {busy ? 'רגע…' : 'שמירת סיסמה'}
          </button>
          <button type="button" className="ghost sm" onClick={() => setStep('cred')}>
            חזרה לכניסה
          </button>
        </form>
      )}
    </main>
  );
}
