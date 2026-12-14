// ข้อความรวมของหน้า (contracts/ui-routes.md "หลักที่ใช้ทุกหน้า")
// error ใช้ role="alert" บนพื้น danger แบบโปร่ง, info ใช้ role="status" บนพื้น primary แบบโปร่ง
// ส่วน success ใช้ตัวอักษร success บนพื้น surface (success แบบโปร่งมี contrast ไม่ถึง 4.5:1 ในโหมดสว่าง)

import Icon from './Icon.jsx';

const TONES = {
  error: { role: 'alert', icon: 'alert', className: 'bg-danger/10 text-danger' },
  info: { role: 'status', icon: 'alert', className: 'bg-primary/10 text-primary' },
  success: { role: 'status', icon: 'check', className: 'border border-success bg-surface text-success' },
};

export default function Alert({ tone = 'error', children }) {
  const style = TONES[tone] ?? TONES.error;
  return (
    <div role={style.role} className={`flex items-start gap-2 rounded-xl p-3 ${style.className}`}>
      <Icon name={style.icon} className="mt-0.5 size-5 shrink-0" />
      <div className="flex min-w-0 flex-col gap-1">{children}</div>
    </div>
  );
}
