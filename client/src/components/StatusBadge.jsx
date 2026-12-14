// ป้ายสถานะตามตารางใน contracts/ui-routes.md โดยใช้ชื่อไทยจาก shared/messages.js
// จองแล้ว = primary แบบโปร่ง, รับแล้ว = primary แบบทึบ, คืนแล้ว = success,
// ยกเลิกแล้ว = muted พร้อมเหตุผล, เกินกำหนดคืน = danger

import { CANCEL_REASON_LABELS, OVERDUE_LABEL, STATUS_LABELS } from '../../../shared/messages.js';

const STYLES = {
  booked: 'bg-primary/10 text-primary',
  picked_up: 'bg-primary text-surface',
  returned: 'bg-success text-surface',
  cancelled: 'bg-muted/10 text-muted',
  overdue: 'bg-danger text-surface',
};

export default function StatusBadge({ status, cancelReason = null, overdue = false }) {
  let label = STATUS_LABELS[status] ?? status;
  if (status === 'cancelled' && CANCEL_REASON_LABELS[cancelReason]) {
    label = `${label} · ${CANCEL_REASON_LABELS[cancelReason]}`;
  }
  const style = overdue ? STYLES.overdue : (STYLES[status] ?? STYLES.booked);
  if (overdue) label = OVERDUE_LABEL;

  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap ${style}`}>
      {label}
    </span>
  );
}
