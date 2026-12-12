'use client';
import { useState } from 'react';
import { buildReport, whatsappLink } from '@/lib/report';
import type { Ledger } from './App';

export function Report({ L }: { L: Ledger }) {
  const { account, result, settings } = L;
  const [who, setWho] = useState<string>('');
  const [copied, setCopied] = useState(false);
  const managers = result.managers.map((m) => m.manager);
  const text = buildReport(account, result, settings, who ? { manager: who } : {});

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      alert('לא הצלחתי להעתיק. סמן את הטקסט והעתק ידנית.');
    }
  }

  return (
    <div className="report">
      <div className="card noprint">
        <label className="fld">
          <span>גרסה</span>
          <select value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">דוח מלא</option>
            {managers.map((m) => (
              <option key={m} value={m}>
                גרסה עבור {m}
              </option>
            ))}
          </select>
        </label>
        <div className="btnrow">
          <button className="primary" onClick={copy}>
            {copied ? 'הועתק ✓' : 'העתק כטקסט'}
          </button>
          <button className="secondary" onClick={() => window.print()}>
            PDF / הדפסה
          </button>
          <a className="btn wa" href={whatsappLink(text)} target="_blank" rel="noopener noreferrer">
            שתף בוואטסאפ
          </a>
        </div>
        <p className="hint">ב-PDF: בחלון ההדפסה בוחרים &quot;שמור כ-PDF&quot; (באייפון: שיתוף ← שמור לקבצים).</p>
      </div>
      <pre className="reporttext print-area" dir="rtl">
        {text}
      </pre>
    </div>
  );
}
