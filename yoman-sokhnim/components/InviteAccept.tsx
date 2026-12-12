'use client';
import { useEffect, useState } from 'react';
import { api, adoptSession } from '@/lib/api';
import { CodeInput } from './CodeInput';

type Step = 'loading' | 'bad' | 'intro' | 'code' | 'done';

/** פתיחת הזמנה: קוד למייל של המוזמן → בחירת סיסמה → החשבון פעיל */
export function InviteAccept() {
  const [token, setToken] = useState('');
  const [step, setStep] = useState<Step>('loading');
  const [info, setInfo] = useState<{ fullName: string; email: string; username: string | null } | null>(null);
  const [code, setCode] = useState('');
  const [pass1, setPass1] = useState('');
  const [pass2, setPass2] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok?: boolean } | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('t') ?? '';
    setToken(t);
    // מסירים את הקישור משורת הכתובת כדי שלא יישאר בהיסטוריה
    window.history.replaceState(null, '', '/invite');
    api<{ fullName: string; email: string; username: string | null }>('/api/invite', { action: 'check', token: t })
      .then((r) => {
        setInfo(r);
        setStep('intro');
      })
      .catch((e) => {
        setMsg({ text: (e as Error).message });
        setStep('bad');
      });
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

  const sendCode = () =>
    run(async () => {
      const r = await api<{ email: string }>('/api/invite', { action: 'send-code', token });
      setStep('code');
      setCooldown(40);
      setMsg({ text: `נשלח קוד למייל ${r.email}. הקוד תקף ל-5 דקות.`, ok: true });
    });

  return (
    <main className="login">
      <h1>יומן סוכנים</h1>
      {step === 'loading' && <p className="mut">בודק את ההזמנה…</p>}
      {step === 'bad' && (
        <div className="card">
          <p className="msg">{msg?.text}</p>
          <a className="btnlink" href="/">
            למסך הכניסה
          </a>
        </div>
      )}
      {step === 'intro' && info && (
        <div className="card">
          <h2>שלום {info.fullName}</h2>
          <p>הוזמנת להצטרף למערכת. כדי להפעיל את החשבון נשלח קוד אימות למייל {info.email}.</p>
          {info.username && (
            <p>
              שם המשתמש שלך: <b dir="ltr">{info.username}</b>
            </p>
          )}
          {msg && <p className={msg.ok ? 'okmsg' : 'msg'}>{msg.text}</p>}
          <button className="primary big" disabled={busy} onClick={() => void sendCode()}>
            {busy ? 'שולח…' : 'שליחת קוד למייל'}
          </button>
        </div>
      )}
      {step === 'code' && (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            if (pass1 !== pass2) return setMsg({ text: 'שתי הסיסמאות לא זהות.' });
            void run(async () => {
              const r = await api<{ access_token?: string; refresh_token?: string }>('/api/invite', {
                action: 'activate',
                token,
                code,
                password: pass1,
              });
              setStep('done');
              if (r.access_token) {
                await adoptSession(r);
                window.location.replace('/');
              }
            });
          }}
        >
          <CodeInput value={code} onChange={setCode} />
          <label className="fld">
            <span>בחר סיסמה (8 תווים לפחות)</span>
            <input type="password" dir="ltr" required minLength={8} value={pass1} onChange={(e) => setPass1(e.target.value)} autoComplete="new-password" />
          </label>
          <label className="fld">
            <span>הקלד את הסיסמה שוב</span>
            <input type="password" dir="ltr" required minLength={8} value={pass2} onChange={(e) => setPass2(e.target.value)} autoComplete="new-password" />
          </label>
          {msg && <p className={msg.ok ? 'okmsg' : 'msg'}>{msg.text}</p>}
          <button className="primary big" disabled={busy || code.length !== 6}>
            {busy ? 'מפעיל…' : 'הפעלת החשבון'}
          </button>
          <button type="button" className="ghost sm" disabled={busy || cooldown > 0} onClick={() => void sendCode()}>
            {cooldown > 0 ? `שליחת קוד חדש (${cooldown})` : 'שליחת קוד חדש'}
          </button>
        </form>
      )}
      {step === 'done' && (
        <div className="card">
          <p className="okmsg">החשבון הופעל. נכנס למערכת…</p>
          <a className="btnlink" href="/">
            כניסה
          </a>
        </div>
      )}
    </main>
  );
}
