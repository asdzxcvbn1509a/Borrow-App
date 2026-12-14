// ผลของการกระทำล่าสุด ติดขอบล่างของจอขณะเลื่อนรายการ จึงเห็นได้แม้กดจากรายการที่อยู่ล่างๆ
// สำเร็จใช้ role="status" ส่วนผิดพลาดใช้ role="alert" บนพื้น surface ทึบ (สีผ่านเกณฑ์ contrast ทั้งสองโหมด)

import Button from './Button.jsx';
import Icon from './Icon.jsx';

export default function Toast({ tone = 'success', children, onClose }) {
  const error = tone === 'error';
  return (
    <div className="sticky bottom-4 z-10">
      <div
        role={error ? 'alert' : 'status'}
        className={`flex items-start gap-2 rounded-xl border bg-surface py-1 pr-1 pl-3 shadow-card ${error ? 'border-danger text-danger' : 'border-success text-success'}`}
      >
        <Icon name={error ? 'alert' : 'check'} className="mt-3 size-5 shrink-0" />
        <p className="min-w-0 flex-1 py-2.5 wrap-break-word">{children}</p>
        <Button variant="ghost" className="px-0" aria-label="ปิดข้อความ" onClick={onClose}>
          <Icon name="close" />
        </Button>
      </div>
    </div>
  );
}
