'use client';

/** שדה קוד בן 6 ספרות: הדבקה, מילוי אוטומטי באייפון (one-time-code), ספרות בלבד */
export function CodeInput({ value, onChange, autoFocus = true }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <label className="fld">
      <span>קוד אימות (6 ספרות)</span>
      <input
        className="codeinput"
        dir="ltr"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        autoFocus={autoFocus}
        required
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
        onPaste={(e) => {
          const t = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
          if (t) {
            e.preventDefault();
            onChange(t);
          }
        }}
      />
    </label>
  );
}
