// ช่องกรอกพร้อม label และข้อความผิดใต้ช่อง (contracts/ui-routes.md "หลักที่ใช้ทุกหน้า")
// พื้นที่กดอย่างน้อย 44×44px (min-h-11 w-full) ตัวอักษร 16px และผูกข้อความผิดด้วย aria-describedby
// trailing: ปุ่มที่วางไว้ท้ายช่อง (เช่น ปุ่มแสดงรหัสผ่านของ PasswordField) ช่องจะเว้นที่ขวาให้ 48px

import { useId } from 'react';

export default function Field({
  label,
  error,
  hint,
  id,
  className = '',
  inputClassName = '',
  trailing,
  ...inputProps
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;

  const input = (
    <input
      id={inputId}
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy}
      className={`min-h-11 w-full min-w-0 rounded-xl border bg-surface px-3 py-2 text-base text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary ${error ? 'border-danger' : 'border-border'} ${trailing ? 'pr-12' : ''} ${inputClassName}`}
      {...inputProps}
    />
  );

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={inputId} className="text-sm font-medium text-foreground">
        {label}
      </label>
      {trailing ? (
        <div className="relative">
          {input}
          <div className="absolute inset-y-0 right-0 flex items-center">{trailing}</div>
        </div>
      ) : (
        input
      )}
      {hint ? (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
