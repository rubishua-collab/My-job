'use client';
import { useEffect, useRef, useState } from 'react';
import { formatMoney } from '@/lib/calc';

/** שדה מספר: מקבל הקלדה חופשית (גם "1." או ריק) ומעביר מספר או null. */
export function NumField(props: {
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  label?: string;
  placeholder?: string;
  className?: string;
  id?: string;
  suffix?: string;
}) {
  const fmt = (v: number | null | undefined) => (v === null || v === undefined || Number.isNaN(v) ? '' : String(v));
  const [text, setText] = useState(fmt(props.value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(fmt(props.value));
  }, [props.value]);
  const input = (
    <input
      id={props.id}
      className={'num ' + (props.className ?? '')}
      type="text"
      inputMode="decimal"
      dir="ltr"
      value={text}
      placeholder={props.placeholder}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false;
        setText(fmt(props.value));
      }}
      onChange={(e) => {
        const t = e.target.value.replace(/,/g, '').replace(/[^\d.\-]/g, '');
        setText(t);
        if (t === '' || t === '-' || t === '.') return props.onChange(null);
        const n = Number(t);
        if (Number.isFinite(n)) props.onChange(n);
      }}
    />
  );
  if (!props.label) return input;
  return (
    <label className="fld">
      <span>{props.label}</span>
      <span className="inwrap">
        {input}
        {props.suffix ? <i>{props.suffix}</i> : null}
      </span>
    </label>
  );
}

export function TextField(props: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  placeholder?: string;
  list?: string;
  id?: string;
  type?: string;
}) {
  const input = (
    <input
      id={props.id}
      type={props.type ?? 'text'}
      value={props.value}
      placeholder={props.placeholder}
      list={props.list}
      autoComplete="off"
      onChange={(e) => props.onChange(e.target.value)}
    />
  );
  if (!props.label) return input;
  return (
    <label className="fld">
      <span>{props.label}</span>
      {input}
    </label>
  );
}

/** כפתור שדורש לחיצה שנייה לאישור. */
export function ConfirmButton(props: { onConfirm: () => void; children: React.ReactNode; confirmText?: string; className?: string; disabled?: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="button"
      className={(props.className ?? '') + (armed ? ' armed' : '')}
      disabled={props.disabled}
      onClick={() => {
        if (armed) {
          setArmed(false);
          props.onConfirm();
        } else setArmed(true);
      }}
    >
      {armed ? props.confirmText ?? 'לחץ שוב לאישור' : props.children}
    </button>
  );
}

export function Money({ v, strong }: { v: number; strong?: boolean }) {
  const cls = v > 0 ? 'pos' : v < 0 ? 'neg' : '';
  const t = formatMoney(v);
  return (
    <span dir="ltr" className={'money ' + cls + (strong ? ' strong' : '')}>
      {t}
    </span>
  );
}
