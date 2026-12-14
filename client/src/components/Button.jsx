// ปุ่มที่มีพื้นที่กดอย่างน้อย 44×44px (min-h-11 min-w-11) และใช้สีจาก token เท่านั้น (FR-032, หลักการ V–VI)

// ตอน hover ปุ่มแบบทึบโปร่งลงทั้งปุ่ม ตัวอักษรต้องยังได้อย่างน้อย 4.5:1 (client/tests/contrast.test.js ตรวจจาก class ในนี้)
// primary ใช้ 95% เพราะที่ 90% ตัวอักษรในโหมด light ได้แค่ 4.48:1
const VARIANTS = {
  primary: 'bg-primary text-surface hover:opacity-95',
  secondary: 'border border-border bg-surface text-foreground hover:bg-primary/10',
  danger: 'bg-danger text-surface hover:opacity-90',
  ghost: 'text-primary hover:bg-primary/10',
};

export default function Button({
  variant = 'primary',
  type = 'button',
  busy = false,
  disabled = false,
  className = '',
  children,
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-base font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTS[variant] ?? VARIANTS.primary} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
